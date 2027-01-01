"""Regles de securite transversales. Meme base que test_parcours.py."""
import io
import re

import pytest
from cryptography.fernet import Fernet
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError
from sqlalchemy import text

from app.config import settings
from app.config.settings import Settings
from app.core import bot_check
from app.core.session import COOKIE
from app.core.uploads import save_images
from app.database import SessionLocal, engine, get_db
from app.main import app
from tests.test_parcours import M, admin_headers, otp_login, schema  # noqa: F401

override_get_db = get_db
client = TestClient(app)
WEB = {"X-Requested-With": "tomobily"}

PUBLIC = {
    "/", "/health", "/api/v1/images/{name}",
    "/api/v1/auth/register", "/api/v1/auth/login", "/api/v1/auth/otp/request", "/api/v1/auth/otp/verify",
    "/api/v1/providers", "/api/v1/providers/{slug}", "/api/v1/plans", "/api/v1/plans/{slug}", "/api/v1/config",
    "/api/v1/modules", "/api/v1/packs/cmi/callback", "/api/v1/packs/cmi/return",  # CMI : signature verifiee
}
PUBLIC_READ = re.compile(r"/api/v1/(countries|cities|vehicle-types|user-segments|feature-flags)(/|$)")


def test_toute_route_non_publique_exige_une_connexion():
    oublis = []
    for r in app.routes:
        if not isinstance(r, APIRoute):
            continue
        for method in r.methods - {"HEAD", "OPTIONS"}:
            if (r.path in PUBLIC and (method == "GET" or "/auth/" in r.path or "/cmi/" in r.path)) or (method == "GET" and PUBLIC_READ.match(r.path)):
                continue
            url = re.sub(r"\{[^}]+\}", "1", r.path)
            code = TestClient(app).request(method, url).status_code
            if code != 401:
                oublis.append((method, r.path, code))
    assert oublis == []


def test_session_navigateur_cookie_csrf_et_deconnexion():
    web = TestClient(app)
    code = web.post("/api/v1/auth/otp/request", json={"phone": "0612000001", "role": "customer"}).json()["dev_code"]
    r = web.post("/api/v1/auth/otp/verify", headers=WEB,
                 json={"phone": "0612000001", "role": "customer", "code": code, "full_name": "Client Web"})
    assert r.status_code == 200 and "access_token" not in r.json()
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert web.get("/api/v1/users/me").status_code == 200
    assert web.patch("/api/v1/users/me", json={"city": "Rabat"}).status_code == 403  # CSRF
    assert web.patch("/api/v1/users/me", json={"city": "Rabat"}, headers=WEB).status_code == 200

    volee = web.cookies[COOKIE]
    assert web.post("/api/v1/auth/logout", headers=WEB).status_code == 204
    assert client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {volee}"}).status_code == 401


def test_un_client_n_accede_pas_aux_donnees_d_un_autre():
    a, b = otp_login("0612000002", "customer", "Client A"), otp_login("0612000003", "customer", "Client B")
    rid = client.post(f"{M}/requests", headers=a, json={
        "category_id": "77", "description": "Demande privée du client A"}).json()["request"]["id"]
    assert client.get(f"{M}/requests/{rid}/offers", headers=b).status_code == 403
    assert client.post(f"{M}/requests/cancel", headers=b, json={"request_id": rid}).status_code == 403
    assert client.get(f"{M}/requests/mine", headers=b).json()["requests"] == []
    assert client.get("/api/v1/admin/users", headers=b).status_code == 403


def test_champs_proteges_ignores_ou_refuses():
    h = otp_login("0612000004", "customer", "Client C")
    r = client.patch("/api/v1/users/me", headers=h, json={"role": "admin", "status": "x", "session_version": 9, "city": "Fès"})
    assert r.status_code == 200 and r.json()["user"]["role"] == "customer" and r.json()["user"]["city"] == "Fès"
    uid = r.json()["user"]["id"]
    r = client.put(f"/api/v1/admin/users/{uid}", headers=admin_headers(), json={"password_hash": "x"})
    assert r.status_code == 422


def test_adresse_chiffree_en_base():
    h = otp_login("0612000005", "customer", "Client D")
    rid = client.post(f"{M}/requests", headers=h, json={
        "category_id": "78", "description": "Vérifie le chiffrement", "location": "7 rue des Orangers"}).json()["request"]["id"]
    db = SessionLocal()
    try:
        brut = db.execute(text("SELECT address FROM service_requests WHERE id = :i"), {"i": rid}).scalar()
    finally:
        db.close()
    assert "Orangers" not in brut
    assert client.get(f"{M}/requests/mine", headers=h).json()["requests"][0]["address"] == "7 rue des Orangers"


