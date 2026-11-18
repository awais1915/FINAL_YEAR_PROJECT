"""Generic upload validation by extension AND real content (magic bytes). Used by offer letters and resources."""
from __future__ import annotations

import io
import zipfile

SIGNATURES = {"pdf": lambda b: b.startswith(b"%PDF-"), "png": lambda b: b.startswith(b"\x89PNG\r\n\x1a\n"),
              "jpg": lambda b: b.startswith(b"\xff\xd8\xff"), "jpeg": lambda b: b.startswith(b"\xff\xd8\xff"),
              "webp": lambda b: b[:4] == b"RIFF" and b[8:12] == b"WEBP",
              "zip": lambda b: b.startswith((b"PK\x03\x04", b"PK\x05\x06")),
              "rar": lambda b: b.startswith(b"Rar!\x1a\x07"),
              "doc": lambda b: b.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"),
              "ppt": lambda b: b.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"),
              "xls": lambda b: b.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")}
# Extensions a supervisor may allow on a submission task (all validated by real content above / below).
TASK_TYPES = {"pdf", "doc", "docx", "zip", "rar", "ppt", "pptx", "xls", "xlsx", "txt", "png", "jpg", "jpeg"}
OFFICE_PART = {"docx": "word/document.xml", "xlsx": "xl/workbook.xml", "pptx": "ppt/presentation.xml"}
MAX_UNPACKED = 60 * 1024 * 1024


class FileError(ValueError):
    pass


def validate_document(filename: str, content: bytes, allowed: set[str], max_bytes: int) -> str:
    """Return the validated extension or raise FileError (safe user-facing message)."""
    if not content:
        raise FileError("The file is empty.")
    if len(content) > max_bytes:
        raise FileError(f"The file is too large (maximum {max_bytes // (1024 * 1024)} MB).")
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in allowed:
        raise FileError("Unsupported file type. Allowed: " + ", ".join(sorted(allowed)).upper() + ".")
    if ext in SIGNATURES:
        if not SIGNATURES[ext](content):
            raise FileError(f"The file is not a valid {ext.upper()}.")
    elif ext in OFFICE_PART:
        if not content.startswith(b"PK\x03\x04"):
            raise FileError(f"The file is not a valid {ext.upper()}.")
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as z:
                if OFFICE_PART[ext] not in z.namelist():
                    raise FileError(f"The file is not a valid {ext.upper()}.")
                if sum(i.file_size for i in z.infolist()) > MAX_UNPACKED:
                    raise FileError("The file is too large when unpacked.")
        except zipfile.BadZipFile:
            raise FileError(f"The file is corrupt or not a valid {ext.upper()}.")
    elif ext in ("csv", "txt"):
        if b"\x00" in content[:8192] or content.startswith((b"PK\x03\x04", b"%PDF-", b"MZ")):
            raise FileError(f"The file is not a valid {ext.upper()} text file.")
    else:
        raise FileError("Unsupported file type.")
    return "jpg" if ext == "jpeg" else ext


MEDIA = {"pdf": "application/pdf", "png": "image/png", "jpg": "image/jpeg", "csv": "text/csv", "webp": "image/webp",
         "txt": "text/plain", "zip": "application/zip", "rar": "application/vnd.rar", "doc": "application/msword",
         "ppt": "application/vnd.ms-powerpoint", "xls": "application/vnd.ms-excel",
         "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
         "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
         "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation"}
