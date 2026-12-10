"""Shared input-validation helpers used by the request models (alpha-testing fixes D-03..D-06)."""
import re

from pydantic import ConfigDict

EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
PHONE_PATTERN = r"^[0-9+\-\s()]*$"

# Trims leading/trailing spaces of every text field, so "   " fails min_length like an empty value.
# Never use it on a model that carries a password.
TRIMMED = ConfigDict(str_strip_whitespace=True)


def clean_email(value: str) -> str:
    v = (value or "").strip().lower()
    if not v:
        raise ValueError("Email is required.")
    if len(v) > 255 or not EMAIL_RE.match(v):
        raise ValueError("Enter a valid email address (for example name@example.com).")
    return v
