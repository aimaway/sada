"""Espaces des profils : reglages, fichiers prives, portefeuille, stages des preparateurs."""
import importlib.util
import pathlib

import sqlalchemy as sa
from alembic import op

from app.models.workspace import UserFile, UserSection, WalletEntry

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if "stage" not in {c["name"] for c in sa.inspect(bind).get_columns("tuning_services")}:
        op.add_column("tuning_services", sa.Column("stage", sa.JSON(), nullable=True))
    for model in (UserSection, UserFile, WalletEntry):
        model.__table__.create(bind, checkfirst=True)
    if bind.dialect.name == "postgresql":
        source = pathlib.Path(__file__).with_name("0002_row_level_security.py")
        spec = importlib.util.spec_from_file_location("rls0002", source)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        op.execute(module.SQL)


def downgrade() -> None:
    raise RuntimeError("Suppression des espaces refusee.")
