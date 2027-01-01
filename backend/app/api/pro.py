"""Profil des vendeurs et des préparateurs. Un nouveau profil attend la validation de l'admin."""
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api import workspace
from app.core.platform import module_on
from app.core.rate_limit import hit
from app.core.rbac import get_current_user, require_role
from app.core.session import clear_session
from app.core.uploads import delete_private_image, save_images
from app.database import get_db
from app.models import (
    ExpertThread, Job, JobStatus, Notification, Order, Product, ProviderProfile, ProviderType, ServiceRequest, TuningRequest,
    TuningService, User,
)
from app.models.seller import OrderStatus, ProductStatus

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
def upload(files: list[UploadFile] = File(...), user: User = Depends(require_role("mechanic", "seller", "tuner"))):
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


@router.post("/users/me/delete")
def delete_me(response: Response, db: Session = Depends(get_db), user: User = Depends(require_role("customer", "mechanic", "seller", "tuner"))):
    """Suppression demandee par la personne (exigee par les stores et la loi 09-08).

    Les interventions et commandes passees restent, rattachees a un compte anonyme.
    """
    pp = db.query(ProviderProfile).filter(ProviderProfile.user_id == user.id).first()
    pid = pp.id if pp else -1
    busy = (db.query(Job).filter(or_(Job.customer_id == user.id, Job.provider_id == pid),
                                 Job.status.notin_((JobStatus.COMPLETED, JobStatus.AUTO_CLOSED, JobStatus.CANCELLED))).first()
            or db.query(Order).filter(or_(Order.customer_id == user.id, Order.seller_id == pid),
                                      Order.status.notin_((OrderStatus.DELIVERED, OrderStatus.CANCELLED))).first()
            or db.query(TuningRequest).filter(or_(TuningRequest.customer_id == user.id, TuningRequest.tuner_id == pid),
                                              TuningRequest.status == "in_progress").first()
            or db.query(ExpertThread).filter(or_(ExpertThread.customer_id == user.id, ExpertThread.provider_id == pid),
                                             ExpertThread.status == "active").first())
    if busy:
        raise HTTPException(409, "Terminez d'abord vos interventions, commandes et conversations en cours.")
    db.query(ServiceRequest).filter(ServiceRequest.customer_id == user.id, ServiceRequest.status == "open").update({"status": "cancelled"})
    db.query(TuningRequest).filter(TuningRequest.customer_id == user.id, TuningRequest.status.in_(("available", "quoted"))) \
        .update({"status": "cancelled"})
    db.query(ExpertThread).filter(ExpertThread.customer_id == user.id, ExpertThread.status == "open").update({"status": "cancelled"})
    db.query(Notification).filter(Notification.user_id == user.id).delete()
    if pp:
        db.query(Product).filter(Product.seller_id == pp.id).update({"status": ProductStatus.ARCHIVED})
        db.query(TuningService).filter(TuningService.tuner_id == pp.id).update({"is_available": False})
        pp.name, pp.bio, pp.address, pp.verification_status, pp.is_online = "Compte supprimé", None, None, "deleted", False
        pp.verified = False
    gone = workspace.erase(db, user.id)
    account = db.get(User, user.id)
    account.phone, account.full_name, account.email = f"supprime-{user.id}", "Compte supprimé", None
    account.password_hash, account.status = "!", "deleted"
    account.session_version = (account.session_version or 0) + 1
    db.commit()
    for name in gone:
        delete_private_image(name)
    clear_session(response)
    return {"ok": True}
