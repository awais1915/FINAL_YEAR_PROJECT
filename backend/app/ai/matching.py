"""Explainable student-opportunity matching.

Pipeline per (student, opportunity):
 1. Eligibility (mandatory rules) is evaluated SEPARATELY from the score.
 2. Components in [0,1]: skill (required weight 1.0, preferred 0.5), semantic (text similarity from a backend),
    preference (domain / work mode / location, only the preferences the student actually set).
 3. Overall = weighted average of the components that are AVAILABLE (weights renormalised), scaled to 0-100.
The score is a transparent relevance score, NOT a probability of selection. Missing information is never guessed.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import date

from app.ai import MATCHER_VERSION
from app.ai.embeddings import Backend
from app.domain.skills import extract_skills, normalize_skill

SCORE_MEANING = "Relevance score from skills, text similarity and preferences. Not a probability of getting the internship."


@dataclass(frozen=True)
class MatchConfig:
    w_skill: float = 0.50
    w_semantic: float = 0.30
    w_preference: float = 0.20
    preferred_skill_weight: float = 0.5
    min_required_ratio: float = 0.0  # 0 = off. Set e.g. 0.5 to make "at least half of required skills" mandatory.

    def as_dict(self) -> dict:
        return asdict(self)


def _canon(skill: str) -> str:
    return normalize_skill(skill) or skill.strip()


def _key(skill: str) -> str:
    return _canon(skill).lower()


def student_text(p: dict) -> str:
    parts = [", ".join(p.get("skills") or []), p.get("degree") or "", *(p.get("projects") or []),
             *(p.get("experience") or []), *(p.get("certifications") or [])]
    return " . ".join(x for x in parts if x)


def opportunity_text(o: dict) -> str:
    parts = [o.get("title") or "", o.get("domain") or "", o.get("description") or "",
             ", ".join(o.get("required_skills") or []), ", ".join(o.get("preferred_skills") or [])]
    return " . ".join(x for x in parts if x)


def eligibility(o: dict, today: date, matched_required: int, total_required: int, cfg: MatchConfig) -> dict:
    reasons = []
    if o.get("status") != "published":
        reasons.append("Opportunity is not published.")
    d = o.get("application_deadline")
    if d is not None and d < today:
        reasons.append("Application deadline has passed.")
    if total_required and cfg.min_required_ratio > 0 and matched_required / total_required < cfg.min_required_ratio:
        reasons.append(f"Fewer than {int(cfg.min_required_ratio * 100)}% of the required skills are in your profile.")
    return {"eligible": not reasons, "reasons": reasons}


def _evidence(skill: str, profile: dict) -> str | None:
    """A line from the student's OWN projects/experience/certifications that mentions the skill, else None."""
    key = skill.lower()
    for field_name in ("projects", "experience", "certifications"):
        for line in profile.get(field_name) or []:
            if any(s["skill"].lower() == key for s in extract_skills(line)):
                return f"{field_name[:-1] if field_name.endswith('s') else field_name}: {line[:200]}"
    return None


