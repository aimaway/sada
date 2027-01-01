"""Ecrans de l'espace client, mecanicien, vendeur et preparateur."""
import secrets
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Annotated, Any, Literal, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field, TypeAdapter, ValidationError
from sqlalchemy.orm import Session

from app.config import settings
from app.core.platform import commission_percent
from app.core.rate_limit import hit
from app.core.rbac import get_current_user, require_role
from app.core.uploads import delete_private_image, load_private_image, save_private_image
from app.database import get_db
from app.models import (
    AuditLog, ExpertThread, Job, JobStatus, Notification, Offer, Order, PackOrder, Plan, ProviderProfile, Review,
    ServiceRequest, TuningProject, TuningRequest, User, UserFile, UserSection, WalletEntry,
)
from app.models.seller import OrderStatus
from app.services import sections, wallet

router = APIRouter(prefix="/api/v1/me", tags=["Mon espace"])
admin = APIRouter(prefix="/api/v1/admin/workspace", tags=["Admin : portefeuilles et pièces"])
Anyone = Depends(require_role("customer", "mechanic", "seller", "tuner"))
Pro = Depends(require_role("mechanic", "seller", "tuner"))
Admin = Depends(require_role("admin"))
DONE = (JobStatus.COMPLETED, JobStatus.AUTO_CLOSED)


def _pp(db: Session, user: User, lock: bool = False) -> ProviderProfile:
    q = db.query(ProviderProfile).filter(ProviderProfile.user_id == user.id)
    pp = (q.with_for_update() if lock else q).first()
    if not pp:
        raise HTTPException(404, "Profil professionnel à compléter")
    return pp


# ============ Reglages ============

def _section(key: str, user: User):
    spec = sections.SECTIONS.get(key)
    if not spec or user.role not in spec[2]:
        raise HTTPException(404, "Écran inconnu")
    return spec


@router.get("/sections/{key}")
def get_section(key: str, db: Session = Depends(get_db), user: User = Anyone):
    _section(key, user)
    data = sections.read(db, user.id, key)
    if data is None and user.role in ("mechanic", "tuner") and key in ("pro_profile", "skills"):
        pp = _pp(db, user)  # premiere ouverture : ce qui a ete saisi a l'inscription
        if key == "skills":
            data = {"categories": [c for c in pp.specialties or [] if c in ("1", "2", "3", "4", "9")], "skills": [], "brands": []}
        else:
            data = {"name": pp.name, "bio": pp.bio or "", "address": pp.address or "", "city": pp.city}
    return {"data": data}


class SectionBody(BaseModel):
    data: Any


@router.put("/sections/{key}")
def put_section(key: str, body: SectionBody, db: Session = Depends(get_db), user: User = Anyone):
    model, many, _ = _section(key, user)
    try:
        kind = Annotated[list[model], Field(max_length=50)] if many else model
        value = TypeAdapter(kind).validate_python(body.data)
    except ValidationError as e:
        champ = ".".join(str(x) for x in e.errors()[0]["loc"] if not isinstance(x, int))
        raise HTTPException(422, f"Information invalide{f' : {champ}' if champ else ''}.")
    data = TypeAdapter(kind).dump_python(value, mode="json")
    if many and len({x["id"] for x in data}) != len(data):
        raise HTTPException(422, "Deux éléments ont le même identifiant.")
    if key in ("documents", "vehicles"):
        field = "file_id" if key == "documents" else "photo_id"
        ids = {x[field] for x in data if x[field]}
        if ids and db.query(UserFile).filter(UserFile.id.in_(ids), UserFile.user_id == user.id).count() != len(ids):
            raise HTTPException(422, "Photo introuvable.")
    _sync_profile(db, user, key, data)
    row = db.query(UserSection).filter(UserSection.user_id == user.id, UserSection.key == key).with_for_update().first()
    if row:
        row.data = data
    else:
        db.add(UserSection(user_id=user.id, key=key, data=data))
    db.commit()
    return {"data": data}


