"""meeting attendance sessions (every join / leave / rejoin)

Revision ID: 0015
Revises: 0014 (0014_cohorts_section_supervisor)
"""
from alembic import op
import sqlalchemy as sa

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "meeting_attendance_sessions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("meeting_id", sa.Integer(), sa.ForeignKey("meetings.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("joined_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("left_at", sa.DateTime(timezone=True)),
        sa.Column("end_reason", sa.String(12)),
    )
    op.create_index("ix_meeting_attendance_sessions_meeting_id", "meeting_attendance_sessions", ["meeting_id"])
    op.create_index("ix_meeting_attendance_sessions_user_id", "meeting_attendance_sessions", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_meeting_attendance_sessions_user_id", table_name="meeting_attendance_sessions")
    op.drop_index("ix_meeting_attendance_sessions_meeting_id", table_name="meeting_attendance_sessions")
    op.drop_table("meeting_attendance_sessions")
