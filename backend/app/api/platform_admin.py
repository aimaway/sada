"""Console admin : modules, connecteurs, packs, conversations expertes."""
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.packs import activate, cmi_ready, order_dict
from app.config import settings
from app.core.platform import CONNECTORS, KEYS, MODULES, module_on, parse, refresh
from app.core.rate_limit import hit
from app.core.rbac import require_role
from app.database import get_db
from app.models import AuditLog, ExpertThread, PackOrder, Plan, PlatformSetting, ProviderProfile, User
from app.services import sms

router = APIRouter(prefix="/api/v1/admin/platform", tags=["Admin : plateforme"])
public = APIRouter(prefix="/api/v1", tags=["Configuration"])
Admin = Depends(require_role("admin"))


@public.get("/modules")
def modules():
    """Services ouverts, lus par l'application au demarrage. Aucune cle ici."""
    return {"modules": {m: module_on(m) for m in MODULES},
            "support": {"phone": settings.SUPPORT_PHONE, "email": settings.SUPPORT_EMAIL}}


def _log(db: Session, admin: User, action: str, kind: str, id_: Optional[int] = None, **details) -> None:
    db.add(AuditLog(user_id=admin.id, action=action, resource_type=kind, resource_id=id_, details=details))


@router.get("")
def state(db: Session = Depends(get_db), admin: User = Admin):
    saved = {k for (k,) in db.query(PlatformSetting.key)}
    fields = []
    for key, (group, label, kind, secret) in CONNECTORS.items():
        value = getattr(settings, key)
        filled = value not in (None, "")
        # Une cle secrete n'est jamais renvoyee, meme masquee en partie.
        fields.append({"key": key, "group": group, "label": label, "kind": kind, "secret": secret, "filled": filled,
                       "from_console": key in saved, "value": None if secret or not filled else str(value)})
    return {
        "modules": [{"id": m, "name": n, "description": d, "on": module_on(m)} for m, (n, d) in MODULES.items()],
        "fields": fields,
        "ready": {"sms": sms.ready(), "ai": bool(settings.IFIX_LLM_API_KEY),
                  "payment": cmi_ready() or bool(settings.PAYMENT_INSTRUCTIONS), "card": cmi_ready()},
    }


class SettingBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    value: Optional[str] = Field(default=None, max_length=2000)  # null : revenir a la valeur du serveur


@router.put("/settings/{key}")
def save_setting(key: str, body: SettingBody, db: Session = Depends(get_db), admin: User = Admin):
    if key not in KEYS:
        raise HTTPException(404, "Réglage inconnu")
    row = db.get(PlatformSetting, key)
    if body.value is None or not body.value.strip():
        if row:
            db.delete(row)
    else:
        parse(key, body.value)
        value = body.value.strip().lower() if KEYS[key] == "bool" else body.value.strip()
        if row:
            row.value, row.updated_by = value, admin.id
        else:
            db.add(PlatformSetting(key=key, value=value, updated_by=admin.id))
    _log(db, admin, "platform.setting", "platform_setting", key=key, cleared=not (body.value or "").strip())
    db.commit()
    refresh(force=True, db=db)
    return {"ok": True}


class TestBody(BaseModel):
    target: Literal["sms", "ai"]


@router.post("/test")
def test_connector(body: TestBody, admin: User = Admin):
    """Essai reel : un SMS vers le numero de l'admin, ou une question a l'IA."""
    hit(f"connector-test:{admin.id}", 10, 3600)
    if body.target == "sms":
        if not sms.ready():
            raise HTTPException(409, "Complétez d'abord les champs SMS.")
        if not sms.deliver(admin.phone, "TomoBily : votre connecteur SMS fonctionne."):
            raise HTTPException(502, "Le fournisseur a refusé l'envoi. Vérifiez les champs.")
        return {"ok": True, "message": f"SMS envoyé au {admin.phone}."}
    from app.api.ifix_ai import llm_reply
    if not settings.IFIX_LLM_API_KEY:
        raise HTTPException(409, "Ajoutez d'abord la clé de l'API d'IA.")
    answer = llm_reply([], "Réponds seulement : connecté.")
    if not answer:
        raise HTTPException(502, "L'IA n'a pas répondu. Vérifiez la clé, l'adresse et le modèle.")
    return {"ok": True, "message": f"Réponse reçue : {answer[:120]}"}


# ============ Packs ============

@router.get("/plans")
def plans(db: Session = Depends(get_db), admin: User = Admin):
    rows = db.query(Plan).order_by(Plan.audience, Plan.price).all()
    return {"items": [{"id": p.id, "slug": p.slug, "audience": p.audience, "name": p.name, "price": p.price,
                       "active": p.status == "active", "limits": p.limits, "features": p.features} for p in rows if p.limits]}


class PlanBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    price: Optional[int] = Field(default=None, ge=100, le=1_000_000)
    active: Optional[bool] = None


@router.put("/plans/{plan_id}")
def update_plan(plan_id: int, body: PlanBody, db: Session = Depends(get_db), admin: User = Admin):
    plan = db.get(Plan, plan_id)
    if not plan:
        raise HTTPException(404, "Pack introuvable")
    if body.price is not None:
        plan.price = body.price
    if body.active is not None:
        plan.status = "active" if body.active else "inactive"
    _log(db, admin, "plan.update", "plan", plan.id, **body.model_dump(exclude_none=True))
    db.commit()
    return {"ok": True}


@router.get("/pack-orders")
def pack_orders(status: Literal["pending", "paid", "cancelled"] = "pending", limit: int = Query(100, ge=1, le=200),
                db: Session = Depends(get_db), admin: User = Admin):
    rows = (db.query(PackOrder, Plan, User).join(Plan, Plan.id == PackOrder.plan_id).join(User, User.id == PackOrder.user_id)
            .filter(PackOrder.status == status).order_by(PackOrder.id.desc()).limit(limit).all())
    return {"items": [{**order_dict(o, p), "user": {"id": u.id, "name": u.full_name, "phone": u.phone}} for o, p, u in rows]}


@router.post("/pack-orders/{order_id}/{decision}")
def decide_order(order_id: int, decision: Literal["confirm", "cancel"], db: Session = Depends(get_db), admin: User = Admin):
    order = db.query(PackOrder).filter(PackOrder.id == order_id).with_for_update().first()
    if not order:
        raise HTTPException(404, "Commande introuvable")
    if order.status != "pending":
        raise HTTPException(409, "Cette commande n'est plus en attente")
    if decision == "confirm":
        activate(db, order, admin.id)
    else:
        order.status = "cancelled"
    _log(db, admin, f"pack_order.{decision}", "pack_order", order.id, amount=order.amount)
    db.commit()
    return {"ok": True, "status": order.status}


@router.get("/expert-threads")
def expert_threads(db: Session = Depends(get_db), admin: User = Admin):
    """Suivi sans le contenu : les messages restent entre le client et l'expert."""
    rows = (db.query(ExpertThread, ProviderProfile).outerjoin(ProviderProfile, ProviderProfile.id == ExpertThread.provider_id)
            .order_by(ExpertThread.id.desc()).limit(100).all())
    return {"items": [{"id": t.id, "status": t.status, "vehicle": t.vehicle_summary, "expert": p.name if p else None,
                       "rating": t.rating, "expert_paid": t.expert_paid, "created_at": t.created_at} for t, p in rows]}
