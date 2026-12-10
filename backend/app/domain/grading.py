"""Internship result calculation (Policy 7(h)-(i), Handbook s.2). All values come from configuration.

Open items G-02, G-05, G-06 stay configurable: raw-to-weighted conversion, pass threshold and any
sub-weights are parameters, not constants. Missing components are reported, never invented as zero.
"""
from __future__ import annotations

from dataclasses import dataclass, field

# Source: CUST Internship Policy 7(h),(i). Stored in system_config; these are the seed defaults.
DEFAULT_WEIGHTS = {"onsite_supervisor": 40.0, "report_viva": 30.0, "faculty_evaluation": 25.0, "activity_log": 5.0}
DEFAULT_PASS_PERCENT = 50.0


# CUST "Grading Policy for Undergrade Programs" (dated January 08, 2021): absolute marking on the final percentage.
# (lower bound %, letter, grade points, academic standing). Bands are whole-number percentages, so a fractional total
# is graded by the band it has reached (e.g. 85.6 is still A-); nothing is rounded up.
CUST_GRADE_SCALE: list[tuple[float, str, float, str]] = [
    (86, "A", 4.00, "Excellent"),
    (82, "A-", 3.67, ""),
    (78, "B+", 3.33, "Good"),
    (74, "B", 3.00, ""),
    (70, "B-", 2.67, ""),
    (66, "C+", 2.33, "Satisfactory"),
    (62, "C", 2.00, ""),
    (58, "C-", 1.67, ""),
    (54, "D+", 1.33, "Poor but passing"),
    (50, "D", 1.00, ""),
    (0, "F", 0.00, "Fail"),
]


def _band_label(i: int) -> str:
    low = CUST_GRADE_SCALE[i][0]
    if i == len(CUST_GRADE_SCALE) - 1:
        return f"Below {int(CUST_GRADE_SCALE[i - 1][0])}%"
    high = 100 if i == 0 else int(CUST_GRADE_SCALE[i - 1][0]) - 1
    return f"{int(low)}-{high}%"


def _standing(i: int) -> str:
    """Policy lists the standing only on the first grade of each group (A=Excellent, B+..B-=Good, ...)."""
    while i > 0 and not CUST_GRADE_SCALE[i][3]:
        i -= 1
    return CUST_GRADE_SCALE[i][3]


def grade_scale() -> list[dict]:
    return [{"marks": _band_label(i), "min": low, "letter": g, "points": p, "standing": st, "group_standing": _standing(i)}
            for i, (low, g, p, st) in enumerate(CUST_GRADE_SCALE)]


def letter_grade(percent: float | None) -> dict | None:
    """Absolute letter grade for a final percentage; None while the result is incomplete (never guessed)."""
    if percent is None:
        return None
    if percent < 0 or percent > 100:
        raise ValueError(f"percentage out of range: {percent}")
    for i, (low, g, p, _st) in enumerate(CUST_GRADE_SCALE):
        if percent >= low:
            return {"letter": g, "points": p, "standing": _standing(i), "marks": _band_label(i)}
    raise AssertionError("unreachable")


@dataclass(frozen=True)
class ComponentScore:
    obtained: float
    maximum: float


@dataclass
class GradeResult:
    complete: bool
    weighted_percent: float | None  # None until every component is present
    partial_percent: float          # points earned so far (not a prediction)
    missing: list[str] = field(default_factory=list)
    passed: bool | None = None      # None while incomplete


def validate_weights(weights: dict[str, float]) -> None:
    if any(w < 0 for w in weights.values()):
        raise ValueError("weights must be non-negative")
    if abs(sum(weights.values()) - 100.0) > 1e-6:
        raise ValueError(f"weights must sum to 100, got {sum(weights.values())}")


def compute_result(
    scores: dict[str, ComponentScore | None],
    weights: dict[str, float] | None = None,
    pass_percent: float = DEFAULT_PASS_PERCENT,
) -> GradeResult:
    weights = weights or DEFAULT_WEIGHTS
    validate_weights(weights)
    earned, missing = 0.0, []
    for name, weight in weights.items():
        s = scores.get(name)
        if s is None:
            missing.append(name)
            continue
        if s.maximum <= 0 or s.obtained < 0 or s.obtained > s.maximum:
            raise ValueError(f"invalid score for {name}: {s.obtained}/{s.maximum}")
        earned += s.obtained / s.maximum * weight
    earned = round(earned, 2)
    if missing:
        return GradeResult(False, None, earned, missing, None)
    return GradeResult(True, earned, earned, [], earned >= pass_percent)
