"""Pydantic schemas for the role-scoped AI chatbot."""
from __future__ import annotations

from datetime import datetime
from pydantic import BaseModel, Field

from app.validation import TRIMMED


class ChatAskIn(BaseModel):
    model_config = TRIMMED
    message: str = Field(min_length=1, max_length=2000)
    conversation_id: int | None = None      # omitted = start a new conversation (ownership is always re-checked on the server)


class ChatMessageOut(BaseModel):
    id: int
    sender: str
    content: str
    created_at: datetime
    meta: dict | None = None


class ProviderStatus(BaseModel):
    name: str                       # ollama | openai_compatible | none
    model: str
    status: str                     # used | unconfigured | unavailable | rate_limited | model_missing | auth | error | not_used
    message: str | None = None
    is_local: bool = False


class Citation(BaseModel):
    title: str
    section: str
    page: int | None = None
    kind: str
    citation: str
    excerpt: str


class ChatAskOut(BaseModel):
    reply: str
    role: str
    intent: str
    denied: bool = False
    sources: list[str] = Field(default_factory=list)
    citations: list[Citation] = Field(default_factory=list)
    provider: ProviderStatus | None = None
    conversation_id: int | None = None
    conversation_title: str | None = None
    message_id: int | None = None


class ChatWelcomeOut(BaseModel):
    role: str
    assistant_name: str
    welcome: str
    suggestions: list[str]


class ConversationOut(BaseModel):
    id: int
    title: str
    created_at: datetime
    updated_at: datetime
    last_message: str | None = None


class ConversationRename(BaseModel):
    title: str = Field(min_length=1, max_length=120)


class ConnectionOut(BaseModel):
    state: str                  # connected | unverified | model_missing | unavailable | error | not_configured
    message: str
    model: str = ""             # actual model name, only when the provider confirmed it
    checked_at: str
    latency_ms: int | None = None


class ChatStatusOut(BaseModel):
    provider: str
    model: str
    configured: bool
    is_local: bool
    note: str
    assistant_name: str
    role: str
    connection: ConnectionOut | None = None   # present when the caller asked for a live check
