import io
import json
import unittest
import urllib.error
from types import SimpleNamespace as NS

from app.ai.chatbot.providers.api_provider import OpenAICompatibleProvider
from app.ai.chatbot.providers.base import ProviderError
from app.ai.chatbot.providers.factory import build_provider, get_provider
from app.ai.chatbot.providers.ollama_provider import OllamaProvider


class Resp:
    def __init__(self, data): self.data = json.dumps(data).encode()
    def read(self, n=-1): return self.data
    def __enter__(self): return self
    def __exit__(self, *a): return False


MSGS = [{"role": "system", "content": "s"}, {"role": "user", "content": "hi"}]


def http_error(code, headers=None):
    return urllib.error.HTTPError("http://x", code, "err", headers or {}, io.BytesIO())


class Ollama(unittest.TestCase):
    def test_success_builds_the_documented_request(self):
        seen = {}
        def op(req, timeout):
            seen["url"], seen["body"], seen["timeout"] = req.full_url, json.loads(req.data.decode()), timeout
            return Resp({"message": {"role": "assistant", "content": " Hello "}})
        p = OllamaProvider("http://localhost:11434/", "llama3.2:3b", opener=op)
        self.assertEqual(p.generate(MSGS, 30), "Hello")
        self.assertEqual(seen["url"], "http://localhost:11434/api/chat")
        self.assertEqual((seen["body"]["model"], seen["body"]["stream"], seen["timeout"]), ("llama3.2:3b", False, 30))
        self.assertTrue(p.info.is_local)

    def test_not_running_and_model_missing_have_clear_messages(self):
        def down(req, timeout): raise urllib.error.URLError("refused")
        with self.assertRaises(ProviderError) as cm:
            OllamaProvider("http://localhost:11434", "m", opener=down).generate(MSGS, 5)
        self.assertEqual(cm.exception.code, "unavailable")
        self.assertIn("Start Ollama", cm.exception.message)
        def nf(req, timeout): raise http_error(404)
        with self.assertRaises(ProviderError) as cm:
            OllamaProvider("http://localhost:11434", "qwen2.5:7b", opener=nf).generate(MSGS, 5)
        self.assertEqual(cm.exception.code, "model_missing")
        self.assertIn("ollama pull qwen2.5:7b", cm.exception.message)

    def test_empty_and_bad_responses(self):
        for payload, code in (({"message": {"content": "  "}}, "empty"), ({}, "empty")):
            with self.assertRaises(ProviderError) as cm:
                OllamaProvider("http://h:1", "m", opener=lambda r, timeout, p=payload: Resp(p)).generate(MSGS, 5)
            self.assertEqual(cm.exception.code, code)

    def test_bad_url_rejected(self):
        with self.assertRaises(ValueError):
            OllamaProvider("file:///etc/passwd", "m")


class Api(unittest.TestCase):
    OK = {"choices": [{"message": {"content": "Answer"}}]}

    def test_success_sends_bearer_key_but_never_returns_it(self):
        seen = {}
        def op(req, timeout):
            seen["auth"] = req.headers.get("Authorization"); return Resp(self.OK)
        p = OpenAICompatibleProvider("https://api.example.com/v1/chat/completions", "gemini-x", "KEY123", opener=op)
        self.assertEqual(p.generate(MSGS, 10), "Answer")
        self.assertEqual(seen["auth"], "Bearer KEY123")
        self.assertNotIn("KEY123", repr(p.info))
        self.assertFalse(p.info.is_local)

    def test_rate_limit_blocks_further_calls_until_retry_after(self):
        t = [1000.0]
        calls = []
        def op(req, timeout):
            calls.append(1); raise http_error(429, {"Retry-After": "120"})
        p = OpenAICompatibleProvider("https://api.example.com/x", "m", "k", opener=op, clock=lambda: t[0])
        with self.assertRaises(ProviderError) as cm:
            p.generate(MSGS, 5)
        self.assertEqual((cm.exception.code, cm.exception.retry_after), ("rate_limited", 120))
        with self.assertRaises(ProviderError):        # second call is refused locally: the free quota is not hammered
            p.generate(MSGS, 5)
        self.assertEqual(len(calls), 1)
        t[0] += 130
        p.opener = lambda r, timeout: Resp(self.OK)
        self.assertEqual(p.generate(MSGS, 5), "Answer")

    def test_auth_unavailable_and_malformed(self):
        def run(exc=None, payload=None):
            def op(req, timeout):
                if exc: raise exc
                return Resp(payload)
            return OpenAICompatibleProvider("https://a.b/c", "m", "k", opener=op).generate(MSGS, 5)
        with self.assertRaises(ProviderError) as cm: run(http_error(401))
        self.assertEqual(cm.exception.code, "auth")
        with self.assertRaises(ProviderError) as cm: run(exc=urllib.error.URLError("dns"))
        self.assertEqual(cm.exception.code, "unavailable")
        with self.assertRaises(ProviderError) as cm: run(payload={"unexpected": 1})
        self.assertEqual(cm.exception.code, "bad_response")
        with self.assertRaises(ProviderError) as cm: run(payload={"choices": [{"message": {"content": ""}}]})
        self.assertEqual(cm.exception.code, "empty")

    def test_local_server_is_marked_local(self):
        self.assertTrue(OpenAICompatibleProvider("http://localhost:8000/v1/chat/completions", "m").info.is_local)


