import io
import unittest
import zipfile

from app.domain.analytics import histogram, pct, placement_state, placement_summary
from app.domain.files import FileError, validate_document
from app.domain.students_import import validate_students


def office(part: str) -> bytes:
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr(part, "<x/>")
    return b.getvalue()


class Files(unittest.TestCase):
    A = {"pdf", "docx", "png", "jpg"}

    def test_valid(self):
        self.assertEqual(validate_document("a.PDF", b"%PDF-1.4 x", self.A, 100), "pdf")
        self.assertEqual(validate_document("a.jpeg", b"\xff\xd8\xff\xe0 data", {"jpeg", "jpg"}, 100), "jpg")
        self.assertEqual(validate_document("a.docx", office("word/document.xml"), self.A, 10_000), "docx")

    def test_rejected(self):
        for name, data in [("a.exe", b"MZ"), ("a.pdf", b"nope"), ("a.png", b"%PDF-"), ("a.docx", office("x.txt")),
                           ("a.docx", b"PK\x03\x04bad"), ("a.pdf", b""), ("noext", b"%PDF-")]:
            with self.assertRaises(FileError, msg=name):
                validate_document(name, data, self.A, 10_000)
        with self.assertRaises(FileError):
            validate_document("a.pdf", b"%PDF-" + b"0" * 200, self.A, 100)


class Analytics(unittest.TestCase):
    def test_histogram_bins_sum_and_edges(self):
        h = histogram([0, 9.9, 10, 55, 100, 100], 0, 100, 10)
        self.assertEqual(sum(b["count"] for b in h), 6)
        self.assertEqual((h[0]["count"], h[1]["count"], h[5]["count"], h[9]["count"]), (2, 1, 1, 2))
        with self.assertRaises(ValueError):
            histogram([101])
        self.assertEqual(sum(b["count"] for b in histogram([])), 0)

    def test_placement_states_and_summary(self):
        self.assertEqual(placement_state(None), "unplaced")
        self.assertEqual(placement_state("cancelled"), "unplaced")
        self.assertEqual(placement_state("offer_uploaded"), "pending_verification")
        s = placement_summary(10, ["offer_uploaded", "verified", "officially_approved", "cancelled"])
        self.assertEqual((s["pending_verification"], s["placed"], s["approved"], s["placed_total"]), (1, 1, 1, 2))
        self.assertEqual(s["unplaced"], 7)  # cancelled + 6 with no record
        self.assertEqual(s["placement_rate_pct"], 20.0)
        self.assertIsNone(pct(1, 0))


class StudentImport(unittest.TestCase):
    def test_validation(self):
        rows = [{"full_name": "A", "email": "a@cust.edu.pk", "reg_no": "bse1", "cgpa": "3.1", "credit_hours": "80"},
                {"full_name": "B", "email": "a@cust.edu.pk", "reg_no": "BSE2"},
                {"full_name": "C", "email": "c@gmail.com", "reg_no": "BSE3"},
                {"full_name": "D", "email": "d@cust.edu.pk", "reg_no": "BSE1"},
                {"full_name": "E", "email": "e@cust.edu.pk", "reg_no": "BSE5", "cgpa": "1.5", "credit_hours": "30"},
                {"full_name": "F", "email": "f@cust.edu.pk", "reg_no": "BSE6", "cgpa": "9"}]
        r = validate_students(rows, {"old@cust.edu.pk"}, set(), ["cust.edu.pk"], {"min_cgpa": 2.0, "min_credit_hours": 60})
        self.assertEqual(r[0].errors, []); self.assertEqual(r[0].data["reg_no"], "BSE1")
        self.assertIn("duplicate email", r[1].errors)
        self.assertIn("email domain is not an authorised university domain", r[2].errors)
        self.assertIn("duplicate registration number", r[3].errors)
        self.assertEqual(r[4].errors, []); self.assertEqual(len(r[4].warnings), 2)  # ineligible -> warning, coordinator decides
        self.assertTrue(r[5].errors)

    def test_unconfigured_eligibility_is_flagged_not_assumed(self):
        r = validate_students([{"full_name": "A", "email": "a@x.pk", "reg_no": "R1", "cgpa": "1.0"}], set(), set())
        self.assertEqual(r[0].warnings, ["eligibility not checked: thresholds are not configured"])
        r = validate_students([{"full_name": "A", "email": "a@x.pk", "reg_no": "R1"}], set(), set(), None, {"min_cgpa": 2.0})
        self.assertTrue(any("missing or below" in w for w in r[0].warnings))


if __name__ == "__main__":
    unittest.main()
