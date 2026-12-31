"""Schema initial, cree depuis les modeles SQLAlchemy.

Les evolutions suivantes doivent etre de vraies migrations :
    alembic revision --autogenerate -m "description"
"""
from alembic import op

from app.database import Base
import app.models  # noqa: F401
import app.models.global_config  # noqa: F401
import app.api.ifix_ai  # noqa: F401  (tables ai_sessions, ai_messages, ifix_consent_audit)

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    Base.metadata.create_all(bind=op.get_bind())


def downgrade() -> None:
    raise RuntimeError("Suppression du schema initial refusee : restaurez une sauvegarde.")
