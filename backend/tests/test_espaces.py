"""Ecrans des quatre profils : reglages, fichiers prives, portefeuille, avis, depenses."""
import io
import pathlib

import pytest
from PIL import Image

from app.config import settings
from app.database import get_db
from tests.test_modules import V, approve, catalogue, client, mechanic, ok, pro, put_setting, wallet  # noqa: F401
from tests.test_parcours import admin_headers, otp_login, schema  # noqa: F401

override_get_db = get_db  # base reelle de l'application (voir conftest)
ME = f"{V}/me"
VOITURE = {"id": "v1", "make": "Dacia", "model": "Logan", "year": 2019, "plate": "12345-A-6", "mileage": 90000, "lastService": None, "next_service_km": 100000}


def section(h, key, data, code=200):
    return ok(client.put(f"{ME}/sections/{key}", headers=h, json={"data": data}), code)


def lire(h, key):
    return ok(client.get(f"{ME}/sections/{key}", headers=h))["data"]


def photo():
    b = io.BytesIO()
    Image.new("RGB", (40, 30), "navy").save(b, "PNG")
    return {"file": ("cin.png", b.getvalue(), "image/png")}


def test_reglages_enregistres_et_isoles():
    a, b = otp_login("0614000001", "customer", "Amal"), otp_login("0614000002", "customer", "Badr")
    assert lire(a, "vehicles") is None
    section(a, "vehicles", [VOITURE])
    assert lire(a, "vehicles")[0]["plate"] == "12345-A-6" and lire(b, "vehicles") is None
    section(a, "favorites", [{"id": "4", "type": "mechanic", "name": "Garage", "city": "Casablanca"}])
    for cle, mauvais in [("vehicles", [{**VOITURE, "owner_id": 1}]), ("vehicles", [VOITURE, VOITURE]), ("vehicles", [{**VOITURE, "mileage": -1}]),
                         ("vehicles", VOITURE), ("notifications", {"muted": [], "sms": True, "quiet": {"enabled": True, "start": "25:00", "end": "08:00"}}),
                         ("payment_methods", [{"id": "p", "type": "orange_money", "phone": "4242424242424242", "isDefault": True}]),
                         ("payment_methods", [{"id": "p", "type": "card", "phone": "", "isDefault": True}])]:
        assert client.put(f"{ME}/sections/{cle}", headers=a, json={"data": mauvais}).status_code == 422, (cle, mauvais)
    for cle in ("pricing", "payout_methods", "inconnu"):
        assert client.get(f"{ME}/sections/{cle}", headers=a).status_code == 404
    section(a, "payment_methods", [{"id": "p", "type": "cash", "phone": "", "isDefault": True}])


def test_document_personnel_invisible_des_autres_et_de_l_admin():
    a, b = otp_login("0614000003", "customer", "Chama"), otp_login("0614000004", "customer", "Driss")
    f = ok(client.post(f"{ME}/files", headers=a, data={"kind": "document"}, files=photo()), 201)["id"]
    url = f"{ME}/files/{f}/content"
    r = client.get(url, headers=a)
    assert r.status_code == 200 and Image.open(io.BytesIO(r.content)).size == (40, 30)
    assert client.get(url, headers=b).status_code == 404 and client.get(url, headers=admin_headers()).status_code == 404
    assert client.get(url).status_code == 401
    bruts = [p.read_bytes() for p in pathlib.Path(settings.UPLOAD_DIR).rglob("*") if p.is_file()]
    assert bruts and not any(x.startswith(b"\xff\xd8") for x in bruts)  # chiffre sur le disque
    doc = {"id": "d1", "type": "assurance", "number": "", "issueDate": None, "expiryDate": "2099-01-01", "file_id": f}
    section(a, "documents", [doc])
    assert client.put(f"{ME}/sections/documents", headers=b, json={"data": [doc]}).status_code == 422
    assert client.post(f"{ME}/files", headers=a, data={"kind": "id_card"}, files=photo()).status_code == 403
    assert client.delete(f"{ME}/files/{f}", headers=b).status_code == 404
    ok(client.delete(f"{ME}/files/{f}", headers=a))
    assert not [p for p in pathlib.Path(settings.UPLOAD_DIR).rglob("*") if p.is_file()]


