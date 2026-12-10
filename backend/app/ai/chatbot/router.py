"""API for the three role-specific AI assistants. One router, one service: the Chat page and the floating widget both use it."""
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.ai.chatbot import service
from app.ai.chatbot.models import (ChatAskIn, ChatAskOut, ChatStatusOut, ChatWelcomeOut, ConversationOut, ConversationRename)
from app.db import get_db
from app.deps import get_current_user
from app.models import User

router = APIRouter(prefix="/api/chatbot", tags=["chatbot"])


@router.get("/welcome", response_model=ChatWelcomeOut)
def chatbot_welcome(user: User = Depends(get_current_user)):
    return service.get_welcome(user)


@router.get("/status", response_model=ChatStatusOut)
def chatbot_status(check: bool = Query(False), user: User = Depends(get_current_user)):
    """check=true performs a live (cached 20 s) reachability check of the configured model service."""
    return service.get_status(user, check=check)


@router.get("/conversations", response_model=dict)
def conversations(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {"items": [c.model_dump() for c in service.list_conversations(db, user)]}


@router.post("/conversations", response_model=ConversationOut, status_code=201)
def new_conversation(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.create_conversation(db, user)


@router.patch("/conversations/{cid}", response_model=ConversationOut)
def rename(cid: int, data: ConversationRename, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.rename_conversation(db, user, cid, data.title)


@router.delete("/conversations/{cid}")
def remove(cid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    service.delete_conversation(db, user, cid)
    return {"ok": True}


@router.get("/conversations/{cid}/messages", response_model=dict)
def messages(cid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {"items": [m.model_dump() for m in service.get_messages(db, user, cid)]}


@router.post("/ask", response_model=ChatAskOut)
def ask(data: ChatAskIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.ask(db, user, data.message, data.conversation_id)


# Legacy single-history endpoints (kept so older clients keep working)
@router.get("/history", response_model=dict)
def history(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {"items": [m.model_dump() for m in service.latest_history(db, user)]}


@router.delete("/history")
def clear(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    service.clear_all(db, user)
    return {"ok": True}
