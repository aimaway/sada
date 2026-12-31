"""Jetons de session : cookie HttpOnly pour le navigateur, Bearer pour les autres clients."""
from datetime import timedelta
from typing import Optional

import jwt
from fastapi import HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials

from app.config import settings

# "__Host-" oblige le navigateur a refuser le cookie sans Secure ou avec un domaine.
COOKIE = "__Host-session" if settings.is_production else "session"
# En-tete envoye par le front. Un autre site ne peut pas l'ajouter sans accord CORS :
# il protege donc du CSRF, en plus de SameSite=Strict.
WEB_HEADER, WEB_VALUE = "x-requested-with", "tomobily"


def is_web_client(request: Request) -> bool:
    return request.headers.get(WEB_HEADER) == WEB_VALUE


def read_token(request: Request, credentials: Optional[HTTPAuthorizationCredentials]) -> str:
    if credentials is not None:
        return credentials.credentials
    token = request.cookies.get(COOKIE)
    if not token:
        raise HTTPException(status_code=401, detail="Authentification requise",
                            headers={"WWW-Authenticate": "Bearer"})
    if request.method not in ("GET", "HEAD", "OPTIONS") and not is_web_client(request):
        raise HTTPException(status_code=403, detail="Origine de la requête refusée")
    return token


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM],
                          options={"require": ["exp", "sub"]})
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Token invalide")


def session_response(request: Request, response: Response, body: dict, token: str, lifetime: timedelta) -> dict:
    """Navigateur : jeton dans un cookie illisible par JavaScript, jamais dans le corps."""
    if not is_web_client(request):
        return {**body, "access_token": token, "token_type": "bearer"}
    response.set_cookie(COOKIE, token, max_age=int(lifetime.total_seconds()), path="/",
                        httponly=True, secure=settings.is_production, samesite="strict")
    return body


def clear_session(response: Response) -> None:
    response.delete_cookie(COOKIE, path="/", httponly=True, secure=settings.is_production, samesite="strict")
