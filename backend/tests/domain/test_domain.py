import unittest
from datetime import date, datetime, timedelta, timezone

from app.domain.grading import ComponentScore as C, compute_result, validate_weights
from app.domain.lifecycle import (Actor, ApplicationStatus as A, PlacementStatus as P, TransitionError, allowed_next,
                                  can_start_placement, check_application_transition as chk_a,
                                  check_placement_transition as chk_p)
from app.domain.meetings import biweekly_deadlines, meeting_status, validate_teams_link

UTC = timezone.utc


class Lifecycle(unittest.TestCase):
    def test_student_submits_draft(self):
        chk_a(A.draft, A.submitted, Actor.student)

    def test_student_cannot_shortlist_self(self):
        with self.assertRaises(TransitionError):
            chk_a(A.forwarded, A.shortlisted, Actor.student)

    def test_only_student_decides_offer(self):
        chk_a(A.offer_received, A.offer_accepted, Actor.student)
        with self.assertRaises(TransitionError):
            chk_a(A.offer_received, A.offer_accepted, Actor.coordinator)

    def test_terminal_states_have_no_exit(self):
        for s in (A.rejected, A.declined if hasattr(A, "declined") else A.offer_declined, A.withdrawn, A.expired):
            for actor in Actor:
                self.assertEqual(allowed_next(s, actor), [])

    def test_no_skipping(self):
        with self.assertRaises(TransitionError):
            chk_a(A.submitted, A.offer_received, Actor.coordinator)

    def test_uploaded_letter_is_not_placement(self):
        self.assertFalse(can_start_placement(A.offer_received))
        self.assertTrue(can_start_placement(A.offer_accepted))

    def test_placement_only_coordinator_no_auto_promotion(self):
        chk_p(P.offer_uploaded, P.verified, Actor.coordinator)
        for actor in (Actor.student, Actor.supervisor, Actor.system):
            with self.assertRaises(TransitionError):
                chk_p(P.offer_uploaded, P.verified, actor)
        with self.assertRaises(TransitionError):  # cannot jump to officially approved
            chk_p(P.offer_uploaded, P.officially_approved, Actor.coordinator)


class Grading(unittest.TestCase):
    full = {"onsite_supervisor": C(36, 45), "report_viva": C(12, 15), "faculty_evaluation": C(20, 25), "activity_log": C(4, 5)}

    def test_weighted_total_and_pass(self):
        r = compute_result(self.full)
        # 36/45*40 + 12/15*30 + 20/25*25 + 4/5*5 = 32+24+20+4
        self.assertEqual(r.weighted_percent, 80.0)
        self.assertTrue(r.complete and r.passed)

    def test_boundary_50_passes_and_below_fails(self):
        half = {k: C(5, 10) for k in self.full}
        self.assertTrue(compute_result(half).passed)
        low = {k: C(4.9, 10) for k in self.full}
        self.assertFalse(compute_result(low).passed)

    def test_missing_component_is_not_zero(self):
        s = dict(self.full, activity_log=None)
        r = compute_result(s)
        self.assertFalse(r.complete)
        self.assertIsNone(r.weighted_percent)
        self.assertIsNone(r.passed)
        self.assertEqual(r.missing, ["activity_log"])

    def test_weights_must_sum_to_100(self):
        with self.assertRaises(ValueError):
            validate_weights({"a": 50, "b": 40})

    def test_invalid_score_rejected(self):
        with self.assertRaises(ValueError):
            compute_result(dict(self.full, report_viva=C(20, 15)))

    def test_configurable_threshold(self):
        self.assertFalse(compute_result(self.full, pass_percent=85).passed)


class Meetings(unittest.TestCase):
    now = datetime(2026, 8, 20, 12, tzinfo=UTC)

    def test_statuses(self):
        self.assertEqual(meeting_status(None, self.now, internship_started=False), "not_started")
        self.assertEqual(meeting_status(None, self.now), "never_met")
        self.assertEqual(meeting_status(self.now - timedelta(days=2), self.now), "ok")
        self.assertEqual(meeting_status(self.now - timedelta(days=12), self.now), "due_soon")
        self.assertEqual(meeting_status(self.now - timedelta(days=15), self.now), "overdue")

    def test_interval_is_configurable(self):
        self.assertEqual(meeting_status(self.now - timedelta(days=8), self.now, interval_days=7), "overdue")

    def test_naive_datetime_rejected(self):
        with self.assertRaises(ValueError):
            meeting_status(datetime(2026, 8, 1), self.now)

    def test_handbook_deadlines_2026(self):
        self.assertEqual(biweekly_deadlines(date(2026, 8, 1)), [date(2026, 8, 14), date(2026, 8, 28), date(2026, 9, 11)])

    def test_teams_link_validation(self):
        self.assertTrue(validate_teams_link("https://teams.microsoft.com/l/meetup-join/abc"))
        for bad in ("http://teams.microsoft.com/x", "https://teams.microsoft.com.evil.com/x",
                    "javascript:alert(1)", "https://example.com/teams", ""):
            self.assertFalse(validate_teams_link(bad), bad)


if __name__ == "__main__":
    unittest.main()
