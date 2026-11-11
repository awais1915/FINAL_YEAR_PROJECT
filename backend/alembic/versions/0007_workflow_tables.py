"""workflow tables: applications, offers, placements, logs, reports, meetings, evaluations, notifications,
announcements, resources, issues, external sources.

The tables are created from the SQLAlchemy model definitions (checkfirst) so the migration cannot drift from the
models. Revision 0007 therefore depends on the model code at this release; later changes get new revisions.

Revision ID: 0007
Revises: 0006
"""
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None

TABLES = ["applications", "application_history", "external_application_claims", "offers", "placements", "activity_logs",
          "progress_reports", "meetings", "meeting_action_items", "evaluations", "notifications", "announcements",
          "resources", "issue_reports", "external_sources", "sync_runs"]


def upgrade() -> None:
    from app.db import Base
    import app.models  # noqa: F401  (registers all tables)
    bind = op.get_bind()
    for name in TABLES:
        Base.metadata.tables[name].create(bind, checkfirst=True)


def downgrade() -> None:
    for name in reversed(TABLES):
        op.drop_table(name)