def score_one(profile: dict, prefs: dict, opp: dict, sem: float | None, cfg: MatchConfig, today: date) -> dict:
    have = {_key(s): _canon(s) for s in profile.get("skills") or []}
    req = {_key(s): _canon(s) for s in opp.get("required_skills") or []}
    pref = {_key(s): _canon(s) for s in opp.get("preferred_skills") or []}
    m_req, m_pref = [k for k in req if k in have], [k for k in pref if k in have]

    comps: dict[str, float | None] = {"skill": None, "semantic": sem, "preference": None}
    denom = len(req) + cfg.preferred_skill_weight * len(pref)
    if denom:
        comps["skill"] = (len(m_req) + cfg.preferred_skill_weight * len(m_pref)) / denom

    pref_parts, pref_notes = [], []
    if prefs.get("domains") and opp.get("domain"):
        ok = opp["domain"].lower() in {d.lower() for d in prefs["domains"]}
        pref_parts.append(1.0 if ok else 0.0)
        pref_notes.append(("Domain matches your preference" if ok else "Domain is outside your preferred domains"))
    if prefs.get("work_modes") and opp.get("work_mode") not in (None, "unknown"):
        ok = opp["work_mode"] in prefs["work_modes"]
        pref_parts.append(1.0 if ok else 0.0)
        pref_notes.append("Work mode matches your preference" if ok else "Work mode differs from your preference")
    if prefs.get("locations") and opp.get("location") and opp.get("work_mode") != "remote":
        ok = any(l.lower() in opp["location"].lower() or opp["location"].lower() in l.lower() for l in prefs["locations"])
        pref_parts.append(1.0 if ok else 0.0)
        pref_notes.append("Location matches your preference" if ok else "Location differs from your preferences")
    if pref_parts:
        comps["preference"] = sum(pref_parts) / len(pref_parts)

    weights = {"skill": cfg.w_skill, "semantic": cfg.w_semantic, "preference": cfg.w_preference}
    avail = {k: w for k, w in weights.items() if comps[k] is not None and w > 0}
    total_w = sum(avail.values())
    overall = round(100 * sum(comps[k] * w for k, w in avail.items()) / total_w, 1) if total_w else None

    elig = eligibility(opp, today, len(m_req), len(req), cfg)
    missing_req = [req[k] for k in req if k not in have]
    missing_pref = [pref[k] for k in pref if k not in have]
    reasons = []
    if req:
        reasons.append(f"You list {len(m_req)} of {len(req)} required skills.")
    if sem is not None:
        reasons.append(f"Text similarity between your confirmed profile and this role: {round(sem * 100)}%.")
    reasons += pref_notes
    unavailable = [k for k, v in comps.items() if v is None]
    if unavailable:
        reasons.append("Not scored (information missing): " + ", ".join(unavailable) + ".")
    return {
        "opportunity_id": opp.get("id"), "score": overall, "score_meaning": SCORE_MEANING,
        "components": {k: (None if v is None else round(v, 4)) for k, v in comps.items()},
        "weights_used": {k: round(w / total_w, 4) for k, w in avail.items()} if total_w else {},
        "matching_skills": [req[k] for k in m_req] + [pref[k] for k in m_pref],
        "matching_required": [req[k] for k in m_req], "missing_required": missing_req, "missing_preferred": missing_pref,
        "evidence": {s: _evidence(s, profile) or "Listed in your confirmed skills" for s in [req[k] for k in m_req]},
        "eligibility": elig, "reasons": reasons,
        "suggestions": [f"Learning {s} would strengthen this match." for s in missing_req[:3]],
    }


FEATURE_NAMES = ["skill", "semantic", "preference", "skill_missing", "semantic_missing", "preference_missing",
                 "required_total", "matched_required_ratio", "missing_required_count"]


def feature_row(r: dict) -> dict:
    """Features of one scored (student, opportunity) pair. Use THIS function when building a training set in Colab so
    training and serving compute identical features (prevents train/serve skew). Missing components are flagged, not zero-filled silently."""
    c = r["components"]
    req_total = len(r["matching_required"]) + len(r["missing_required"])
    return {"skill": c["skill"] or 0.0, "semantic": c["semantic"] or 0.0, "preference": c["preference"] or 0.0,
            "skill_missing": float(c["skill"] is None), "semantic_missing": float(c["semantic"] is None),
            "preference_missing": float(c["preference"] is None), "required_total": float(req_total),
            "matched_required_ratio": (len(r["matching_required"]) / req_total) if req_total else 0.0,
            "missing_required_count": float(len(r["missing_required"]))}


def rank(profile: dict, prefs: dict, opps: list[dict], backend: Backend, cfg: MatchConfig = MatchConfig(),
         today: date | None = None, ranker=None, use_learned_ordering: bool = False) -> dict:
    """Rank opportunities for one student. Eligible items first (by score), ineligible listed after, never hidden silently."""
    today = today or date.today()
    sims = backend.similarities(student_text(profile), [opportunity_text(o) for o in opps]) if student_text(profile).strip() else [None] * len(opps)
    results = [score_one(profile, prefs, o, s, cfg, today) for o, s in zip(opps, sims)]
    learned_version = None
    if ranker is not None and results:
        try:
            for r, val in zip(results, ranker.predict([feature_row(r) for r in results])):
                r["learned_score"] = round(val, 4)       # a model output, kept separate from the transparent score
            learned_version = ranker.version
        except Exception:                                 # a broken model must never break recommendations
            for r in results:
                r.pop("learned_score", None)
    key = (lambda r: (not r["eligibility"]["eligible"], -r.get("learned_score", -1.0), r["opportunity_id"] or 0)) if (use_learned_ordering and learned_version) else \
          (lambda r: (not r["eligibility"]["eligible"], -(r["score"] if r["score"] is not None else -1), r["opportunity_id"] or 0))
    results.sort(key=key)
    return {"results": results, "learned_ranker_version": learned_version,
            "model": {"matcher": MATCHER_VERSION, "similarity_backend": backend.name, "backend_version": backend.version},
            "config": cfg.as_dict(), "score_meaning": SCORE_MEANING}


