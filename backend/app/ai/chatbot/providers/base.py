from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


class ProviderError(Exception):
    """A provider call failed. `code` is stable and safe to show; `detail` is for the server log only (never prompts or keys)."""

    def __init__(self, code: str, message: str, retry_after: int | None = None, detail: str = ""):
        super().__init__(message)
        self.code, self.message, self.retry_after, self.detail = code, message, retry_after, detail


@dataclass(frozen=True)
class ProviderInfo:
    name: str                 # ollama | openai_compatible | none
    model: str
    configured: bool
    is_local: bool            # local inference: prompts never leave this machine/network
    note: str = ""


@dataclass(frozen=True)
class Health:
    """Result of a live connection check. state: connected | unverified | model_missing | unavailable | error."""
    state: str
    message: str
    model: str = ""            # the model name as reported by the provider when connected
    latency_ms: int | None = None


class ChatProvider(Protocol):
    info: ProviderInfo

    def check(self, timeout: float) -> Health:
        """Cheap reachability check that never sends a prompt."""
        ...

    def generate(self, messages: list[dict], timeout: float) -> str:
        """messages: [{"role": "system"|"user"|"assistant", "content": str}]. Returns the assistant text or raises ProviderError."""
        ...
