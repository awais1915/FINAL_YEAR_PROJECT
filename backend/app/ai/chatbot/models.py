"""Pydantic schemas for the role-scoped AI chatbot."""
from __future__ import annotations

from datetime import datetime
from pydantic import BaseModel, Field


class ChatAskIn(BaseModel):
    message: str = Field(min_length=1, max_length=2000)


class ChatMessageOut(BaseModel):
    id: int
    sender: str
    content: str
    created_at: datetime


class ChatAskOut(BaseModel):
    reply: str
    role: str
    intent: str
    denied: bool = False
    sources: list[str] = Field(default_factory=list)
    message_id: int | None = None


class ChatWelcomeOut(BaseModel):
    role: str
    assistant_name: str
    welcome: str
    suggestions: list[str]

