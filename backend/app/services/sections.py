"""Contenu autorise de chaque ecran de reglages. Tout champ inconnu est refuse."""
import re
from datetime import date, datetime, timezone
from typing import Annotated, Literal, Optional
from zoneinfo import ZoneInfo

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy.orm import Session

from app.models import ProviderProfile, User, UserSection

T60 = Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)]
T120 = Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)]
Id = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,40}$")]
Hour = Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]
Tags = Annotated[list[T60], Field(max_length=40)]
Money = Annotated[int, Field(ge=0, le=1_000_000)]


def _no_card(v: str) -> str:
    """Un numero de carte ne doit jamais etre enregistre ici, meme saisi par erreur."""
    if len(re.sub(r"\D", "", v)) >= 13:
        raise ValueError("numéro trop long")
    return v


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Vehicle(Model):
    id: Id
    make: Annotated[T60, Field(min_length=1)]
    model: Annotated[T60, Field(min_length=1)]
    year: int = Field(ge=1900, le=2100)
    plate: T60
    mileage: int = Field(default=0, ge=0, le=5_000_000)
    lastService: Optional[date] = None
    next_service_km: Optional[int] = Field(default=None, ge=0, le=5_000_000)
    photo_id: Optional[int] = None


class Address(Model):
    id: Id
    label: Annotated[T60, Field(min_length=1)]
    address: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=300)]
    isDefault: bool = False
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lng: Optional[float] = Field(default=None, ge=-180, le=180)


class Document(Model):
    id: Id
    type: Literal["permis", "assurance", "carte_grise", "controle_technique", "vignette"]
    number: T60 = ""
    issueDate: Optional[date] = None
    expiryDate: date
    file_id: Optional[int] = None


class PayMethod(Model):
    id: Id
    type: Literal["cash", "orange_money", "inwi_money", "iam", "wafacash"]
    phone: Annotated[T60, AfterValidator(_no_card)] = ""
    isDefault: bool = False


class PayoutMethod(Model):
    id: Id
    type: Literal["bank", "orange_money", "inwi_money", "iam"]
    bankName: T60 = ""
    accountNumber: Annotated[str, StringConstraints(pattern=r"^[0-9 +]{9,34}$")]
    isDefault: bool = False


class Quiet(Model):
    enabled: bool = False
    start: Hour = "22:00"
    end: Hour = "08:00"


class Notifications(Model):
    muted: Annotated[list[T60], Field(max_length=20)] = []
    sms: bool = True
    quiet: Quiet = Quiet()


class Skills(Model):
    categories: list[Literal["1", "2", "3", "4", "9"]] = Field(min_length=1, max_length=5)
    skills: Tags = []
    brands: Tags = []


Day = Literal["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"]


class Area(Model):
    radius: int = Field(ge=5, le=50)
    workingDays: list[Day] = Field(max_length=7)
    startTime: Hour
    endTime: Hour
    breakStart: Hour
    breakEnd: Hour
    isAvailableNow: bool
    acceptsUrgentJobs: bool
    acceptsScheduledJobs: bool


class ServicePrice(Model):
    id: Id
    name: T120
    price: Money
    duration: int = Field(ge=0, le=10_000)


class Pricing(Model):
    baseRate: Money
    hourlyRate: Money
    emergencySurcharge: Money
    weekendSurcharge: int = Field(ge=0, le=300)
    nightSurcharge: int = Field(ge=0, le=300)
    minimumCharge: Money
    travelFee: Money
    travelFeePerKm: Money
    services: list[ServicePrice] = Field(max_length=100)


class Visibility(Model):
    profilePublic: bool = True
    showInSearch: bool = True
    showAddress: bool = True
    showRating: bool = True
    showReviews: bool = True


class Certificate(Model):
    id: Id
    name: Annotated[T120, Field(min_length=2)]
    issuer: T120 = ""
    date: Optional[date] = None


