"""CV validation, text extraction and structured extraction (SRS Module 2).

Pure functions. Original file bytes are validated here; storage/permissions live in the router.
Extraction never stores contact details or the full text: only skills (with short evidence), section lines
and a detected degree. Anything not found stays empty/None, never guessed.
"""
from __future__ import annotations

import io
import re
import zipfile
from dataclasses import dataclass

from app.domain.skills import extract_skills

MAX_BYTES_DEFAULT = 5 * 1024 * 1024
MAX_DOCX_UNCOMPRESSED = 30 * 1024 * 1024  # zip-bomb guard
MAX_PDF_PAGES = 15
MAX_TEXT_CHARS = 60_000


class CVError(ValueError):
    """User-facing, safe message (never includes document content)."""


@dataclass
class ValidatedFile:
    kind: str  # 'pdf' | 'docx'
    ext: str


def validate_upload(filename: str, content: bytes, max_bytes: int = MAX_BYTES_DEFAULT) -> ValidatedFile:
    """Extension AND real content type must agree."""
    if not content:
        raise CVError("The file is empty.")
    if len(content) > max_bytes:
        raise CVError(f"The file is too large (maximum {max_bytes // (1024 * 1024)} MB).")
    ext = (filename.rsplit(".", 1)[-1].lower() if "." in filename else "")
    if ext not in {"pdf", "docx"}:
        raise CVError("Only PDF and DOCX files are supported.")
    if ext == "pdf":
        if not content.startswith(b"%PDF-"):
            raise CVError("The file is not a valid PDF.")
        return ValidatedFile("pdf", "pdf")
    if not content.startswith(b"PK\x03\x04"):
        raise CVError("The file is not a valid DOCX document.")
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as z:
            names = set(z.namelist())
            if "word/document.xml" not in names:
                raise CVError("The file is not a valid DOCX document.")
            if sum(i.file_size for i in z.infolist()) > MAX_DOCX_UNCOMPRESSED:
                raise CVError("The document is too large when unpacked.")
    except zipfile.BadZipFile:
        raise CVError("The file is corrupt or not a valid DOCX document.")
    return ValidatedFile("docx", "docx")


def extract_text(kind: str, content: bytes) -> str:
    if kind == "pdf":
        try:
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(content))
            if reader.is_encrypted:
                raise CVError("The PDF is password-protected. Upload an unlocked copy.")
            pages = reader.pages[:MAX_PDF_PAGES]
            text = "\n".join((p.extract_text() or "") for p in pages)
        except CVError:
            raise
        except Exception:  # corrupt/unsupported structure: do not leak parser internals
            raise CVError("The PDF could not be read. It may be corrupt.")
    else:
        try:
            from docx import Document
            doc = Document(io.BytesIO(content))
            parts = [p.text for p in doc.paragraphs]
            for t in doc.tables:
                for row in t.rows:
                    parts.extend(c.text for c in row.cells)
            text = "\n".join(parts)
        except Exception:
            raise CVError("The document could not be read. It may be corrupt.")
    text = text[:MAX_TEXT_CHARS]
    if len(re.sub(r"\s", "", text)) < 40:
        raise CVError("No readable text was found. Scanned/image-only CVs are not supported yet; upload a text-based CV.")
    return text


_HEADINGS = {
    "summary": r"(professional |career )?(summary|objective|profile)|about me",
    "education": r"education|academic (background|qualifications?)|qualifications?",
    "projects": r"(academic |personal |key |final year )?projects?|fyp",
    "experience": r"(work |professional |internship )?experience|internships?|employment( history)?",
    "certifications": r"certifications?|courses|trainings?|licen[sc]es?",
    "achievements": r"achievements?|awards?|honors?|accomplishments?|extracurriculars?",
    "skills": r"(technical |key |core )?skills|technologies|tools|programming languages?",
}
_PROGRAMMING_LANGS = {"Python", "Java", "JavaScript", "TypeScript", "C++", "C#", "C", "PHP", "SQL", "HTML", "CSS"}
_TOOLS_TECH = {
    "React", "Angular", "Vue", "Node.js", "Django", "Flask", "FastAPI", "Spring Boot", ".NET",
    "MongoDB", "Git", "Docker", "Kubernetes", "AWS", "Azure", "Linux", "Flutter", "React Native",
    "Android", "iOS",
}
_HEAD_RE = {k: re.compile(rf"^\s*(?:{v})\s*[:\-]?\s*$", re.I) for k, v in _HEADINGS.items()}
_DEGREE_RE = re.compile(
    r"\b(b\.?s\.?c?\.?\s*(?:in\s+)?[A-Za-z &]{3,40}|bachelor(?:'?s)? (?:of|in) [A-Za-z &]{3,40}|"
    r"m\.?s\.?c?\.?\s*(?:in\s+)?[A-Za-z &]{3,40}|master(?:'?s)? (?:of|in) [A-Za-z &]{3,40}|"
    r"associate degree[A-Za-z &]{0,40}|ADP [A-Za-z &]{3,40})", re.I)


