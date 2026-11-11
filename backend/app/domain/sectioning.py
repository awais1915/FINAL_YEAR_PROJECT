"""Deterministic, balanced section planning (pure Python, no DB).

Rules
- Only students passed in (the unsectioned, eligible ones) are placed; nobody is placed twice.
- Existing sections with free seats are filled first (same batch in 'separate' mode; batch-less/mixed sections in 'mixed' mode).
- Whatever is left goes into the fewest new sections that respect the capacity (k = ceil(n / capacity)), sized as evenly as
  possible (sizes differ by at most 1) - so no section is empty and none exceeds capacity.
- Output depends only on the inputs (stable ordering by batch name, registration number, id), so previews are reproducible.
"""
from __future__ import annotations

import hashlib
import json
import math
from dataclasses import dataclass, field

STRATEGIES = ("separate", "mixed")
MAX_CAPACITY = 500


class PlanError(ValueError):
    pass


@dataclass(frozen=True)
class Candidate:
    reg_id: int
    reg_no: str
    batch_id: int | None
    batch_name: str = ""


@dataclass(frozen=True)
class ExistingSection:
    id: int
    name: str
    batch_id: int | None
    count: int
    capacity: int | None


@dataclass
class NewSection:
    name: str
    batch_id: int | None
    members: list[int] = field(default_factory=list)
    batch_mix: dict[str, int] = field(default_factory=dict)


@dataclass
class Fill:
    section_id: int
    name: str
    members: list[int] = field(default_factory=list)


@dataclass
class Plan:
    strategy: str
    capacity: int
    new_sections: list[NewSection]
    fills: list[Fill]
    total_students: int

    def as_dict(self) -> dict:
        sizes = [len(s.members) for s in self.new_sections]
        return {"strategy": self.strategy, "capacity": self.capacity, "total_students": self.total_students,
                "new_sections": [{"name": s.name, "batch_id": s.batch_id, "size": len(s.members), "members": s.members, "batch_mix": s.batch_mix}
                                 for s in self.new_sections],
                "fills": [{"section_id": f.section_id, "name": f.name, "size": len(f.members), "members": f.members} for f in self.fills],
                "min_new_size": min(sizes) if sizes else None, "max_new_size": max(sizes) if sizes else None}

    def digest(self) -> str:
        payload = json.dumps(self.as_dict(), sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(payload.encode()).hexdigest()[:24]


def balanced_sizes(n: int, capacity: int) -> list[int]:
    """n students, max `capacity` per section -> list of section sizes (largest first), differing by at most one."""
    if capacity < 1:
        raise PlanError("capacity must be at least 1")
    if n <= 0:
        return []
    k = math.ceil(n / capacity)
    base, extra = divmod(n, k)
    return [base + 1] * extra + [base] * (k - extra)


def _letters(i: int) -> str:
    s = ""
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s


def _name_gen(taken: set[str], prefix: str):
    i = 0
    while True:
        name = f"{prefix} {_letters(i)}".strip()
        i += 1
        if name.lower() not in taken:
            taken.add(name.lower())
            yield name


def plan_sections(candidates: list[Candidate], capacity: int, strategy: str, existing: list[ExistingSection] | None = None,
                  taken_names: set[str] | None = None) -> Plan:
    if strategy not in STRATEGIES:
        raise PlanError(f"strategy must be one of {STRATEGIES}")
    if not 1 <= capacity <= MAX_CAPACITY:
        raise PlanError(f"capacity must be between 1 and {MAX_CAPACITY}")
    ids = [c.reg_id for c in candidates]
    if len(ids) != len(set(ids)):
        raise PlanError("duplicate student in allocation input")
    ordered = sorted(candidates, key=lambda c: (c.batch_name.lower(), c.reg_no.upper(), c.reg_id))
    names = {n.lower() for n in (taken_names or set())} | {s.name.lower() for s in (existing or [])}
    groups: dict[int | None, list[Candidate]] = {}
    if strategy == "separate":
        for c in ordered:
            groups.setdefault(c.batch_id, []).append(c)
    else:
        groups[None] = ordered
    batch_names = {c.batch_id: c.batch_name for c in ordered}
    new_sections: list[NewSection] = []
    fills: list[Fill] = []
    for batch_id in sorted(groups, key=lambda b: (batch_names.get(b, "").lower(), -1 if b is None else b)):
        pool = list(groups[batch_id])
        # 1) fill free seats of existing sections that belong to this group
        usable = sorted((s for s in (existing or []) if s.batch_id == batch_id), key=lambda s: (s.name.lower(), s.id))
        for s in usable:
            cap = s.capacity if s.capacity is not None else capacity
            free = cap - s.count
            if free <= 0 or not pool:
                continue
            take, pool = pool[:free], pool[free:]
            fills.append(Fill(s.id, s.name, [c.reg_id for c in take]))
        if not pool:
            continue
        # 2) the rest goes to new, evenly sized sections
        sizes = balanced_sizes(len(pool), capacity)
        k = len(sizes)
        prefix = f"{batch_names[batch_id]} - Section" if strategy == "separate" and batch_id is not None else "Section"
        gen = _name_gen(names, prefix)
        groups_new = [NewSection(next(gen), batch_id if strategy == "separate" else None) for _ in range(k)]
        if strategy == "separate":  # contiguous registration-number ranges per section
            pos = 0
            for sec, size in zip(groups_new, sizes):
                sec.members = [c.reg_id for c in pool[pos:pos + size]]
                pos += size
        else:  # deal round-robin so every section gets a similar batch mix
            for i, c in enumerate(pool):
                groups_new[i % k].members.append(c.reg_id)
        by_id = {c.reg_id: c for c in pool}
        for sec in groups_new:
            for rid in sec.members:
                bn = by_id[rid].batch_name or "No batch"
                sec.batch_mix[bn] = sec.batch_mix.get(bn, 0) + 1
        new_sections.extend(groups_new)
    plan = Plan(strategy, capacity, new_sections, fills, len(candidates))
    placed = [r for s in new_sections for r in s.members] + [r for f in fills for r in f.members]
    if sorted(placed) != sorted(ids):  # defensive invariant
        raise PlanError("internal error: allocation did not place every student exactly once")
    return plan


def plan_rebalance(sections: dict[int, list[tuple[int, str]]], capacity: dict[int, int | None]) -> list[tuple[int, int, int]]:
    """Even out section sizes with the FEWEST moves. sections: id -> [(reg_id, reg_no)].
    Returns [(reg_id, from_section, to_section)]. Raises PlanError if the total cannot fit the capacities."""
    if len(sections) < 2:
        raise PlanError("select at least two sections to rebalance")
    n = sum(len(m) for m in sections.values())
    k = len(sections)
    base, extra = divmod(n, k)
    # larger targets go to currently larger sections (tie: lower id) -> fewer moves, deterministic
    order = sorted(sections, key=lambda s: (-len(sections[s]), s))
    target = {s: base + (1 if i < extra else 0) for i, s in enumerate(order)}
    for s, t in target.items():
        cap = capacity.get(s)
        if cap is not None and t > cap:
            raise PlanError(f"the selected sections cannot hold {n} students within their capacities")
    surplus = []
    for s in sorted(sections):
        members = sorted(sections[s], key=lambda m: (m[1].upper(), m[0]))
        over = len(members) - target[s]
        if over > 0:
            surplus += [(rid, s) for rid, _ in members[len(members) - over:]]
    moves = []
    for s in sorted(sections):
        need = target[s] - len(sections[s])
        for _ in range(max(need, 0)):
            rid, frm = surplus.pop(0)
            moves.append((rid, frm, s))
    return moves
