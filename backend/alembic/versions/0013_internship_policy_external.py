"""strict internship policy fields on opportunities + sync run statistics

Revision ID: 0013
Revises: 0012
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("opportunities", sa.Column("duration_status", sa.String(15), nullable=False, server_default="unverified"))
    op.add_column("opportunities", sa.Column("duration_basis", sa.Text()))
    op.add_column("opportunities", sa.Column("duration_source", sa.String(20)))
    op.add_column("opportunities", sa.Column("eligibility_status", sa.String(15), nullable=False, server_default="unknown"))
    op.add_column("opportunities", sa.Column("eligibility_note", sa.String(400)))
    # Existing records that already carry a 6-8 week value were entered/checked by the Coordinator: keep them visible.
    op.execute("UPDATE opportunities SET duration_status='verified', duration_source='coordinator', "
               "duration_basis='Duration entered before the strict policy was introduced' "
               "WHERE duration_weeks BETWEEN 6 AND 8")
    op.create_index("ix_opportunities_visibility", "opportunities", ["status", "duration_status"])
    op.add_column("sync_runs", sa.Column("stats", postgresql.JSONB()))


def downgrade() -> None:
    op.drop_column("sync_runs", "stats")
    op.drop_index("ix_opportunities_visibility", table_name="opportunities")
    for c in ("eligibility_note", "eligibility_status", "duration_source", "duration_basis", "duration_status"):
        op.drop_column("opportunities", c)