def _sync_profile(db: Session, user: User, key: str, data: Any) -> None:
    """Reporte sur la fiche publique ce que le reste de l'application utilise."""
    if key == "skills":
        pp = _pp(db, user)
        pp.specialties, pp.brands = data["categories"], data["brands"]
    elif key == "area":
        pp = _pp(db, user)
        pp.is_online, pp.service_zone = data["isAvailableNow"], f"{pp.city} ({data['radius']} km)"
    elif key == "pro_profile":
        pp = _pp(db, user)
        pp.name, pp.bio, pp.address, pp.city = data["name"], data["bio"], data["address"] or None, data["city"]
        pp.avatar, pp.languages, pp.equipment = data["avatar"], data["languages"], data["equipment"]
        pp.certificates = [{"name": c["name"], "issuer": c["issuer"]} for c in data["certificates"]]
        if user.role == "tuner":
            pp.specialties = data["specialties"]


# ============ Fichiers prives ============

KINDS = Literal["document", "id_card", "workshop", "certificate", "insurance", "reference"]


@router.get("/files")
def files(db: Session = Depends(get_db), user: User = Anyone):
    rows = db.query(UserFile).filter(UserFile.user_id == user.id).order_by(UserFile.id.desc()).limit(100)
    return {"items": [{"id": f.id, "kind": f.kind, "status": f.status, "note": f.note, "created_at": f.created_at} for f in rows]}


@router.post("/files", status_code=201)
def add_file(kind: KINDS = Form(...), file: UploadFile = File(...), db: Session = Depends(get_db), user: User = Anyone):
    hit(f"private-file:{user.id}", 30, 3600)
    if kind != "document" and user.role == "customer":
        raise HTTPException(403, "Réservé aux professionnels")
    if db.query(UserFile).filter(UserFile.user_id == user.id).count() >= 60:
        raise HTTPException(409, "60 fichiers au maximum. Supprimez-en d'abord.")
    f = UserFile(user_id=user.id, kind=kind, name=save_private_image(file), status="private" if kind == "document" else "pending")
    db.add(f)
    db.commit()
    db.refresh(f)
    return {"id": f.id, "status": f.status}


@router.get("/files/{file_id}/content")
def file_content(file_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    f = db.get(UserFile, file_id)
    # L'admin lit les pieces a verifier, jamais les documents personnels des clients.
    if not f or (f.user_id != user.id and not (user.role == "admin" and f.kind != "document")):
        raise HTTPException(404, "Fichier introuvable")
    if f.user_id != user.id:
        db.add(AuditLog(user_id=user.id, action="file.view", resource_type="user_file", resource_id=f.id, details={"kind": f.kind}))
        db.commit()
    return Response(load_private_image(f.name), media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})


@router.delete("/files/{file_id}")
def remove_file(file_id: int, db: Session = Depends(get_db), user: User = Anyone):
    f = db.query(UserFile).filter(UserFile.id == file_id, UserFile.user_id == user.id).first()
    if not f:
        raise HTTPException(404, "Fichier introuvable")
    name = f.name
    db.delete(f)
    db.commit()
    delete_private_image(name)
    return {"ok": True}


# ============ Portefeuille professionnel ============

def _entry(e: WalletEntry) -> dict:
    return {"id": e.id, "amount": e.amount, "kind": e.kind, "label": e.label, "status": e.status, "method": e.method,
            "reference": e.reference, "created_at": e.created_at}


DEFAULT_RATE = {"mechanic": "JOB_COMMISSION_PERCENT", "seller": "COMMISSION_RATE_PERCENT", "tuner": "TUNING_COMMISSION_PERCENT"}


