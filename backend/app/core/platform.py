"""Modules activables et connecteurs saisis dans la console admin.

Les valeurs enregistrees en base remplacent celles de l'environnement dans `settings`,
relues au plus toutes les 15 s : tout le code existant les voit sans changement.
"""
import ipaddress
import socket
import threading
import time
from datetime import datetime
from typing import Optional
from urllib.parse import urlsplit

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal
from app.models import Plan, PlatformSetting, ProductCategory, Subscription, User

MODULES = {
    "store": ("Boutique de pièces", "Vendeurs, catalogue, commandes des clients et des mécaniciens"),
    "tuning": ("Préparation auto", "Préparateurs, prestations, devis et projets"),
    "partnerships": ("Partenariats", "Mise en relation mécaniciens, vendeurs et préparateurs"),
    "packs": ("Packs", "Abonnements clients et professionnels"),
    "ifix": ("IFIX AI et experts", "Assistant, notes vocales et mécaniciens experts"),
}

# nom : (groupe, libelle, type, secret)
CONNECTORS = {
    "SMS_PROVIDER": ("sms", "Fournisseur SMS (twilio ou http)", "choice:twilio,http", False),
    "TWILIO_ACCOUNT_SID": ("sms", "Twilio : Account SID", "str", False),
    "TWILIO_AUTH_TOKEN": ("sms", "Twilio : Auth Token", "str", True),
    "TWILIO_PHONE_NUMBER": ("sms", "Twilio : numéro ou nom d'expéditeur", "str", False),
    "SMS_HTTP_URL": ("sms", "Autre fournisseur : adresse de l'API", "url", False),
    "SMS_HTTP_TOKEN": ("sms", "Autre fournisseur : jeton", "str", True),
    "SMS_HTTP_TO_FIELD": ("sms", "Nom du champ destinataire", "str", False),
    "SMS_HTTP_TEXT_FIELD": ("sms", "Nom du champ message", "str", False),
    "SMS_HTTP_SENDER_FIELD": ("sms", "Nom du champ expéditeur (facultatif)", "str", False),
    "SMS_SENDER": ("sms", "Nom d'expéditeur", "str", False),
    "IFIX_LLM_API_KEY": ("ai", "Clé de l'API d'IA (format OpenAI)", "str", True),
    "IFIX_LLM_BASE_URL": ("ai", "Adresse de l'API d'IA", "url", False),
    "IFIX_LLM_MODEL": ("ai", "Modèle de conversation", "str", False),
    "IFIX_TRANSCRIBE_MODEL": ("ai", "Modèle de transcription vocale (facultatif)", "str", False),
    "PAYMENT_INSTRUCTIONS": ("payment", "Consignes de paiement manuel (virement, agence, espèces)", "text", False),
    "CMI_MERCHANT_ID": ("payment", "CMI : identifiant marchand", "str", False),
    "CMI_STORE_KEY": ("payment", "CMI : clé de magasin", "str", True),
    "CMI_GATEWAY_URL": ("payment", "CMI : adresse de la page de paiement", "url", False),
    "JOB_COMMISSION_PERCENT": ("fees", "Commission réparations (%)", "percent", False),
    "COMMISSION_RATE_PERCENT": ("fees", "Commission boutique (%)", "percent", False),
    "TUNING_COMMISSION_PERCENT": ("fees", "Commission préparation (%)", "percent", False),
    "SUPPORT_PHONE": ("support", "Téléphone affiché aux clients", "str", False),
    "SUPPORT_EMAIL": ("support", "Email affiché aux clients", "str", False),
    "EXPERT_FEE_CENTIMES": ("fees", "Versé au mécanicien par conversation experte (centimes)", "int", False),
}
KEYS = {f"MODULE_{m.upper()}": "bool" for m in MODULES} | {k: v[2] for k, v in CONNECTORS.items()}

_env: dict = {}
_lock = threading.Lock()
_next = 0.0


def parse(key: str, raw: str):
    kind = KEYS[key]
    raw = raw.strip()
    try:
        if kind == "bool":
            return {"true": True, "false": False}[raw.lower()]
        if kind in ("percent", "int"):
            value = float(raw) if key == "COMMISSION_RATE_PERCENT" else int(raw)
            if not 0 <= value <= (50 if kind == "percent" else 100_000):
                raise ValueError
            return value
    except (KeyError, ValueError):
        raise HTTPException(status_code=422, detail="Valeur invalide.")
    if kind.startswith("choice:") and raw not in kind[7:].split(","):
        raise HTTPException(status_code=422, detail="Valeur invalide.")
    if not raw or len(raw) > (2000 if kind == "text" else 500) or (kind != "text" and any(ord(c) < 32 for c in raw)):
        raise HTTPException(status_code=422, detail="Valeur invalide.")
    if kind == "url":
        check_public_url(raw)
    return raw


def check_public_url(url: str) -> None:
    """Refuse http et les adresses internes : le serveur y enverrait une cle."""
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname or parts.username:
        raise HTTPException(status_code=422, detail="L'adresse doit commencer par https://")
    try:
        found = {i[4][0] for i in socket.getaddrinfo(parts.hostname, parts.port or 443)}
    except (OSError, ValueError):
        raise HTTPException(status_code=422, detail="Adresse introuvable. Vérifiez le nom du serveur.")
    if any(not ipaddress.ip_address(a.split("%")[0]).is_global for a in found):
        raise HTTPException(status_code=422, detail="Adresse interne refusée.")


