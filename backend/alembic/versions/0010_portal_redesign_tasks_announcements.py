"""profile photo + personal email, CV soft delete, offer decision deadline, announcement targeting/read state,
supervisor submission tasks (created once per supervisor/section, never per student) and student task submissions.

Additive only: new tables and nullable/defaulted columns. No existing data is changed or dropped.

Revision ID: 0010
Revises: 0009
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("student_profiles", sa.Column("photo_stored_name", sa.String(80)))
    op.add_column("student_profiles", sa.Column("personal_email", sa.String(255)))
    op.add_column("cv_documents", sa.Column("deleted_at", sa.DateTime(timezone=True)))
    op.add_column("offers", sa.Column("decision_deadline", sa.Date()))

    op.add_column("announcements", sa.Column("category", sa.String(30), nullable=False, server_default="general"))
    op.add_column("announcements", sa.Column("priority", sa.String(10), nullable=False, server_default="normal"))
    op.add_column("announcements", sa.Column("section_id", sa.Integer(), sa.ForeignKey("sections.id", ondelete="SET NULL")))
    op.add_column("announcements", sa.Column("attachment_stored_name", sa.String(80)))
    op.add_column("announcements", sa.Column("attachment_original_name", sa.String(200)))
    op.create_table(
        "announcement_reads",
        sa.Column("announcement_id", sa.Integer(), sa.ForeignKey("announcements.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("read_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )

    op.create_table(
        "submission_tasks",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("supervisor_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False, index=True),
        sa.Column("section_id", sa.Integer(), sa.ForeignKey("sections.id", ondelete="SET NULL")),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text()),
        sa.Column("category", sa.String(30), nullable=False, server_default="weekly_log"),
        sa.Column("allowed_types", postgresql.JSONB(), nullable=False),
        sa.Column("max_mb", sa.Integer(), nullable=False, server_default="10"),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default="open"),  # open | closed (manual)
        sa.Column("student_extensions", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("attachment_stored_name", sa.String(80)),
        sa.Column("attachment_original_name", sa.String(200)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "task_submissions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("task_id", sa.Integer(), sa.ForeignKey("submission_tasks.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("student_id", sa.Integer(), sa.ForeignKey("student_profiles.user_id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("is_current", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("stored_name", sa.String(80), nullable=False, unique=True),
        sa.Column("original_name", sa.String(200), nullable=False),
        sa.Column("file_kind", sa.String(10), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("comment", sa.String(1000)),
        sa.Column("status", sa.String(20), nullable=False, server_default="submitted"),  # submitted|late|reviewed|needs_revision
        sa.Column("feedback", sa.Text()),
        sa.Column("reviewed_by", sa.Integer(), sa.ForeignKey("users.id")),
        sa.Column("reviewed_at", sa.DateTime(timezone=True)),
        sa.Column("submitted_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("uq_task_submission_current", "task_submissions", ["task_id", "student_id"], unique=True,
                    postgresql_where=sa.text("is_current"))


def downgrade() -> None:
    op.drop_index("uq_task_submission_current", table_name="task_submissions")
    op.drop_table("task_submissions")
    op.drop_table("submission_tasks")
    op.drop_table("announcement_reads")
    for c in ("attachment_original_name", "attachment_stored_name", "section_id", "priority", "category"):
        op.drop_column("announcements", c)
    op.drop_column("offers", "decision_deadline")
    op.drop_column("cv_documents", "deleted_at")
    op.drop_column("student_profiles", "personal_email")
    op.drop_column("student_profiles", "photo_stored_name")
