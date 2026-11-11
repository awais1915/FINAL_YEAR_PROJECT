"""Ranking metrics. Relevance labels are graded integers (0 = not relevant, 1 = relevant, 2 = highly relevant)."""
from __future__ import annotations

import math
from typing import Callable, Sequence


def precision_at_k(ranked: Sequence, rel: dict, k: int, threshold: int = 1) -> float:
    top = list(ranked)[:k]
    return sum(1 for x in top if rel.get(x, 0) >= threshold) / k if k > 0 else 0.0


def recall_at_k(ranked: Sequence, rel: dict, k: int, threshold: int = 1) -> float | None:
    total = sum(1 for v in rel.values() if v >= threshold)
    if total == 0:
        return None  # undefined, excluded from averages
    return sum(1 for x in list(ranked)[:k] if rel.get(x, 0) >= threshold) / total


def ndcg_at_k(ranked: Sequence, rel: dict, k: int) -> float | None:
    gains = [rel.get(x, 0) for x in list(ranked)[:k]]
    dcg = sum((2 ** g - 1) / math.log2(i + 2) for i, g in enumerate(gains))
    ideal = sorted(rel.values(), reverse=True)[:k]
    idcg = sum((2 ** g - 1) / math.log2(i + 2) for i, g in enumerate(ideal))
    return None if idcg == 0 else dcg / idcg


def evaluate(rank_fn: Callable[[dict], list], students: dict[str, dict], labels: dict[str, dict], ks=(1, 3, 5)) -> dict:
    """rank_fn(student_dict) -> ordered list of opportunity ids. Returns macro-averages over students with labels."""
    out: dict[str, float] = {}
    for k in ks:
        p, r, n = [], [], []
        for sid, s in students.items():
            ranked = rank_fn(s)
            rel = labels[sid]
            p.append(precision_at_k(ranked, rel, k))
            if (x := recall_at_k(ranked, rel, k)) is not None:
                r.append(x)
            if (x := ndcg_at_k(ranked, rel, k)) is not None:
                n.append(x)
        mean = lambda v: round(sum(v) / len(v), 4) if v else None  # noqa: E731
        out.update({f"P@{k}": mean(p), f"R@{k}": mean(r), f"NDCG@{k}": mean(n)})
    out["students"] = len(students)
    return out
