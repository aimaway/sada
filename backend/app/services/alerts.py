"""Notifications in-app, plus SMS reel lorsqu'un fournisseur est configure."""
import logging

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.orm import Session

from app.models import Notification, User
from app.services import sections, sms

logger = logging.getLogger(__name__)


def _send_sms(phone: str, message: str) -> None:
    try:
        sms.deliver(phone, message)
    except HTTPException:
        logger.error("Plafond quotidien de SMS atteint")


def alert(db: Session, tasks: BackgroundTasks, user: User, type_: str, title: str,
          body: str, link: str | None = None) -> None:
    """Ajoute la notification a la session (l'appelant fait le commit)."""
    db.add(Notification(user_id=user.id, type=type_, title=title, body=body, link=link))
    if user.phone and sms.ready() and sections.sms_allowed(db, user.id, type_):
        tasks.add_task(_send_sms, user.phone, f"TomoBily : {title}. {body}")
