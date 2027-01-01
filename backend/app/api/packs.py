"""Packs : commande, paiement manuel confirme par l'admin, ou carte via CMI.

Le prix, les droits et la duree viennent toujours du serveur. Un pack ne s'active
que sur confirmation de l'admin ou sur appel serveur signe par CMI, jamais sur le
retour du navigateur.
"""
import base64
import hashlib
import hmac
import logging
import secrets
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import PlainTextResponse, RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import settings
from app.core.platform import active_subscription, limits_for, require_module
from app.core.rate_limit import hit
from app.core.rbac import get_current_user
from app.database import get_db
from app.models import Notification, PackOrder, Plan, Subscription, User
from app.services import wallet

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/packs", tags=["Packs"], dependencies=[Depends(require_module("packs"))])

AUDIENCE = {"customer": "client", "mechanic": "mechanic", "seller": "seller", "tuner": "tuner"}
DAYS = 30


def cmi_ready() -> bool:
    return bool(settings.CMI_MERCHANT_ID and settings.CMI_STORE_KEY and settings.CMI_GATEWAY_URL)


def cmi_hash(params: dict) -> str:
    """Signature "ver3" : champs tries sans casse, separes par |, puis cle de magasin."""
    def esc(v) -> str:
        return str(v).replace("\\", "\\\\").replace("|", "\\|")
    names = sorted((k for k in params if k.lower() not in ("hash", "encoding")), key=str.lower)
    plain = "|".join([esc(params[k]) for k in names] + [esc(settings.CMI_STORE_KEY)])
    return base64.b64encode(hashlib.sha512(plain.encode()).digest()).decode()


def order_dict(o: PackOrder, plan: Plan) -> dict:
    return {"id": o.id, "reference": o.reference, "status": o.status, "amount": o.amount, "method": o.method,
            "plan": {"slug": plan.slug, "name": plan.name},
            "created_at": o.created_at.isoformat() if o.created_at else None}


def activate(db: Session, order: PackOrder, admin_id: int | None = None) -> None:
    """Appele avec la commande verrouillee. Sans effet si elle est deja payee."""
    if order.status == "paid":
        return
    now = datetime.utcnow()
    plan = db.get(Plan, order.plan_id)
    current = active_subscription(db, order.user_id)
    extra = timedelta(0)
    if current and current.plan_id == plan.id and current.expires_at:
        extra = max(current.expires_at.replace(tzinfo=None) - now, timedelta(0))
    db.query(Subscription).filter(Subscription.user_id == order.user_id, Subscription.status == "active") \
        .update({"status": "replaced"})
    db.add(Subscription(user_id=order.user_id, plan_id=plan.id, status="active", started_at=now,
                        expires_at=now + timedelta(days=DAYS) + extra, payment_method=order.method, last_payment_at=now))
    order.status, order.paid_at, order.confirmed_by = "paid", now, admin_id
    db.add(Notification(user_id=order.user_id, type="pack_active", title=f"Pack {plan.name} activé",
                        body="Votre paiement est confirmé.", link="/packs"))


