"""AI assistant: multiple conversations per user

Revision ID: 0012
Revises: 0011
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "chat_conversations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(120), nullable=False, server_default="New conversation"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_chat_conv_user", "chat_conversations", ["user_id", "updated_at"])
    op.add_column("chat_messages", sa.Column("conversation_id", sa.Integer(), sa.ForeignKey("chat_conversations.id", ondelete="CASCADE"), nullable=True))
    op.add_column("chat_messages", sa.Column("meta", postgresql.JSONB(), nullable=True))
    op.create_index("ix_chat_conversation", "chat_messages", ["conversation_id", "id"])
    # Keep existing history: one conversation per user that already has messages.
    op.execute("""
        INSERT INTO chat_conversations (user_id, title, created_at, updated_at)
        SELECT user_id, 'Previous conversation', MIN(created_at), MAX(created_at) FROM chat_messages GROUP BY user_id
    """)
    op.execute("""
        UPDATE chat_messages m SET conversation_id = c.id
        FROM chat_conversations c WHERE c.user_id = m.user_id AND m.conversation_id IS NULL
    """)


def downgrade() -> None:
    op.drop_index("ix_chat_conversation", table_name="chat_messages")
    op.drop_column("chat_messages", "meta")
    op.drop_column("chat_messages", "conversation_id")
    op.drop_table("chat_conversations")
