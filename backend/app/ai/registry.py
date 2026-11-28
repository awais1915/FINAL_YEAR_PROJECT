"""Registry of ML models that will be trained in Google Colab and connected later. Nothing here trains a model.

For every model the registry defines the contract (inputs, outputs, features) and reports an HONEST status:
  not_connected  - no trained model files installed; the app uses its transparent rule-based fallback and says so
  invalid        - files present but manifest/checksum check failed; the model is NOT loaded
  connected      - manifest valid and every artifact checksum matches
Pure standard-library module (joblib is imported lazily only when loading a connected sklearn model).
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime
from pathlib import Path

FRAMEWORKS = {"sklearn-joblib", "onnx", "sentence-transformers"}
MANIFEST_REQUIRED = ("model_id", "version", "framework", "artifacts", "input_schema_version", "trained_on", "metrics", "created_at")

MODEL_SPECS: dict[str, dict] = {
    "skill_extractor": {
        "title": "CV skill extractor", "task": "token-classification (NER)", "feature": "CV analysis",
        "exists_today": "Rule-based taxonomy (app/domain/skills.py): functional, no ML.",
        "needs_trained_model": "Optional: improves recall for skills outside the taxonomy.",
        "input_schema": {"text": "string: CV text with contact details already redacted"},
        "output_schema": {"skills": [{"skill": "string", "start": "int", "end": "int", "confidence": "float 0..1"}]},
        "endpoint": "POST /api/ai/skills/extract (to be added when a model is connected)",
    },
    "cv_section_parser": {
        "title": "CV section parser", "task": "sequence labelling", "feature": "CV analysis",
        "exists_today": "Heading-based parser (app/domain/cv.py): functional for conventional CVs.",
        "needs_trained_model": "Optional: handles unusual CV layouts.",
        "input_schema": {"lines": ["string"]},
        "output_schema": {"labels": ["education|projects|experience|certifications|skills|other"]},
        "endpoint": "used internally by POST /api/student/cv",
    },
    "match_ranker": {
        "title": "Internship match ranker", "task": "learning-to-rank / classification on (student, opportunity) pairs", "feature": "AI matching",
        "exists_today": "Transparent weighted score (app/ai/matching.py) with eligibility separate: functional, explainable.",
        "needs_trained_model": "Optional: learns from consented real placement outcomes. Never presented as a probability of hiring unless calibrated.",
        "input_schema": {"features": "list of dicts, keys exactly = manifest.feature_names (see app.ai.matching.FEATURE_NAMES)"},
        "output_schema": {"scores": ["float 0..1, one per input row"]},
        "endpoint": "GET /api/student/recommendations (field learned_score appears only when connected)",
    },
}


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def validate_manifest(manifest: object, model_id: str) -> list[str]:
    """Return the list of problems (empty = valid)."""
    if not isinstance(manifest, dict):
        return ["manifest.json is not a JSON object"]
    p = [f"missing field: {k}" for k in MANIFEST_REQUIRED if k not in manifest]
    if p:
        return p
    if manifest["model_id"] != model_id:
        p.append(f"model_id is {manifest['model_id']!r}, expected {model_id!r}")
    if manifest["framework"] not in FRAMEWORKS:
        p.append(f"framework must be one of {sorted(FRAMEWORKS)}")
    if not isinstance(manifest["artifacts"], list) or not manifest["artifacts"]:
        p.append("artifacts must be a non-empty list")
    else:
        for a in manifest["artifacts"]:
            if not (isinstance(a, dict) and isinstance(a.get("file"), str) and isinstance(a.get("sha256"), str) and len(a["sha256"]) == 64):
                p.append("each artifact needs file and a 64-char sha256")
                break
    if not isinstance(manifest["metrics"], dict) or not manifest["metrics"]:
        p.append("metrics are required (a model without recorded evaluation cannot be connected)")
    t = manifest["trained_on"]
    if not (isinstance(t, dict) and t.get("dataset_version") and t.get("leakage_checked") is True and isinstance(t.get("split_sizes"), dict)):
        p.append("trained_on needs dataset_version, split_sizes and leakage_checked=true")
    if model_id == "match_ranker" and not (isinstance(manifest.get("feature_names"), list) and manifest["feature_names"]):
        p.append("match_ranker needs feature_names")
    try:
        datetime.fromisoformat(str(manifest["created_at"]).replace("Z", "+00:00"))
    except ValueError:
        p.append("created_at must be an ISO date-time")
    return p


def inspect_model(model_id: str, models_dir: str | Path) -> dict:
    spec = MODEL_SPECS[model_id]
    base = {"model_id": model_id, "title": spec["title"], "task": spec["task"], "feature": spec["feature"], "exists_today": spec["exists_today"]}
    d = Path(models_dir).resolve() / model_id
    mf = d / "manifest.json"
    if not mf.is_file():
        return {**base, "status": "not_connected", "label": "Model Not Connected: training pending", "version": None, "metrics": None, "problems": []}
    try:
        manifest = json.loads(mf.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {**base, "status": "invalid", "label": "Model Integration Required", "version": None, "metrics": None, "problems": ["manifest.json cannot be read"]}
    problems = validate_manifest(manifest, model_id)
    if not problems:
        for a in manifest["artifacts"]:
            f = (d / a["file"]).resolve()
            if not f.is_relative_to(d):
                problems.append(f"artifact path escapes the model folder: {a['file']}")
            elif not f.is_file():
                problems.append(f"artifact missing: {a['file']}")
            elif _sha256(f) != a["sha256"]:
                problems.append(f"checksum mismatch: {a['file']}")
    if problems:
        return {**base, "status": "invalid", "label": "Model Integration Required", "version": manifest.get("version") if isinstance(manifest, dict) else None,
                "metrics": None, "problems": problems}
    return {**base, "status": "connected", "label": f"Connected (v{manifest['version']})", "version": manifest["version"], "metrics": manifest["metrics"],
            "trained_on": manifest["trained_on"], "problems": []}


def all_status(models_dir: str | Path) -> list[dict]:
    return [inspect_model(m, models_dir) for m in MODEL_SPECS]


class ManifestRanker:
    """Serve-time wrapper for a trained `match_ranker`. Feature order comes from the manifest, so training and
    inference cannot silently disagree."""

    def __init__(self, estimator, feature_names: list[str], version: str):
        self.estimator, self.feature_names, self.version = estimator, list(feature_names), version

    def predict(self, rows: list[dict]) -> list[float]:
        matrix = []
        for r in rows:
            missing = [k for k in self.feature_names if k not in r]
            if missing:
                raise ValueError(f"missing features: {missing}")
            matrix.append([float(r[k]) for k in self.feature_names])
        if hasattr(self.estimator, "predict_proba"):
            out = [float(x[-1]) for x in self.estimator.predict_proba(matrix)]
        else:
            out = [float(x) for x in self.estimator.predict(matrix)]
        return [min(1.0, max(0.0, x)) for x in out]


def load_ranker(models_dir: str | Path) -> ManifestRanker | None:
    """Return a ranker only when the model is connected and verified; otherwise None (fallback stays active)."""
    st = inspect_model("match_ranker", models_dir)
    if st["status"] != "connected":
        return None
    d = Path(models_dir).resolve() / "match_ranker"
    manifest = json.loads((d / "manifest.json").read_text(encoding="utf-8"))
    if manifest["framework"] != "sklearn-joblib":
        return None                      # other runtimes need an adapter; never guess
    try:
        import joblib
        est = joblib.load(d / manifest["artifacts"][0]["file"])   # checksum was verified above; only load files you produced yourself
    except Exception:
        return None
    return ManifestRanker(est, manifest["feature_names"], manifest["version"])
