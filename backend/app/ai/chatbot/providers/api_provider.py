"""Any OpenAI-compatible chat-completions API (Google Gemini's compatibility endpoint, Groq, OpenRouter, a self-hosted vLLM...).
Limits, prices and terms belong to the provider and change: check them before relying on it (see docs/CHATBOT_ARCHITECTURE.md)."""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from urllib.parse import urlparse

from app.ai.chatbot.providers.base import ProviderError, ProviderInfo


class OpenAICompatibleProvider:
    def __init__(self, base_url: str, model: str, api_key: str = "", opener=urllib.request.urlopen, clock=time.time):
        p = urlparse(base_url or "")
        if p.scheme not in {"http", "https"} or not p.hostname:
            raise ValueError("CHATBOT_API_BASE_URL must be an http(s) URL")
        self.url, self.model, self.key, self.opener, self.clock = base_url, model, api_key.strip(), opener, clock
        self.blocked_until = 0.0         # after HTTP 429 we stop calling until the provider allows it again (protects free quotas)
        host = (p.hostname or "").lower()
        self.info = ProviderInfo("openai_compatible", model, True, host in {"localhost", "127.0.0.1", "::1"}, "Hosted API: quotas, rate limits and data-use terms are set by the provider.")

    def generate(self, messages: list[dict], timeout: float) -> str:
        now = self.clock()
        if now < self.blocked_until:
            raise ProviderError("rate_limited", "The AI provider is rate-limiting requests. Please try again shortly.", retry_after=int(self.blocked_until - now) + 1)
        headers = {"Content-Type": "application/json", "Accept": "application/json"}
        if self.key:
            headers["Authorization"] = f"Bearer {self.key}"
        req = urllib.request.Request(self.url, data=json.dumps({"model": self.model, "temperature": 0.2, "messages": messages}).encode(), headers=headers, method="POST")
        try:
            with self.opener(req, timeout=timeout) as r:
                body = json.loads(r.read(2_000_000).decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 429:
                try:
                    wait = int((e.headers or {}).get("Retry-After", "60"))
                except (ValueError, TypeError):
                    wait = 60
                wait = max(10, min(wait, 900))
                self.blocked_until = self.clock() + wait
                raise ProviderError("rate_limited", "The AI provider's free quota or rate limit was reached. Please try again later.", retry_after=wait, detail="HTTP 429")
            if e.code in (401, 403):
                raise ProviderError("auth", "The AI provider rejected the API key. Ask the administrator to check the configuration.", detail=f"HTTP {e.code}")
            raise ProviderError("provider_error", "The AI provider returned an error.", detail=f"HTTP {e.code}")
        except (urllib.error.URLError, ConnectionError, TimeoutError, OSError) as e:
            raise ProviderError("unavailable", "The AI provider could not be reached.", detail=type(e).__name__)
        except ValueError:
            raise ProviderError("bad_response", "The AI provider returned an unreadable response.")
        try:
            text = (body["choices"][0]["message"]["content"] or "").strip()
        except (KeyError, IndexError, TypeError):
            raise ProviderError("bad_response", "The AI provider returned an unexpected response.")
        if not text:
            raise ProviderError("empty", "The AI provider returned an empty answer.")
        return text