def test_piece_du_mecanicien_verifiee_par_l_admin():
    m, autre = mechanic("0614000005", "Garage Pièces"), otp_login("0614000006", "customer", "Curieux")
    f = ok(client.post(f"{ME}/files", headers=m, data={"kind": "id_card"}, files=photo()), 201)["id"]
    adm = admin_headers()
    assert client.get(f"{V}/admin/workspace/files", headers=autre).status_code == 403
    assert f in [x["id"] for x in ok(client.get(f"{V}/admin/workspace/files", headers=adm))["items"]]
    assert client.get(f"{ME}/files/{f}/content", headers=adm).status_code == 200
    ok(client.put(f"{V}/admin/workspace/files/{f}", headers=adm, json={"status": "rejected", "note": "Photo floue"}))
    assert ok(client.get(f"{ME}/files", headers=m))["items"][0] == {**ok(client.get(f"{ME}/files", headers=m))["items"][0], "status": "rejected", "note": "Photo floue"}


def test_rechargement_et_retrait_confirmes_par_l_admin():
    m = mechanic("0614000007", "Garage Solde")
    pid = ok(client.get(f"{V}/marketplace/provider/me", headers=m))["id"]
    demande = lambda kind, amount: client.post(f"{ME}/wallet/requests", headers=m, json={"kind": kind, "amount": amount, "method": "Virement"})
    assert demande("top_up", 20000).status_code == 503  # aucune consigne de paiement
    ok(put_setting("PAYMENT_INSTRUCTIONS", "Virement : IBAN de test"))
    e = ok(demande("top_up", 20000), 201)["entry"]
    assert demande("top_up", 20000).status_code == 409 and wallet(pid) == 0
    decision = f"{V}/admin/workspace/wallet-requests/{e['id']}/confirm"
    assert client.post(decision, headers=m).status_code == 403
    ok(client.post(decision, headers=admin_headers()))
    assert wallet(pid) == 20000 and client.post(decision, headers=admin_headers()).status_code == 409
    assert demande("payout", 15000).status_code == 409  # sans compte de retrait
    section(m, "payout_methods", [{"id": "b", "type": "bank", "bankName": "Banque Test", "accountNumber": "011780000012345678901234", "isDefault": True}])
    assert demande("payout", 20001).status_code == 409
    e = ok(demande("payout", 15000), 201)["entry"]
    assert wallet(pid) == 20000
    vu = next(x for x in ok(client.get(f"{V}/admin/workspace/wallet-requests", headers=admin_headers()))["items"] if x["id"] == e["id"])
    assert vu["pay_to"]["accountNumber"].startswith("0117")
    ok(client.post(f"{V}/admin/workspace/wallet-requests/{e['id']}/confirm", headers=admin_headers()))
    w = ok(client.get(f"{ME}/wallet", headers=m))
    assert w["balance"] == 5000 == sum(x["amount"] for x in w["entries"] if x["status"] == "done")


