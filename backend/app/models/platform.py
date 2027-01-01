"""Reglages de la plateforme, commandes de packs et conversations avec un mecanicien expert."""
from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.sql import func

from app.core.encryption import EncryptedJSON, EncryptedText
from app.database import Base


class PlatformSetting(Base):
    """Valeur saisie dans la console admin. Chiffree ; remplace la variable d'environnement."""
    __tablename__ = "platform_settings"

    key = Column(String(80), primary_key=True)
    value = Column(EncryptedText, nullable=False)
    updated_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class PackOrder(Base):
    __tablename__ = "pack_orders"

    id = Column(Integer, primary_key=True)
    reference = Column(String(40), unique=True, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    plan_id = Column(Integer, ForeignKey("plans.id"), nullable=False)
    amount = Column(Integer, nullable=False)  # centimes, prix fige a la commande
    method = Column(String(20), nullable=False)  # manual | cmi
    status = Column(String(20), nullable=False, default="pending", index=True)  # pending | paid | cancelled
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    paid_at = Column(DateTime(timezone=True), nullable=True)
    confirmed_by = Column(Integer, ForeignKey("users.id"), nullable=True)


class ExpertThread(Base):
    __tablename__ = "expert_threads"

    id = Column(Integer, primary_key=True)
    customer_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    provider_id = Column(Integer, ForeignKey("provider_profiles.id"), nullable=True, index=True)
    category_id = Column(String(50), nullable=True)
    vehicle_summary = Column(String(200), nullable=True)
    subject = Column(EncryptedText, nullable=False)
    ai_summary = Column(EncryptedJSON, nullable=True)  # seulement si le client l'a coche
    status = Column(String(20), nullable=False, default="open", index=True)  # open|active|closed|cancelled
    expert_paid = Column(Integer, nullable=False, default=0)  # centimes credites au mecanicien
    rating = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    last_activity_at = Column(DateTime(timezone=True), server_default=func.now())
    closed_at = Column(DateTime(timezone=True), nullable=True)


class ExpertMessage(Base):
    __tablename__ = "expert_messages"
    __table_args__ = (UniqueConstraint("audio_name", name="uq_expert_audio"),)

    id = Column(Integer, primary_key=True)
    thread_id = Column(Integer, ForeignKey("expert_threads.id"), nullable=False, index=True)
    sender_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    content = Column(EncryptedText, nullable=True)
    audio_name = Column(String(60), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
