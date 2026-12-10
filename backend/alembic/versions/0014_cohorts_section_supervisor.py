"""student academic_cohort, supervisor phone, section supervisor_id with uniqueness per internship batch

Revision ID: 0014
Revises: 0013
"""
from alembic import op
import sqlalchemy as sa

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("student_profiles", sa.Column("academic_cohort", sa.String(60), nullable=True))
    op.add_column("supervisor_profiles", sa.Column("phone", sa.String(30), nullable=True))
    op.add_column("sections", sa.Column("supervisor_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True))
    op.create_index("ix_sections_supervisor_id", "sections", ["supervisor_id"])
    op.create_index(
        "uq_section_batch_supervisor",
        "sections",
        ["batch_id", "supervisor_id"],
        unique=True,
        postgresql_where=sa.text("batch_id IS NOT NULL AND supervisor_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_section_batch_supervisor", table_name="sections")
    op.drop_index("ix_sections_supervisor_id", table_name="sections")
    op.drop_column("sections", "supervisor_id")
    op.drop_column("supervisor_profiles", "phone")
    op.drop_column("student_profiles", "academic_cohort")
