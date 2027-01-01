"""Préparation auto, côté client : prestations, demandes, devis et réalisations."""
import secrets
from datetime import datetime
from typing import Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.tuner import appointment_dict, entry_dict, project_dict, projects_of, request_dict, service_dict
from app.core.rate_limit import hit
from app.core.rbac import get_current_user, require_role
from app.database import get_db
from app.models import Appointment, PortfolioEntry, ProviderProfile, TuningProject, TuningRequest, TuningService, User
from app.models.tuner import ProjectStatus
from app.services.alerts import alert

router = APIRouter(prefix="/tuning", tags=["Préparation auto"])
VERIFIED = ("approved", "verified")
Customer = Depends(require_role("customer"))


@router.get("/services")
def services(city: Optional[str] = None, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    q = (db.query(TuningService, ProviderProfile).join(ProviderProfile, ProviderProfile.id == TuningService.tuner_id)
         .join(User, User.id == ProviderProfile.user_id)
         .filter(TuningService.is_available.is_(True), ProviderProfile.verification_status.in_(VERIFIED), User.status == "active"))
    if city:
        q = q.filter(ProviderProfile.city.ilike(city.strip()))
    return {"items": [service_dict(s, pp) for s, pp in q.order_by(TuningService.id.desc()).limit(100)]}


@router.get("/tuners/{provider_id}/portfolio")
def portfolio(provider_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.query(PortfolioEntry).filter(PortfolioEntry.tuner_id == provider_id, PortfolioEntry.customer_consent.is_(True),
                                           PortfolioEntry.publication_status == "published").order_by(PortfolioEntry.id.desc()).limit(50)
    return {"items": [entry_dict(e) for e in rows]}


class RequestBody(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    service_id: Optional[int] = None
    make: str = Field(min_length=2, max_length=60)
    model: str = Field(min_length=1, max_length=60)
    year: int = Field(ge=1950, le=2035)
    wishes: str = Field(min_length=10, max_length=3000)
    budget: Optional[int] = Field(default=None, ge=1000, le=100_000_000)


@router.post("/requests", status_code=201)
def create(body: RequestBody, tasks: BackgroundTasks, db: Session = Depends(get_db), user: User = Customer):
    hit(f"tuning:{user.id}", 10, 3600)
    pp = None
    if body.service_id:
        s = db.get(TuningService, body.service_id)
        pp = db.get(ProviderProfile, s.tuner_id) if s and s.is_available else None
        if not pp or pp.verification_status not in VERIFIED:
            raise HTTPException(404, "Prestation introuvable")
    r = TuningRequest(request_number=f"DT-{secrets.token_hex(5).upper()}", customer_id=user.id, service_id=body.service_id,
                      tuner_id=pp.id if pp else None, vehicle_make=body.make, vehicle_model=body.model, vehicle_year=body.year,
                      requested_modifications=body.wishes, budget_max=body.budget, status="available")
    db.add(r)
    if pp:
        alert(db, tasks, db.get(User, pp.user_id), "tuning_request", "Nouvelle demande",
              f"{body.make} {body.model} {body.year}", "/tuner")
    db.commit()
    db.refresh(r)
    return request_dict(r, None)


@router.get("/requests")
def mine(db: Session = Depends(get_db), user: User = Customer):
    rows = db.query(TuningRequest).filter(TuningRequest.customer_id == user.id).order_by(TuningRequest.id.desc()).limit(50).all()
    projects = projects_of(db, rows)
    pros = {p.id: p for p in db.query(ProviderProfile).filter(ProviderProfile.id.in_([r.tuner_id for r in rows if r.tuner_id]))}
    out = []
    for r in rows:
        d = request_dict(r, projects.get(r.id) if r.status != "available" else None)
        pp = pros.get(r.tuner_id)
        d["tuner"] = {"name": pp.name, "city": pp.city, "address": pp.address if r.status == "in_progress" else None} if pp else None
        out.append(d)
    rdv = db.query(Appointment).filter(Appointment.customer_id == user.id, Appointment.scheduled_time >= datetime.utcnow()) \
        .order_by(Appointment.scheduled_time).limit(20)
    consent = (db.query(PortfolioEntry).join(TuningProject, TuningProject.id == PortfolioEntry.project_id)
               .join(TuningRequest, TuningRequest.id == TuningProject.request_id)
               .filter(TuningRequest.customer_id == user.id, PortfolioEntry.publication_status == "draft"))
    return {"items": out, "appointments": [appointment_dict(a) for a in rdv], "to_approve": [entry_dict(e) for e in consent]}


def _own(db: Session, request_id: int, user: User) -> TuningRequest:
    r = db.query(TuningRequest).filter(TuningRequest.id == request_id, TuningRequest.customer_id == user.id) \
        .with_for_update().first()
    if not r:
        raise HTTPException(404, "Demande introuvable")
    return r


@router.post("/requests/{request_id}/quote/{decision}")
def decide(request_id: int, decision: Literal["accept", "reject"], tasks: BackgroundTasks, db: Session = Depends(get_db),
           user: User = Customer):
    r = _own(db, request_id, user)
    p = projects_of(db, [r]).get(r.id)
    if r.status != "quoted" or not p:
        raise HTTPException(409, "Aucun devis en attente.")
    pro = db.get(ProviderProfile, r.tuner_id)
    now = datetime.utcnow().isoformat()
    if decision == "accept":
        p.approved_amount, r.status = p.estimated_budget, "in_progress"
        p.status_history = [*(p.status_history or []), {"status": "approved", "at": now}]
    else:
        p.status = ProjectStatus.CANCELLED
        r.status = "available"
        if not r.service_id:  # demande ouverte : un autre preparateur peut repondre
            r.tuner_id = None
    alert(db, tasks, db.get(User, pro.user_id), "tuning_decision",
          "Devis accepté" if decision == "accept" else "Devis refusé", p.title, "/tuner")
    db.commit()
    return {"ok": True, "project": project_dict(p)}


@router.post("/requests/{request_id}/cancel")
def cancel(request_id: int, db: Session = Depends(get_db), user: User = Customer):
    r = _own(db, request_id, user)
    if r.status not in ("available", "quoted"):
        raise HTTPException(409, "Le projet a commencé : contactez le préparateur ou le support.")
    for p in db.query(TuningProject).filter(TuningProject.request_id == r.id):
        p.status = ProjectStatus.CANCELLED
    r.status = "cancelled"
    db.commit()
    return {"ok": True}


class RateBody(BaseModel):
    rating: int = Field(ge=1, le=5)


@router.post("/requests/{request_id}/rate")
def rate(request_id: int, body: RateBody, db: Session = Depends(get_db), user: User = Customer):
    r = _own(db, request_id, user)
    p = projects_of(db, [r]).get(r.id)
    if r.status != "completed" or not p or p.customer_satisfaction:
        raise HTTPException(409, "Avis déjà envoyé ou projet non terminé.")
    p.customer_satisfaction = body.rating
    db.flush()
    notes = [n for (n,) in db.query(TuningProject.customer_satisfaction).join(
        TuningRequest, TuningRequest.id == TuningProject.request_id)
        .filter(TuningRequest.tuner_id == r.tuner_id, TuningProject.customer_satisfaction.isnot(None))]
    pp = db.get(ProviderProfile, r.tuner_id)
    pp.rating, pp.review_count = round(sum(notes) / len(notes), 2), len(notes)
    db.commit()
    return {"ok": True}


@router.post("/portfolio/{entry_id}/{decision}")
def consent(entry_id: int, decision: Literal["publish", "refuse"], db: Session = Depends(get_db), user: User = Customer):
    e = (db.query(PortfolioEntry).join(TuningProject, TuningProject.id == PortfolioEntry.project_id)
         .join(TuningRequest, TuningRequest.id == TuningProject.request_id)
         .filter(PortfolioEntry.id == entry_id, TuningRequest.customer_id == user.id).first())
    if not e:
        raise HTTPException(404, "Réalisation introuvable")
    ok = decision == "publish"
    e.customer_consent, e.publication_status = ok, "published" if ok else "archived"
    e.consent_date = e.published_at = datetime.utcnow() if ok else None
    db.commit()
    return {"ok": True}
