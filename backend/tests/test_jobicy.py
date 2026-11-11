import io
import json
import unittest
import urllib.error

from app.integrations import jobicy as J

GOOD = {"id": 101, "url": "https://jobicy.com/jobs/101-python-intern", "jobTitle": "Python Intern", "companyName": "Sample Co",
        "jobIndustry": ["Dev"], "jobType": ["Internship"], "jobGeo": "USA, Canada", "jobLevel": "Junior",
        "jobDescription": "<p>Work with <b>Python</b> and SQL.</p><script>alert(1)</script> Learn REST APIs."}
SENIOR = {**GOOD, "id": 102, "jobTitle": "Senior Backend Engineer", "jobType": ["Full-Time"], "jobLevel": "Senior"}


class Resp:
    def __init__(self, data): self.b = data
    def read(self, n=-1): return self.b
    def __enter__(self): return self
    def __exit__(self, *a): return False


class Normalise(unittest.TestCase):
    def test_good_record_and_sanitising(self):
        n = J.normalise(GOOD)
        self.assertEqual((n.external_id, n.company, n.work_mode), ("101", "Sample Co", "remote"))
        self.assertNotIn("<", n.description)
        self.assertIn("Python", n.description)

    def test_invalid_records_rejected(self):
        for bad in ({}, {**GOOD, "url": "javascript:alert(1)"}, {**GOOD, "id": ""}, {**GOOD, "jobTitle": ""}, {**GOOD, "url": "http://127.0.0.1/x"}):
            self.assertIsNone(J.normalise(bad))

    def test_enrich_keeps_inference_separate_and_never_invents(self):
        e = J.enrich(J.normalise(GOOD))
        self.assertEqual(e["opportunity_type"], "internship")
        self.assertTrue(e["classification"]["inferred"])
        self.assertIn("Python", e["required_skills"])
        self.assertNotIn("duration_weeks", e); self.assertNotIn("stipend", e); self.assertNotIn("application_deadline", e)
        self.assertIn("NOT confirmed", e["classification"]["note"])
        self.assertEqual(e["location"], "Remote (USA, Canada)")


class Classify(unittest.TestCase):
    def test_types(self):
        self.assertEqual(J.classify("Software Engineering Intern", None, "")["type"], "internship")
        self.assertEqual(J.classify("Graduate Developer", None, "")["type"], "graduate")
        self.assertEqual(J.classify("Senior Engineer", "Senior", "")["type"], "experienced")
        self.assertEqual(J.classify("Junior Web Developer", None, "")["type"], "entry_level")
        self.assertEqual(J.classify("Developer", None, "Requires 5+ years of experience")["type"], "experienced")
        self.assertEqual(J.classify("Developer", None, "nothing")["type"], "unknown")


class Payload(unittest.TestCase):
    def test_parse(self):
        recs, bad = J.parse_payload({"jobs": [GOOD, SENIOR, {"id": 1}]})
        self.assertEqual((len(recs), bad), (2, 1))
        self.assertEqual(J.parse_payload({"jobs": []}), ([], 0))  # empty response
        for broken in ([], "x", {"jobs": "no"}):
            with self.assertRaises(J.SourceError):
                J.parse_payload(broken)  # malformed


class Fetch(unittest.TestCase):
    def test_success(self):
        out = J.fetch(opener=lambda req, timeout: Resp(json.dumps({"jobs": [GOOD]}).encode()))
        self.assertEqual(len(out["jobs"]), 1)

    def test_host_allowlist(self):
        with self.assertRaises(J.SourceError):
            J.fetch("https://evil.example.com/api")
        with self.assertRaises(J.SourceError):
            J.fetch("http://jobicy.com/api")

    def test_rate_limit_not_retried(self):
        calls = []
        def op(req, timeout):
            calls.append(1); raise urllib.error.HTTPError("u", 429, "Too Many", {}, io.BytesIO())
        with self.assertRaisesRegex(J.SourceError, "rate-limited"):
            J.fetch(opener=op)
        self.assertEqual(len(calls), 1)

    def test_timeout_retries_then_fails(self):
        calls = []
        orig = J.time.sleep; J.time.sleep = lambda s: None
        try:
            def op(req, timeout):
                calls.append(1); raise TimeoutError()
            with self.assertRaisesRegex(J.SourceError, "unavailable"):
                J.fetch(opener=op, retries=3)
        finally:
            J.time.sleep = orig
        self.assertEqual(len(calls), 3)

    def test_invalid_json(self):
        with self.assertRaisesRegex(J.SourceError, "invalid JSON"):
            J.fetch(opener=lambda req, timeout: Resp(b"<html>"))

    def test_duplicate_key(self):
        self.assertEqual(J.dup_key("ABC Technologies Ltd", "Dev  Intern"), J.dup_key("abc technologies", "Dev Intern"))


if __name__ == "__main__":
    unittest.main()
