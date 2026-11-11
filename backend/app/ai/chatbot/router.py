"""Dedicated API router for the three role-specific AI chatbots."""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.ai.chatbot import service
from app.ai.chatbot.models import ChatAskIn, ChatAskOut, ChatMessageOut, ChatWelcomeOut
from app.db import get_db
from app.deps import get_current_user
from app.models import User

router = APIRouter(prefix="/api/chatbot", tags=["chatbot"])


@router.get("/welcome", response_model=ChatWelcomeOut)
def chatbot_welcome(user: User = Depends(get_current_user)):
    return service.get_welcome(user)


@router.get("/history", response_model=dict)
def chatbot_history(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    items: list[ChatMessageOut] = service.get_history(db, user)
    return {"items": [m.model_dump() for m in items]}


@router.post("/ask", response_model=ChatAskOut)
def chatbot_ask(data: ChatAskIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return service.ask(db, user, data.message)


@router.delete("/history")
def chatbot_clear(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    service.clear_history(db, user)
    return {"ok": True}

