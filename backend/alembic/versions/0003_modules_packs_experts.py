"""Connecteurs, packs et conversations expertes."""
import importlib.util

import sqlalchemy as sa
from alembic import op
from sqlalchemy.orm import Session

from app.models.platform import ExpertMessage, ExpertThread, PackOrder, PlatformSetting

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        # La valeur ajoutee n'est utilisable qu'apres validation de la transaction.
        with op.get_context().autocommit_block():
            op.execute("ALTER TYPE planaudience ADD VALUE IF NOT EXISTS 'TUNER'")
    bind = op.get_bind()
    # 0001 cree le schema depuis les modeles : sur une base neuve, tout existe deja.
    if "limits" not in {c["name"] for c in sa.inspect(bind).get_columns("plans")}:
        op.add_column("plans", sa.Column("limits", sa.JSON(), nullable=True))
    for model in (PlatformSetting, PackOrder, ExpertThread, ExpertMessage):
        model.__table__.create(bind, checkfirst=True)
    if bind.dialect.name == "postgresql":
        op.execute(_rls())
    from app.core.platform import seed_catalog
    seed_catalog(Session(bind=bind))


def _rls() -> str:
    import pathlib
    source = pathlib.Path(__file__).with_name("0002_row_level_security.py")
    spec = importlib.util.spec_from_file_location("rls0002", source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.SQL


def downgrade() -> None:
    raise RuntimeError("Suppression des packs et des conversations refusee.")
