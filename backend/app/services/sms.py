"""Envoi de SMS par le fournisseur choisi dans la console admin."""
import logging

import httpx

from app.config import settings
from app.core.rate_limit import hit

logger = logging.getLogger(__name__)


def ready() -> bool:
    if settings.SMS_PROVIDER == "http":
        return bool(settings.SMS_HTTP_URL and settings.SMS_HTTP_TOKEN)
    return bool(settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN and settings.TWILIO_PHONE_NUMBER)


def deliver(phone: str, text: str) -> bool:
    """Leve une 429 si le plafond quotidien est atteint ; False si le fournisseur refuse."""
    hit("sms-global", settings.SMS_DAILY_LIMIT, 86400)
    try:
        if settings.SMS_PROVIDER == "http":
            body = {settings.SMS_HTTP_TO_FIELD: phone, settings.SMS_HTTP_TEXT_FIELD: text}
            if settings.SMS_HTTP_SENDER_FIELD:
                body[settings.SMS_HTTP_SENDER_FIELD] = settings.SMS_SENDER
            r = httpx.post(settings.SMS_HTTP_URL, json=body, timeout=10,
                           headers={"Authorization": f"Bearer {settings.SMS_HTTP_TOKEN}"})
            if not r.is_success:
                logger.error("SMS refuse par le fournisseur : HTTP %s", r.status_code)
            return r.is_success
        from twilio.rest import Client
        Client(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN).messages.create(
            to=phone, from_=settings.TWILIO_PHONE_NUMBER, body=text)
        return True
    except Exception as e:  # le detail peut contenir le numero : type seulement
        logger.error("Echec d'envoi SMS : %s", type(e).__name__)
        return False
