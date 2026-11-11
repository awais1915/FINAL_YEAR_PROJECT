import io
import unittest
from datetime import date, timedelta

from openpyxl import Workbook

from app.domain.lifecycle import Actor
from app.domain.opportunities import (check_opportunity_transition as chk, duplicate_key, is_open_for_applications,
                                      is_safe_url, normalize_name, normalize_title, parse_skills, parse_table,
                                      template_csv, validate_import, validate_row)


class Normalise(unittest.TestCase):
    def test_org_names_collapse(self):
        self.assertEqual(normalize_name("ABC Technologies (Pvt.) Ltd"), normalize_name("abc  technologies"))
        self.assertNotEqual(normalize_name("ABC Tech"), normalize_name("XYZ Tech"))

    def test_title_and_skills(self):
        self.assertEqual(normalize_title("  Backend  Intern!! "), "backend intern")
        self.assertEqual(parse_skills("Python; SQL, python | Docker"), ["Python", "SQL", "Docker"])
        self.assertEqual(parse_skills(None), [])

    def test_urls(self):
        for ok in ("https://example.org/a", "http://careers.example.pk"):
            self.assertTrue(is_safe_url(ok), ok)
        for bad in ("javascript:alert(1)", "ftp://x.org", "http://localhost/x", "http://127.0.0.1/", "http://10.0.0.5/",
                    "https://user:pw@example.org", "http://192.168.1.1", "", None, "https://nodot"):
            self.assertFalse(is_safe_url(bad), bad)


class Validation(unittest.TestCase):
    base = {"organisation_name": "Org", "title": "Intern"}

    def test_minimal_row_keeps_unknowns_none(self):
        r = validate_row(self.base, 2)
        self.assertEqual(r.errors, [])
        d = r.data
        self.assertIsNone(d["duration_weeks"]); self.assertIsNone(d["stipend"]); self.assertIsNone(d["application_deadline"])
        self.assertEqual(d["work_mode"], "unknown")

    def test_errors(self):
        r = validate_row({"title": "x", "work_mode": "moon", "application_url": "javascript:1", "duration_weeks": "99",
                          "application_deadline": "31-31-2026"}, 3)
        self.assertGreaterEqual(len(r.errors), 5)
        self.assertIsNone(r.data)

    def test_past_deadline_is_warning(self):
        past = (date.today() - timedelta(days=1)).isoformat()
        r = validate_row({**self.base, "application_deadline": past}, 2)
        self.assertEqual(r.errors, [])
        self.assertTrue(r.warnings)


class Import(unittest.TestCase):
    def test_template_round_trips(self):
        rows = parse_table("t.csv", template_csv().encode())
        res = validate_import(rows, set())
        self.assertEqual([x.errors for x in res], [[]])

    def test_duplicates_in_file_and_existing(self):
        rows = [{"organisation_name": "ABC Ltd", "title": "Dev Intern"},
                {"organisation_name": "abc", "title": "Dev  Intern"},
                {"organisation_name": "Other", "title": "QA Intern"}]
        res = validate_import(rows, {duplicate_key("Other", "QA Intern")})
        self.assertEqual(res[0].errors, [])
        self.assertIn("duplicate", res[1].errors[0])
        self.assertEqual(res[2].duplicate_of, "existing")

    def test_xlsx(self):
        wb = Workbook(); ws = wb.active
        ws.append(["organisation_name", "title", "duration_weeks"]); ws.append(["Org", "Intern", 8]); ws.append([None, None, None])
        buf = io.BytesIO(); wb.save(buf)
        rows = parse_table("a.xlsx", buf.getvalue())
        self.assertEqual(len(rows), 1)
        self.assertEqual(validate_import(rows, set())[0].data["duration_weeks"], 8)

    def test_bad_files(self):
        with self.assertRaises(ValueError): parse_table("a.exe", b"x")
        with self.assertRaises(ValueError): parse_table("a.csv", b"foo,bar\n1,2\n")
        with self.assertRaises(ValueError): validate_import([{}] * 501, set())


class Status(unittest.TestCase):
    def test_only_coordinator_and_valid_path(self):
        chk("pending_review", "approved", Actor.coordinator)
        for who in (Actor.student, Actor.supervisor):
            with self.assertRaises(PermissionError): chk("pending_review", "approved", who)
        with self.assertRaises(ValueError): chk("pending_review", "published", Actor.coordinator)  # must be approved first

    def test_visibility(self):
        today = date(2026, 7, 1)
        self.assertTrue(is_open_for_applications("published", None, today))
        self.assertTrue(is_open_for_applications("published", today, today))
        self.assertFalse(is_open_for_applications("published", today - timedelta(days=1), today))
        for s in ("pending_review", "approved", "rejected", "closed", "archived"):
            self.assertFalse(is_open_for_applications(s, None, today))


if __name__ == "__main__":
    unittest.main()
