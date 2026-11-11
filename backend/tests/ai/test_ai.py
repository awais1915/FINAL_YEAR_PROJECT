import unittest
from datetime import date, timedelta

from app.ai import embeddings
from app.ai.embeddings import TfidfBackend, get_backend
from app.ai.evaluation import evaluate, ndcg_at_k, precision_at_k, recall_at_k
from app.ai.matching import MatchConfig, rank, score_one
from app.ai.run_evaluation import run
from app.ai.synthetic_data import OPPORTUNITIES, STUDENTS

TODAY = date(2026, 8, 1)
OPP = {"id": 1, "title": "Backend Intern", "domain": "Software Engineering", "status": "published", "application_deadline": None,
       "required_skills": ["Python", "SQL", "REST APIs"], "preferred_skills": ["Docker"], "work_mode": "remote", "location": None,
       "description": "Build REST endpoints."}
PROFILE = {"skills": ["python", "Git"], "projects": ["Built a FastAPI service with REST APIs"], "experience": [], "certifications": [], "education": [], "degree": None}


class Metrics(unittest.TestCase):
    def test_known_values(self):
        rel = {"a": 2, "b": 1, "c": 0}
        self.assertEqual(precision_at_k(["a", "c", "b"], rel, 2), 0.5)
        self.assertAlmostEqual(recall_at_k(["a", "c", "b"], rel, 1), 0.5)
        self.assertAlmostEqual(ndcg_at_k(["a", "b", "c"], rel, 3), 1.0)
        self.assertLess(ndcg_at_k(["c", "b", "a"], rel, 3), 1.0)
        self.assertIsNone(recall_at_k(["a"], {"a": 0}, 1))   # undefined, not 0
        self.assertIsNone(ndcg_at_k(["a"], {"a": 0}, 1))

    def test_evaluate_perfect_and_worst(self):
        students, labels = {"s": {}}, {"s": {1: 2, 2: 0, 3: 0}}
        self.assertEqual(evaluate(lambda s: [1, 2, 3], students, labels, ks=(1,))["NDCG@1"], 1.0)
        self.assertEqual(evaluate(lambda s: [2, 3, 1], students, labels, ks=(1,))["P@1"], 0.0)


class Scoring(unittest.TestCase):
    def test_matching_and_missing_skills_are_exact(self):
        r = score_one(PROFILE, {}, OPP, 0.4, MatchConfig(), TODAY)
        self.assertEqual(r["matching_required"], ["Python"])
        self.assertEqual(r["missing_required"], ["SQL", "REST APIs"])
        self.assertEqual(r["missing_preferred"], ["Docker"])
        self.assertTrue(r["suggestions"][0].startswith("Learning SQL"))

    def test_no_fabricated_skill_or_evidence(self):
        r = score_one(PROFILE, {}, OPP, 0.4, MatchConfig(), TODAY)
        self.assertNotIn("SQL", r["matching_skills"])
        self.assertEqual(r["evidence"], {"Python": "Listed in your confirmed skills"})  # no project line mentions Python by name

    def test_evidence_comes_from_student_text(self):
        p = {**PROFILE, "projects": ["Built a service in Python with unit tests"]}
        r = score_one(p, {}, OPP, 0.4, MatchConfig(), TODAY)
        self.assertIn("Built a service in Python", r["evidence"]["Python"])

    def test_missing_components_renormalised_not_zeroed(self):
        o = {**OPP, "required_skills": [], "preferred_skills": []}
        r = score_one(PROFILE, {}, o, 0.5, MatchConfig(), TODAY)
        self.assertIsNone(r["components"]["skill"])
        self.assertEqual(r["score"], 50.0)             # only the semantic component exists -> its value
        self.assertEqual(r["weights_used"], {"semantic": 1.0})
        self.assertIsNone(score_one(PROFILE, {}, o, None, MatchConfig(), TODAY)["score"])  # nothing to score -> None, not 0

    def test_preferences_only_count_when_set(self):
        r0 = score_one(PROFILE, {}, OPP, 0.5, MatchConfig(), TODAY)
        self.assertIsNone(r0["components"]["preference"])
        r1 = score_one(PROFILE, {"work_modes": ["onsite"], "domains": ["Software Engineering"]}, OPP, 0.5, MatchConfig(), TODAY)
        self.assertEqual(r1["components"]["preference"], 0.5)

    def test_eligibility_is_separate_from_score(self):
        closed = {**OPP, "application_deadline": TODAY - timedelta(days=1)}
        r = score_one(PROFILE, {}, closed, 0.9, MatchConfig(), TODAY)
        self.assertFalse(r["eligibility"]["eligible"])
        self.assertIsNotNone(r["score"])
        self.assertFalse(score_one(PROFILE, {}, {**OPP, "status": "pending_review"}, 0.9, MatchConfig(), TODAY)["eligibility"]["eligible"])

    def test_mandatory_skill_ratio_configurable(self):
        r = score_one(PROFILE, {}, OPP, 0.9, MatchConfig(min_required_ratio=0.5), TODAY)  # 1/3 < 0.5
        self.assertFalse(r["eligibility"]["eligible"])

    def test_score_never_labelled_probability(self):
        r = score_one(PROFILE, {}, OPP, 0.4, MatchConfig(), TODAY)
        self.assertIn("Not a probability", r["score_meaning"])


class Ranking(unittest.TestCase):
    def test_ineligible_listed_after_eligible_and_deterministic(self):
        closed = {**OPP, "id": 2, "application_deadline": TODAY - timedelta(days=1), "title": "Backend Intern 2"}
        a = rank(PROFILE, {}, [closed, OPP], TfidfBackend(), today=TODAY)
        b = rank(PROFILE, {}, [OPP, closed], TfidfBackend(), today=TODAY)
        self.assertEqual([r["opportunity_id"] for r in a["results"]], [1, 2])
        self.assertEqual(a["results"], b["results"])
        self.assertEqual(a["model"]["similarity_backend"], "tfidf-cosine")

    def test_empty_profile_has_no_semantic_score(self):
        out = rank({"skills": []}, {}, [OPP], TfidfBackend(), today=TODAY)
        self.assertIsNone(out["results"][0]["components"]["semantic"])

    def test_synthetic_top1_is_labelled_relevant(self):
        opps = [{**o, "status": "published", "application_deadline": None, "work_mode": "unknown"} for o in OPPORTUNITIES]
        from app.ai.synthetic_data import LABELS
        for sid, s in STUDENTS.items():
            top = rank(s, {}, opps, TfidfBackend(), today=TODAY)["results"][0]["opportunity_id"]
            self.assertGreaterEqual(LABELS[sid].get(top, 0), 1, sid)


class Backends(unittest.TestCase):
    def test_fallback_when_model_unavailable(self):
        embeddings._backend = None
        be = get_backend("bge-small", force_reload=True)  # sentence-transformers is not installed in the build sandbox
        self.assertIn(be.name, {"tfidf-cosine", "BAAI/bge-small-en-v1.5"})  # either is valid; never raises
        embeddings._backend = None
        self.assertEqual(get_backend("tfidf", force_reload=True).name, "tfidf-cosine")
        embeddings._backend = None

    def test_tfidf_edge_cases(self):
        t = TfidfBackend()
        self.assertEqual(t.similarities("x", []), [])
        self.assertEqual(t.similarities("", ["abc"]), [0.0])
        s = t.similarities("python backend api", ["python api server", "painting and drawing"])
        self.assertGreater(s[0], s[1])

    def test_evaluation_report_is_reproducible(self):
        self.assertEqual(run([]), run([]))


if __name__ == "__main__":
    unittest.main()
