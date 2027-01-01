"""Conversation entre un client et un mecanicien expert, par texte et notes vocales.

Incluse dans un pack. Le mecanicien ne voit ni le nom ni le numero du client.
"""
from datetime import datetime, timedelta
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import settings
from app.core.platform import active_subscription, limits_for, require_module
from app.core.rate_limit import hit
from app.core.rbac import get_current_user, require_role
from app.core.uploads import load_audio, save_audio
from app.database import get_db
from app.models import ExpertMessage, ExpertThread, Notification, ProviderProfile, User
from app.services import wallet
from app.services.alerts import alert

router = APIRouter(prefix="/api/v1/experts", tags=["Experts"], dependencies=[Depends(require_module("ifix"))])
VERIFIED = ("approved", "verified")
ALERTED = 3  # mecaniciens prevenus par SMS, pour borner le cout


def quota(db: Session, user: User) -> dict:
    total = limits_for(db, user).get("expert_chats", 0)
    sub = active_subscription(db, user.id)
    used = 0
    if sub and sub.started_at:
        used = db.query(ExpertThread).filter(ExpertThread.customer_id == user.id, ExpertThread.status != "cancelled",
                                             ExpertThread.created_at >= sub.started_at).count()
    return {"total": total, "used": used, "remaining": max(total - used, 0)}


def _expert(db: Session, user: User, approved: bool = True) -> ProviderProfile:
    pp = db.query(ProviderProfile).filter(ProviderProfile.user_id == user.id).first()
    if not pp or (approved and pp.verification_status not in VERIFIED):
        raise HTTPException(403, "Votre profil doit d'abord être validé.")
    return pp


def _dict(t: ExpertThread, pp: Optional[ProviderProfile]) -> dict:
    return {"id": t.id, "status": t.status, "subject": t.subject, "vehicle_summary": t.vehicle_summary,
            "ai_summary": t.ai_summary, "rating": t.rating, "created_at": t.created_at,
            "expert": {"name": pp.name, "city": pp.city, "rating": pp.rating or 0} if pp else None}


def _mine(db: Session, thread_id: int, user: User, lock: bool = False) -> tuple[ExpertThread, Optional[ProviderProfile]]:
    q = db.query(ExpertThread).filter(ExpertThread.id == thread_id)
    t = (q.with_for_update() if lock else q).first()
    pp = db.get(ProviderProfile, t.provider_id) if t and t.provider_id else None
    if not t or (t.customer_id != user.id and not (pp and pp.user_id == user.id)):
        raise HTTPException(404, "Conversation introuvable")
    return t, pp


def close_thread(db: Session, t: ExpertThread) -> None:
    """Cloture et credite l'expert une seule fois, s'il a repondu. Le fil doit etre verrouille."""
    if t.status != "active":
        return
    now = datetime.utcnow()
    t.status, t.closed_at = "closed", now
    pp = db.query(ProviderProfile).filter(ProviderProfile.id == t.provider_id).with_for_update().first()
    answered = db.query(ExpertMessage).filter(ExpertMessage.thread_id == t.id, ExpertMessage.sender_id == pp.user_id).first()
    if answered and not t.expert_paid and settings.EXPERT_FEE_CENTIMES:
        t.expert_paid = settings.EXPERT_FEE_CENTIMES
        wallet.move(db, pp, t.expert_paid, "credit", f"Conversation experte {t.id}")
        db.add(Notification(user_id=pp.user_id, type="expert_paid", title="Conversation terminée",
                            body=f"{t.expert_paid / 100:.2f} MAD ajoutés à votre solde.", link="/experts"))


class ThreadBody(BaseModel):
    subject: str = Field(min_length=10, max_length=2000)
    vehicle_summary: str = Field(min_length=2, max_length=200)
    category_id: Optional[str] = Field(default=None, max_length=50)
    ai_session_id: Optional[int] = None  # present seulement si le client accepte de partager son diagnostic


