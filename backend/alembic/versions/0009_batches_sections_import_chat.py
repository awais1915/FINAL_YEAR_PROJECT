"""batches, sections, section history, import runs, supervisor capacity, assignment source, chat history

Additive only: new tables and nullable/defaulted columns. No existing data is changed or dropped.

Revision ID: 0009
Revises: 0008
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "batches",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(60), nullable=False, unique=True),
        sa.Column("term", sa.String(30)),
        sa.Column("year", sa.Integer()),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "sections",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("session_id", sa.Integer(), sa.ForeignKey("academic_sessions.id"), nullable=False),
        sa.Column("batch_id", sa.Integer(), sa.ForeignKey("batches.id", ondelete="SET NULL")),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("capacity", sa.Integer()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("session_id", "name", name="uq_section_session_name"),
    )
    op.create_index("ix_sections_session_id", "sections", ["session_id"])
    op.add_column("registrations", sa.Column("batch_id", sa.Integer(), sa.ForeignKey("batches.id", ondelete="SET NULL")))
    op.add_column("registrations", sa.Column("section_id", sa.Integer(), sa.ForeignKey("sections.id", ondelete="SET NULL")))
    op.create_index("ix_registrations_batch_id", "registrations", ["batch_id"])
    op.create_index("ix_registrations_section_id", "registrations", ["section_id"])
    op.create_table(
        "section_moves",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("registration_id", sa.Integer(), sa.ForeignKey("registrations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("from_section_id", sa.Integer()),
        sa.Column("to_section_id", sa.Integer()),
        sa.Column("actor_id", sa.Integer(), sa.ForeignKey("users.id")),
        sa.Column("reason", sa.String(200)),
        sa.Column("at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_section_moves_registration_id", "section_moves", ["registration_id"])
    op.create_table(
        "import_runs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("actor_id", sa.Integer(), sa.ForeignKey("users.id")),
        sa.Column("kind", sa.String(20), nullable=False, server_default="students"),
        sa.Column("filename", sa.String(200), nullable=False),
        sa.Column("status", sa.String(15), nullable=False),
        sa.Column("total", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("valid", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("invalid", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("linked", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("summary", postgresql.JSONB()),
        sa.Column("errors", postgresql.JSONB()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.add_column("supervisor_profiles", sa.Column("max_students", sa.Integer()))
    op.add_column("supervisor_assignments", sa.Column("source", sa.String(10), nullable=False, server_default="manual"))
    op.create_table(
        "chat_messages",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sender", sa.String(10), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_chat_user_id", "chat_messages", ["user_id", "id"])


def downgrade() -> None:
    op.drop_index("ix_chat_user_id", table_name="chat_messages")
    op.drop_table("chat_messages")
    op.drop_column("supervisor_assignments", "source")
    op.drop_column("supervisor_profiles", "max_students")
    op.drop_table("import_runs")
    op.drop_index("ix_section_moves_registration_id", table_name="section_moves")
    op.drop_table("section_moves")
    op.drop_index("ix_registrations_section_id", table_name="registrations")
    op.drop_index("ix_registrations_batch_id", table_name="registrations")
    op.drop_column("registrations", "section_id")
    op.drop_column("registrations", "batch_id")
    op.drop_index("ix_sections_session_id", table_name="sections")
    op.drop_table("sections")
    op.drop_table("batches")

