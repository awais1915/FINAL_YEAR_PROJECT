"""Reproducible evaluation on the SYNTHETIC set:  python -m app.ai.run_evaluation  [--models bge-small minilm]
Compares transparent baselines with the combined matcher; sentence-embedding models are included only if installed."""
import argparse
import json
from datetime import date

from app.ai.embeddings import CANDIDATE_MODELS, SentenceTransformerBackend, TfidfBackend
from app.ai.evaluation import evaluate
from app.ai.matching import MatchConfig, rank
from app.ai.synthetic_data import LABELS, OPPORTUNITIES, STUDENTS

OPPS = [{**o, "status": "published", "application_deadline": None, "work_mode": "unknown"} for o in OPPORTUNITIES]
TODAY = date(2026, 1, 1)


def _ranker(backend, cfg):
    return lambda s: [r["opportunity_id"] for r in rank(s, {}, OPPS, backend, cfg, TODAY)["results"]]


def run(models: list[str]) -> dict:
    out = {}
    tfidf = TfidfBackend()
    out["baseline: skill overlap only"] = evaluate(_ranker(tfidf, MatchConfig(1, 0, 0)), STUDENTS, LABELS)
    out["baseline: TF-IDF text similarity only"] = evaluate(_ranker(tfidf, MatchConfig(0, 1, 0)), STUDENTS, LABELS)
    out["combined (skill 0.5 + TF-IDF 0.3, renormalised)"] = evaluate(_ranker(tfidf, MatchConfig()), STUDENTS, LABELS)
    for m in models:
        name = CANDIDATE_MODELS.get(m, m)
        try:
            be = SentenceTransformerBackend(name)
        except Exception as e:
            out[f"{name}"] = f"NOT RUN: {type(e).__name__} (install sentence-transformers and cache the model)"
            continue
        out[f"embedding only: {name}"] = evaluate(_ranker(be, MatchConfig(0, 1, 0)), STUDENTS, LABELS)
        out[f"combined: {name}"] = evaluate(_ranker(be, MatchConfig()), STUDENTS, LABELS)
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", nargs="*", default=["bge-small", "minilm"])
    print(json.dumps(run(ap.parse_args().models), indent=2))
