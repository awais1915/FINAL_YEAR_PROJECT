"""Text similarity backends behind one interface.

* SentenceTransformerBackend: pretrained sentence-embedding model (default BAAI/bge-small-en-v1.5; MiniLM alternative),
  CPU, lazily loaded ONCE per process. Needs `sentence-transformers` and the model weights to be installed/cached.
* TfidfBackend: deterministic scikit-learn fallback. Used automatically when the model cannot load, so the app never crashes.

Neither score is a probability of getting an internship; both are text-similarity values in [0, 1].
"""
from __future__ import annotations

import hashlib
import logging
import threading
from typing import Protocol

log = logging.getLogger("ai.embeddings")
CANDIDATE_MODELS = {"bge-small": "BAAI/bge-small-en-v1.5", "minilm": "sentence-transformers/all-MiniLM-L6-v2",
                    "bge-base": "BAAI/bge-base-en-v1.5"}


class Backend(Protocol):
    name: str
    version: str

    def similarities(self, query: str, docs: list[str]) -> list[float]: ...


class TfidfBackend:
    name, version = "tfidf-cosine", "sklearn"

    def similarities(self, query: str, docs: list[str]) -> list[float]:
        if not docs:
            return []
        if not query.strip():
            return [0.0] * len(docs)
        from sklearn.feature_extraction.text import TfidfVectorizer
        from sklearn.metrics.pairwise import cosine_similarity
        try:
            m = TfidfVectorizer(lowercase=True, ngram_range=(1, 2), sublinear_tf=True,
                                token_pattern=r"(?u)\b[\w+#.]{2,}\b").fit_transform([query, *docs])
        except ValueError:  # empty vocabulary
            return [0.0] * len(docs)
        return [round(float(x), 6) for x in cosine_similarity(m[0], m[1:])[0]]


class SentenceTransformerBackend:
    version = "sentence-transformers"

    def __init__(self, model_name: str):
        from sentence_transformers import SentenceTransformer  # raises ImportError if not installed
        self.name = model_name
        self._model = SentenceTransformer(model_name, device="cpu")
        self._cache: dict[str, list[float]] = {}  # document embeddings are cached by content hash
        self._lock = threading.Lock()

    def _embed(self, texts: list[str]) -> list[list[float]]:
        keys = [hashlib.sha256(t.encode()).hexdigest() for t in texts]
        with self._lock:
            missing = [(k, t) for k, t in zip(keys, texts) if k not in self._cache]
            if missing:
                vecs = self._model.encode([t for _, t in missing], normalize_embeddings=True, show_progress_bar=False)
                for (k, _), v in zip(missing, vecs):
                    self._cache[k] = [float(x) for x in v]
            if len(self._cache) > 5000:
                self._cache.clear()
            return [self._cache[k] for k in keys]

    def similarities(self, query: str, docs: list[str]) -> list[float]:
        if not docs:
            return []
        q, *d = self._embed([query, *docs])
        # embeddings are L2-normalised, so dot product == cosine; clamp negatives to 0 for a 0..1 scale
        return [round(max(0.0, sum(a * b for a, b in zip(q, v))), 6) for v in d]


_backend: Backend | None = None
_lock = threading.Lock()


def get_backend(preferred: str | None = None, force_reload: bool = False) -> Backend:
    """Return the best available backend; fall back to TF-IDF and log why. Loaded once, reused per request."""
    global _backend
    with _lock:
        if _backend is not None and not force_reload:
            return _backend
        if preferred and preferred.lower() not in {"tfidf", "none"}:
            name = CANDIDATE_MODELS.get(preferred.lower(), preferred)
            try:
                _backend = SentenceTransformerBackend(name)
                log.info("embedding model loaded: %s", name)
                return _backend
            except Exception as e:  # missing package, no weights/offline, memory
                log.warning("embedding model %s unavailable (%s); using TF-IDF fallback", name, type(e).__name__)
        _backend = TfidfBackend()
        return _backend
