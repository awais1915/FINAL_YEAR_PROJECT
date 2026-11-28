"""Policy / handbook / SRS / portal-guide retrieval (RAG). Live records (marks, deadlines, statuses) are NEVER answered from here:
they come from permission-filtered database queries. This module answers 'what does the policy say / how do I use the portal'.

* Documents live in backend/knowledge (manifest.json lists each file and which roles may read it).
* Retrieval is TF-IDF over page-aware chunks: deterministic, CPU-only, no model download, every passage carries document + section + page.
* Role filtering happens BEFORE ranking, so a student can never receive text from a staff-only document.
"""
from __future__ import annotations

import json
import re
import threading
from dataclasses import dataclass
from pathlib import Path

from app.ai.chatbot.policy import sanitize_untrusted_text

KNOWLEDGE_DIR = Path(__file__).resolve().parents[3] / "knowledge"
MAX_WORDS = 150
_HEADING = re.compile(r"^\s*(\d+(?:\.\d+)*\.?)\s+([A-Z][A-Za-z0-9 ,&/()'\-:]{3,90})\s*$")
_CAPS = re.compile(r"^\s*([A-Z][A-Z0-9 ,&/()'\-:]{5,80})\s*$")


@dataclass(frozen=True)
class Chunk:
    doc_id: str
    title: str
    kind: str
    section: str
    page: int | None
    text: str
    audience: tuple[str, ...]


@dataclass(frozen=True)
class Passage:
    title: str
    kind: str
    section: str
    page: int | None
    excerpt: str
    score: float

    def citation(self) -> str:
        loc = f"{self.section}" if self.section else ""
        pg = f", page {self.page}" if self.page else ""
        return f"{self.title}{(' — ' + loc) if loc else ''}{pg}"


def _chunk_text(doc_id: str, title: str, kind: str, audience: tuple[str, ...], text: str, markdown: bool) -> list[Chunk]:
    chunks: list[Chunk] = []
    section = ""
    pages = text.split("\f") if not markdown else [text]
    for pno, page in enumerate(pages, start=1):
        words: list[str] = []

        def flush():
            nonlocal words
            body = " ".join(words).strip()
            if len(body.split()) >= 12:
                chunks.append(Chunk(doc_id, title, kind, section, None if markdown else pno, body, audience))
            words = []

        for raw in page.splitlines():
            line = raw.strip()
            if not line:
                if len(words) >= MAX_WORDS // 2:
                    flush()
                continue
            if markdown and line.startswith("#"):
                flush()
                section = line.lstrip("# ").strip()
                continue
            m = _HEADING.match(line)
            if (m or (_CAPS.match(line) and len(line.split()) <= 12)) and not markdown:
                flush()
                section = (f"{m.group(1)} {m.group(2)}" if m else line).strip()
                continue
            words.extend(line.split())
            if len(words) >= MAX_WORDS:
                flush()
        flush()
    return chunks


def load_chunks(directory: Path = KNOWLEDGE_DIR) -> list[Chunk]:
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    out: list[Chunk] = []
    for d in manifest:
        f = (directory / d["file"]).resolve()
        if not f.is_relative_to(directory.resolve()) or not f.is_file():
            continue                      # a manifest entry can never point outside the knowledge folder
        text = f.read_text(encoding="utf-8", errors="ignore")
        out.extend(_chunk_text(d["file"], d["title"], d["kind"], tuple(d["audience"]), text, d["file"].endswith(".md")))
    return out


_WORD = re.compile(r"[a-z0-9%]+")
_SUFFIXES = ("ations", "ation", "ments", "ment", "ings", "ing", "ies", "ed", "es", "s", "ly")
_SYNONYMS = {"weightage": "weight", "weightages": "weight", "marks": "mark", "grading": "grade", "graded": "grade", "marking": "mark", "weeks": "week"}


def _stem(w: str) -> str:
    w = _SYNONYMS.get(w, w)
    for suf in _SUFFIXES:
        if w.endswith(suf) and len(w) - len(suf) >= 3:
            return w[: -len(suf)]
    return w


def analyze(text: str) -> list[str]:
    """Lower-case, drop stop words, light stemming (confirm/confirmed/confirming -> confirm), unigrams + bigrams."""
    from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS
    toks = [_stem(t) for t in _WORD.findall(text.lower()) if t not in ENGLISH_STOP_WORDS and len(t) > 1]
    return toks + [f"{a}_{b}" for a, b in zip(toks, toks[1:])]


class Index:
    MIN_TERMS = 2          # a passage must share at least this many distinct keywords with the question (or score very high)

    def __init__(self, chunks: list[Chunk]):
        from sklearn.feature_extraction.text import TfidfVectorizer
        self.chunks = chunks
        self.vec = TfidfVectorizer(analyzer=analyze, sublinear_tf=True)
        self.docs_terms = [set(analyze(c.title + " " + c.section + " " + c.text)) for c in chunks]
        self.matrix = self.vec.fit_transform([c.title + " " + c.section + " " + c.text for c in chunks]) if chunks else None

    def search(self, role: str, query: str, k: int = 3, min_score: float = 0.06) -> list[Passage]:
        if not self.chunks or not query.strip():
            return []
        from sklearn.metrics.pairwise import cosine_similarity
        allowed = [i for i, c in enumerate(self.chunks) if role in c.audience]       # role filter BEFORE ranking
        if not allowed:
            return []
        sims = cosine_similarity(self.vec.transform([query]), self.matrix[allowed])[0]
        ranked = sorted(zip(allowed, sims), key=lambda t: -t[1])
        q_terms = {t for t in analyze(query) if "_" not in t}
        out, seen = [], set()
        for i, s in ranked:
            if s < min_score or len(out) >= k:
                break
            need = max(min(self.MIN_TERMS, len(q_terms)), -(-len(q_terms) * 2 // 5))      # at least 2 keywords and 40% of them
            if len(q_terms & self.docs_terms[i]) < need and s < 0.35:
                continue                          # weak accidental overlap: better to say "not found" than to quote an unrelated passage
            c = self.chunks[i]
            key = (c.doc_id, c.section, c.page)
            if key in seen:
                continue
            seen.add(key)
            out.append(Passage(c.title, c.kind, c.section, c.page, sanitize_untrusted_text(c.text, 900), round(float(s), 4)))
        return out


_lock = threading.Lock()
_index: Index | None = None


def get_index() -> Index:
    global _index
    with _lock:
        if _index is None:
            _index = Index(load_chunks())
        return _index


def search(role: str, query: str, k: int = 3) -> list[Passage]:
    try:
        return get_index().search(role, query, k)
    except Exception:                       # retrieval must never break a chat answer
        return []


POLICY_HINT = re.compile(r"\b(policy|handbook|srs|requirement|rule|rules|eligib\w*|credit hours?|duration|weeks?|pass(ing)? mark|marks?|weight\w*|evaluation|viva|report|log|how (do|can|to)|what (is|are)|when|deadline|responsibilit\w*|procedure|process|allowed|must|should|guide|module|page|portal)\b", re.I)


def looks_like_knowledge_question(message: str) -> bool:
    return bool(POLICY_HINT.search(message))