def test_injection_sql_sans_effet():
    r = client.get("/api/v1/providers", params={"city": "x' OR '1'='1"})
    assert r.status_code == 200 and r.json() == []
    assert client.get("/api/v1/providers", params={"limit": 100000}).status_code == 422


def test_connexion_limitee():
    body = {"phone": "+212612000099", "password": "mauvais-mot-de-passe"}
    codes = [client.post("/api/v1/auth/login", json=body).status_code for _ in range(11)]
    assert codes[:10] == [401] * 10 and codes[10] == 429


def test_anti_robot(monkeypatch):
    monkeypatch.setattr(settings, "TURNSTILE_SECRET_KEY", "secret")
    body = {"phone": "0612000006", "role": "customer"}
    assert client.post("/api/v1/auth/otp/request", json=body).status_code == 400

    class Reponse:
        def __init__(self, ok): self.ok = ok
        def json(self): return {"success": self.ok}
    monkeypatch.setattr(bot_check.httpx, "post", lambda *a, **k: Reponse(False))
    assert client.post("/api/v1/auth/otp/request", json={**body, "captcha_token": "t"}).status_code == 400
    monkeypatch.setattr(bot_check.httpx, "post", lambda *a, **k: Reponse(True))
    assert client.post("/api/v1/auth/otp/request", json={**body, "captcha_token": "t"}).status_code == 200


def test_en_tetes_et_taille_des_requetes():
    r = client.get("/api/v1/users/me")
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["x-frame-options"] == "DENY"
    assert r.headers["cache-control"] == "no-store"
    assert client.post("/api/v1/auth/login", content=b"x" * 300_000).status_code == 413


def test_images_verifiees_et_reencodees(tmp_path, monkeypatch):
    from fastapi import HTTPException, UploadFile
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path))
    with pytest.raises(HTTPException) as e:
        save_images([UploadFile(io.BytesIO(b"<svg onload=alert(1)>"), filename="photo.jpg")])
    assert e.value.status_code == 422 and list(tmp_path.iterdir()) == []

    buf = io.BytesIO()
    exif = Image.Exif(); exif[0x010F] = "marque-secrete"
    Image.new("RGB", (30, 20), "red").save(buf, "JPEG", exif=exif)
    buf.seek(0)
    [name] = save_images([UploadFile(buf, filename="../../evil.php")])
    assert re.fullmatch(r"[0-9a-f]{32}\.jpg", name)
    assert b"marque-secrete" not in (tmp_path / name).read_bytes()
    assert client.get(f"/api/v1/images/{name}").headers["content-type"] == "image/jpeg"
    assert client.get("/api/v1/images/..%2f..%2f.env").status_code == 404


def test_production_exige_tous_les_secrets():
    ok = dict(ENVIRONMENT="production", DEMO_MODE=False, DEBUG=False, SECRET_KEY="k" * 40,
              DATABASE_URL="postgresql://u:p@h/d", CORS_ORIGINS=["https://exemple.ma"],
              DATA_ENCRYPTION_KEY=Fernet.generate_key().decode(), TURNSTILE_SECRET_KEY="t")
    assert Settings(**ok).is_production
    for cle, mauvais in {"DATA_ENCRYPTION_KEY": "", "TURNSTILE_SECRET_KEY": "", "CORS_ORIGINS": ["*"],
                         "SECRET_KEY": "court", "DEMO_MODE": True}.items():
        with pytest.raises(ValidationError):
            Settings(**{**ok, cle: mauvais})


@pytest.mark.skipif(engine.dialect.name != "postgresql", reason="RLS n'existe que sur PostgreSQL")
def test_rls_ferme_la_base_aux_autres_roles():
    with engine.connect() as c:
        ouvertes = c.execute(text(
            "SELECT relname FROM pg_class WHERE relkind = 'r' AND NOT relrowsecurity"
            " AND relnamespace = current_schema()::regnamespace")).scalars().all()
        assert ouvertes == []
        # Meme un role a qui l'on donne SELECT par erreur ne voit aucune ligne.
        assert c.execute(text("SELECT count(*) FROM users")).scalar() > 0
        c.execute(text("CREATE ROLE intrus"))
        c.execute(text("GRANT SELECT ON users TO intrus"))
        c.execute(text("SET LOCAL ROLE intrus"))
        assert c.execute(text("SELECT count(*) FROM users")).scalar() == 0
        c.rollback()
