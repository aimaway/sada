"""Notifications in-app, plus SMS reel lorsque Twilio est configure."""
import logging

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.config import settings
from app.core.rate_limit import hit
from app.models import Notification, User

logger = logging.getLogger(__name__)


def _send_sms(phone: str, message: str) -> None:
    try:
        hit("sms-global", settings.SMS_DAILY_LIMIT, 86400)
        from twilio.rest import Client
        Client(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN).messages.create(
            to=phone, from_=settings.TWILIO_PHONE_NUMBER, body=message)
    except Exception:
        logger.exception("Echec d'envoi d'une alerte SMS")


def alert(db: Session, tasks: BackgroundTasks, user: User, type_: str, title: str,
          body: str, link: str | None = None) -> None:
    """Ajoute la notification a la session (l'appelant fait le commit)."""
    db.add(Notification(user_id=user.id, type=type_, title=title, body=body, link=link))
    if user.phone and settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN:
        tasks.add_task(_send_sms, user.phone, f"TomoBily : {title}. {body}")
