"""AI Matching insights: summary bands, skill-gap impact, profile readiness, what-if weights (pure functions)."""
import unittest

from app.ai import matching as m


def r(oid, score, missing, eligible=True):
    return {"opportunity_id": oid, "score": score, "missing_required": missing, "eligibility": {"eligible": eligible, "reasons": []}}


class Insights(unittest.TestCase):
    def test_summary_bands(self):
        s = m.match_summary([r(1, 82, []), r(2, 55, ["SQL"]), r(3, 20, ["SQL", "Go"]), r(4, None, [], False)])
        self.assertEqual((s["total"], s["eligible"], s["strong"], s["good"], s["low"], s["unscored"]), (4, 3, 1, 1, 1, 1))
        self.assertEqual((s["best"], s["average"]), (82, 52.3))
        self.assertIsNone(m.match_summary([])["average"])

    def test_skill_gaps_ordered_by_impact_and_ignore_ineligible(self):
        res = [r(1, 60, ["SQL"]), r(2, 50, ["SQL", "Go"]), r(3, 40, ["Go"]), r(4, 30, ["Rust"], eligible=False)]
        g = m.skill_gaps(res, {1: "A", 2: "B", 3: "C"})
        self.assertEqual([x["skill"] for x in g], ["Go", "SQL"])  # tie on would_complete (1), then by count, then name
        self.assertEqual(g[1], {"skill": "SQL", "opportunities": 2, "would_complete": 1, "examples": ["A", "B"]})
        self.assertNotIn("Rust", [x["skill"] for x in g])

    def test_readiness(self):
        p = m.profile_readiness({"skills": ["a", "b", "c", "d", "e"], "projects": ["x"]}, {"domains": ["Web"]})
        self.assertEqual(p["percent"], 50)
        self.assertEqual([i["key"] for i in p["items"] if not i["done"]], ["experience", "work_modes", "locations"])

    def test_custom_weights(self):
        self.assertEqual(m.custom_config(None, None, None), m.MatchConfig())
        c = m.custom_config(1, 0, 0)
        self.assertEqual((c.w_skill, c.w_semantic, c.w_preference), (1, 0, 0))
        for bad in ((0, 0, 0), (1.5, 0, 0), (-0.1, 1, 1)):
            with self.assertRaises(ValueError):
                m.custom_config(*bad)
