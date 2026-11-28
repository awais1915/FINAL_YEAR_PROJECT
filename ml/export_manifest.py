"""Create manifest.json (with SHA-256 checksums) for a trained model folder.  Standard library only (works in Colab).
Usage: python export_manifest.py <model_dir> <model_id> <version> --dataset-version D --train N --val N --test N --metrics '{"ndcg@5":0.81}'
       [--framework sklearn-joblib] [--features skill,semantic,...]   (match_ranker needs --features)"""
import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("model_dir"); ap.add_argument("model_id"); ap.add_argument("version")
ap.add_argument("--dataset-version", required=True)
ap.add_argument("--train", type=int, required=True); ap.add_argument("--val", type=int, required=True); ap.add_argument("--test", type=int, required=True)
ap.add_argument("--metrics", required=True, help="JSON object with REAL evaluation metrics")
ap.add_argument("--framework", default="sklearn-joblib")
ap.add_argument("--features", default="")
ap.add_argument("--leakage-checked", action="store_true", default=False, help="pass only after check_no_leakage() succeeded")
a = ap.parse_args()
if not a.leakage_checked:
    raise SystemExit("Refusing: run ml_data.check_no_leakage() first and pass --leakage-checked.")
d = Path(a.model_dir)
files = [p for p in sorted(d.iterdir()) if p.is_file() and p.name != "manifest.json"]
if not files:
    raise SystemExit("No model files found in the folder.")
manifest = {"model_id": a.model_id, "version": a.version, "framework": a.framework, "input_schema_version": "1",
            "artifacts": [{"file": p.name, "sha256": hashlib.sha256(p.read_bytes()).hexdigest()} for p in files],
            "trained_on": {"dataset_version": a.dataset_version, "split_sizes": {"train": a.train, "val": a.val, "test": a.test}, "leakage_checked": True},
            "metrics": json.loads(a.metrics), "created_at": datetime.now(timezone.utc).isoformat()}
if a.features:
    manifest["feature_names"] = [x.strip() for x in a.features.split(",") if x.strip()]
(d / "manifest.json").write_text(json.dumps(manifest, indent=2))
print("wrote", d / "manifest.json")
