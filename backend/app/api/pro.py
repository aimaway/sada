"""Profil des vendeurs et des préparateurs. Un nouveau profil attend la validation de l'admin."""
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.core.platform import module_on
from app.core.rate_limit import hit
from app.core.rbac import get_current_user, require_role
from app.core.uploads import save_images
from app.database import get_db
from app.models import Notification, ProviderProfile, ProviderType, User

router = APIRouter(prefix="/api/v1", tags=["Profil professionnel"])
VERIFIED = ("approved", "verified")
Pro = Depends(require_role("seller", "tuner"))


class ProBody(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=120)
    city: str = Field(min_length=2, max_length=100)
    address: str = Field(min_length=3, max_length=300)
    bio: Optional[str] = Field(default=None, max_length=1000)


def get_pro(db: Session, user: User, approved: bool = False) -> ProviderProfile:
    pp = db.query(ProviderProfile).filter(ProviderProfile.user_id == user.id).first()
    if not pp:
        raise HTTPException(404, "Profil professionnel à compléter")
    if approved and pp.verification_status not in VERIFIED:
        raise HTTPException(403, "Votre profil doit d'abord être validé.")
    return pp


def _dict(pp: ProviderProfile) -> dict:
    return {"id": pp.id, "name": pp.name, "city": pp.city, "address": pp.address, "bio": pp.bio,
            "verification_status": pp.verification_status, "approved": pp.verification_status in VERIFIED,
            "rating": pp.rating or 0, "review_count": pp.review_count or 0, "wallet_balance": pp.wallet_balance or 0}


@router.get("/pro/me")
def read_me(db: Session = Depends(get_db), user: User = Pro):
    return _dict(get_pro(db, user))


@router.put("/pro/me")
def save_me(body: ProBody, db: Session = Depends(get_db), user: User = Pro):
    if not module_on("store" if user.role == "seller" else "tuning"):
        raise HTTPException(404, "Ce service n'est pas ouvert.")
    pp = db.query(ProviderProfile).filter(ProviderProfile.user_id == user.id).first()
    if not pp:
        pp = ProviderProfile(user_id=user.id, type=ProviderType(user.role), slug=f"pro-{user.id}",
                             verification_status="pending", verified=False)
        db.add(pp)
    pp.name, pp.city, pp.address, pp.bio = body.name, body.city, body.address, body.bio
    account = db.get(User, user.id)
    if not account.full_name:
        account.full_name = body.name
    db.commit()
    db.refresh(pp)
    return _dict(pp)


@router.post("/pro/images", status_code=201)
def upload(files: list[UploadFile] = File(...), user: User = Pro):
    hit(f"pro-img:{user.id}", 30, 3600)
    return {"images": [f"/api/v1/images/{n}" for n in save_images(files)]}


@router.get("/notifications")
def notifications(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.query(Notification).filter(Notification.user_id == user.id, Notification.type != "sms_simulated") \
        .order_by(Notification.id.desc()).limit(30).all()
    return {"items": [{"id": n.id, "title": n.title, "body": n.body, "link": n.link, "read": bool(n.read),
                       "created_at": n.created_at} for n in rows]}


@router.post("/notifications/read")
def mark_read(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    db.query(Notification).filter(Notification.user_id == user.id, Notification.read.isnot(True)) \
        .update({"read": True})
    db.commit()
    return {"ok": True}