@router.post("/threads", status_code=201)
def open_thread(body: ThreadBody, tasks: BackgroundTasks, db: Session = Depends(get_db),
                user: User = Depends(require_role("customer"))):
    hit(f"expert-open:{user.id}", 10, 3600)
    db.query(User).filter(User.id == user.id).with_for_update().first()  # deux demandes simultanees : une a la fois
    if quota(db, user)["remaining"] <= 0:
        raise HTTPException(402, "Votre pack ne comprend plus de conversation avec un expert.")
    summary = None
    if body.ai_session_id:
        from app.api.ifix_ai import summary_for
        summary = summary_for(db, body.ai_session_id, user.id)
    t = ExpertThread(customer_id=user.id, subject=body.subject.strip(), vehicle_summary=body.vehicle_summary.strip(),
                     category_id=body.category_id, ai_summary=summary, created_at=datetime.utcnow(), last_activity_at=datetime.utcnow())
    db.add(t)
    db.flush()
    pros = (db.query(ProviderProfile, User).join(User, User.id == ProviderProfile.user_id)
            .filter(ProviderProfile.type == "mechanic", ProviderProfile.verification_status.in_(VERIFIED),
                    User.status == "active").order_by(ProviderProfile.rating.desc()).limit(200).all())
    fit = [p for p in pros if not body.category_id or body.category_id in (p[0].specialties or [])] or pros
    for _, account in fit[:ALERTED]:
        alert(db, tasks, account, "expert_new", "Un client attend un expert",
              "Ouvrez TomoBily pour répondre.", "/experts")
    db.commit()
    db.refresh(t)
    return {"thread": _dict(t, None)}


@router.get("/threads")
def list_threads(db: Session = Depends(get_db), user: User = Depends(require_role("customer", "mechanic"))):
    q = db.query(ExpertThread).order_by(ExpertThread.id.desc())
    if user.role == "customer":
        rows = q.filter(ExpertThread.customer_id == user.id).limit(50).all()
        waiting = []
    else:
        pp = _expert(db, user, approved=False)
        rows = q.filter(ExpertThread.provider_id == pp.id).limit(50).all()
        waiting = q.filter(ExpertThread.status == "open").limit(50).all() if pp.verification_status in VERIFIED else []
    pros = {p.id: p for p in db.query(ProviderProfile).filter(
        ProviderProfile.id.in_([t.provider_id for t in rows if t.provider_id]))}
    return {"threads": [_dict(t, pros.get(t.provider_id)) for t in rows],
            # Avant la prise en charge : sujet et vehicule, sans le diagnostic partage.
            "waiting": [{**_dict(t, None), "ai_summary": None} for t in waiting],
            "quota": quota(db, user) if user.role == "customer" else None,
            "fee": settings.EXPERT_FEE_CENTIMES if user.role == "mechanic" else None}


@router.post("/threads/{thread_id}/take")
def take(thread_id: int, tasks: BackgroundTasks, db: Session = Depends(get_db),
         user: User = Depends(require_role("mechanic"))):
    pp = _expert(db, user)
    if db.query(ExpertThread).filter(ExpertThread.provider_id == pp.id, ExpertThread.status == "active").count() >= 5:
        raise HTTPException(409, "Terminez d'abord vos conversations en cours (5 au maximum).")
    taken = db.query(ExpertThread).filter(ExpertThread.id == thread_id, ExpertThread.status == "open") \
        .update({"provider_id": pp.id, "status": "active", "last_activity_at": datetime.utcnow()})
    if not taken:
        db.rollback()
        raise HTTPException(409, "Un autre expert a déjà pris cette demande.")
    t = db.get(ExpertThread, thread_id)
    alert(db, tasks, db.get(User, t.customer_id), "expert_taken", "Un expert vous répond", f"{pp.name} a pris votre question.", "/experts")
    db.commit()
    return {"ok": True}