# ----------------------------------------------------------------------------- insights (pure, unit-tested)
def match_summary(results: list[dict]) -> dict:
    """Counts over the scored results. Bands: strong >= 70, good 50-69, low < 50 (relevance, not probability)."""
    scored = [r["score"] for r in results if r["score"] is not None]
    elig = [r for r in results if r["eligibility"]["eligible"]]
    return {"total": len(results), "eligible": len(elig),
            "strong": sum(1 for s in scored if s >= 70), "good": sum(1 for s in scored if 50 <= s < 70),
            "low": sum(1 for s in scored if s < 50), "unscored": len(results) - len(scored),
            "average": round(sum(scored) / len(scored), 1) if scored else None, "best": max(scored) if scored else None}


def skill_gaps(results: list[dict], titles: dict[int, str] | None = None, top: int = 8) -> list[dict]:
    """Which missing REQUIRED skills appear in the most eligible matches, and how many matches each one would
    complete (it is the only required skill still missing). Ordered by impact; computed only from listed skills."""
    titles = titles or {}
    agg: dict[str, dict] = {}
    for r in results:
        if not r["eligibility"]["eligible"]:
            continue
        miss = r["missing_required"]
        for s in miss:
            k = s.lower()
            a = agg.setdefault(k, {"skill": s, "opportunities": 0, "would_complete": 0, "examples": []})
            a["opportunities"] += 1
            a["would_complete"] += int(len(miss) == 1)
            if len(a["examples"]) < 3 and r["opportunity_id"] in titles:
                a["examples"].append(titles[r["opportunity_id"]])
    return sorted(agg.values(), key=lambda a: (-a["would_complete"], -a["opportunities"], a["skill"].lower()))[:top]


def profile_readiness(profile: dict, prefs: dict) -> dict:
    """What the matcher can use from the confirmed profile. Each missing item lowers what can be scored."""
    checks = [
        ("skills", "At least 5 confirmed skills", len(profile.get("skills") or []) >= 5, "Skills drive 50% of the score."),
        ("projects", "At least one project described", bool(profile.get("projects")), "Projects give evidence and improve text similarity."),
        ("experience", "Experience or certifications listed", bool(profile.get("experience") or profile.get("certifications")), "Improves text similarity."),
        ("domains", "Preferred domains set", bool(prefs.get("domains")), "Needed for the preference score."),
        ("work_modes", "Preferred work modes set", bool(prefs.get("work_modes")), "Needed for the preference score."),
        ("locations", "Preferred locations set", bool(prefs.get("locations")), "Used for on-site and hybrid roles."),
    ]
    done = sum(1 for c in checks if c[2])
    return {"percent": round(100 * done / len(checks)), "skills_count": len(profile.get("skills") or []),
            "items": [{"key": k, "label": lbl, "done": ok, "why": why} for k, lbl, ok, why in checks]}


def custom_config(w_skill: float | None, w_semantic: float | None, w_preference: float | None) -> MatchConfig:
    """Student-tuned weights (what-if view). Each in [0,1]; at least one > 0; renormalised by score_one."""
    base = MatchConfig()
    vals = [base.w_skill if w_skill is None else w_skill, base.w_semantic if w_semantic is None else w_semantic,
            base.w_preference if w_preference is None else w_preference]
    if any(v < 0 or v > 1 for v in vals) or sum(vals) <= 0:
        raise ValueError("Each weight must be between 0 and 1 and at least one must be above 0.")
    return MatchConfig(w_skill=vals[0], w_semantic=vals[1], w_preference=vals[2])