@router.get("/wallet")
def my_wallet(db: Session = Depends(get_db), user: User = Anyone):
    client = user.role == "customer"
    balance = wallet.credit(db, user.id) if client else _pp(db, user).wallet_balance or 0
    rows = db.query(WalletEntry).filter(WalletEntry.user_id == user.id).order_by(WalletEntry.id.desc()).limit(200).all()
    return {"balance": balance, "rate": None if client else commission_percent(db, user.id, getattr(settings, DEFAULT_RATE[user.role])),
            "instructions": settings.PAYMENT_INSTRUCTIONS, "entries": [_entry(e) for e in rows]}


class WalletBody(BaseModel):
    kind: Literal["top_up", "payout"]
    amount: int = Field(ge=1000, le=5_000_000)
    method: str = Field(min_length=2, max_length=40, pattern=r"^[\w .'-]+$")


@router.post("/wallet/requests", status_code=201)
def wallet_request(body: WalletBody, db: Session = Depends(get_db), user: User = Anyone):
    """Demande de rechargement ou de retrait. Le solde ne bouge que lorsque l'admin confirme.

    Le client recharge un credit reserve aux packs : il ne se retire pas et ne paie aucun professionnel.
    """
    hit(f"wallet:{user.id}", 10, 3600)
    if user.role == "customer":
        if body.kind == "payout":
            raise HTTPException(403, "Réservé aux professionnels")
        db.query(User).filter(User.id == user.id).with_for_update().first()
        pp = None
    else:
        pp = _pp(db, user, lock=True)
    waiting = db.query(WalletEntry).filter(WalletEntry.user_id == user.id, WalletEntry.status == "pending", WalletEntry.kind == body.kind)
    if waiting.first():
        raise HTTPException(409, "Une demande est déjà en attente.")
    if body.kind == "top_up" and not settings.PAYMENT_INSTRUCTIONS:
        raise HTTPException(503, "Le rechargement n'est pas encore ouvert.")
    if body.kind == "payout":
        if body.amount > (pp.wallet_balance or 0):
            raise HTTPException(409, "Solde insuffisant.")
        if not sections.read(db, user.id, "payout_methods"):
            raise HTTPException(409, "Ajoutez d'abord une méthode de retrait.")
    e = WalletEntry(user_id=user.id, amount=body.amount if body.kind == "top_up" else -body.amount, kind=body.kind, status="pending",
                    label="Rechargement" if body.kind == "top_up" else "Retrait", method=body.method,
                    reference=f"{'RC' if body.kind == 'top_up' else 'RT'}{secrets.token_hex(5).upper()}")
    db.add(e)
    db.commit()
    db.refresh(e)
    return {"entry": _entry(e), "instructions": settings.PAYMENT_INSTRUCTIONS if body.kind == "top_up" else None}


@admin.get("/wallet-requests")
def wallet_requests(db: Session = Depends(get_db), user: User = Admin):
    rows = (db.query(WalletEntry, User).join(User, User.id == WalletEntry.user_id)
            .filter(WalletEntry.status == "pending").order_by(WalletEntry.id).limit(200).all())
    accounts = sections.read_many(db, [u.id for _, u in rows], "payout_methods")
    return {"items": [{**_entry(e), "user": {"id": u.id, "name": u.full_name, "phone": u.phone, "role": u.role},
                       "pay_to": next((m for m in accounts.get(u.id, []) if m["isDefault"]), (accounts.get(u.id) or [None])[0])
                       if e.kind == "payout" else None} for e, u in rows]}


