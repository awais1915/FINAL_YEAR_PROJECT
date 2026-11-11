import itertools
import random

import pytest

from app.domain.allocation import Sup, Unit, plan_allocation
from app.domain.sectioning import Candidate, ExistingSection, PlanError, balanced_sizes, plan_rebalance, plan_sections


def _cands(spec: dict[int, int]) -> list[Candidate]:
    out, n = [], 0
    for b, cnt in spec.items():
        for _ in range(cnt):
            n += 1
            out.append(Candidate(n, f"R{n:04d}", b, f"Batch{b}"))
    return out


def test_95_students_capacity_25_gives_4_balanced_sections():
    assert balanced_sizes(95, 25) == [24, 24, 24, 23]
    assert balanced_sizes(100, 25) == [25, 25, 25, 25]
    assert balanced_sizes(1, 25) == [1] and balanced_sizes(0, 25) == []
    with pytest.raises(PlanError):
        balanced_sizes(5, 0)


def test_mixed_strategy_balances_across_batches():
    p = plan_sections(_cands({1: 30, 2: 40, 3: 25}), 25, "mixed")
    sizes = sorted(len(s.members) for s in p.new_sections)
    assert sizes == [23, 24, 24, 24] and len(p.new_sections) == 4  # 95 -> 4 sections
    assert all(s.batch_id is None for s in p.new_sections)
    assert all(len(s.batch_mix) == 3 for s in p.new_sections)  # each section mixes all three batches


def test_separate_strategy_keeps_batches_apart():
    p = plan_sections(_cands({1: 30, 2: 20}), 25, "separate")
    by_batch = {}
    for s in p.new_sections:
        assert len(s.batch_mix) == 1 and s.batch_id is not None
        by_batch.setdefault(s.batch_id, []).append(len(s.members))
    assert sorted(by_batch[1]) == [15, 15] and by_batch[2] == [20]


def test_deterministic_and_input_order_independent():
    c = _cands({1: 33, 2: 27})
    shuffled = c[:]
    random.Random(7).shuffle(shuffled)
    assert plan_sections(c, 20, "mixed").digest() == plan_sections(shuffled, 20, "mixed").digest()
    assert plan_sections(c, 20, "separate").digest() == plan_sections(shuffled, 20, "separate").digest()


@pytest.mark.parametrize("strategy,seed", list(itertools.product(("mixed", "separate"), range(25))))
def test_invariants_hold_for_random_inputs(strategy, seed):
    rnd = random.Random(seed)
    spec = {b: rnd.randint(0, 60) for b in range(1, rnd.randint(2, 5))}
    cap = rnd.randint(1, 40)
    cands = _cands(spec)
    p = plan_sections(cands, cap, strategy)
    placed = [r for s in p.new_sections for r in s.members]
    assert sorted(placed) == sorted(c.reg_id for c in cands)            # everyone once, nobody twice
    assert all(0 < len(s.members) <= cap for s in p.new_sections)        # never empty, never over capacity
    if strategy == "mixed" and p.new_sections:
        sizes = [len(s.members) for s in p.new_sections]
        assert max(sizes) - min(sizes) <= 1                              # as even as possible


def test_existing_sections_are_filled_first_and_names_do_not_clash():
    existing = [ExistingSection(10, "Section A", None, 20, 25)]
    p = plan_sections(_cands({1: 30}), 25, "mixed", existing)
    assert p.fills[0].section_id == 10 and len(p.fills[0].members) == 5
    assert [s.name for s in p.new_sections] == ["Section B"] and len(p.new_sections[0].members) == 25


def test_rebalance_uses_fewest_moves_and_respects_capacity():
    secs = {1: [(i, f"R{i:03d}") for i in range(1, 21)], 2: [(i, f"R{i:03d}") for i in range(21, 25)], 3: [(25, "R025")]}
    moves = plan_rebalance(secs, {1: 30, 2: 30, 3: 30})
    final = {s: len(m) for s, m in secs.items()}
    for _, a, b in moves:
        final[a] -= 1
        final[b] += 1
    assert sorted(final.values()) == [8, 8, 9] and len(moves) == 11  # 25 students over 3 sections; only surplus moves
    with pytest.raises(PlanError):
        plan_rebalance(secs, {1: 5, 2: 5, 3: 5})
    with pytest.raises(PlanError):
        plan_rebalance({1: []}, {})


def test_supervisor_allocation_is_balanced_capacity_aware_and_explained():
    sups = [Sup(1, "A", 0, 10), Sup(2, "B", 5, 10), Sup(3, "C", 0, 3)]
    units = [Unit(f"s{i}", f"S{i}", (i,)) for i in range(1, 11)]
    p = plan_allocation(sups, units, "student")
    loads = p.loads_after
    assert sum(loads.values()) == 5 + 10 and loads[3] <= 3 and loads[1] <= 10 and loads[2] <= 10
    assert max(loads.values()) - min(loads.values()) <= 5 and all(d.reason for d in p.decisions)
    assert plan_allocation(sups, units, "student").digest() == p.digest()   # reproducible


def test_allocation_reports_unassignable_instead_of_overloading():
    p = plan_allocation([Sup(1, "A", 2, 3)], [Unit(f"s{i}", f"S{i}", (i,)) for i in range(5)], "student")
    assert len(p.assigned) == 1 and len(p.unassigned) == 4
    assert "capacity" in p.unassigned[0].reason
    assert plan_allocation([], [Unit("s", "S", (1,))]).unassigned[0].reason == "no supervisors are available"


def test_section_mode_keeps_section_together_or_splits_when_needed():
    sups = [Sup(1, "A", 0, 4), Sup(2, "B", 0, 4)]
    whole = plan_allocation(sups, [Unit("sec1", "Sec 1", (1, 2, 3)), Unit("sec2", "Sec 2", (4, 5, 6))], "section")
    assert [len(d.reg_ids) for d in whole.assigned] == [3, 3] and len({d.supervisor_id for d in whole.assigned}) == 2
    split = plan_allocation([Sup(1, "A", 0, 4), Sup(2, "B", 0, 4)], [Unit("big", "Big", tuple(range(1, 8)))], "section", split=True)
    assert sum(len(d.reg_ids) for d in split.assigned) == 7 and len(split.assigned) == 7
    nosplit = plan_allocation([Sup(1, "A", 0, 4), Sup(2, "B", 0, 4)], [Unit("big", "Big", tuple(range(1, 8)))], "section", split=False)
    assert len(nosplit.unassigned) == 1