def _section_lines(text: str) -> dict[str, list[str]]:
    sections: dict[str, list[str]] = {k: [] for k in _HEADINGS}
    current = None
    for raw in text.splitlines():
        line = re.sub(r"\s+", " ", raw).strip(" \t•·▪●-*")
        if not line:
            continue
        hit = next((k for k, rx in _HEAD_RE.items() if rx.match(line) and len(line) < 40), None)
        if hit:
            current = hit
            continue
        if current and len(sections[current]) < 25:
            sections[current].append(line[:300])
    return sections


_CONTACT_RES = [
    re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"),                      # e-mail
    re.compile(r"https?://\S+|www\.\S+|linkedin\.com/\S+", re.I),       # URLs/profiles
    re.compile(r"\b\d{5}-?\d{7}-?\d\b"),                             # CNIC-like
    re.compile(r"(?<!\w)\+?\d[\d\s().-]{8,}\d(?!\w)"),                 # phone-like
]


def redact_contacts(text: str) -> str:
    """Remove contact details before anything is stored, so extraction output cannot leak them."""
    for rx in _CONTACT_RES:
        text = rx.sub(" ", text)
    return text


def extract_profile(text: str) -> dict:
    """Structured result for student review. Empty lists/None mean 'not found', not 'student lacks it'."""
    text = redact_contacts(text)
    sections = _section_lines(text)
    m = _DEGREE_RE.search("\n".join(sections["education"]) or text[:3000])
    found_skills = extract_skills(text)
    skill_names = [s["skill"] for s in found_skills]
    return {
        "summary": " ".join(sections.get("summary", []))[:600] or None,
        "skills": found_skills,
        "languages": [s for s in skill_names if s in _PROGRAMMING_LANGS],
        "tools": [s for s in skill_names if s in _TOOLS_TECH],
        "education": sections["education"],
        "degree": re.sub(r"\s+", " ", m.group(1)).strip() if m else None,
        "projects": sections["projects"],
        "experience": sections["experience"],
        "certifications": sections["certifications"],
        "achievements": sections.get("achievements", []),
        "extraction_method": "rule-based-v1",
    }


def merge_confirmed(extracted: dict, edited: dict) -> dict:
    """Student-reviewed data. Only fields the student submits are kept; skills must be strings (<=60 chars)."""
    def lines(key):
        return [str(x).strip()[:300] for x in (edited.get(key) or []) if str(x).strip()][:25]

    def tags(key):
        out, seen = [], set()
        for s in edited.get(key) or []:
            name = str(s).strip()[:60]
            if name and name.lower() not in seen:
                seen.add(name.lower())
                out.append(name)
        return out[:60]

    skills = tags("skills")
    languages = tags("languages")
    tools = tags("tools")
    # Ensure any language/tool is also represented in the master `skills` list for AI matching compatibility
    seen_skills = {s.lower() for s in skills}
    for extra in [*languages, *tools]:
        if extra.lower() not in seen_skills and len(skills) < 60:
            seen_skills.add(extra.lower())
            skills.append(extra)

    degree = (str(edited.get("degree") or "").strip()[:150]) or None
    summary = (str(edited.get("summary") or "").strip()[:600]) or None
    res = {
        "skills": skills[:60],
        "education": lines("education"),
        "degree": degree,
        "projects": lines("projects"),
        "experience": lines("experience"),
        "certifications": lines("certifications"),
    }
    if summary is not None or "summary" in edited:
        res["summary"] = summary
    if languages or "languages" in edited:
        res["languages"] = languages
    if tools or "tools" in edited:
        res["tools"] = tools
    if edited.get("achievements") is not None:
        res["achievements"] = lines("achievements")
    return res