@admin.post("/wallet-requests/{entry_id}/{decision}")
def decide_wallet(entry_id: int, decision: Literal["confirm", "refuse"], db: Session = Depends(get_db), user: User = Admin):
    e = db.query(WalletEntry).filter(WalletEntry.id == entry_id).with_for_update().first()
    if not e or e.status != "pending":
        raise HTTPException(409, "Cette demande n'est plus en attente")
    pp = db.query(ProviderProfile).filter(ProviderProfile.user_id == e.user_id).with_for_update().first()
    if decision == "confirm" and pp:  # le credit d'un client est la somme de ses lignes confirmees
        if e.amount < 0 and -e.amount > (pp.wallet_balance or 0):
            raise HTTPException(409, "Le solde ne couvre plus ce retrait.")
        pp.wallet_balance = (pp.wallet_balance or 0) + e.amount
    e.status, e.decided_by = "done" if decision == "confirm" else "refused", user.id
    db.add(AuditLog(user_id=user.id, action=f"wallet.{decision}", resource_type="wallet_entry", resource_id=e.id, details={"amount": e.amount}))
    db.add(Notification(user_id=e.user_id, type="wallet", title=f"{e.label} {'confirmé' if decision == 'confirm' else 'refusé'}",
                        body=f"{abs(e.amount) / 100:.2f} MAD, référence {e.reference}."))
    db.commit()
    return {"ok": True, "status": e.status}


# ============ Pieces a verifier ============

@admin.get("/files")
def files_to_check(db: Session = Depends(get_db), user: User = Admin):
    rows = (db.query(UserFile, User).join(User, User.id == UserFile.user_id)
            .filter(UserFile.status == "pending").order_by(UserFile.id).limit(200).all())
    return {"items": [{"id": f.id, "kind": f.kind, "created_at": f.created_at, "user": {"id": u.id, "name": u.full_name, "phone": u.phone}}
                      for f, u in rows]}


class FileDecision(BaseModel):
    status: Literal["verified", "rejected"]
    note: Optional[str] = Field(default=None, max_length=300)


@admin.put("/files/{file_id}")
def decide_file(file_id: int, body: FileDecision, db: Session = Depends(get_db), user: User = Admin):
    f = db.get(UserFile, file_id)
    if not f or f.kind == "document":
        raise HTTPException(404, "Fichier introuvable")
    f.status, f.note = body.status, body.note
    db.add(AuditLog(user_id=user.id, action=f"file.{body.status}", resource_type="user_file", resource_id=f.id, details={}))
    db.add(Notification(user_id=f.user_id, type="file", title="Document vérifié" if body.status == "verified" else "Document refusé",
                        body=body.note))
    db.commit()
    return {"ok": True}


# ============ Statistiques et avis du mecanicien ============

@router.get("/activity")
def activity(db: Session = Depends(get_db), user: User = Depends(require_role("mechanic"))):
    pp = _pp(db, user)
    offers = db.query(Offer.status).filter(Offer.provider_id == pp.id).all()
    jobs = db.query(Job).filter(Job.provider_id == pp.id).all()
    done = [j for j in jobs if j.status in DONE]
    gain = lambda j: j.final_amount or j.agreed_price or 0
    paid = -sum(a for (a,) in db.query(WalletEntry.amount).filter(WalletEntry.user_id == user.id, WalletEntry.kind == "commission"))
    by_day: dict = defaultdict(lambda: [0, 0])
    for j in done:
        if j.completed_at:
            d = by_day[j.completed_at.date().isoformat()]
            d[0], d[1] = d[0] + 1, d[1] + gain(j)
    closed = [j for j in jobs if j.status in DONE or j.status == JobStatus.CANCELLED]
    return {"offers_sent": len(offers), "offers_accepted": sum(s == "accepted" for (s,) in offers), "jobs_completed": len(done),
            "jobs_active": len(jobs) - len(closed), "earned": sum(map(gain, done)), "commission": paid,
            "completion_rate": round(len(done) * 100 / len(closed)) if closed else None,
            "rating": pp.rating or 0, "review_count": pp.review_count or 0,
            "days": [{"date": d, "jobs": n, "earned": e} for d, (n, e) in sorted(by_day.items())][-400:]}


