from sqlalchemy.orm import Session

from app.models import AuditLog, User


def audit(db: Session, actor: User | None, action: str, entity: str | None = None,
          entity_id: str | int | None = None, detail: dict | None = None) -> None:
    """Add an audit row to the caller's transaction (so it commits or rolls back with the change)."""
    db.add(AuditLog(
        actor_id=actor.id if actor else None,
        actor_role=actor.role.value if actor else None,
        action=action, entity=entity,
        entity_id=str(entity_id) if entity_id is not None else None,
        detail=detail,
    ))

