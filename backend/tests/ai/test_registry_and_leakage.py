import hashlib
import json
import tempfile
import unittest
from datetime import date
from pathlib import Path

from app.ai.embeddings import TfidfBackend
from app.ai.matching import FEATURE_NAMES, feature_row, rank
from app.ai.ml_data import (LeakageError, assert_fit_on_train, check_no_leakage, forbid_target_columns, group_split, text_fingerprint,
                            time_split)
from app.ai.registry import MODEL_SPECS, ManifestRanker, all_status, inspect_model, validate_manifest
from app.ai.synthetic_data import OPPORTUNITIES, STUDENTS


def write_model(root: Path, model_id="match_ranker", **over):
    d = root / model_id
    d.mkdir(parents=True)
    art = d / "model.joblib"
    art.write_bytes(b"fake-model-bytes")
    m = {"model_id": model_id, "version": "1.0.0", "framework": "sklearn-joblib", "artifacts": [{"file": "model.joblib", "sha256": hashlib.sha256(b"fake-model-bytes").hexdigest()}],
         "input_schema_version": "1", "trained_on": {"dataset_version": "d1", "split_sizes": {"train": 70, "val": 15, "test": 15}, "leakage_checked": True},
         "metrics": {"ndcg@5": 0.8}, "created_at": "2026-12-01T10:00:00Z", "feature_names": FEATURE_NAMES}
    m.update(over)
    (d / "manifest.json").write_text(json.dumps(m))
    return d


class Registry(unittest.TestCase):
    def test_nothing_connected_is_reported_honestly(self):
        with tempfile.TemporaryDirectory() as t:
            st = all_status(t)
            self.assertEqual({s["model_id"] for s in st}, set(MODEL_SPECS))
            for s in st:
                self.assertEqual(s["status"], "not_connected")
                self.assertIn("Not Connected", s["label"])
                self.assertIsNone(s["metrics"])               # never fabricated

    def test_valid_model_is_connected(self):
        with tempfile.TemporaryDirectory() as t:
            write_model(Path(t))
            s = inspect_model("match_ranker", t)
            self.assertEqual((s["status"], s["version"]), ("connected", "1.0.0"))

    def test_tampered_or_unevaluated_models_are_rejected(self):
        with tempfile.TemporaryDirectory() as t:
            d = write_model(Path(t))
            (d / "model.joblib").write_bytes(b"tampered")
            s = inspect_model("match_ranker", t)
            self.assertEqual(s["status"], "invalid")
            self.assertTrue(any("checksum" in p for p in s["problems"]))
        with tempfile.TemporaryDirectory() as t:
            write_model(Path(t), metrics={})
            self.assertEqual(inspect_model("match_ranker", t)["status"], "invalid")
        with tempfile.TemporaryDirectory() as t:
            write_model(Path(t), trained_on={"dataset_version": "d", "split_sizes": {}, "leakage_checked": False})
            self.assertEqual(inspect_model("match_ranker", t)["status"], "invalid")

    def test_path_traversal_in_manifest_blocked(self):
        with tempfile.TemporaryDirectory() as t:
            write_model(Path(t), artifacts=[{"file": "../../etc/passwd", "sha256": "0" * 64}])
            s = inspect_model("match_ranker", t)
            self.assertEqual(s["status"], "invalid")
            self.assertTrue(any("escapes" in p for p in s["problems"]))

    def test_bad_manifest_shapes(self):
        self.assertTrue(validate_manifest([], "match_ranker"))
        self.assertTrue(validate_manifest({"model_id": "x"}, "match_ranker"))
        with tempfile.TemporaryDirectory() as t:
            d = Path(t) / "match_ranker"; d.mkdir()
            (d / "manifest.json").write_text("not json")
            self.assertEqual(inspect_model("match_ranker", t)["status"], "invalid")

    def test_ranker_wrapper_orders_features_by_manifest(self):
        class Est:
            def predict(self, X): return [row[0] * 0.5 + row[1] * 0.5 for row in X]
        r = ManifestRanker(Est(), ["skill", "semantic"], "1")
        self.assertEqual(r.predict([{"skill": 1.0, "semantic": 0.0}]), [0.5])
        with self.assertRaises(ValueError):
            r.predict([{"skill": 1.0}])
        class Big:
            def predict(self, X): return [7.0 for _ in X]
        self.assertEqual(ManifestRanker(Big(), ["skill"], "1").predict([{"skill": 0.0}]), [1.0])   # clamped to 0..1


