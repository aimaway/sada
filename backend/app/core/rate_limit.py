"""Limiteur en memoire, par processus : suffisant pour un seul worker Uvicorn.

Passer a un compteur Redis avant de lancer plusieurs workers ou serveurs.
"""
import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import HTTPException, Request

_hits: dict[str, deque] = defaultdict(deque)
_lock = Lock()


def hit(key: str, limit: int, window_seconds: int) -> None:
    now = time.monotonic()
    with _lock:
        if len(_hits) > 20_000:
            for k in [k for k, q in _hits.items() if not q or now - q[-1] > 86400]:
                del _hits[k]
        q = _hits[key]
        while q and now - q[0] > window_seconds:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(status_code=429, detail="Trop de tentatives. Réessayez plus tard.")
        q.append(now)


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "inconnu"


def reset() -> None:
    with _lock:
        _hits.clear()
