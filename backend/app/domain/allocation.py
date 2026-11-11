"""Explainable, deterministic supervisor allocation (pure Python, no DB).

- Only UNASSIGNED students are considered; existing (manual or automatic) assignments are never touched.
- Units are students (mode 'student') or whole sections' unassigned students (mode 'section').
- Largest unit first; each goes to the eligible supervisor with the lowest current load (ties: lowest id).
- A supervisor is eligible only if the unit fits in their remaining capacity (no limit configured = unlimited).
- If a whole section fits nowhere and `split` is on, its students are placed one by one instead.
- Every decision carries a human-readable reason.
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field

MODES = ("student", "section")


@dataclass
class Sup:
    id: int
    name: str
    load: int
    capacity: int | None = None

    def remaining(self) -> float:
        return float("inf") if self.capacity is None else self.capacity - self.load


@dataclass(frozen=True)
class Unit:
    key: str
    label: str
    reg_ids: tuple[int, ...]


@dataclass
class Decision:
    unit_key: str
    label: str
    reg_ids: list[int]
    supervisor_id: int | None
    reason: str


@dataclass
class AllocationPlan:
    mode: str
    decisions: list[Decision] = field(default_factory=list)
    loads_after: dict[int, int] = field(default_factory=dict)

    @property
    def assigned(self) -> list[Decision]:
        return [d for d in self.decisions if d.supervisor_id is not None]

    @property
    def unassigned(self) -> list[Decision]:
        return [d for d in self.decisions if d.supervisor_id is None]

    def as_dict(self) -> dict:
        return {"mode": self.mode, "decisions": [d.__dict__ for d in self.decisions], "loads_after": {str(k): v for k, v in sorted(self.loads_after.items())},
                "assigned_students": sum(len(d.reg_ids) for d in self.assigned), "unassigned_students": sum(len(d.reg_ids) for d in self.unassigned)}

    def digest(self) -> str:
        return hashlib.sha256(json.dumps(self.as_dict(), sort_keys=True, separators=(",", ":")).encode()).hexdigest()[:24]


def _pick(sups: list[Sup], size: int) -> Sup | None:
    ok = [s for s in sups if s.remaining() >= size]
    return min(ok, key=lambda s: (s.load, s.id)) if ok else None


def plan_allocation(supervisors: list[Sup], units: list[Unit], mode: str = "student", split: bool = True) -> AllocationPlan:
    if mode not in MODES:
        raise ValueError(f"mode must be one of {MODES}")
    sups = [Sup(s.id, s.name, s.load, s.capacity) for s in sorted(supervisors, key=lambda s: s.id)]  # work on copies
    plan = AllocationPlan(mode)
    queue = sorted(units, key=lambda u: (-len(u.reg_ids), u.key))
    if not sups:
        plan.decisions = [Decision(u.key, u.label, list(u.reg_ids), None, "no supervisors are available") for u in queue]
        return plan

    def place(u: Unit) -> Decision:
        size = len(u.reg_ids)
        s = _pick(sups, size)
        if s is None:
            return Decision(u.key, u.label, list(u.reg_ids), None, f"no supervisor has remaining capacity for {size} student(s)")
        eligible = sum(1 for x in sups if x.remaining() >= size)
        why = f"{s.name}: lowest load ({s.load}) among {eligible} supervisor(s) with room for {size}"
        s.load += size
        return Decision(u.key, u.label, list(u.reg_ids), s.id, why)

    for u in queue:
        if mode == "section" and split and len(u.reg_ids) > 1 and _pick(sups, len(u.reg_ids)) is None:
            for rid in u.reg_ids:  # does not fit whole anywhere: fall back to individual placement, explained
                d = place(Unit(f"{u.key}/{rid}", f"{u.label} (split)", (rid,)))
                plan.decisions.append(d)
        else:
            plan.decisions.append(place(u))
    plan.loads_after = {s.id: s.load for s in sups}
    return plan

