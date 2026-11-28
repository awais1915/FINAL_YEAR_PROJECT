from __future__ import annotations

from app.ai.chatbot.providers.base import ChatProvider, ProviderInfo
from app.ai.chatbot.providers.api_provider import OpenAICompatibleProvider
from app.ai.chatbot.providers.ollama_provider import OllamaProvider

NONE_INFO = ProviderInfo("none", "", False, False, "No AI model is configured.")


def build_provider(name: str, model: str, ollama_url: str, api_url: str, api_key: str) -> ChatProvider | None:
    """None means 'not configured' (the chatbot then says so; it never invents an AI answer)."""
    n = (name or "").strip().lower()
    if n in ("", "none", "off", "disabled"):
        return None
    if n == "ollama":
        return OllamaProvider(ollama_url, model) if (ollama_url and model) else None
    if n in ("openai_compatible", "api", "openai"):
        return OpenAICompatibleProvider(api_url, model, api_key) if (api_url and model) else None
    raise ValueError(f"Unknown CHATBOT_PROVIDER '{name}'. Use ollama, openai_compatible or none.")


_cached: tuple[tuple, ChatProvider | None] | None = None


def get_provider(settings) -> ChatProvider | None:
    """One provider object per configuration (keeps rate-limit state between requests)."""
    global _cached
    key = (settings.chatbot_provider, settings.chatbot_model, settings.ollama_base_url, settings.chatbot_api_base_url, settings.chatbot_api_key)
    if _cached is None or _cached[0] != key:
        try:
            _cached = (key, build_provider(*key))
        except ValueError:
            _cached = (key, None)
    return _cached[1]
