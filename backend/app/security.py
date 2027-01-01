"""Sécurité applicative : TOTP (Google Authenticator), codes SMS hachés, chiffrement au repos.

- pyotp pour un TOTP standard RFC 6238 (compatible Google Authenticator).
- Les codes SMS sont stockés HACHÉS (sha256) avec expiration + compteur de tentatives.
- Le secret TOTP est chiffré au repos (DATA_ENCRYPTION_KEY) et n'est JAMAIS
  exposé par les API de profil ; il n'est visible qu'une seule fois pendant l'enrôlement.
"""
import hashlib
import hmac
import secrets
import time

import pyotp

from app.config import settings
from app.core.encryption import decrypt, encrypt


encrypt_secret, decrypt_secret = encrypt, decrypt


def generate_totp_secret() -> str:
    return pyotp.random_base32()


def totp_provisioning_uri(secret: str, account_label: str) -> str:
    """URI otpauth:// standard (à encoder en QR code côté client)."""
    return pyotp.TOTP(secret).provisioning_uri(name=account_label, issuer_name="TomoBily")


def verify_totp(secret: str, code: str, last_counter: int | None = None):
    """Vérifie un code TOTP avec fenêtre de tolérance + anti-rejeu.

    Retourne (ok, new_counter). Un code déjà consommé (counter <= last_counter)
    est rejeté même s'il est encore dans la fenêtre de validité.
    """
    totp = pyotp.TOTP(secret)
    code = str(code).strip()
    current = int(time.time()) // totp.interval
    # ±1 pas (30 s) de tolérance d'horloge ; on retient le pas du code reçu,
    # pas l'heure courante, pour qu'un même code ne serve jamais deux fois.
    for counter in (current - 1, current, current + 1):
        if secrets.compare_digest(totp.generate_otp(counter), code):
            if last_counter is not None and counter <= int(last_counter):
                return False, last_counter
            return True, counter
    return False, last_counter


def hash_sms_code(code: str) -> str:
    # HMAC : un simple sha256 de 6 chiffres se retrouve instantanement si la base fuit.
    return hmac.new(settings.SECRET_KEY.encode(), code.encode(), hashlib.sha256).hexdigest()


def generate_sms_code() -> str:
    """Code numérique 6 chiffres cryptographiquement sûr (jamais hardcodé)."""
    return f"{secrets.randbelow(1_000_000):06d}"
