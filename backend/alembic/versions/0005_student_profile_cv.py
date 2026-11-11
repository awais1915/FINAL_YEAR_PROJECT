"""student preferences, CV documents and extractions (SRS Module 2)

Revision ID: 0005
Revises: 0004
Create Date: 2026-11-04
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("student_profiles", sa.Column("preferences", postgresql.JSONB(), nullable=True))
    op.create_table(
        "cv_documents",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("student_id", sa.Integer(), sa.ForeignKey("student_profiles.user_id", ondelete="CASCADE"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("original_name", sa.String(200), nullable=False),
        sa.Column("stored_name", sa.String(80), nullable=False, unique=True),
        sa.Column("file_kind", sa.String(10), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("is_current", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("uploaded_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("student_id", "version", name="uq_cv_student_version"),
    )
    op.create_index("ix_cv_documents_student_id", "cv_documents", ["student_id"])
    op.create_index("uq_one_current_cv", "cv_documents", ["student_id"], unique=True, postgresql_where=sa.text("is_current"))
    op.create_table(
        "cv_extractions",
        sa.Column("cv_id", sa.Integer(), sa.ForeignKey("cv_documents.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("extracted", postgresql.JSONB(), nullable=False),
        sa.Column("confirmed", postgresql.JSONB()),
        sa.Column("confirmed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("cv_extractions")
    op.drop_table("cv_documents")
    op.drop_column("student_profiles", "preferences")
