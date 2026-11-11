"""Internship result calculation (Policy 7(h)-(i), Handbook s.2). All values come from configuration.

Open items G-02, G-05, G-06 stay configurable: raw-to-weighted conversion, pass threshold and any
sub-weights are parameters, not constants. Missing components are reported, never invented as zero.
"""
from __future__ import annotations

from dataclasses import dataclass, field

# Source: CUST Internship Policy 7(h),(i). Stored in system_config; these are the seed defaults.
DEFAULT_WEIGHTS = {"onsite_supervisor": 40.0, "report_viva": 30.0, "faculty_evaluation": 25.0, "activity_log": 5.0}
DEFAULT_PASS_PERCENT = 50.0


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