@router.get("/threads/{thread_id}")
def read_thread(thread_id: int, after: int = 0, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    t, pp = _mine(db, thread_id, user)
    rows = db.query(ExpertMessage).filter(ExpertMessage.thread_id == t.id, ExpertMessage.id > after) \
        .order_by(ExpertMessage.id).limit(300).all()
    return {"thread": _dict(t, pp), "messages": [
        {"id": m.id, "mine": m.sender_id == user.id, "content": m.content, "has_audio": bool(m.audio_name),
         "created_at": m.created_at} for m in rows]}


def _post(db: Session, thread_id: int, user: User, content: Optional[str], audio: Optional[UploadFile]) -> dict:
    hit(f"expert-msg:{user.id}", 60, 600)
    t, pp = _mine(db, thread_id, user, lock=True)
    if t.status != "active" and not (t.status == "open" and t.customer_id == user.id):
        raise HTTPException(409, "Cette conversation est terminée.")
    m = ExpertMessage(thread_id=t.id, sender_id=user.id, content=content, audio_name=save_audio(audio) if audio else None)
    t.last_activity_at = datetime.utcnow()
    db.add(m)
    other = t.customer_id if pp and pp.user_id == user.id else (pp.user_id if pp else None)
    if other:
        db.add(Notification(user_id=other, type="expert_message", title="Nouveau message",
                            body="Note vocale" if audio else "Ouvrez la conversation pour le lire.", link="/experts"))
    db.commit()
    return {"id": m.id}


class TextBody(BaseModel):
    content: str = Field(min_length=1, max_length=2000)


@router.post("/threads/{thread_id}/messages", status_code=201)
def send_text(thread_id: int, body: TextBody, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return _post(db, thread_id, user, body.content.strip() or "…", None)


@router.post("/threads/{thread_id}/voice", status_code=201)
def send_voice(thread_id: int, file: UploadFile = File(...), db: Session = Depends(get_db),
               user: User = Depends(get_current_user)):
    return _post(db, thread_id, user, None, file)


@router.get("/messages/{message_id}/audio")
def audio(message_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    m = db.get(ExpertMessage, message_id)
    if not m or not m.audio_name:
        raise HTTPException(404, "Note vocale introuvable")
    _mine(db, m.thread_id, user)
    data, kind = load_audio(m.audio_name)
    return Response(data, media_type=kind, headers={"Cache-Control": "private, no-store"})


class CloseBody(BaseModel):
    rating: Optional[int] = Field(default=None, ge=1, le=5)


@router.post("/threads/{thread_id}/close")
def close(thread_id: int, body: CloseBody, db: Session = Depends(get_db), user: User = Depends(require_role("customer"))):
    """Seul le client cloture ; sans reponse de sa part, le worker le fait apres 72 h."""
    t, _ = _mine(db, thread_id, user, lock=True)
    if t.status == "open":  # personne n'a repondu : la conversation est rendue au client
        t.status, t.closed_at = "cancelled", datetime.utcnow()
    elif t.status == "active":
        t.rating = body.rating
        close_thread(db, t)
    else:
        raise HTTPException(409, "Cette conversation est déjà terminée.")
    db.commit()
    return {"ok": True, "status": t.status}


def sweep(db: Session) -> None:
    """Worker : cloture apres 72 h sans message, annule apres 48 h sans expert."""
    now = datetime.utcnow()
    for t in db.query(ExpertThread).filter(ExpertThread.status == "active",
                                           ExpertThread.last_activity_at < now - timedelta(hours=72)).with_for_update():
        close_thread(db, t)
    for t in db.query(ExpertThread).filter(ExpertThread.status == "open",
                                           ExpertThread.created_at < now - timedelta(hours=48)).with_for_update():
        t.status, t.closed_at = "cancelled", now
        db.add(Notification(user_id=t.customer_id, type="expert_cancelled", title="Aucun expert disponible",
                            body="Votre conversation n'a pas été décomptée de votre pack.", link="/experts"))
    db.commit()