@router.get("")
def overview(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    audience = AUDIENCE.get(user.role)
    plans = db.query(Plan).filter(Plan.status == "active", Plan.audience == audience).order_by(Plan.price).all() if audience else []
    sub = active_subscription(db, user.id)
    pending = (db.query(PackOrder, Plan).join(Plan, Plan.id == PackOrder.plan_id)
               .filter(PackOrder.user_id == user.id, PackOrder.status == "pending", PackOrder.method == "manual")
               .order_by(PackOrder.id.desc()).first())
    return {
        # Un plan sans droits appliques par l'API n'est pas vendable.
        "plans": [{"slug": p.slug, "name": p.name, "price": p.price, "features": p.features or []}
                  for p in plans if p.limits and p.price > 0],
        "active": {"slug": sub.plan.slug, "name": sub.plan.name, "expires_at": sub.expires_at} if sub else None,
        "limits": limits_for(db, user),
        "pending": order_dict(*pending) if pending else None,
        "instructions": settings.PAYMENT_INSTRUCTIONS,
        "card_payment": cmi_ready(),
        "wallet_balance": wallet.available(db, user),
        "days": DAYS,
    }


class OrderBody(BaseModel):
    slug: str = Field(max_length=50)
    method: Literal["manual", "cmi", "wallet"] = "manual"


@router.post("/orders", status_code=201)
def create_order(body: OrderBody, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    hit(f"pack:{user.id}", 10, 3600)
    plan = db.query(Plan).filter(Plan.slug == body.slug, Plan.status == "active").first()
    if not plan or not plan.limits or plan.price <= 0 or plan.audience != AUDIENCE.get(user.role):
        raise HTTPException(404, "Pack introuvable")
    if body.method == "cmi" and not cmi_ready():
        raise HTTPException(503, "Le paiement par carte n'est pas encore disponible.")
    if body.method == "manual" and not settings.PAYMENT_INSTRUCTIONS:
        raise HTTPException(503, "Aucun moyen de paiement n'est encore disponible. Réessayez bientôt.")
    if body.method == "wallet" and not wallet.pay(db, user, plan.price, f"Pack {plan.name}"):
        db.rollback()
        raise HTTPException(409, "Votre crédit ne suffit pas. Rechargez-le d'abord.")
    db.query(PackOrder).filter(PackOrder.user_id == user.id, PackOrder.status == "pending",
                               PackOrder.method == "manual").update({"status": "cancelled"})
    order = PackOrder(reference=f"PK{secrets.token_hex(5).upper()}", user_id=user.id, plan_id=plan.id,
                      amount=plan.price, method=body.method)
    db.add(order)
    if body.method == "wallet":
        db.flush()
        activate(db, order)
    db.commit()
    db.refresh(order)
    out = {"order": order_dict(order, plan), "instructions": settings.PAYMENT_INSTRUCTIONS}
    if body.method == "cmi":
        base = settings.CORS_ORIGINS[0].rstrip("/")
        fields = {
            "clientid": settings.CMI_MERCHANT_ID, "amount": f"{order.amount / 100:.2f}", "currency": "504",
            "oid": order.reference, "okUrl": f"{base}/api/v1/packs/cmi/return", "failUrl": f"{base}/api/v1/packs/cmi/return",
            "shopurl": f"{base}/packs", "callbackUrl": f"{base}/api/v1/packs/cmi/callback",
            "TranType": "PreAuth", "storetype": "3D_PAY_HOSTING", "hashAlgorithm": "ver3", "lang": "fr",
            "rnd": secrets.token_hex(10), "refreshtime": "5", "encoding": "UTF-8", "AutoRedirect": "true",
            "CallbackResponse": "true",
        }
        out["redirect"] = {"url": settings.CMI_GATEWAY_URL, "fields": {**fields, "HASH": cmi_hash(fields)}}
    return out


@router.post("/orders/{order_id}/cancel")
def cancel_order(order_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    order = db.query(PackOrder).filter(PackOrder.id == order_id, PackOrder.user_id == user.id).with_for_update().first()
    if not order:
        raise HTTPException(404, "Commande introuvable")
    if order.status != "pending":
        raise HTTPException(409, "Cette commande n'est plus en attente")
    order.status = "cancelled"
    db.commit()
    return {"ok": True}


# ---- CMI : ces deux adresses sont appelees sans session ----

@router.post("/cmi/callback", response_class=PlainTextResponse)
async def cmi_callback(request: Request, db: Session = Depends(get_db)):
    """Appel de serveur a serveur : seule source de verite d'un paiement par carte."""
    data = {k: v for k, v in (await request.form(max_fields=100)).items() if isinstance(v, str)}
    sent = next((v for k, v in data.items() if k.lower() == "hash"), "")
    if not cmi_ready() or not hmac.compare_digest(sent.encode(), cmi_hash(data).encode()):
        logger.warning("Rappel CMI refuse : signature invalide")
        return "FAILURE"
    order = db.query(PackOrder).filter(PackOrder.reference == data.get("oid", ""), PackOrder.method == "cmi") \
        .with_for_update().first()
    try:
        cents = round(float(data.get("amount", "")) * 100)
    except (ValueError, OverflowError):
        cents = -1
    if not order or cents != order.amount or data.get("clientid") != settings.CMI_MERCHANT_ID \
            or data.get("currency", "504") != "504":
        logger.warning("Rappel CMI refuse : commande ou montant different")
        return "FAILURE"
    if data.get("ProcReturnCode") != "00":
        return "APPROVED"  # refus de la banque bien recu ; la commande reste en attente
    activate(db, order)
    db.commit()
    return "ACTION=POSTAUTH"


@router.post("/cmi/return")
def cmi_return():
    """Retour du navigateur : n'active rien, l'ecran relit l'etat reel."""
    return RedirectResponse("/packs", status_code=303)
