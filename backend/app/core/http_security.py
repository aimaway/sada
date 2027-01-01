"""En-tetes de securite, HTTPS obligatoire, taille des requetes et plafond par adresse IP."""
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse

from app.config import settings
from app.core.rate_limit import client_ip, hit

MAX_BODY = 256 * 1024
MAX_UPLOAD_BODY = 26 * 1024 * 1024  # 5 images de 5 Mo

HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Resource-Policy": "same-site",
}
if settings.is_production:
    HEADERS |= {
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
        "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    }


def _refusal(request: Request):
    if request.url.path == "/health":
        return None
    if settings.is_production and request.url.scheme != "https":
        if request.method in ("GET", "HEAD"):
            return RedirectResponse(str(request.url.replace(scheme="https")), status_code=308)
        return JSONResponse({"detail": "HTTPS requis"}, status_code=400)
    limit = MAX_UPLOAD_BODY if request.headers.get("content-type", "").startswith("multipart/") else MAX_BODY
    length = request.headers.get("content-length", "0")
    if not length.isdigit() or int(length) > limit:
        return JSONResponse({"detail": "Requête trop volumineuse"}, status_code=413)
    if request.method in ("POST", "PUT", "PATCH") and "transfer-encoding" in request.headers:
        return JSONResponse({"detail": "Content-Length requis"}, status_code=411)
    try:
        # Large : au Maroc, beaucoup d'abonnes mobiles partagent la meme adresse IP.
        hit(f"ip:{client_ip(request)}", settings.RATE_LIMIT_PER_MINUTE, 60)
    except HTTPException as e:
        return JSONResponse({"detail": e.detail}, status_code=e.status_code, headers={"Retry-After": "60"})
    return None


def install(app: FastAPI) -> None:
    @app.middleware("http")
    async def protect(request: Request, call_next):
        response = _refusal(request) or await call_next(request)
        for name, value in HEADERS.items():
            response.headers.setdefault(name, value)
        if request.url.path.startswith("/api") and "cache-control" not in response.headers:
            response.headers["Cache-Control"] = "no-store"
        return response
