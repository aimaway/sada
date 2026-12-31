"""Anti-robot Cloudflare Turnstile : protege surtout du cout des SMS envoyes en masse."""
import logging
from typing import Optional

import httpx
from fastapi import HTTPException

from app.config import settings

logger = logging.getLogger(__name__)
URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"


def require_human(token: Optional[str], ip: str) -> None:
    if not settings.TURNSTILE_SECRET_KEY:  # obligatoire en production (voir settings)
        return
    if not token or len(token) > 2048:
        raise HTTPException(status_code=400, detail="Vérification anti-robot requise.")
    try:
        r = httpx.post(URL, data={"secret": settings.TURNSTILE_SECRET_KEY, "response": token, "remoteip": ip}, timeout=5)
        ok = r.json().get("success") is True
    except (httpx.HTTPError, ValueError):
        logger.exception("Turnstile injoignable")
        raise HTTPException(status_code=503, detail="Vérification anti-robot indisponible. Réessayez.")
    if not ok:
        raise HTTPException(status_code=400, detail="Vérification anti-robot échouée. Réessayez.")