class Factory(unittest.TestCase):
    def test_switching_provider_is_configuration_only(self):
        self.assertIsNone(build_provider("", "", "", "", ""))
        self.assertIsNone(build_provider("none", "m", "http://h", "", ""))
        self.assertEqual(build_provider("ollama", "m", "http://localhost:11434", "", "").info.name, "ollama")
        self.assertEqual(build_provider("openai_compatible", "m", "", "https://a.b/c", "k").info.name, "openai_compatible")
        self.assertIsNone(build_provider("ollama", "", "http://localhost:11434", "", ""))      # model missing = not configured
        with self.assertRaises(ValueError):
            build_provider("skynet", "m", "", "", "")

    def test_cached_provider_keeps_state_and_bad_config_is_safe(self):
        s = NS(chatbot_provider="openai_compatible", chatbot_model="m", ollama_base_url="", chatbot_api_base_url="https://a.b/c", chatbot_api_key="k")
        self.assertIs(get_provider(s), get_provider(s))
        s2 = NS(chatbot_provider="skynet", chatbot_model="m", ollama_base_url="", chatbot_api_base_url="", chatbot_api_key="")
        self.assertIsNone(get_provider(s2))


class HealthCheck(unittest.TestCase):
    """Live status shown in the assistant header: never 'connected' unless the service confirmed the model."""

    def test_ollama_states(self):
        ok = lambda req, timeout: Resp({"models": [{"name": "llama3.2:3b"}, {"name": "qwen2.5:7b"}]})  # noqa: E731
        p = OllamaProvider("http://localhost:11434", "qwen2.5:7b", opener=ok)
        h = p.check(3)
        self.assertEqual((h.state, h.model), ("connected", "qwen2.5:7b"))
        self.assertEqual(OllamaProvider("http://localhost:11434", "mistral", opener=ok).check(3).state, "model_missing")
        self.assertEqual(OllamaProvider("http://localhost:11434", "llama3.2", opener=lambda r, timeout: Resp({"models": [{"name": "llama3.2:latest"}]})).check(3).state, "connected")
        def down(req, timeout): raise urllib.error.URLError("refused")
        self.assertEqual(OllamaProvider("http://localhost:11434", "x", opener=down).check(3).state, "unavailable")
        def boom(req, timeout): raise http_error(500)
        self.assertEqual(OllamaProvider("http://localhost:11434", "x", opener=boom).check(3).state, "error")
        seen = {}
        def spy(req, timeout):
            seen["url"], seen["method"] = req.full_url, req.get_method(); return Resp({"models": []})
        OllamaProvider("http://localhost:11434/", "x", opener=spy).check(3)
        self.assertEqual((seen["url"], seen["method"]), ("http://localhost:11434/api/tags", "GET"))   # no prompt is sent

    def test_openai_compatible_states_and_no_key_leak(self):
        url = "https://api.example.com/v1/chat/completions"
        seen = {}
        def ok(req, timeout):
            seen["url"], seen["auth"] = req.full_url, req.headers.get("Authorization"); return Resp({"data": [{"id": "gemini-2.0-flash"}]})
        h = OpenAICompatibleProvider(url, "gemini-2.0-flash", "secret-key", opener=ok).check(4)
        self.assertEqual(h.state, "connected")
        self.assertEqual(seen["url"], "https://api.example.com/v1/models")
        self.assertNotIn("secret-key", h.message)
        self.assertEqual(OpenAICompatibleProvider(url, "other", "k", opener=ok).check(4).state, "model_missing")
        self.assertEqual(OpenAICompatibleProvider(url, "m", "k", opener=lambda r, timeout: (_ for _ in ()).throw(http_error(401))).check(4).state, "error")
        self.assertEqual(OpenAICompatibleProvider(url, "m", "k", opener=lambda r, timeout: (_ for _ in ()).throw(http_error(404))).check(4).state, "unverified")
        self.assertEqual(OpenAICompatibleProvider(url, "m", "k", opener=lambda r, timeout: (_ for _ in ()).throw(urllib.error.URLError("x"))).check(4).state, "unavailable")


if __name__ == "__main__":
    unittest.main()