def test_activite_avis_reponse_et_depenses():
    m, c = mechanic("0614000008", "Garage Avis"), otp_login("0614000009", "customer", "Nadia Test")
    M = f"{V}/marketplace"
    r = ok(client.post(f"{M}/requests", headers=c, json={"category_id": "1", "description": "Bruit moteur au ralenti", "location": "1 rue"}), 201)["request"]
    o = ok(client.post(f"{M}/offers", headers=m, json={"request_id": r["id"], "price": 40000, "message": "Je passe"}), 201)
    j = ok(client.post(f"{M}/offers/accept", headers=c, json={"offer_id": o["offer_id"]}))["job_id"]
    assert ok(client.get(f"{ME}/activity", headers=m))["jobs_active"] == 1
    ok(client.put(f"{V}/jobs/{j}/status", headers=m, params={"new_status": "in_progress"}))
    ok(client.post(f"{V}/jobs/{j}/close", headers=m, params={"final_amount": 0}))
    ok(client.post(f"{M}/jobs/{j}/review", headers=c, json={"rating": 5, "comment": "Parfait"}), 201)
    a = ok(client.get(f"{ME}/activity", headers=m))
    assert (a["jobs_completed"], a["earned"], a["commission"], a["completion_rate"]) == (1, 40000, 4000, 100)
    avis = ok(client.get(f"{ME}/reviews", headers=m))["items"][0]
    assert avis["customer"] == "Nadia"
    autre = mechanic("0614000010", "Garage Rival")
    assert client.post(f"{ME}/reviews/{avis['id']}/reply", headers=autre, json={"reply": "Merci"}).status_code == 404
    ok(client.post(f"{ME}/reviews/{avis['id']}/reply", headers=m, json={"reply": "Merci à vous"}))
    assert ok(client.get(f"{ME}/given-reviews", headers=c))["items"][0]["reply"] == "Merci à vous"
    assert ok(client.get(f"{ME}/transactions", headers=c))["items"][0]["amount"] == 40000
    assert client.get(f"{ME}/transactions", headers=m).status_code == 403


def test_visibilite_et_disponibilite():
    m = mechanic("0614000011", "Garage Discret")
    fiche = lambda: next((p for p in ok(client.get(f"{V}/providers", params={"type": "mechanic", "limit": 50})) if p["name"] == "Garage Discret"), None)
    assert fiche() and "address" not in fiche()
    tout = {"profilePublic": True, "showInSearch": True, "showAddress": True, "showRating": True, "showReviews": True}
    section(m, "visibility", {**tout, "showInSearch": False})
    assert fiche() is None
    section(m, "visibility", tout)
    zone = {"radius": 20, "workingDays": ["Lundi"], "startTime": "08:00", "endTime": "18:00", "breakStart": "12:00", "breakEnd": "13:00",
            "isAvailableNow": False, "acceptsUrgentJobs": True, "acceptsScheduledJobs": True}
    section(m, "area", zone)
    assert fiche()["is_online"] is False and fiche()["hours"]["radius"] == 20
    zeros = {k: 0 for k in ("hourlyRate", "emergencySurcharge", "weekendSurcharge", "nightSurcharge", "minimumCharge", "travelFee", "travelFeePerKm")}
    section(m, "pricing", {**zeros, "baseRate": 200, "services": [{"id": "s1", "name": "Vidange", "price": 300, "duration": 45}]})
    assert fiche()["prices"]["baseRate"] == 200


@pytest.mark.parametrize("niveau,code", [(1, 201), (9, 422)])
def test_stage_du_preparateur(niveau, code):
    t = pro(f"06140000{20 + niveau}", "tuner", f"Stage {niveau}")
    corps = {"name": "Stage 1", "category": "ecu_tuning", "price_from": 250000, "hours": 3, "stage": {"level": niveau, "features": ["Cartographie"], "price_range": "2500 MAD", "popular": True}}
    r = client.post(f"{V}/tuner/services", headers=t, json=corps)
    assert r.status_code == code, r.text
    if code == 201:
        s = ok(client.get(f"{V}/tuner/services", headers=t))["items"][0]
        assert s["stage"]["level"] == 1
        ok(client.delete(f"{V}/tuner/services/{s['id']}", headers=t))
        assert ok(client.get(f"{V}/tuner/services", headers=t))["items"] == []


def test_demande_refusee_par_le_preparateur():
    t = pro("0614000040", "tuner", "Atelier Refus")
    approve(t)
    s = ok(client.post(f"{V}/tuner/services", headers=t, json={"name": "Ligne", "category": "exhaust", "price_from": 100000, "hours": 2}), 201)
    c = otp_login("0614000041", "customer", "Client Refus")
    r = ok(client.post(f"{V}/tuning/requests", headers=c, json={"make": "Golf", "model": "7", "year": 2018, "wishes": "Une ligne discrète", "service_id": s["id"]}), 201)
    ok(client.post(f"{V}/tuner/requests/{r['id']}/decline", headers=t))
    devis = {"title": "Ligne", "description": "Pose et réglage", "amount": 100000, "days": 2}
    assert client.post(f"{V}/tuner/requests/{r['id']}/quote", headers=t, json=devis).status_code in (404, 409)