class ProProfile(Model):
    name: Annotated[T120, Field(min_length=2)]
    bio: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] = ""
    address: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""
    city: Annotated[T60, Field(min_length=2)]
    avatar: Optional[Annotated[str, StringConstraints(pattern=r"^/api/v1/images/[0-9a-f]{32}\.jpg$")]] = None
    yearsExperience: int = Field(default=0, ge=0, le=70)
    languages: Tags = []
    serviceRadius: int = Field(default=30, ge=5, le=100)
    specialties: Tags = []
    equipment: Tags = []
    certificates: list[Certificate] = Field(default=[], max_length=30)


PRO = ("mechanic", "seller", "tuner")


class Favorite(Model):
    id: Id
    type: Literal["mechanic", "seller", "tuner"]
    name: T120
    city: T120 = ""


# cle : (modele, liste d'elements, roles)
SECTIONS = {
    "favorites": (Favorite, True, ("customer",)),
    "vehicles": (Vehicle, True, ("customer",)),
    "addresses": (Address, True, ("customer",)),
    "documents": (Document, True, ("customer",)),
    "payment_methods": (PayMethod, True, ("customer", "tuner")),
    "payout_methods": (PayoutMethod, True, PRO),
    "notifications": (Notifications, False, ("customer", *PRO)),
    "skills": (Skills, False, ("mechanic",)),
    "area": (Area, False, ("mechanic",)),
    "pricing": (Pricing, False, ("mechanic",)),
    "visibility": (Visibility, False, PRO),
    "pro_profile": (ProProfile, False, ("mechanic", "tuner")),
}


def read(db: Session, user_id: int, key: str):
    row = db.query(UserSection).filter(UserSection.user_id == user_id, UserSection.key == key).first()
    return row.data if row else None


def read_many(db: Session, user_ids: list[int], key: str) -> dict:
    return {r.user_id: r.data for r in db.query(UserSection).filter(UserSection.user_id.in_(user_ids), UserSection.key == key)}


def reachable(db: Session, users: list[User], urgent: bool) -> list[User]:
    """Mecaniciens a prevenir : disponibles, et d'accord pour les urgences si c'en est une."""
    areas = read_many(db, [u.id for u in users], "area")
    return [u for u in users if areas.get(u.id, {}).get("isAvailableNow", True)
            and (not urgent or areas.get(u.id, {}).get("acceptsUrgentJobs", True))]


def publicly_visible(db: Session, providers: list[ProviderProfile]) -> list[tuple[ProviderProfile, dict]]:
    """Profils affichables a tous, avec leurs choix de visibilite."""
    choices = read_many(db, [p.user_id for p in providers], "visibility")
    rows = [(p, {**Visibility().model_dump(), **choices.get(p.user_id, {})}) for p in providers]
    return [(p, v) for p, v in rows if v["profilePublic"] and v["showInSearch"]]


# Type d'alerte : bouton correspondant dans l'ecran Notifications.
TOPIC = {"request_new": "newRequests", "tuning_request": "newRequests", "expert_new": "newRequests", "order_new": "newRequests",
         "offer_new": "newOffers", "tuning_quote": "newOffers", "expert_taken": "messages", "expert_message": "messages",
         "order_update": "bookingUpdates", "tuning_step": "bookingUpdates", "tuning_rdv": "bookingUpdates",
         "tuning_consent": "bookingUpdates", "tuning_decision": "requestUpdates"}
ALWAYS = {"offer_accepted"}  # un client attend : toujours envoye


def sms_allowed(db: Session, user_id: int, type_: str) -> bool:
    prefs = read(db, user_id, "notifications")
    if not prefs or type_ in ALWAYS:
        return True
    if not prefs["sms"] or TOPIC.get(type_) in prefs["muted"]:
        return False
    quiet = prefs["quiet"]
    if quiet["enabled"]:
        now = datetime.now(timezone.utc).astimezone(ZoneInfo("Africa/Casablanca")).strftime("%H:%M")
        start, end = quiet["start"], quiet["end"]
        inside = start <= now < end if start <= end else (now >= start or now < end)
        return not inside
    return True
