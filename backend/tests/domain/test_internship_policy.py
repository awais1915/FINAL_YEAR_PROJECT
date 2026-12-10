import unittest

from app.domain import internship_policy as P


class Internship(unittest.TestCase):
    def test_accepts_only_internships(self):
        self.assertTrue(P.is_internship("Python Intern", [])[0])
        self.assertTrue(P.is_internship("Accelerator Program", ["Internship"])[0])
        self.assertTrue(P.is_internship("Software Trainee", None)[0])
        for t, types in (("Senior Backend Engineer", ["Full-Time"]), ("Internal Tools Developer", []), ("Marketing Manager", None),
                         ("Part-time Freelance Designer", ["Freelance"]), ("Intern Manager", [])):
            self.assertFalse(P.is_internship(t, types)[0], t)

    def test_title_type_conflict_is_kept_for_review_not_rejected(self):
        c = P.check_internship("Sales Intern", ["Full-Time"], "")
        self.assertTrue(c.ok)
        self.assertEqual(c.flag, "type_conflict")

    def test_full_description_is_inspected(self):
        c = P.check_internship("Accelerator Program - Marketing", [], "Join our 8-week internship program for students.")
        self.assertTrue(c.ok)
        self.assertEqual(c.flag, "internship_inferred_from_description")
        # a full-time job that only mentions internships elsewhere is a confirmed non-internship
        self.assertFalse(P.check_internship("Marketing Associate", ["Full-Time"], "We also run an internship program.").ok)
        # a passing mention without describing this role is not enough
        self.assertFalse(P.check_internship("Marketing Associate", [], "Previous internships are a plus.").ok)


class Duration(unittest.TestCase):
    def d(self, text, title="Software Intern", structured=None):
        return P.extract_duration(title, text, structured)

    def test_verified_six_to_eight(self):
        for txt in ("This internship lasts 8 weeks.", "Internship duration: 6-8 weeks", "A six to eight week internship program",
                    "8-week summer internship", "Program length: 7 weeks", "internship of 1.5 months"):
            r = self.d(txt)
            self.assertEqual(r.status, P.VERIFIED, (txt, r))
        self.assertEqual(self.d("Internship duration: 6-8 weeks").weeks, 6)

    def test_out_of_range_rejected(self):
        for txt in ("This internship runs for 12 weeks", "A 3 month internship", "Internship duration is 6 months",
                    "Internship program: 4 weeks", "10-12 week internship", "internship lasting 1 month"):
            self.assertEqual(self.d(txt).status, P.OUT_OF_RANGE, txt)

    def test_missing_or_unclear_is_unverified_never_invented(self):
        for txt in ("Great internship, learn Python.", "", "internship of about 2 months", "internship lasting 4-8 weeks",
                    "Apply within 2 weeks. Hear back in 3 weeks. Work 20 hours per week.", "2 years of experience, 6 months experience",
                    "internship of 6-12 weeks"):
            r = self.d(txt)
            self.assertEqual(r.status, P.UNVERIFIED, (txt, r))
            self.assertIsNone(r.weeks)

    def test_conflicting_durations_need_verification(self):
        self.assertEqual(self.d("The internship lasts 8 weeks, extendable: internship of 6 months total").status, P.UNVERIFIED)

    def test_structured_field_wins(self):
        self.assertEqual(self.d("lasts 12 weeks", structured=8).status, P.VERIFIED)
        self.assertEqual(self.d("lasts 8 weeks", structured=12).status, P.OUT_OF_RANGE)


