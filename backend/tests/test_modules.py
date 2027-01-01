"""Modules boutique, preparation, packs, IFIX et experts. Meme base que test_parcours.py."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.api import experts, packs
from app.config import settings
from app.core import platform
from app.core.uploads import NAME
from app.database import SessionLocal, get_db
from app.main import app
from app.models import ExpertThread, Plan, ProductCategory, ProviderProfile, Subscription, User
from app.services import car_guides
from tests.test_parcours import admin_headers, otp_login, schema  # noqa: F401

override_get_db = get_db
client = TestClient(app)
V = "/api/v1"


@pytest.fixture(autouse=True)
def catalogue(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path))
    with SessionLocal() as db:
        platform.seed_catalog(db)
    yield
    with SessionLocal() as db:
        db.execute(text("DELETE FROM platform_settings"))
        db.commit()
    platform.refresh(force=True)


def ok(r, code=200):
    assert r.status_code == code, f"{r.status_code} {r.text}"
    return r.json()


def put_setting(key, value):
    return client.put(f"{V}/admin/platform/settings/{key}", headers=admin_headers(), json={"value": value})


def approve(h, path="/pro/me"):
    pid = ok(client.get(V + path, headers=h))["id"]
    ok(client.put(f"{V}/admin/providers/{pid}/verify", headers=admin_headers(), json={"action": "approve"}))
    return pid


def pro(phone, role, name):
    h = otp_login(phone, role, name)
    ok(client.put(f"{V}/pro/me", headers=h, json={"name": name, "city": "Casablanca", "address": "1 rue Test"}))
    return h


def mechanic(phone, name):
    h = otp_login(phone, "mechanic", name)
    ok(client.put(f"{V}/marketplace/provider/me", headers=h, json={"name": name, "city": "Casablanca", "categories": ["1"]}))
    approve(h, "/marketplace/provider/me")
    return h


def buy(h, slug):
    ok(put_setting("PAYMENT_INSTRUCTIONS", "Virement : IBAN de test"))
    o = ok(client.post(f"{V}/packs/orders", headers=h, json={"slug": slug}), 201)["order"]
    ok(client.post(f"{V}/admin/platform/pack-orders/{o['id']}/confirm", headers=admin_headers()))
    return o


def wallet(pid):
    with SessionLocal() as db:
        return db.get(ProviderProfile, pid).wallet_balance or 0


# ---------- Controle par l'admin ----------

def test_module_ferme_puis_ouvert():
    h = otp_login("0613000001", "customer", "Client")
    assert ok(client.get(f"{V}/modules"))["modules"]["store"] is True
    ok(put_setting("MODULE_STORE", "false"))
    assert client.get(f"{V}/store/products", headers=h).status_code == 404
    assert client.post(f"{V}/auth/otp/request", json={"phone": "0613000009", "role": "seller"}).status_code == 404
    ok(put_setting("MODULE_STORE", "true"))
    assert client.get(f"{V}/store/products", headers=h).status_code == 200


def test_ferme_par_defaut_en_production(monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    assert not any(platform.module_on(m) for m in platform.MODULES)


def test_connecteur_secret_chiffre_et_jamais_relu():
    avant = settings.TWILIO_AUTH_TOKEN
    ok(put_setting("TWILIO_AUTH_TOKEN", "jeton-tres-secret"))
    assert settings.TWILIO_AUTH_TOKEN == "jeton-tres-secret"
    etat = client.get(f"{V}/admin/platform", headers=admin_headers())
    assert "jeton-tres-secret" not in etat.text
    champ = next(f for f in etat.json()["fields"] if f["key"] == "TWILIO_AUTH_TOKEN")
    assert champ["filled"] and champ["value"] is None
    with SessionLocal() as db:
        brut = db.execute(text("SELECT value FROM platform_settings WHERE key = 'TWILIO_AUTH_TOKEN'")).scalar()
        journal = str(db.execute(text("SELECT details FROM audit_logs")).all())
    assert "secret" not in brut and "jeton-tres-secret" not in journal
    ok(put_setting("TWILIO_AUTH_TOKEN", None))
    assert settings.TWILIO_AUTH_TOKEN == avant


def test_reglages_refuses():
    h = otp_login("0613000002", "customer", "Curieux")
    assert client.get(f"{V}/admin/platform", headers=h).status_code == 403
    assert client.put(f"{V}/admin/platform/settings/MODULE_STORE", headers=h, json={"value": "false"}).status_code == 403
    assert put_setting("SECRET_KEY", "x").status_code == 404
    for cle, valeur in [("JOB_COMMISSION_PERCENT", "90"), ("SMS_PROVIDER", "autre"), ("SMS_HTTP_URL", "http://example.com"),
                        ("SMS_HTTP_URL", "https://127.0.0.1/x"), ("IFIX_LLM_BASE_URL", "https://169.254.169.254/")]:
        assert put_setting(cle, valeur).status_code == 422, (cle, valeur)


# ---------- Boutique ----------

def test_boutique_de_bout_en_bout():
    vendeur = pro("0613000010", "seller", "Pièces Atlas")
    cat = ok(client.get(f"{V}/seller/categories", headers=vendeur))[0]["id"]
    p = ok(client.post(f"{V}/seller/products", headers=vendeur, json={
        "name": "Plaquettes avant", "sku": "ATL-1", "category_id": cat, "price": 20000, "stock_quantity": 5,
        "status": "active", "is_featured": True}), 201)
    assert p["is_featured"] is False
    client_h = otp_login("0613000011", "customer", "Acheteur")
    url = f"{V}/store/products?q=plaquettes"
    assert p["id"] not in [i["id"] for i in ok(client.get(url, headers=client_h))["items"]]  # vendeur non valide
    sid = approve(vendeur)
    assert p["id"] in [i["id"] for i in ok(client.get(url, headers=client_h))["items"]]

    corps = {"items": [{"product_id": p["id"], "quantity": 2}], "delivery_mode": "custom_address", "confirm": True,
             "shipping_address": {"full_name": "Acheteur", "phone": "0613000011", "address_line": "3 rue Basse", "city": "Rabat"}}
    o = ok(client.post(f"{V}/store/orders", headers=client_h, json=corps), 201)
    assert o["totals"]["total"] == 40000
    statut = f"{V}/seller/orders/{o['order_id']}/status"
    autre = pro("0613000012", "seller", "Concurrent")
    assert client.put(statut, headers=autre, params={"new_status": "confirmed"}).status_code == 404
    assert client.put(statut, headers=vendeur, params={"new_status": "delivered"}).status_code == 400
    avant = wallet(sid)
    for etape in ("confirmed", "processing", "shipped", "delivered"):
        ok(client.put(statut, headers=vendeur, params={"new_status": etape}))
    assert wallet(sid) == avant - 2000  # 5 % de 400 MAD
    assert ok(client.get(f"{V}/store/orders", headers=client_h))["items"][0]["payment_status"] == "completed"
    assert ok(client.get(f"{V}/store/orders", headers=client_h))["items"][0]["seller"]["phone"] == "+212613000010"

    o = ok(client.post(f"{V}/store/orders", headers=client_h, json=corps), 201)
    ok(client.put(f"{V}/seller/orders/{o['order_id']}/status", headers=vendeur, params={"new_status": "cancelled"}))
    assert ok(client.get(f"{V}/seller/products/{p['id']}", headers=vendeur))["stock_quantity"] == 3
    ok(client.delete(f"{V}/seller/products/{p['id']}", headers=vendeur))  # deja vendu : archive
    assert ok(client.get(f"{V}/seller/products/{p['id']}", headers=vendeur))["status"] == "archived"


def test_limite_de_produits(monkeypatch):
    monkeypatch.setitem(platform.FREE["seller"], "max_products", 0)
    h = pro("0613000013", "seller", "Petit vendeur")
    with SessionLocal() as db:
        cat = db.query(ProductCategory).first().id
    corps = {"name": "Filtre", "sku": "PV-1", "category_id": cat, "price": 5000}
    assert client.post(f"{V}/seller/products", headers=h, json=corps).status_code == 402
    buy(h, "seller-business")
    ok(client.post(f"{V}/seller/products", headers=h, json=corps), 201)


# ---------- Preparation ----------

def test_preparation_de_bout_en_bout():
    tuner = pro("0613000020", "tuner", "Atlas Racing")
    s = ok(client.post(f"{V}/tuner/services", headers=tuner, json={
        "name": "Ligne inox", "category": "exhaust", "price_from": 300000, "hours": 4}), 201)
    c = otp_login("0613000021", "customer", "Passionné")
    assert s["id"] not in [x["id"] for x in ok(client.get(f"{V}/tuning/services", headers=c))["items"]]
    tid = approve(tuner)
    assert s["id"] in [x["id"] for x in ok(client.get(f"{V}/tuning/services", headers=c))["items"]]
    demande = {"make": "Golf", "model": "7", "year": 2018, "wishes": "Une ligne plus discrète", "service_id": s["id"]}
    r = ok(client.post(f"{V}/tuning/requests", headers=c, json=demande), 201)
    devis = {"title": "Ligne inox", "description": "Pose et réglage complets", "amount": 350000, "days": 5}
    autre = pro("0613000022", "tuner", "Autre atelier")
    assert client.post(f"{V}/tuner/requests/{r['id']}/quote", headers=autre, json=devis).status_code == 403
    approve(autre)
    assert client.post(f"{V}/tuner/requests/{r['id']}/quote", headers=autre, json=devis).status_code == 404
    p = ok(client.post(f"{V}/tuner/requests/{r['id']}/quote", headers=tuner, json=devis), 201)
    etape = f"{V}/tuner/projects/{p['id']}/status"
    assert client.put(etape, headers=tuner, json={"status": "completed"}).status_code == 409  # devis non accepte
    assert "customer" not in ok(client.get(f"{V}/tuner/requests", headers=tuner))["mine"][0]
    ok(client.post(f"{V}/tuning/requests/{r['id']}/quote/accept", headers=c))
    assert ok(client.get(f"{V}/tuner/requests", headers=tuner))["mine"][0]["customer"]["phone"]
    ok(client.post(f"{V}/tuner/appointments", headers=tuner, json={
        "request_id": r["id"], "title": "Dépôt", "at": "2099-01-10T09:00:00Z", "minutes": 60}), 201)
    assert ok(client.get(f"{V}/tuning/requests", headers=c))["appointments"][0]["title"] == "Dépôt"
    ok(client.put(etape, headers=tuner, json={"status": "work_in_progress"}))
    avant = wallet(tid)
    ok(client.put(etape, headers=tuner, json={"status": "completed", "final_amount": 1000}))
    assert wallet(tid) == avant - 35000  # 10 % du devis, pas du montant declare
    assert client.put(etape, headers=tuner, json={"status": "completed"}).status_code == 409
    ok(client.post(f"{V}/tuning/requests/{r['id']}/rate", headers=c, json={"rating": 5}))

    photo = f"/api/v1/images/{'a' * 32}.jpg"
    assert NAME.fullmatch(photo.rsplit("/", 1)[1])
    corps = {"project_id": p["id"], "title": "Golf 7", "photos": ["https://pirate.example/x.jpg"]}
    assert client.post(f"{V}/tuner/portfolio", headers=tuner, json=corps).status_code == 422
    e = ok(client.post(f"{V}/tuner/portfolio", headers=tuner, json={**corps, "photos": [photo]}), 201)
    public = f"{V}/tuning/tuners/{tid}/portfolio"
    assert ok(client.get(public, headers=c))["items"] == []
    intrus = otp_login("0613000023", "customer", "Intrus")
    assert client.post(f"{V}/tuning/portfolio/{e['id']}/publish", headers=intrus).status_code == 404
    ok(client.post(f"{V}/tuning/portfolio/{e['id']}/publish", headers=c))
    assert len(ok(client.get(public, headers=c))["items"]) == 1


def test_devis_refuse_libere_la_demande():
    t = pro("0613000024", "tuner", "Atelier Libre")
    approve(t)
    c = otp_login("0613000025", "customer", "Hésitant")
    r = ok(client.post(f"{V}/tuning/requests", headers=c, json={
        "make": "Clio", "model": "4", "year": 2016, "wishes": "Jantes et rabaissement"}), 201)
    ok(client.post(f"{V}/tuner/requests/{r['id']}/quote", headers=t, json={
        "title": "Jantes", "description": "Jantes et ressorts", "amount": 500000, "days": 3}), 201)
    ok(client.post(f"{V}/tuning/requests/{r['id']}/quote/reject", headers=c))
    assert r["id"] in [x["id"] for x in ok(client.get(f"{V}/tuner/requests", headers=t))["open"]]


# ---------- Packs et paiement ----------

def test_pack_actif_seulement_apres_confirmation():
    c = otp_login("0613000030", "customer", "Abonné")
    assert client.post(f"{V}/packs/orders", headers=c, json={"slug": "ifix-solo"}).status_code == 503  # aucun paiement branche
    ok(put_setting("PAYMENT_INSTRUCTIONS", "Virement"))
    assert client.post(f"{V}/packs/orders", headers=c, json={"slug": "seller-business"}).status_code == 404
    o = ok(client.post(f"{V}/packs/orders", headers=c, json={"slug": "ifix-solo"}), 201)["order"]
    assert ok(client.get(f"{V}/packs", headers=c))["active"] is None
    confirmer = f"{V}/admin/platform/pack-orders/{o['id']}/confirm"
    assert client.post(confirmer, headers=c).status_code == 403
    ok(client.post(confirmer, headers=admin_headers()))
    assert client.post(confirmer, headers=admin_headers()).status_code == 409
    etat = ok(client.get(f"{V}/packs", headers=c))
    assert etat["active"]["slug"] == "ifix-solo" and etat["limits"]["ai_sessions"] == 15
    with SessionLocal() as db:
        uid = db.query(User).filter(User.phone == "+212613000030").one().id
        assert db.query(Subscription).filter(Subscription.user_id == uid).count() == 1


def test_carte_cmi_signature_et_montant(monkeypatch):
    monkeypatch.setattr(settings, "CMI_MERCHANT_ID", "600001")
    monkeypatch.setattr(settings, "CMI_STORE_KEY", "cle|magasin\\x")
    monkeypatch.setattr(settings, "CMI_GATEWAY_URL", "https://paiement.example/gate")
    c = otp_login("0613000031", "customer", "Carte")
    r = ok(client.post(f"{V}/packs/orders", headers=c, json={"slug": "ifix-plus", "method": "cmi"}), 201)
    champs = r["redirect"]["fields"]
    assert champs["amount"] == "99.00" and champs["HASH"] == packs.cmi_hash(champs)
    url = f"{V}/packs/cmi/callback"
    actif = lambda: ok(client.get(f"{V}/packs", headers=c))["active"]
    rappel = {"clientid": "600001", "oid": champs["oid"], "amount": "99.00", "currency": "504", "ProcReturnCode": "00"}
    assert client.post(url, data={**rappel, "HASH": "faux"}).text == "FAILURE"
    petit = {**rappel, "amount": "1.00"}
    assert client.post(url, data={**petit, "HASH": packs.cmi_hash(petit)}).text == "FAILURE"
    refus = {**rappel, "ProcReturnCode": "05"}
    assert client.post(url, data={**refus, "HASH": packs.cmi_hash(refus)}).text == "APPROVED"
    assert client.post(f"{V}/packs/cmi/return", follow_redirects=False).status_code == 303
    assert actif() is None
    for _ in range(2):  # un rappel repete n'active qu'une fois
        assert client.post(url, data={**rappel, "HASH": packs.cmi_hash(rappel)}).text == "ACTION=POSTAUTH"
    assert actif()["slug"] == "ifix-plus"


def test_taux_du_pack_jamais_superieur_au_taux_general():
    h = mechanic("0613000032", "Garage Pro")
    buy(h, "mechanic-expert")
    with SessionLocal() as db:
        uid = db.query(User).filter(User.phone == "+212613000032").one().id
        assert platform.commission_percent(db, uid, 10) == 5
        assert platform.commission_percent(db, uid, 3) == 3
        assert platform.commission_percent(db, 999999, 10) == 10


# ---------- IFIX et experts ----------

def test_guides_et_securite():
    assert car_guides.guide("Ma voiture ne démarre plus, j'entends un clic")["slug"] == "battery"
    assert car_guides.guide("J'ai un pneu crevé")["slug"] == "tyre"
    assert car_guides.guide("Ampoule du feu arrière grillée")["slug"] == "bulb"
    assert car_guides.danger("Ampoule du feu arrière grillée") is None
    for danger in ("la pédale de frein est molle", "il y a de la fumée", "ça sent l'essence", "volant qui flotte"):
        assert car_guides.danger(danger), danger


def test_ia_branchee_mais_securite_d_abord(monkeypatch):
    from app.api import ifix_ai
    appels = []

    class Reponse:
        def raise_for_status(self): pass
        def json(self): return {"choices": [{"message": {"content": "Réponse de l'IA"}}]}
    monkeypatch.setattr(settings, "IFIX_LLM_API_KEY", "cle")
    monkeypatch.setattr(ifix_ai.httpx, "post", lambda url, **k: appels.append(url) or Reponse())
    c = otp_login("0613000040", "customer", "Bricoleur")
    r = ok(client.post(f"{V}/ifix/sessions", headers=c, json={"first_message": "Ma batterie est faible le matin"}), 201)
    assert r["reply"] == "Réponse de l'IA" and len(appels) == 1
    r = ok(client.post(f"{V}/ifix/sessions/{r['session_id']}/messages", headers=c, json={"content": "et les freins sont mous"}))
    assert "freinage" in r["reply"] and len(appels) == 1


def test_expert_texte_et_voix():
    c = otp_login("0613000041", "customer", "Salma")
    sujet = {"subject": "Un bruit au démarrage à froid", "vehicle_summary": "Dacia Logan 2019", "category_id": "1"}
    assert client.post(f"{V}/experts/threads", headers=c, json=sujet).status_code == 402  # sans pack
    buy(c, "ifix-solo")
    s = ok(client.post(f"{V}/ifix/sessions", headers=c, json={"first_message": "Bruit au démarrage le matin"}), 201)
    t = ok(client.post(f"{V}/experts/threads", headers=c, json={**sujet, "ai_session_id": s["session_id"]}), 201)["thread"]
    assert client.post(f"{V}/experts/threads", headers=c, json=sujet).status_code == 402  # une seule dans ce pack
    fil = f"{V}/experts/threads/{t['id']}"

    a, b = mechanic("0613000042", "Expert A"), mechanic("0613000043", "Expert B")
    attente = next(x for x in ok(client.get(f"{V}/experts/threads", headers=a))["waiting"] if x["id"] == t["id"])
    assert attente["ai_summary"] is None and "Salma" not in str(attente)
    assert client.get(fil, headers=a).status_code == 404
    ok(client.post(f"{fil}/take", headers=a))
    assert client.post(f"{fil}/take", headers=b).status_code == 409
    assert client.get(fil, headers=b).status_code == 404
    assert ok(client.get(fil, headers=a))["thread"]["ai_summary"]["symptoms_reported"]
    ok(client.post(f"{fil}/messages", headers=a, json={"content": "Envoyez-moi le bruit"}), 201)

    faux = {"file": ("note.webm", b"<script>alert(1)</script>", "audio/webm")}
    assert client.post(f"{fil}/voice", headers=c, files=faux).status_code == 422
    son = b"\x1a\x45\xdf\xa3" + b"\x00" * 8 + b"webm" + b"son-prive" * 20
    m = ok(client.post(f"{fil}/voice", headers=c, files={"file": ("x", son, "audio/webm")}), 201)
    audio = f"{V}/experts/messages/{m['id']}/audio"
    r = client.get(audio, headers=a)
    assert r.content == son and r.headers["content-type"] == "audio/webm"
    assert client.get(audio, headers=b).status_code == 404 and client.get(audio).status_code == 401
    import pathlib
    fichiers = list((pathlib.Path(settings.UPLOAD_DIR) / "voice").iterdir())
    assert len(fichiers) == 1 and b"son-prive" not in fichiers[0].read_bytes()

    pid = ok(client.get(f"{V}/marketplace/provider/me", headers=a))["id"]
    avant = wallet(pid)
    assert client.post(f"{fil}/close", headers=a, json={}).status_code == 403
    ok(client.post(f"{fil}/close", headers=c, json={"rating": 5}))
    assert client.post(f"{fil}/close", headers=c, json={}).status_code == 409
    assert wallet(pid) == avant + settings.EXPERT_FEE_CENTIMES
    assert client.post(f"{fil}/messages", headers=c, json={"content": "encore"}).status_code == 409


def test_conversation_sans_expert_rendue_au_client():
    from datetime import datetime, timedelta
    c = otp_login("0613000044", "customer", "Patient")
    buy(c, "ifix-solo")
    t = ok(client.post(f"{V}/experts/threads", headers=c, json={
        "subject": "Voyant orange allumé depuis hier", "vehicle_summary": "Clio 4"}), 201)["thread"]
    with SessionLocal() as db:
        db.get(ExpertThread, t["id"]).created_at = datetime.utcnow() - timedelta(hours=49)
        db.commit()
        experts.sweep(db)
    assert ok(client.get(f"{V}/experts/threads", headers=c))["quota"]["remaining"] == 1


# ---------- Partenariats ----------

def test_partenariat_mecanicien_vendeur(monkeypatch):
    v, m = pro("0613000050", "seller", "Pièces Rif"), mechanic("0613000051", "Garage Rif")
    approve(v)
    autre = otp_login("0613000053", "customer", "Hors partenariat")
    monkeypatch.setattr(settings, "DEMO_MODE", False)  # sans la derogation de demonstration
    assert client.get(f"{V}/partnerships/discover", headers=v).status_code == 403
    buy(v, "seller-business")
    found = ok(client.get(f"{V}/partnerships/discover?q=Garage Rif", headers=v))["items"]
    pid = next(x["provider_id"] for x in found if x["business_name"] == "Garage Rif")
    client.post(f"{V}/partnerships/invite", headers=v, json={"target_provider_id": pid})
    recu = ok(client.get(f"{V}/partnerships/invitations", headers=m))
    inv = recu["incoming"][0]["id"]
    ok(client.post(f"{V}/partnerships/invitations/{inv}/respond", headers=m, json={"action": "accept"}))
    assert ok(client.get(f"{V}/partnerships/partners", headers=m))["items"][0]["contact"]["phone"] == "+212613000050"

    # Remise partenaire : calculee par le serveur, pour ce mecanicien seulement
    with SessionLocal() as db:
        cat = db.query(ProductCategory).first().id
    p = ok(client.post(f"{V}/seller/products", headers=v, json={
        "name": "Batterie Rif", "sku": "RIF-1", "category_id": cat, "price": 100000, "stock_quantity": 3, "status": "active"}), 201)
    remise = f"{V}/partnerships/partners/{inv}/discount"
    assert client.put(remise, headers=m, json={"percent": 50}).status_code == 404
    ok(client.put(remise, headers=v, json={"percent": 10}))
    panier = {"items": [{"product_id": p["id"], "quantity": 1}], "delivery_mode": "pickup"}
    assert ok(client.post(f"{V}/store/orders/quote", headers=m, json=panier))["total"] == 90000
    assert ok(client.post(f"{V}/store/orders/quote", headers=autre, json=panier))["total"] == 100000


def test_plans_sans_droits_non_vendables():
    with SessionLocal() as db:
        if not db.query(Plan).filter(Plan.slug == "ancien").first():
            db.add(Plan(slug="ancien", audience="client", name="Ancien", price=100, features=["promesse"]))
            db.commit()
    c = otp_login("0613000052", "customer", "Client Plan")
    assert "ancien" not in [p["slug"] for p in ok(client.get(f"{V}/packs", headers=c))["plans"]]


def test_suppression_de_compte():
    c = otp_login("0613000060", "customer", "Au revoir")
    ok(client.post(f"{V}/users/me/delete", headers=c))
    assert client.get(f"{V}/users/me", headers=c).status_code == 401
    with SessionLocal() as db:
        assert not db.query(User).filter(User.phone == "+212613000060").first()
        assert not db.query(User).filter(User.full_name == "Au revoir").first()
    nouveau = otp_login("0613000060", "mechanic", "De retour")  # le numero est libre
    assert ok(client.get(f"{V}/users/me", headers=nouveau))
