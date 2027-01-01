"""Chiffrement des colonnes sensibles (AES via Fernet).

DATA_ENCRYPTION_KEY accepte plusieurs cles separees par des virgules : la premiere
chiffre, toutes dechiffrent. Pour changer de cle, placer la nouvelle en tete.
Perdre ces cles rend les donnees illisibles : les sauvegarder a part de la base.
"""
import base64
import hashlib
import json

from cryptography.fernet import Fernet, MultiFernet
from sqlalchemy import Text
from sqlalchemy.types import TypeDecorator

from app.config import settings


def _build() -> MultiFernet:
    keys = [k.strip() for k in settings.DATA_ENCRYPTION_KEY.split(",") if k.strip()]
    if not keys:  # developpement uniquement
        keys = [base64.urlsafe_b64encode(hashlib.sha256(settings.SECRET_KEY.encode()).digest()).decode()]
    return MultiFernet([Fernet(k) for k in keys])


_box = _build()


def encrypt(value: str) -> str:
    return _box.encrypt(value.encode()).decode()


def decrypt(token: str) -> str:
    return _box.decrypt(token.encode()).decode()


def encrypt_bytes(data: bytes) -> bytes:
    return _box.encrypt(data)


def decrypt_bytes(token: bytes) -> bytes:
    return _box.decrypt(token)


class EncryptedText(TypeDecorator):
    impl = Text
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return None if value is None else encrypt(value)

    def process_result_value(self, value, dialect):
        return None if value is None else decrypt(value)


class EncryptedJSON(TypeDecorator):
    impl = Text
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return None if value is None else encrypt(json.dumps(value, ensure_ascii=False))

    def process_result_value(self, value, dialect):
        return None if value is None else json.loads(decrypt(value))
