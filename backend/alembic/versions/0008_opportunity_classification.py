"""opportunity type + classification (external discovery)

Revision ID: 0008
Revises: 0007
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("opportunities", sa.Column("opportunity_type", sa.String(20), nullable=True))
    op.add_column("opportunities", sa.Column("classification", postgresql.JSONB(), nullable=True))
    op.create_index("uq_opportunity_source_ext_id", "opportunities", ["source_name", "external_source_id"], unique=True,
                    postgresql_where=sa.text("external_source_id IS NOT NULL"))


def downgrade() -> None:
    op.drop_index("uq_opportunity_source_ext_id", table_name="opportunities")
    op.drop_column("opportunities", "classification")
    op.drop_column("opportunities", "opportunity_type")
