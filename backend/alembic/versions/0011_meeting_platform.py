"""built-in meeting platform: rooms, participants, chat

Revision ID: 0011
Revises: 0010
"""
from alembic import op
import sqlalchemy as sa

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("meetings", "student_id", existing_type=sa.Integer(), nullable=True)
    op.add_column("meetings", sa.Column("section_id", sa.Integer(), sa.ForeignKey("sections.id", ondelete="SET NULL"), nullable=True))
    op.add_column("meetings", sa.Column("room_name", sa.String(64), nullable=True))
    op.create_unique_constraint("uq_meetings_room_name", "meetings", ["room_name"])
    op.add_column("meetings", sa.Column("waiting_room", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("meetings", sa.Column("locked", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("meetings", sa.Column("allow_screen_share", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("meetings", sa.Column("allow_chat", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("meetings", sa.Column("started_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("meetings", sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True))
    op.alter_column("meetings", "provider", existing_type=sa.String(10), server_default="internsync")
    # Existing 1:1 meetings become participant rows (below) so the new access rule covers old records too.
    from app.db import Base
    import app.models  # noqa: F401
    bind = op.get_bind()
    for name in ("meeting_participants", "meeting_messages"):
        Base.metadata.tables[name].create(bind, checkfirst=True)
    op.execute("""
        INSERT INTO meeting_participants (meeting_id, user_id, role, status, hand_raised, attended)
        SELECT id, organizer_id, 'host', 'admitted', false, false FROM meetings WHERE student_id IS NOT NULL
        ON CONFLICT DO NOTHING
    """)
    op.execute("""
        INSERT INTO meeting_participants (meeting_id, user_id, role, status, hand_raised, attended)
        SELECT id, student_id, 'participant', 'invited', false, false FROM meetings WHERE student_id IS NOT NULL
        ON CONFLICT DO NOTHING
    """)


def downgrade() -> None:
    op.drop_table("meeting_messages")
    op.drop_table("meeting_participants")
    for c in ("ended_at", "started_at", "allow_chat", "allow_screen_share", "locked", "waiting_room"):
        op.drop_column("meetings", c)
    op.drop_constraint("uq_meetings_room_name", "meetings", type_="unique")
    op.drop_column("meetings", "room_name")
    op.drop_column("meetings", "section_id")
    op.alter_column("meetings", "provider", existing_type=sa.String(10), server_default="teams")
