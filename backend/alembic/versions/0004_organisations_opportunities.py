"""organisations and opportunities (SRS Module 3)

Revision ID: 0004
Revises: 0003
Create Date: 2026-11-04
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "organisations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("normalized_name", sa.String(200), nullable=False),
        sa.Column("website_url", sa.String(2048)),
        sa.Column("careers_url", sa.String(2048)),
        sa.Column("description", sa.Text()),
        sa.Column("industry", sa.String(100)),
        sa.Column("city", sa.String(100)),
        sa.Column("country", sa.String(100)),
        sa.Column("source_type", sa.String(20), nullable=False, server_default="manual"),
        sa.Column("verification_status", sa.String(20), nullable=False, server_default="unverified"),
        sa.Column("verified_by", sa.Integer(), sa.ForeignKey("users.id")),
        sa.Column("verified_at", sa.DateTime(timezone=True)),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_organisations_normalized_name", "organisations", ["normalized_name"], unique=True)
    op.create_table(
        "opportunities",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("organisation_id", sa.Integer(), sa.ForeignKey("organisations.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("normalized_title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text()),
        sa.Column("required_skills", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("preferred_skills", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("domain", sa.String(100)),
        sa.Column("work_mode", sa.String(10), nullable=False, server_default="unknown"),
        sa.Column("duration_weeks", sa.Integer()),
        sa.Column("location", sa.String(150)),
        sa.Column("stipend", sa.String(100)),
        sa.Column("application_deadline", sa.Date()),
        sa.Column("application_method", sa.String(10), nullable=False, server_default="external"),
        sa.Column("application_url", sa.String(2048)),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending_review"),
        sa.Column("source_name", sa.String(50), nullable=False, server_default="manual"),
        sa.Column("external_source_id", sa.String(100)),
        sa.Column("last_verified_at", sa.DateTime(timezone=True)),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("work_mode in ('onsite','remote','hybrid','unknown')", name="ck_opp_work_mode"),
        sa.CheckConstraint("application_method in ('internal','external')", name="ck_opp_method"),
    )
    op.create_index("ix_opportunities_organisation_id", "opportunities", ["organisation_id"])
    op.create_index("ix_opportunities_status", "opportunities", ["status"])
    op.create_index("uq_opportunity_org_title_live", "opportunities", ["organisation_id", "normalized_title"],
                    unique=True, postgresql_where=sa.text("status <> 'archived'"))


def downgrade() -> None:
    op.drop_table("opportunities")
    op.drop_table("organisations")
