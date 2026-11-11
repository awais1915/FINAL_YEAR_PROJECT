"""Chatbot orchestration service: rate limiting, access verification, live DB context, generation, memory, and auditing."""
from __future__ import annotations

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.ai.chatbot.context_builder import build_context
from app.ai.chatbot.models import ChatAskOut, ChatMessageOut, ChatWelcomeOut
from app.ai.chatbot.permissions import check_rate_limit, evaluate_query_access, sanitize_untrusted_text
from app.ai.chatbot.prompts import WELCOME
from app.ai.chatbot.response_generator import generate_response
from app.audit import audit
from app.models import ChatMessage, User


def get_welcome(user: User) -> ChatWelcomeOut:
    cfg = WELCOME[user.role]
    return ChatWelcomeOut(
        role=user.role.value,
        assistant_name=cfg["assistant_name"],
        welcome=cfg["welcome"],
        suggestions=cfg["suggestions"],
    )


def get_history(db: Session, user: User, limit: int = 50) -> list[ChatMessageOut]:
    rows = db.scalars(
        select(ChatMessage)
        .where(ChatMessage.user_id == user.id)
        .order_by(ChatMessage.id.desc())
        .limit(limit)
    ).all()
    return [
        ChatMessageOut(id=r.id, sender=r.sender, content=r.content, created_at=r.created_at)
        for r in reversed(rows)
    ]


def clear_history(db: Session, user: User) -> None:
    db.execute(delete(ChatMessage).where(ChatMessage.user_id == user.id))
    audit(db, user, "chatbot.clear_history", "chat_messages", user.id)
    db.commit()


def ask(db: Session, user: User, raw_message: str) -> ChatAskOut:
    """Process one chat message using fresh server-verified identity, role, and permitted DB records."""
    check_rate_limit(user.id)
    access = evaluate_query_access(db, user, raw_message)
    clean_q = sanitize_untrusted_text(raw_message, 500)

    db.add(ChatMessage(user_id=user.id, sender="user", content=clean_q or raw_message[:500]))
    db.flush()

    if not access.allowed:
        reply = access.reason or "Access denied."
        bot_msg = ChatMessage(user_id=user.id, sender="assistant", content=reply)
        db.add(bot_msg)
        db.flush()
        audit(db, user, "chatbot.denied", "chatbot", user.id, {"role": user.role.value})
        db.commit()
        return ChatAskOut(
            reply=reply,
            role=user.role.value,
            intent="denied",
            denied=True,
            sources=[],
            message_id=bot_msg.id,
        )

    intent, ctx, sources = build_context(db, user, raw_message, access)
    reply = generate_response(user.role, intent, raw_message, ctx)
    bot_msg = ChatMessage(user_id=user.id, sender="assistant", content=reply)
    db.add(bot_msg)
    db.flush()
    if access.target_student_id or access.target_supervisor_id:
        audit(
            db,
            user,
            "chatbot.lookup",
            "chatbot",
            user.id,
            {"intent": intent, "student_id": access.target_student_id, "supervisor_id": access.target_supervisor_id},
        )
    db.commit()
    return ChatAskOut(
        reply=reply,
        role=user.role.value,
        intent=intent,
        denied=False,
        sources=sources,
        message_id=bot_msg.id,
    )

