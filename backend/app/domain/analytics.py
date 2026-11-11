"""Pure helpers for dashboards: histogram bins, placement state, percentages. Counts come from the database."""
from __future__ import annotations


def histogram(values: list[float], lo: float = 0, hi: float = 100, bins: int = 10) -> list[dict]:
    """Equal-width bins over [lo, hi]; the top value belongs to the last bin. Out-of-range values are rejected."""
    if bins <= 0 or hi <= lo:
        raise ValueError("invalid bins")
    width = (hi - lo) / bins
    counts = [0] * bins
    for v in values:
        if v < lo or v > hi:
            raise ValueError(f"value {v} outside [{lo}, {hi}]")
        counts[min(int((v - lo) / width), bins - 1)] += 1
    return [{"label": f"{round(lo + i * width)}-{round(lo + (i + 1) * width)}", "from": lo + i * width, "to": lo + (i + 1) * width,
             "count": c} for i, c in enumerate(counts)]


def pct(part: int, whole: int) -> float | None:
    return None if whole == 0 else round(100 * part / whole, 1)


def placement_state(placement_status: str | None) -> str:
    """Single derivation used by every dashboard so counts never disagree.
    unplaced | pending_verification (offer accepted, not yet verified) | placed (verified) | approved (officially approved)."""
    return {None: "unplaced", "cancelled": "unplaced", "offer_uploaded": "pending_verification",
            "verified": "placed", "officially_approved": "approved"}[placement_status]


def placement_summary(total_students: int, statuses: list[str | None]) -> dict:
    """statuses = one placement status (or None) per student. Pending/rejected are never counted as placed."""
    c = {"unplaced": 0, "pending_verification": 0, "placed": 0, "approved": 0}
    for s in statuses:
        c[placement_state(s)] += 1
    c["unplaced"] += max(0, total_students - len(statuses))
    c["total"] = total_students
    c["placed_total"] = c["placed"] + c["approved"]
    c["placement_rate_pct"] = pct(c["placed_total"], total_students)
    return c
