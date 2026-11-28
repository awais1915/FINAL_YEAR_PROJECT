"""Leakage-safe data utilities for training models OUTSIDE this app (Google Colab) and for checking them.

Copy this single file into your Colab notebook (it only needs the standard library). Rules it enforces:
  * the SAME student never appears in two splits (group split on the student id, not on rows);
  * near-duplicate texts (same CV pasted twice, re-uploaded versions) never straddle splits;
  * temporal splits never train on the future;
  * preprocessing/vocabulary is fitted on TRAIN rows only (assert_fit_on_train).
"""
from __future__ import annotations

import hashlib
import random
import re
from collections import defaultdict


class LeakageError(AssertionError):
    pass


def text_fingerprint(text: str) -> str:
    """Whitespace/case/punctuation-insensitive hash: re-uploaded or lightly edited copies of a CV share it."""
    norm = re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).strip()
    return hashlib.sha256(norm.encode()).hexdigest()


def group_split(records: list[dict], group_key: str = "student_id", ratios=(0.7, 0.15, 0.15), seed: int = 42,
                text_key: str | None = None) -> dict[str, list[dict]]:
    """Split by GROUP. If text_key is given, records sharing a text fingerprint are merged into one group first."""
    if abs(sum(ratios) - 1.0) > 1e-9 or len(ratios) != 3 or min(ratios) < 0:
        raise ValueError("ratios must be three non-negative numbers summing to 1")
    parent: dict = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    first_by_fp: dict[str, object] = {}
    for r in records:
        g = r[group_key]
        find(g)
        if text_key and r.get(text_key):
            fp = text_fingerprint(r[text_key])
            if fp in first_by_fp:
                parent[find(g)] = find(first_by_fp[fp])
            else:
                first_by_fp[fp] = g
    groups: dict = defaultdict(list)
    for r in records:
        groups[find(r[group_key])].append(r)
    keys = sorted(groups, key=str)
    random.Random(seed).shuffle(keys)
    total = len(records)
    out = {"train": [], "val": [], "test": []}
    targets = {"train": ratios[0] * total, "val": ratios[1] * total}
    for k in keys:
        if len(out["train"]) < targets["train"]:
            out["train"] += groups[k]
        elif len(out["val"]) < targets["val"]:
            out["val"] += groups[k]
        else:
            out["test"] += groups[k]
    return out


def time_split(records: list[dict], time_key: str, ratios=(0.7, 0.15, 0.15)) -> dict[str, list[dict]]:
    """Chronological split: validation/test are strictly later than training."""
    rs = sorted(records, key=lambda r: r[time_key])
    n = len(rs)
    a, b = int(n * ratios[0]), int(n * (ratios[0] + ratios[1]))
    return {"train": rs[:a], "val": rs[a:b], "test": rs[b:]}


def check_no_leakage(splits: dict[str, list[dict]], group_key: str = "student_id", text_key: str | None = None,
                     time_key: str | None = None) -> None:
    """Raise LeakageError describing the first problem found; returns None when clean."""
    names = list(splits)
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            shared = {r[group_key] for r in splits[a]} & {r[group_key] for r in splits[b]}
            if shared:
                raise LeakageError(f"{group_key} appears in both {a} and {b}: {sorted(map(str, shared))[:5]}")
            if text_key:
                fa = {text_fingerprint(r.get(text_key, "")) for r in splits[a] if r.get(text_key)}
                fb = {text_fingerprint(r.get(text_key, "")) for r in splits[b] if r.get(text_key)}
                if fa & fb:
                    raise LeakageError(f"near-duplicate {text_key} shared between {a} and {b}")
    if time_key and splits.get("train") and splits.get("test"):
        if max(r[time_key] for r in splits["train"]) > min(r[time_key] for r in splits["test"]):
            raise LeakageError("training data contains records newer than the test set (future leakage)")


def assert_fit_on_train(train_ids: set, fit_ids: set) -> None:
    """Call with the ids used to fit any scaler/vectoriser/encoder: it must be a subset of the training ids."""
    extra = set(fit_ids) - set(train_ids)
    if extra:
        raise LeakageError(f"preprocessing was fitted on {len(extra)} non-training rows")


def forbid_target_columns(features: dict, forbidden: set[str]) -> None:
    """Target leakage guard: label-derived columns (e.g. 'placed', 'offer_status') must not be model inputs."""
    bad = sorted(set(features) & forbidden)
    if bad:
        raise LeakageError(f"label-derived feature(s) used as input: {bad}")