@router.get("/reviews")
def reviews(db: Session = Depends(get_db), user: User = Depends(require_role("mechanic"))):
    pp = _pp(db, user)
    rows = (db.query(Review, User, ServiceRequest).join(User, User.id == Review.customer_id).join(Job, Job.id == Review.job_id)
            .join(ServiceRequest, ServiceRequest.id == Job.request_id)
            .filter(Review.provider_id == pp.id).order_by(Review.id.desc()).limit(200).all())
    return {"items": [{"id": r.id, "customer": (u.full_name or "Client").split(" ")[0], "rating": r.rating, "comment": r.comment or "",
                       "category_id": q.category_id, "reply": r.provider_reply, "created_at": r.created_at} for r, u, q in rows]}


@router.get("/given-reviews")
def given_reviews(db: Session = Depends(get_db), user: User = Depends(require_role("customer"))):
    rows = (db.query(Review, ProviderProfile).join(ProviderProfile, ProviderProfile.id == Review.provider_id)
            .filter(Review.customer_id == user.id).order_by(Review.id.desc()).limit(200).all())
    return {"items": [{"id": r.id, "provider": p.name, "rating": r.rating, "comment": r.comment or "", "reply": r.provider_reply,
                       "created_at": r.created_at} for r, p in rows]}


class ReplyBody(BaseModel):
    reply: str = Field(min_length=2, max_length=1000)


@router.post("/reviews/{review_id}/reply")
def reply(review_id: int, body: ReplyBody, db: Session = Depends(get_db), user: User = Depends(require_role("mechanic"))):
    r = db.query(Review).filter(Review.id == review_id, Review.provider_id == _pp(db, user).id).first()
    if not r:
        raise HTTPException(404, "Avis introuvable")
    r.provider_reply, r.replied_at = body.reply.strip(), datetime.utcnow()
    db.commit()
    return {"ok": True}


# ============ Depenses du client ============

@router.get("/transactions")
def transactions(db: Session = Depends(get_db), user: User = Depends(require_role("customer"))):
    """Ce que le client a regle : directement aux professionnels, ou a TomoBily pour un pack."""
    out = []
    for j, pp in (db.query(Job, ProviderProfile).join(ProviderProfile, ProviderProfile.id == Job.provider_id)
                  .filter(Job.customer_id == user.id, Job.status.in_(DONE))):
        out.append((j.completed_at or j.created_at, f"job-{j.id}", j.final_amount or j.agreed_price, f"Réparation, {pp.name}"))
    for o in db.query(Order).filter(Order.customer_id == user.id, Order.status == OrderStatus.DELIVERED):
        out.append((o.delivered_at or o.created_at, f"order-{o.id}", o.total, f"Commande {o.order_number}"))
    for p, pp in (db.query(TuningProject, ProviderProfile).join(TuningRequest, TuningRequest.id == TuningProject.request_id)
                  .join(ProviderProfile, ProviderProfile.id == TuningRequest.tuner_id)
                  .filter(TuningRequest.customer_id == user.id, TuningProject.final_budget.isnot(None))):
        out.append((p.actual_completion or p.created_at, f"tuning-{p.id}", p.final_budget, f"Préparation, {pp.name}"))
    for o, plan in (db.query(PackOrder, Plan).join(Plan, Plan.id == PackOrder.plan_id)
                    .filter(PackOrder.user_id == user.id, PackOrder.status == "paid")):
        out.append((o.paid_at or o.created_at, f"pack-{o.id}", o.amount, f"Pack {plan.name}"))
    out.sort(key=lambda x: x[0].replace(tzinfo=None), reverse=True)
    return {"items": [{"id": i, "date": d, "amount": a, "description": t} for d, i, a, t in out[:300]]}


def erase(db: Session, user_id: int) -> list[str]:
    """Suppression du compte : reglages et fichiers. Renvoie les fichiers a effacer du disque."""
    names = [n for (n,) in db.query(UserFile.name).filter(UserFile.user_id == user_id)]
    db.query(UserFile).filter(UserFile.user_id == user_id).delete()
    db.query(UserSection).filter(UserSection.user_id == user_id).delete()
    return names