def test_photo_de_voiture_et_position_d_adresse():
    a, b = otp_login("0614000050", "customer", "Hind"), otp_login("0614000051", "customer", "Intrus")
    f = ok(client.post(f"{ME}/files", headers=a, data={"kind": "document"}, files=photo()), 201)["id"]
    section(a, "vehicles", [{**VOITURE, "photo_id": f}])
    assert lire(a, "vehicles")[0]["photo_id"] == f
    assert client.put(f"{ME}/sections/vehicles", headers=b, json={"data": [{**VOITURE, "photo_id": f}]}).status_code == 422
    adresse = {"id": "a1", "label": "Maison", "address": "12 rue X", "isDefault": True, "lat": 33.57, "lng": -7.59}
    section(a, "addresses", [adresse])
    assert lire(a, "addresses")[0]["lng"] == -7.59
    assert client.put(f"{ME}/sections/addresses", headers=a, json={"data": [{**adresse, "lat": 120}]}).status_code == 422


def test_position_cachee_avant_acceptation():
    m, c = mechanic("0614000052", "Garage Carte"), otp_login("0614000053", "customer", "Carte")
    M = f"{V}/marketplace"
    r = ok(client.post(f"{M}/requests", headers=c, json={"category_id": "1", "description": "Batterie à plat ce matin", "location": "Fès (34.03310, -5.00030)"}), 201)["request"]
    vu = next(x for x in ok(client.get(f"{M}/providers/inbox", headers=m))["requests"] if x["id"] == r["id"])
    assert vu["address_masked"] == "Fès…" and "34.0" not in str(vu)


def test_credit_client_paie_un_pack():
    c = otp_login("0614000054", "customer", "Crédit")
    ok(put_setting("PAYMENT_INSTRUCTIONS", "Virement : IBAN de test"))
    pack = lambda: client.post(f"{V}/packs/orders", headers=c, json={"slug": "ifix-solo", "method": "wallet"})
    assert pack().status_code == 409
    demande = lambda kind, amount: client.post(f"{ME}/wallet/requests", headers=c, json={"kind": kind, "amount": amount, "method": "Virement"})
    assert demande("payout", 5000).status_code == 403
    e = ok(demande("top_up", 10000), 201)["entry"]
    assert ok(client.get(f"{ME}/wallet", headers=c))["balance"] == 0 and pack().status_code == 409  # pas encore confirme
    ok(client.post(f"{V}/admin/workspace/wallet-requests/{e['id']}/confirm", headers=admin_headers()))
    assert ok(client.get(f"{V}/packs", headers=c))["wallet_balance"] == 10000
    ok(pack(), 201)
    p = ok(client.get(f"{V}/packs", headers=c))
    assert p["active"]["slug"] == "ifix-solo" and p["wallet_balance"] == 5100
    ok(pack(), 201)
    assert pack().status_code == 409 and ok(client.get(f"{ME}/wallet", headers=c))["balance"] == 200


def test_credit_professionnel_paie_un_pack():
    m = mechanic("0614000055", "Garage Crédit")
    pid = ok(client.get(f"{V}/marketplace/provider/me", headers=m))["id"]
    ok(put_setting("PAYMENT_INSTRUCTIONS", "Virement : IBAN de test"))
    e = ok(client.post(f"{ME}/wallet/requests", headers=m, json={"kind": "top_up", "amount": 20000, "method": "Virement"}), 201)["entry"]
    ok(client.post(f"{V}/admin/workspace/wallet-requests/{e['id']}/confirm", headers=admin_headers()))
    ok(client.post(f"{V}/packs/orders", headers=m, json={"slug": "mechanic-pro", "method": "wallet"}), 201)
    assert wallet(pid) == 20000 - 14900
