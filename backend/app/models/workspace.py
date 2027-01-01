"""Espace de chaque profil : reglages, fichiers prives et mouvements du portefeuille."""
from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.sql import func

from app.core.encryption import EncryptedJSON
from app.database import Base


class UserSection(Base):
    """Un ecran de reglages (garage, adresses, horaires...). Contenu chiffre, valide par l'API."""
    __tablename__ = "user_sections"
    __table_args__ = (UniqueConstraint("user_id", "key", name="uq_user_section"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    key = Column(String(40), nullable=False)
    data = Column(EncryptedJSON, nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class UserFile(Base):
    """Piece d'identite, assurance... Chiffree, lisible par son proprietaire et l'admin seulement."""
    __tablename__ = "user_files"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    kind = Column(String(40), nullable=False)
    name = Column(String(60), nullable=False, unique=True)
    status = Column(String(20), nullable=False, default="private", index=True)  # private|pending|verified|rejected
    note = Column(String(300), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class WalletEntry(Base):
    __tablename__ = "wallet_entries"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    amount = Column(Integer, nullable=False)  # centimes, signe
    kind = Column(String(20), nullable=False)  # commission | credit | top_up | payout
    label = Column(String(200), nullable=False)
    status = Column(String(20), nullable=False, default="done", index=True)  # done | pending | refused
    method = Column(String(40), nullable=True)
    reference = Column(String(40), nullable=True, unique=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    decided_by = Column(Integer, ForeignKey("users.id"), nullable=True)