class RankerHook(unittest.TestCase):
    OPPS = [{**o, "status": "published", "application_deadline": None, "work_mode": "unknown"} for o in OPPORTUNITIES]

    def test_no_ranker_means_no_learned_score(self):
        out = rank(STUDENTS["S2"], {}, self.OPPS, TfidfBackend(), today=date(2026, 1, 1))
        self.assertIsNone(out["learned_ranker_version"])
        self.assertTrue(all("learned_score" not in r for r in out["results"]))

    def test_connected_ranker_adds_separate_score_and_can_reorder(self):
        class Fav:
            version = "9"
            def predict(self, rows): return [1.0 if r["required_total"] == 1.0 else 0.0 for r in rows]
        base = rank(STUDENTS["S2"], {}, self.OPPS, TfidfBackend(), today=date(2026, 1, 1))
        out = rank(STUDENTS["S2"], {}, self.OPPS, TfidfBackend(), today=date(2026, 1, 1), ranker=Fav(), use_learned_ordering=True)
        self.assertEqual(out["learned_ranker_version"], "9")
        self.assertTrue(all("learned_score" in r and "score" in r for r in out["results"]))
        self.assertEqual({r["opportunity_id"] for r in out["results"]}, {r["opportunity_id"] for r in base["results"]})
        self.assertEqual(out["results"][0]["learned_score"], 1.0)

    def test_broken_ranker_never_breaks_recommendations(self):
        class Boom:
            version = "x"
            def predict(self, rows): raise RuntimeError("bad model")
        out = rank(STUDENTS["S1"], {}, self.OPPS, TfidfBackend(), today=date(2026, 1, 1), ranker=Boom())
        self.assertEqual(len(out["results"]), len(self.OPPS))
        self.assertTrue(all("learned_score" not in r for r in out["results"]))

    def test_feature_row_matches_declared_names(self):
        r = rank(STUDENTS["S1"], {}, self.OPPS, TfidfBackend(), today=date(2026, 1, 1))["results"][0]
        self.assertEqual(sorted(feature_row(r)), sorted(FEATURE_NAMES))


class Leakage(unittest.TestCase):
    def data(self):
        recs = []
        for s in range(40):
            for j in range(3):                       # 3 rows per student
                recs.append({"student_id": f"S{s}", "t": s * 10 + j, "cv": f"cv text of student {s}"})
        return recs

    def test_group_split_keeps_students_separate_and_is_reproducible(self):
        a = group_split(self.data(), seed=1)
        b = group_split(self.data(), seed=1)
        check_no_leakage(a)
        self.assertEqual([r["student_id"] for r in a["test"]], [r["student_id"] for r in b["test"]])
        self.assertEqual(sum(len(v) for v in a.values()), 120)
        self.assertTrue(all(len(v) > 0 for v in a.values()))

    def test_row_level_split_would_leak_and_is_detected(self):
        recs = self.data()
        bad = {"train": recs[:60], "val": recs[60:90], "test": recs[90:]}
        bad["train"] += recs[90:92]                  # same student already in test
        with self.assertRaises(LeakageError):
            check_no_leakage(bad)

    def test_duplicate_cv_text_across_students_is_merged_into_one_group(self):
        recs = [{"student_id": f"S{i}", "cv": "Python SQL Docker.  Projects: API"} for i in range(6)]
        recs += [{"student_id": f"S{i}", "cv": f"unique cv {i}"} for i in range(6, 40)]
        s = group_split(recs, text_key="cv", seed=3)
        check_no_leakage(s, text_key="cv")
        where = {name for name, rows in s.items() for r in rows if r["student_id"] in {f"S{i}" for i in range(6)}}
        self.assertEqual(len(where), 1)              # all copies of the same CV stay together

    def test_duplicate_text_leak_detected(self):
        splits = {"train": [{"student_id": "A", "cv": "Same CV text"}], "test": [{"student_id": "B", "cv": "same   cv TEXT!"}]}
        with self.assertRaises(LeakageError):
            check_no_leakage(splits, text_key="cv")
        self.assertEqual(text_fingerprint("Hello,  World"), text_fingerprint("hello world"))

    def test_time_split_and_future_leak(self):
        s = time_split(self.data(), "t")
        check_no_leakage(s, time_key="t")
        s["train"].append({"student_id": "Z", "t": 10**6, "cv": ""})
        with self.assertRaises(LeakageError):
            check_no_leakage(s, time_key="t")

    def test_preprocessing_fit_and_target_columns(self):
        assert_fit_on_train({1, 2, 3}, {1, 2})
        with self.assertRaises(LeakageError):
            assert_fit_on_train({1, 2, 3}, {1, 2, 9})
        forbid_target_columns({"skill": 1}, {"placed"})
        with self.assertRaises(LeakageError):
            forbid_target_columns({"skill": 1, "placed": 1}, {"placed"})

    def test_bad_ratios(self):
        with self.assertRaises(ValueError):
            group_split(self.data(), ratios=(0.5, 0.5, 0.5))


if __name__ == "__main__":
    unittest.main()
