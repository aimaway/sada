"""Parcours commercial complet et regles de securite.

Utilise la base configuree par DATABASE_URL : SQLite en local, PostgreSQL
(schema cree par Alembic) dans la CI.
"""
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import settings
from app.config.settings import Settings
from app.database import Base, SessionLocal, engine, get_db
from app.main import app, create_access_token
from app.models import User, UserRole

override_get_db = get_db  # base reelle de l'application (voir conftest)
client = TestClient(app)
M = "/api/v1/marketplace"


@pytest.fixture(autouse=True, scope="module")
def schema():
    if engine.dialect.name == "sqlite":
        Base.metadata.create_all(bind=engine)
    yield


def otp_login(phone, role, name):
    r = client.post("/api/v1/auth/otp/request", json={"phone": phone, "role": role})
    assert r.status_code == 200, r.text
    r = client.post("/api/v1/auth/otp/verify", json={
        "phone": phone, "role": role, "code": r.json()["dev_code"], "full_name": name})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def admin_headers():
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.phone == "+212699000000").first()
        if not u:
            u = User(phone="+212699000000", full_name="Admin", role=UserRole.ADMIN,
                     status="active", password_hash="!")
            db.add(u); db.commit(); db.refresh(u)
        return {"Authorization": f"Bearer {create_access_token({'sub': str(u.id)})}"}
    finally:
        db.close()


def test_parcours_complet_demande_offre_intervention_avis():
    meca = otp_login("0611000001", "mechanic", "Garage Test")
    r = client.put(f"{M}/provider/me", headers=meca,
                   json={"name": "Garage Test", "city": "Casablanca", "categories": ["3"]})
    assert r.status_code == 200 and r.json()["can_receive_requests"] is False
    provider_id = r.json()["id"]

    # La validation dans la console admin rend le mecanicien eligible.
    r = client.put(f"/api/v1/admin/providers/{provider_id}/verify", headers=admin_headers(), json={"action": "approve"})
    assert r.status_code == 200, r.text
    assert client.get(f"{M}/provider/me", headers=meca).json()["can_receive_requests"] is True

    cust = otp_login("0611000002", "customer", "Client Test")
    r = client.post(f"{M}/requests", headers=cust, json={
        "category_id": "3", "description": "Les freins grincent au freinage",
        "location": "12 rue Secrète, Casablanca", "proposed_price": 40000})
    assert r.status_code == 201, r.text
    req_id = r.json()["request"]["id"]

    inbox = client.get(f"{M}/providers/inbox", headers=meca)
    assert inbox.status_code == 200, inbox.text
    assert [x["id"] for x in inbox.json()["requests"]] == [req_id]
    assert "Secrète" not in inbox.text and "+212611000002" not in inbox.text

    r = client.post(f"{M}/offers", headers=meca, json={"request_id": req_id, "price": 35000, "message": "Plaquettes avant"})
    assert r.status_code == 201, r.text
    mine = client.get(f"{M}/requests/mine", headers=cust).json()["requests"][0]
    assert mine["offers"][0]["provider"]["name"] == "Garage Test"
    assert "phone" not in mine["offers"][0]["provider"]

    r = client.post(f"{M}/offers/accept", headers=cust, json={"offer_id": r.json()["offer_id"]})
    assert r.status_code == 200, r.text
    job_id = r.json()["job_id"]
    job = client.get(f"{M}/provider/jobs", headers=meca).json()["jobs"][0]
    assert job["contact"]["phone"] == "+212611000002" and "Secrète" in job["contact"]["address"]

    # "completed" direct interdit : il contournerait la commission.
    url = f"/api/v1/jobs/{job_id}"
    assert client.put(f"{url}/status", headers=meca, params={"new_status": "completed"}).status_code == 409
    assert client.put(f"{url}/status", headers=meca, params={"new_status": "in_progress"}).status_code == 200
    r = client.post(f"{url}/close", headers=meca, params={"final_amount": 0})
    assert r.status_code == 200 and r.json()["commission"] == 3500  # 10 % du prix accepte
    assert client.post(f"{url}/close", headers=meca, params={"final_amount": 0}).status_code == 409

    assert client.post(f"{M}/jobs/{job_id}/review", headers=meca, json={"rating": 5}).status_code == 404
    assert client.post(f"{M}/jobs/{job_id}/review", headers=cust, json={"rating": 4}).status_code == 201
    assert client.post(f"{M}/jobs/{job_id}/review", headers=cust, json={"rating": 5}).status_code == 409
    assert client.get(f"{M}/provider/me", headers=meca).json()["rating"] == 4


def test_demande_conservee_sans_professionnel():
    cust = otp_login("0611000003", "customer", "Client Seul")
    r = client.post(f"{M}/requests", headers=cust, json={
        "category_id": "99", "description": "Besoin sans mécanicien disponible"})
    assert r.status_code == 201 and r.json()["eligible_provider_ids"] == []


def test_otp_mauvais_code_et_mauvais_role():
    phone = "0611000004"
    code = client.post("/api/v1/auth/otp/request", json={"phone": phone, "role": "customer"}).json()["dev_code"]
    wrong = "000000" if code != "000000" else "111111"
    body = {"phone": phone, "role": "customer", "code": wrong}
    assert client.post("/api/v1/auth/otp/verify", json=body).status_code == 400
    assert client.post("/api/v1/auth/otp/verify", json={**body, "code": code, "role": "mechanic"}).status_code == 403
    assert client.post("/api/v1/auth/otp/request", json={"phone": phone, "role": "admin"}).status_code == 422
    assert client.post("/api/v1/auth/otp/request", json={"phone": "123", "role": "customer"}).status_code == 422


def test_inscription_admin_impossible():
    r = client.post("/api/v1/auth/register", json={
        "phone": "+212611000005", "password": "motdepasse1", "full_name": "Pirate", "role": "admin"})
    assert r.status_code == 422


def test_configuration_reservee_a_l_admin():
    assert client.post("/api/v1/countries", json={"code": "XX", "name": "X"}).status_code == 401
    cust = otp_login("0611000006", "customer", "Client")
    assert client.put("/api/v1/feature-flags/X", json={}, headers=cust).status_code == 403


def test_abonnement_non_gratuit_hors_demo(monkeypatch):
    cust = otp_login("0611000007", "customer", "Client")
    monkeypatch.setattr(settings, "DEMO_MODE", False)
    r = client.post("/api/v1/plans/subscribe", headers=cust, params={"plan_slug": "x", "payment_method": "cmi"})
    assert r.status_code == 503


def test_production_refuse_une_configuration_faible():
    with pytest.raises(ValidationError):
        Settings(ENVIRONMENT="production", SECRET_KEY="your-secret-key-change-in-production", DEMO_MODE=False)
