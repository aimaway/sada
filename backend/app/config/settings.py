"""Configuration unique de l'API, lue depuis l'environnement (ou .env)."""
from typing import Optional

from cryptography.fernet import Fernet
from pydantic import model_validator
from pydantic_settings import BaseSettings

_SECRETS_INTERDITS = ("your-", "test-", "change")


class Settings(BaseSettings):
    # Application
    APP_NAME: str = "TomoBily API"
    APP_VERSION: str = "1.0.0"
    DEBUG: bool = False
    ENVIRONMENT: str = "development"  # development | staging | production
    LOG_LEVEL: str = "INFO"

    # Base de donnees
    DATABASE_URL: str = "postgresql://postgres:postgres@localhost:5432/tomobily"
    DATABASE_POOL_SIZE: int = 5
    DATABASE_MAX_OVERFLOW: int = 10

    # Securite
    SECRET_KEY: str = "your-secret-key-change-in-production"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    # Session apres connexion par SMS (client / mecanicien). Le statut du compte
    # est relu a chaque requete : une suspension reste donc immediate.
    OTP_SESSION_DAYS: int = 7

    # Cle(s) Fernet des donnees chiffrees en base, voir app/core/encryption.py
    DATA_ENCRYPTION_KEY: str = ""
    # Cloudflare Turnstile (anti-robot)
    TURNSTILE_SECRET_KEY: str = ""
    RATE_LIMIT_PER_MINUTE: int = 600
    SMS_DAILY_LIMIT: int = 500  # plafond global : borne la facture en cas d'abus

    UPLOAD_DIR: str = "./uploads"

    CORS_ORIGINS: list[str] = ["http://localhost:5173", "http://localhost:3000"]

    # Demo : codes SMS renvoyes dans la reponse et paiements simules. Desactive par defaut.
    DEMO_MODE: bool = False

    # SMS
    SMS_PROVIDER: str = "twilio"
    TWILIO_ACCOUNT_SID: str = ""
    TWILIO_AUTH_TOKEN: str = ""
    TWILIO_PHONE_NUMBER: str = ""
    SMS_CODE_TTL_SECONDS: int = 300
    SMS_MAX_ATTEMPTS: int = 5
    SMS_RESEND_COOLDOWN_SECONDS: int = 60
    TOTP_ISSUER: str = "TomoBily"

    # WhatsApp / push (non branches)
    WHATSAPP_API_URL: str = "https://graph.facebook.com/v18.0"
    WHATSAPP_ACCESS_TOKEN: str = ""
    WHATSAPP_PHONE_NUMBER_ID: str = ""
    FIREBASE_SERVER_KEY: str = ""
    FIREBASE_PROJECT_ID: str = ""

    # Paiement des packs
    PAYMENT_INSTRUCTIONS: str = ""
    CMI_MERCHANT_ID: str = ""
    CMI_STORE_KEY: str = ""
    CMI_GATEWAY_URL: str = ""
    ORANGE_MONEY_API_KEY: str = ""
    ORANGE_MONEY_MERCHANT_ID: str = ""
    INWI_MONEY_API_KEY: str = ""

    # Interventions
    AUTO_CLOSE_HOURS: int = 24
    AUTO_CLOSE_CHECK_INTERVAL_MINUTES: int = 5
    JOB_COMMISSION_PERCENT: int = 10
    COMMISSION_RATE_PERCENT: Optional[float] = 5.0  # boutique ; None : aucune commission
    TUNING_COMMISSION_PERCENT: int = 10
    EXPERT_FEE_CENTIMES: int = 2500

    # Modules : ouverts en developpement, fermes en production tant que l'admin
    # ne les active pas dans sa console (app/core/platform.py).
    MODULE_STORE: Optional[bool] = None
    MODULE_TUNING: Optional[bool] = None
    MODULE_PARTNERSHIPS: Optional[bool] = None
    MODULE_PACKS: Optional[bool] = None
    MODULE_IFIX: Optional[bool] = None

    SUPPORT_PHONE: str = ""
    SUPPORT_EMAIL: str = ""

    # Autre fournisseur SMS (POST JSON avec un jeton Bearer)
    SMS_HTTP_URL: str = ""
    SMS_HTTP_TOKEN: str = ""
    SMS_HTTP_TO_FIELD: str = "to"
    SMS_HTTP_TEXT_FIELD: str = "message"
    SMS_HTTP_SENDER_FIELD: str = ""
    SMS_SENDER: str = "TomoBily"

    # IFIX AI (moteur de regles local si aucune cle)
    IFIX_LLM_API_KEY: str = ""
    IFIX_LLM_BASE_URL: str = "https://api.openai.com/v1"
    IFIX_LLM_MODEL: str = "gpt-4o-mini"
    IFIX_TRANSCRIBE_MODEL: str = ""
    IFIX_LLM_ENABLED: bool = True

    class Config:
        env_file = ".env"
        case_sensitive = True
        extra = "ignore"

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT == "production"

    @model_validator(mode="after")
    def _refuser_une_production_non_sure(self):
        if self.ENVIRONMENT != "production":
            return self
        erreurs = []
        if len(self.SECRET_KEY) < 32 or self.SECRET_KEY.startswith(_SECRETS_INTERDITS):
            erreurs.append("SECRET_KEY doit etre unique et faire au moins 32 caracteres")
        try:
            keys = [k.strip() for k in self.DATA_ENCRYPTION_KEY.split(",") if k.strip()]
            if not keys:
                raise ValueError
            for k in keys:
                Fernet(k)
        except ValueError:
            erreurs.append("DATA_ENCRYPTION_KEY doit contenir une cle Fernet valide")
        if not self.TURNSTILE_SECRET_KEY:
            erreurs.append("TURNSTILE_SECRET_KEY est requis (anti-robot)")
        if any(o == "*" or not o.startswith("https://") for o in self.CORS_ORIGINS):
            erreurs.append("CORS_ORIGINS ne doit contenir que des adresses https://")
        if self.DEMO_MODE:
            erreurs.append("DEMO_MODE doit etre desactive")
        if self.DEBUG:
            erreurs.append("DEBUG doit etre desactive")
        if self.DATABASE_URL.startswith("sqlite"):
            erreurs.append("DATABASE_URL doit pointer vers PostgreSQL")
        # Le SMS se branche dans la console admin : sans lui, la connexion par telephone repond 502.
        if erreurs:
            raise ValueError("Configuration de production refusee : " + " ; ".join(erreurs))
        return self


settings = Settings()