class Place(unittest.TestCase):
    def test_priority_tiers(self):
        self.assertEqual(P.classify_place("Islamabad, Pakistan").tier, 0)
        self.assertEqual(P.classify_place("Rawalpindi").tier, 0)
        self.assertEqual(P.classify_place("Lahore, Punjab").tier, 1)
        self.assertEqual(P.classify_place("Pakistan (Remote)").tier, 1)

    def test_remote_needs_pakistan_eligibility(self):
        self.assertEqual(P.classify_place("Remote", "Worldwide").tier, 2)
        self.assertEqual(P.classify_place(None, "Anywhere").tier, 2)
        self.assertEqual(P.classify_place("Remote", "Asia, Pakistan").tier, 2)
        self.assertEqual(P.classify_place(None, "Anywhere").eligibility, P.CONFIRMED)
        for geo in ("USA", "UK", "Canada,  USA", "Europe", "Philippines", "Hong Kong, Malaysia, Singapore"):
            p = P.classify_place(None, geo)
            self.assertFalse(p.accepted, geo)  # the source restricts it to regions without Pakistan
            self.assertEqual(p.eligibility, P.NOT_ELIGIBLE)
        # never assumed: broad regions and missing regions are kept but NOT confirmed
        for loc, geo in (("Remote", None), (None, "APAC"), (None, "Asia"), (None, None)):
            p = P.classify_place(loc, geo)
            self.assertTrue(p.accepted, (loc, geo))
            self.assertEqual(p.eligibility, P.UNCONFIRMED, (loc, geo))
        p = P.classify_place("Remote", None, "Open to applicants from Pakistan and India.")
        self.assertTrue(p.accepted)
        self.assertEqual(p.eligibility, P.CONFIRMED)

    def test_non_pakistan_onsite_rejected(self):
        self.assertFalse(P.classify_place("London, UK").accepted)
        self.assertFalse(P.classify_place("Hyderabad, India").accepted)


class Verdict(unittest.TestCase):
    def test_pipeline(self):
        v = P.evaluate("Data Intern", [], "8 week internship program", "Islamabad", None)
        self.assertTrue(v.accepted and v.duration.status == P.VERIFIED and v.place.tier == 0)
        self.assertEqual(v.flags, [])
        # unknown duration is NOT rejected: kept and flagged "Duration Verification Required"
        v = P.evaluate("Data Intern", [], "Learn data", "Lahore", None)
        self.assertTrue(v.accepted)
        self.assertEqual(v.flags, [P.FLAG_DURATION])
        self.assertEqual(v.duration.status, P.UNVERIFIED)
        self.assertIsNone(v.duration.weeks)
        v = P.evaluate("Data Intern", ["Internship"], "Great team", None, "APAC")
        self.assertTrue(v.accepted)
        self.assertEqual(v.flags, [P.FLAG_DURATION, P.FLAG_ELIGIBILITY])
        self.assertEqual(P.evaluate("Data Engineer", ["Full-Time"], "", "Islamabad", None).reason, "not_internship")
        self.assertEqual(P.evaluate("Data Intern", [], "6 month internship", "Islamabad", None).reason, "duration_out_of_range")
        self.assertEqual(P.evaluate("Data Intern", [], "4 week internship", "Islamabad", None).reason, "duration_out_of_range")
        self.assertEqual(P.evaluate("Data Intern", ["Internship"], "8 week internship", None, "USA").reason, "region_excludes_pakistan")
        # the live Jobicy example: "3-6 month internship program" is a confirmed out-of-range duration
        self.assertEqual(P.evaluate("Accelerator Program", ["Internship"], "A 3-6 month internship program.", None, "Hong Kong").reason,
                         "duration_out_of_range")

    def test_work_modes(self):
        self.assertEqual(P.detect_work_mode("remote", "Intern", "", "Islamabad"), "remote")
        self.assertEqual(P.detect_work_mode(None, "Hybrid SEO Intern", "", "Rawalpindi"), "hybrid")
        self.assertEqual(P.detect_work_mode(None, "SEO Intern", "Work from our office", "Rawalpindi"), "onsite")
        self.assertEqual(P.detect_work_mode(None, "Remote Data Intern", "", "Pakistan"), "remote")


if __name__ == "__main__":
    unittest.main()
