"""Espace préparateur : prestations, demandes, devis, projets, rendez-vous et réalisations."""
import secrets
from datetime import datetime, timedelta
from typing import Annotated, Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api.pro import get_pro
from app.config import settings
from app.core.platform import commission_percent
from app.core.rbac import require_role
from app.database import get_db
from app.models import Appointment, PortfolioEntry, ProviderProfile, TuningProject, TuningRequest, TuningService, User
from app.models.tuner import AppointmentStatus, ProjectStatus, TuningCategory
from app.services import wallet
from app.services.alerts import alert

router = APIRouter(tags=["Espace préparateur"])
Tuner = Depends(require_role("tuner"))
IMAGE = r"^/api/v1/images/[0-9a-f]{32}\.jpg$"
# Etape suivante possible, une fois le devis accepte par le client.
STEPS = ["parts_ordered", "work_in_progress", "quality_checks", "customer_handover", "completed"]


def service_dict(s: TuningService, pp: Optional[ProviderProfile] = None) -> dict:
    out = {"id": s.id, "name": s.name, "description": s.description, "category": s.category,
           "price_from": s.indicative_price, "hours": round((s.estimated_duration or 0) / 60, 1) or None,
           "available": bool(s.is_available), "stage": s.stage}
    if pp:
        out["tuner"] = {"id": pp.id, "name": pp.name, "city": pp.city, "rating": pp.rating or 0, "review_count": pp.review_count or 0}
    return out


def project_dict(p: Optional[TuningProject]) -> Optional[dict]:
    if not p:
        return None
    return {"id": p.id, "number": p.project_number, "title": p.title, "description": p.description, "status": p.status,
            "quote": p.estimated_budget, "approved": p.approved_amount, "final": p.final_budget,
            "expected": p.expected_completion, "history": p.status_history or []}


def request_dict(r: TuningRequest, project: Optional[TuningProject]) -> dict:
    return {"id": r.id, "number": r.request_number, "status": r.status, "service_id": r.service_id,
            "vehicle": f"{r.vehicle_make} {r.vehicle_model} {r.vehicle_year}", "wishes": r.requested_modifications,
            "budget": r.budget_max, "created_at": r.created_at, "project": project_dict(project)}


def projects_of(db: Session, rows: list[TuningRequest]) -> dict:
    """Dernier devis de chaque demande."""
    found = db.query(TuningProject).filter(TuningProject.request_id.in_([r.id for r in rows])).order_by(TuningProject.id)
    return {p.request_id: p for p in found}


