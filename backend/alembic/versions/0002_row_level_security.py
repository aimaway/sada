"""Row Level Security sur toutes les tables.

L'API se connecte avec le role proprietaire et verifie elle-meme les droits. RLS sans
politique ferme la base a tout autre role : compte de lecture oublie, ou roles publics
"anon" / "authenticated" si la base est hebergee chez Supabase.

Toute migration qui cree une table doit y activer RLS (verifie par tests/test_securite.py).
"""
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

SQL = """
DO $$
DECLARE t record; r text;
BEGIN
  FOR t IN SELECT schemaname, tablename FROM pg_tables WHERE schemaname = current_schema() LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', t.schemaname, t.tablename);
    EXECUTE format('REVOKE ALL ON %I.%I FROM PUBLIC', t.schemaname, t.tablename);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON %I.%I FROM %I', t.schemaname, t.tablename, r);
      END IF;
    END LOOP;
  END LOOP;
END $$;
"""


def upgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute(SQL)


def downgrade() -> None:
    raise RuntimeError("Desactivation de RLS refusee.")
