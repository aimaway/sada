"""Connexion par code SMS pour les clients et les professionnels."""
import re
import secrets
from datetime import datetime, timedelta
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.twofa import consume_sms_code, issue_sms_code, send_sms
from app.config import settings
from app.core.bot_check import require_human
from app.core.platform import module_on
from app.core.rate_limit import client_ip, hit
from app.core.session import session_response
from app.database import get_db
from app.models import User, UserRole

router = APIRouter(prefix="/api/v1/auth/otp", tags=["Connexion SMS"])

PURPOSE = "otp_login"
ROLE_MODULE = {"seller": "store", "tuner": "tuning"}
PENDING = "pending_phone"  # compte cree mais numero jamais verifie : aucun acces


def normalize_phone(raw: str) -> str:
    """Retourne +212XXXXXXXXX (mobile marocain) ou leve une 422."""
    digits = re.sub(r"[\s.\-()]", "", raw)
    m = re.fullmatch(r"(?:\+212|00212|212|0)?([67]\d{8})", digits)
    if not m:
        raise HTTPException(status_code=422, detail="Numéro de mobile marocain invalide.")
    return "+212" + m.group(1)


class OtpRequest(BaseModel):
    phone: str = Field(max_length=25)
    role: Literal["customer", "mechanic", "seller", "tuner"]
    captcha_token: Optional[str] = Field(default=None, max_length=2048)


class OtpVerify(OtpRequest):
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=255)


@router.post("/request")
def request_code(body: OtpRequest, request: Request, db: Session = Depends(get_db)):
    phone = normalize_phone(body.phone)
    if body.role in ROLE_MODULE and not module_on(ROLE_MODULE[body.role]):
        raise HTTPException(status_code=404, detail="Ce service n'est pas ouvert.")
    hit(f"otp-ip:{client_ip(request)}", 60, 3600)
    hit(f"otp-phone:{phone}", 5, 3600)
    require_human(body.captcha_token, client_ip(request))

    user = db.query(User).filter(User.phone == phone).first()
    if user is None:
        user = User(phone=phone, password_hash="!" + secrets.token_hex(16), full_name="",
                    role=UserRole(body.role), status=PENDING)
        db.add(user)
        db.commit()
        db.refresh(user)
    elif user.status == PENDING and user.role != UserRole(body.role):
        user.role = UserRole(body.role)
        db.commit()

    _, code = issue_sms_code(db, user, PURPOSE)
    minutes = settings.SMS_CODE_TTL_SECONDS // 60
    res = send_sms(db, user, f"TomoBily : votre code est {code}. Il expire dans {minutes} min. Ne le partagez pas.")
    db.commit()
    if not res["delivered"]:
        raise HTTPException(status_code=502, detail="Envoi du SMS impossible pour le moment. Réessayez plus tard.")
    out = {"sent": True, "expires_in": settings.SMS_CODE_TTL_SECONDS}
    if res["simulated"]:  # jamais en production (voir send_sms)
        out["dev_code"] = code
    return out


@router.post("/verify")
def verify_code(body: OtpVerify, request: Request, response: Response, db: Session = Depends(get_db)):
    from app.main import issue_token

    phone = normalize_phone(body.phone)
    hit(f"otp-verify:{client_ip(request)}", 100, 3600)
    user = db.query(User).filter(User.phone == phone).first()
    if user is None:
        raise HTTPException(status_code=400, detail="Code invalide ou expiré.")
    consume_sms_code(db, user, body.code, PURPOSE)

    if user.status not in ("active", PENDING, None):
        raise HTTPException(status_code=403, detail="Compte désactivé")
    if user.role != UserRole(body.role):
        raise HTTPException(status_code=403, detail="Ce numéro est déjà associé à un autre type de compte.")

    user.status = "active"
    user.phone_verified = True
    user.last_login = datetime.utcnow()
    if body.full_name and not user.full_name:
        user.full_name = body.full_name
    db.commit()
    db.refresh(user)

    needs_totp = user.twofa_method == "totp"
    lifetime = timedelta(minutes=5) if needs_totp else timedelta(days=settings.OTP_SESSION_DAYS)
    out = {"requires_2fa": needs_totp,
           "user": {"id": user.id, "phone": user.phone, "full_name": user.full_name, "role": user.role}}
    return session_response(request, response, out,
                            issue_token(user, lifetime, "2fa" if needs_totp else "full"), lifetime)