def refresh(force: bool = False, db: Optional[Session] = None) -> None:
    global _next
    if not force and time.monotonic() < _next:
        return
    with _lock:
        if not force and time.monotonic() < _next:
            return
        _next = time.monotonic() + 15
        own = db is None
        db = db or SessionLocal()
        try:
            rows = {r.key: r.value for r in db.query(PlatformSetting).all() if r.key in KEYS}
        finally:
            if own:
                db.close()
        for key in KEYS:
            if key in rows:
                _env.setdefault(key, getattr(settings, key))
                kind = KEYS[key]
                raw = rows[key]
                value = (raw == "true") if kind == "bool" else float(raw) if key == "COMMISSION_RATE_PERCENT" \
                    else int(raw) if kind in ("percent", "int") else raw
                setattr(settings, key, value)
            elif key in _env:
                setattr(settings, key, _env.pop(key))


def refresh_dependency() -> None:
    refresh()


def module_on(name: str) -> bool:
    value = getattr(settings, f"MODULE_{name.upper()}")
    return (not settings.is_production) if value is None else value


def require_module(name: str):
    def check() -> None:
        if not module_on(name):
            raise HTTPException(status_code=404, detail="Ce service n'est pas ouvert.")
    return check


# ============ Packs ============

FREE = {
    "customer": {"ai_sessions": 3, "expert_chats": 0},
    "mechanic": {"partnerships": False},
    "seller": {"max_products": 50, "partnerships": False},
    "tuner": {"partnerships": False},
}


def active_subscription(db: Session, user_id: int) -> Optional[Subscription]:
    return (db.query(Subscription).filter(
        Subscription.user_id == user_id, Subscription.status == "active",
        (Subscription.expires_at.is_(None)) | (Subscription.expires_at > datetime.utcnow()))
        .order_by(Subscription.id.desc()).first())


def limits_for(db: Session, user: User) -> dict:
    role = user.role.value if hasattr(user.role, "value") else str(user.role)
    out = dict(FREE.get(role, {}))
    sub = active_subscription(db, user.id)
    if sub and sub.plan:
        out |= sub.plan.limits or {}
    return out


def commission_percent(db: Session, user_id: int, default: Optional[float]) -> Optional[float]:
    """Taux du pack actif du professionnel, sinon taux general."""
    sub = active_subscription(db, user_id)
    plan_rate = (sub.plan.limits or {}).get("commission") if sub and sub.plan else None
    if default is None:
        return plan_rate
    return default if plan_rate is None else min(plan_rate, default)


# Uniquement des avantages que l'application applique vraiment. Prix en centimes, 30 jours.
PLANS = [
    ("ifix-solo", "client", "IFIX Solo", 4900, {"ai_sessions": 15, "expert_chats": 1},
     ["15 diagnostics IFIX AI", "1 conversation avec un mécanicien expert, texte et voix"]),
    ("ifix-plus", "client", "IFIX Plus", 9900, {"ai_sessions": 40, "expert_chats": 3},
     ["40 diagnostics IFIX AI", "3 conversations avec un mécanicien expert, texte et voix"]),
    ("mechanic-pro", "mechanic", "Pro", 14900, {"commission": 8, "partnerships": True},
     ["Commission de 8 % au plus", "Accès aux partenariats"]),
    ("mechanic-expert", "mechanic", "Expert", 29900, {"commission": 5, "partnerships": True},
     ["Commission de 5 % au plus", "Accès aux partenariats"]),
    ("seller-business", "seller", "Business", 19900, {"commission": 3, "partnerships": True, "max_products": 5000},
     ["Jusqu'à 5 000 produits", "Commission de 3 % au plus", "Accès aux partenariats"]),
    ("seller-premium", "seller", "Premium", 49900, {"commission": 2, "partnerships": True, "max_products": 20000},
     ["Jusqu'à 20 000 produits", "Commission de 2 % au plus", "Accès aux partenariats"]),
    ("tuner-pro", "tuner", "Pro", 24900, {"commission": 7, "partnerships": True},
     ["Commission de 7 % au plus", "Accès aux partenariats"]),
    ("tuner-premium", "tuner", "Premium", 49900, {"commission": 5, "partnerships": True},
     ["Commission de 5 % au plus", "Accès aux partenariats"]),
]
CATEGORIES = ["Freinage", "Moteur", "Batterie et électricité", "Filtration et huiles", "Suspension et direction",
              "Pneus et jantes", "Éclairage", "Carrosserie", "Climatisation", "Accessoires"]


def seed_catalog(db: Session) -> None:
    """Ajoute ce qui manque, sans toucher aux prix deja modifies par l'admin."""
    known = {s for (s,) in db.query(Plan.slug)}
    for slug, audience, name, price, limits, lines in PLANS:
        if slug not in known:
            db.add(Plan(slug=slug, audience=audience, name=name, price=price, limits=limits, features=lines))
    if not db.query(ProductCategory).first():
        for i, name in enumerate(CATEGORIES):
            db.add(ProductCategory(name=name, slug=f"cat-{i + 1}", display_order=i))
    db.commit()