class StageBody(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    level: int = Field(ge=1, le=5)
    features: list[Annotated[str, Field(min_length=1, max_length=80)]] = Field(min_length=1, max_length=20)
    price_range: str = Field(min_length=1, max_length=60)
    popular: bool = False


class ServiceBody(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=3, max_length=120)
    description: Optional[str] = Field(default=None, max_length=2000)
    category: TuningCategory
    price_from: Optional[int] = Field(default=None, ge=0, le=100_000_000)
    hours: Optional[float] = Field(default=None, gt=0, le=1000)
    available: bool = True
    stage: Optional[StageBody] = None


def _fill(s: TuningService, b: ServiceBody) -> None:
    s.name, s.description, s.category = b.name, b.description, b.category
    s.indicative_price, s.is_available = b.price_from, b.available
    s.stage = b.stage.model_dump() if b.stage else None
    s.estimated_duration = int(b.hours * 60) if b.hours else None


@router.get("/tuner/services")
def services(db: Session = Depends(get_db), user: User = Tuner):
    pp = get_pro(db, user)
    return {"items": [service_dict(s) for s in db.query(TuningService).filter(TuningService.tuner_id == pp.id)
                      .order_by(TuningService.id.desc())]}


@router.post("/tuner/services", status_code=201)
def add_service(body: ServiceBody, db: Session = Depends(get_db), user: User = Tuner):
    pp = get_pro(db, user)
    if db.query(TuningService).filter(TuningService.tuner_id == pp.id).count() >= 100:
        raise HTTPException(409, "100 prestations au maximum.")
    s = TuningService(tuner_id=pp.id, slug=f"t{pp.id}-{secrets.token_hex(6)}")
    _fill(s, body)
    db.add(s)
    db.commit()
    db.refresh(s)
    return service_dict(s)


@router.put("/tuner/services/{service_id}")
def edit_service(service_id: int, body: ServiceBody, db: Session = Depends(get_db), user: User = Tuner):
    pp = get_pro(db, user)
    s = db.query(TuningService).filter(TuningService.id == service_id, TuningService.tuner_id == pp.id).first()
    if not s:
        raise HTTPException(404, "Prestation introuvable")
    _fill(s, body)
    db.commit()
    return service_dict(s)


@router.delete("/tuner/services/{service_id}")
def remove_service(service_id: int, db: Session = Depends(get_db), user: User = Tuner):
    pp = get_pro(db, user)
    s = db.query(TuningService).filter(TuningService.id == service_id, TuningService.tuner_id == pp.id).first()
    if not s:
        raise HTTPException(404, "Prestation introuvable")
    if db.query(TuningRequest).filter(TuningRequest.service_id == s.id).first():
        raise HTTPException(409, "Des clients ont déjà demandé cette prestation. Masquez-la plutôt.")
    db.delete(s)
    db.commit()
    return {"ok": True}


@router.get("/tuner/requests")
def requests(db: Session = Depends(get_db), user: User = Tuner):
    """Ses demandes, plus les demandes ouvertes a tous si le profil est valide."""
    pp = get_pro(db, user)
    mine = db.query(TuningRequest).filter(TuningRequest.tuner_id == pp.id).order_by(TuningRequest.id.desc()).limit(100).all()
    free = []
    if pp.verification_status in ("approved", "verified"):
        free = db.query(TuningRequest).filter(TuningRequest.tuner_id.is_(None), TuningRequest.status == "available") \
            .order_by(TuningRequest.id.desc()).limit(50).all()
    projects = projects_of(db, mine)
    clients = {u.id: u for u in db.query(User).filter(User.id.in_([r.customer_id for r in mine + free]))}
    names = {s.id: s.name for s in db.query(TuningService).filter(TuningService.tuner_id == pp.id)}
    out = []
    for r in mine:
        d = request_dict(r, projects.get(r.id)) | {"city": clients[r.customer_id].city, "service": names.get(r.service_id)}
        if r.status in ("in_progress", "completed"):  # coordonnees une fois le devis accepte
            c = clients[r.customer_id]
            d["customer"] = {"name": c.full_name, "phone": c.phone}
        out.append(d)
    return {"mine": out, "open": [request_dict(r, None) | {"city": clients[r.customer_id].city, "service": None} for r in free]}


@router.post("/tuner/requests/{request_id}/decline")
def decline(request_id: int, tasks: BackgroundTasks, db: Session = Depends(get_db), user: User = Tuner):
    """Refuse une demande qui lui est adressee. Les demandes ouvertes restent aux autres."""
    pp = get_pro(db, user)
    r = db.query(TuningRequest).filter(TuningRequest.id == request_id, TuningRequest.tuner_id == pp.id,
                                       TuningRequest.status == "available").with_for_update().first()
    if not r:
        raise HTTPException(404, "Demande introuvable")
    r.status = "declined"
    alert(db, tasks, db.get(User, r.customer_id), "tuning_step", "Demande refusée", f"{pp.name} n'est pas disponible.", "/tuning")
    db.commit()
    return {"ok": True}


class QuoteBody(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=10, max_length=3000)
    amount: int = Field(ge=1000, le=100_000_000)
    days: int = Field(ge=1, le=365)


@router.post("/tuner/requests/{request_id}/quote", status_code=201)
def send_quote(request_id: int, body: QuoteBody, tasks: BackgroundTasks, db: Session = Depends(get_db), user: User = Tuner):
    """Envoie un devis. Une demande ouverte est alors reservee a ce preparateur."""
    pp = get_pro(db, user, approved=True)
    r = db.query(TuningRequest).filter(TuningRequest.id == request_id, or_(
        TuningRequest.tuner_id == pp.id, TuningRequest.tuner_id.is_(None))).with_for_update().first()
    if not r:
        raise HTTPException(404, "Demande introuvable")
    if r.status != "available":
        raise HTTPException(409, "Un devis est déjà en cours pour cette demande.")
    service = db.get(TuningService, r.service_id) if r.service_id else None
    now = datetime.utcnow()
    p = TuningProject(
        project_number=f"TUN-{now:%y%m%d}-{secrets.token_hex(3).upper()}", request_id=r.id, vehicle_make=r.vehicle_make,
        vehicle_model=r.vehicle_model, vehicle_year=r.vehicle_year, title=body.title, description=body.description,
        category=service.category if service else TuningCategory.OTHER, status=ProjectStatus.AWAITING_APPROVAL,
        estimated_budget=body.amount, expected_completion=now + timedelta(days=body.days),
        status_history=[{"status": "awaiting_approval", "at": now.isoformat()}])
    r.tuner_id, r.status, r.assigned_at = pp.id, "quoted", now
    db.add(p)
    alert(db, tasks, db.get(User, r.customer_id), "tuning_quote", "Devis reçu",
          f"{pp.name} propose {body.amount / 100:.0f} MAD.", "/tuning")
    db.commit()
    db.refresh(p)
    return project_dict(p)


class StepBody(BaseModel):
    status: Literal["parts_ordered", "work_in_progress", "quality_checks", "customer_handover", "completed"]
    notes: Optional[str] = Field(default=None, max_length=500)
    final_amount: Optional[int] = Field(default=None, ge=1000, le=100_000_000)


@router.put("/tuner/projects/{project_id}/status")
def advance(project_id: int, body: StepBody, tasks: BackgroundTasks, db: Session = Depends(get_db), user: User = Tuner):
    pp = get_pro(db, user)
    p = db.query(TuningProject).filter(TuningProject.id == project_id).with_for_update().first()
    r = db.get(TuningRequest, p.request_id) if p else None
    if not r or r.tuner_id != pp.id:
        raise HTTPException(404, "Projet introuvable")
    if p.approved_amount is None or r.status != "in_progress":
        raise HTTPException(409, "Le client doit d'abord accepter le devis.")
    now, current = datetime.utcnow(), p.status.value
    if current in STEPS and STEPS.index(body.status) <= STEPS.index(current):
        raise HTTPException(409, "Cette étape est déjà passée.")
    p.status = ProjectStatus(body.status)
    p.status_history = [*(p.status_history or []), {"status": body.status, "at": now.isoformat(), "notes": body.notes}]
    if body.status == "work_in_progress":
        p.start_date = now
    if body.status == "completed":
        p.actual_completion = now
        p.final_budget = body.final_amount or p.approved_amount
        r.status = "completed"
        # Jamais moins que le devis accepte : un montant final plus bas n'evite pas la commission.
        rate = commission_percent(db, pp.user_id, settings.TUNING_COMMISSION_PERCENT)
        wallet.move(db, pp, -(max(p.final_budget, p.approved_amount) * rate // 100), "commission", f"Commission, projet {p.project_number}")
        pp.jobs_completed = (pp.jobs_completed or 0) + 1
    alert(db, tasks, db.get(User, r.customer_id), "tuning_step", "Votre projet avance", p.title, "/tuning")
    db.commit()
    return project_dict(p)


# ============ Rendez-vous ============

def appointment_dict(a: Appointment) -> dict:
    return {"id": a.id, "title": a.title, "at": a.scheduled_time, "minutes": a.duration, "status": a.status, "project_id": a.project_id}


class AppointmentBody(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    request_id: int
    title: str = Field(min_length=3, max_length=200)
    at: datetime
    minutes: int = Field(ge=15, le=600)


@router.put("/tuner/appointments/{appointment_id}/status")
def set_appointment(appointment_id: int, status: Literal["confirmed", "completed", "cancelled"], tasks: BackgroundTasks,
                    db: Session = Depends(get_db), user: User = Tuner):
    a = db.query(Appointment).filter(Appointment.id == appointment_id, Appointment.tuner_id == get_pro(db, user).id).first()
    if not a:
        raise HTTPException(404, "Rendez-vous introuvable")
    if a.status.value in ("completed", "cancelled"):
        raise HTTPException(409, "Ce rendez-vous est déjà clos.")
    a.status = AppointmentStatus(status)
    if status != "completed":
        alert(db, tasks, db.get(User, a.customer_id), "tuning_rdv",
              "Rendez-vous confirmé" if status == "confirmed" else "Rendez-vous annulé", a.title, "/tuning")
    db.commit()
    return appointment_dict(a)


@router.get("/tuner/appointments")
def appointments(db: Session = Depends(get_db), user: User = Tuner):
    pp = get_pro(db, user)
    rows = db.query(Appointment, TuningRequest, User).join(TuningRequest, TuningRequest.id == Appointment.request_id).join(
        User, User.id == Appointment.customer_id).filter(Appointment.tuner_id == pp.id).order_by(Appointment.scheduled_time.desc()).limit(100)
    return {"items": [appointment_dict(a) | {"request_id": r.id, "vehicle": f"{r.vehicle_make} {r.vehicle_model} {r.vehicle_year}",
                                             "customer": u.full_name} for a, r, u in rows]}


@router.post("/tuner/appointments", status_code=201)
def add_appointment(body: AppointmentBody, tasks: BackgroundTasks, db: Session = Depends(get_db), user: User = Tuner):
    pp = get_pro(db, user)
    r = db.query(TuningRequest).filter(TuningRequest.id == body.request_id, TuningRequest.tuner_id == pp.id,
                                       TuningRequest.status.in_(("quoted", "in_progress"))).first()
    if not r:
        raise HTTPException(404, "Demande introuvable")
    at = body.at.astimezone().replace(tzinfo=None) if body.at.tzinfo is None else \
        datetime.utcfromtimestamp(body.at.timestamp())
    if at < datetime.utcnow():
        raise HTTPException(422, "Choisissez une date à venir.")
    a = Appointment(appointment_number=f"RDV-{secrets.token_hex(5).upper()}", customer_id=r.customer_id, tuner_id=pp.id,
                    request_id=r.id, title=body.title, scheduled_date=at, scheduled_time=at, duration=body.minutes,
                    end_time=at + timedelta(minutes=body.minutes))
    db.add(a)
    alert(db, tasks, db.get(User, r.customer_id), "tuning_rdv", "Rendez-vous proposé", body.title, "/tuning")
    db.commit()
    db.refresh(a)
    return appointment_dict(a)


# ============ Réalisations ============

def entry_dict(e: PortfolioEntry) -> dict:
    return {"id": e.id, "title": e.title, "description": e.description, "photos": e.after_photos or [],
            "vehicle": f"{e.vehicle_make} {e.vehicle_model} {e.vehicle_year}", "published": e.publication_status == "published"}


class EntryBody(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    project_id: int
    title: str = Field(min_length=3, max_length=200)
    description: Optional[str] = Field(default=None, max_length=2000)
    photos: list[str] = Field(min_length=1, max_length=5)


@router.get("/tuner/portfolio")
def portfolio(db: Session = Depends(get_db), user: User = Tuner):
    pp = get_pro(db, user)
    return {"items": [entry_dict(e) for e in db.query(PortfolioEntry).filter(PortfolioEntry.tuner_id == pp.id)
                      .order_by(PortfolioEntry.id.desc()).limit(100)]}


@router.post("/tuner/portfolio", status_code=201)
def add_entry(body: EntryBody, tasks: BackgroundTasks, db: Session = Depends(get_db), user: User = Tuner):
    """Publiee seulement apres l'accord du client : ce sont des photos de sa voiture."""
    import re
    pp = get_pro(db, user)
    p = db.get(TuningProject, body.project_id)
    r = db.get(TuningRequest, p.request_id) if p else None
    if not r or r.tuner_id != pp.id or r.status != "completed":
        raise HTTPException(404, "Projet terminé introuvable")
    if any(not re.fullmatch(IMAGE, x) for x in body.photos):
        raise HTTPException(422, "Photo invalide")
    if db.query(PortfolioEntry).filter(PortfolioEntry.project_id == p.id).first():
        raise HTTPException(409, "Ce projet est déjà dans vos réalisations.")
    e = PortfolioEntry(project_id=p.id, tuner_id=pp.id, title=body.title, slug=f"r{p.id}-{secrets.token_hex(5)}",
                       description=body.description, vehicle_make=p.vehicle_make, vehicle_model=p.vehicle_model,
                       vehicle_year=p.vehicle_year, after_photos=body.photos, publication_status="draft", customer_consent=False)
    db.add(e)
    alert(db, tasks, db.get(User, r.customer_id), "tuning_consent", "Photos à valider",
          f"{pp.name} souhaite publier les photos de votre voiture.", "/tuning")
    db.commit()
    db.refresh(e)
    return entry_dict(e)
