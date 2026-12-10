"""Ollama (local open-source models). Needs Ollama running on the same machine/network and the model pulled:  ollama pull <model>"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from urllib.parse import urlparse

from app.ai.chatbot.providers.base import Health, ProviderError, ProviderInfo


class OllamaProvider:
    def __init__(self, base_url: str, model: str, opener=urllib.request.urlopen):
        p = urlparse(base_url or "")
        if p.scheme not in {"http", "https"} or not p.hostname:
            raise ValueError("OLLAMA_BASE_URL must be an http(s) URL")
        self.base, self.model, self.opener = base_url.rstrip("/"), model, opener
        self.info = ProviderInfo("ollama", model, True, True, "Local model: no per-token cost, but it uses this computer's CPU/GPU and RAM.")

    def generate(self, messages: list[dict], timeout: float) -> str:
        payload = {"model": self.model, "messages": messages, "stream": False, "options": {"temperature": 0.2, "num_ctx": 4096}}
        req = urllib.request.Request(f"{self.base}/api/chat", data=json.dumps(payload).encode(), method="POST", headers={"Content-Type": "application/json"})
        try:
            with self.opener(req, timeout=timeout) as r:
                body = json.loads(r.read(2_000_000).decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                raise ProviderError("model_missing", f"The model '{self.model}' is not installed in Ollama. Run: ollama pull {self.model}", detail="HTTP 404")
            raise ProviderError("provider_error", "The local AI model returned an error.", detail=f"HTTP {e.code}")
        except (urllib.error.URLError, ConnectionError, TimeoutError, OSError) as e:
            raise ProviderError("unavailable", "The local AI model is not running. Start Ollama and try again.", detail=type(e).__name__)
        except ValueError:
            raise ProviderError("bad_response", "The AI model returned an unreadable response.")
        text = ((body.get("message") or {}).get("content") or "").strip()
        if not text:
            raise ProviderError("empty", "The AI model returned an empty answer.")
        return text

    def check(self, timeout: float = 3.0) -> Health:
        """GET /api/tags lists the installed models; no prompt is sent."""
        t0 = time.monotonic()
        try:
            with self.opener(urllib.request.Request(f"{self.base}/api/tags", method="GET"), timeout=timeout) as r:
                body = json.loads(r.read(1_000_000).decode("utf-8"))
        except urllib.error.HTTPError as e:
            return Health("error", f"Ollama answered with HTTP {e.code}.")
        except (urllib.error.URLError, ConnectionError, TimeoutError, OSError):
            return Health("unavailable", "Ollama is not running or cannot be reached.")
        except ValueError:
            return Health("error", "Ollama returned an unreadable response.")
        ms = int((time.monotonic() - t0) * 1000)
        names = [str(m.get("name") or m.get("model") or "") for m in (body.get("models") or []) if isinstance(m, dict)]
        want = self.model if ":" in self.model else f"{self.model}:latest"
        found = next((n for n in names if n == self.model or n == want), None)
        if found is None:
            return Health("model_missing", f"Ollama is running but the model '{self.model}' is not installed. Run: ollama pull {self.model}", latency_ms=ms)
        return Health("connected", "Local model is ready.", model=found, latency_ms=ms)
