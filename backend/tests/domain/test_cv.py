import io
import unittest
import zipfile

from docx import Document

from app.domain.cv import CVError, extract_profile, extract_text, merge_confirmed, validate_upload
from app.domain.skills import extract_skills, infer_domains, normalize_skill

CV = """Sample Student (FICTIONAL)
Education
BS Software Engineering, Capital University of Science and Technology, 2023-2027
Technical Skills
Python, JavaScript, React.js, PostgreSQL, Git, Docker
Projects
- Internship portal: FastAPI backend with REST APIs and scikit-learn matching
- Mobile app built with Flutter
Certifications
Google Data Analytics (Coursera)
"""


def make_docx(text: str) -> bytes:
    d = Document()
    for line in text.splitlines():
        d.add_paragraph(line)
    b = io.BytesIO(); d.save(b)
    return b.getvalue()


class Skills(unittest.TestCase):
    def test_extracts_only_present_skills(self):
        names = {s["skill"] for s in extract_skills(CV)}
        self.assertTrue({"Python", "JavaScript", "React", "SQL", "Git", "Docker", "FastAPI", "REST APIs", "Machine Learning", "Flutter"} <= names)
        self.assertNotIn("Java", names)  # 'JavaScript' must not trigger Java
        self.assertNotIn("Kubernetes", names)

    def test_ambiguous_tokens_not_matched(self):
        self.assertEqual(extract_skills("I like to go and see the sea. R&D team"), [])
        self.assertIn("C++", {s["skill"] for s in extract_skills("Experienced in C++ and C#")})
        self.assertIn("C#", {s["skill"] for s in extract_skills("Experienced in C++ and C#")})

    def test_evidence_and_normalize(self):
        e = next(s for s in extract_skills(CV) if s["skill"] == "Flutter")
        self.assertIn("Flutter", e["evidence"])
        self.assertEqual(normalize_skill("reactjs"), "React")
        self.assertIsNone(normalize_skill("Underwater basket weaving"))

    def test_domains_counted_from_real_skills(self):
        self.assertEqual(infer_domains(["React", "CSS", "Python"])[0], "Web Development")
        self.assertEqual(infer_domains([]), [])


class Extraction(unittest.TestCase):
    def test_profile_from_docx_roundtrip(self):
        text = extract_text("docx", make_docx(CV))
        p = extract_profile(text)
        self.assertEqual(p["degree"], "BS Software Engineering")
        self.assertEqual(len(p["projects"]), 2)
        self.assertEqual(p["certifications"], ["Google Data Analytics (Coursera)"])
        self.assertEqual(p["experience"], [])  # not in CV -> stays empty, never fabricated

    def test_no_contact_details_kept(self):
        p = extract_profile("Education\nBS CS\n" + "x" * 50 + "\nemail me at a@b.com 0300-1234567\nSkills\nPython")
        self.assertNotIn("a@b.com", str(p))
        self.assertNotIn("0300", str(p))
        self.assertNotIn("1234567", str(p))

    def test_pdf_text_extraction(self):
        pdf = b"%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF"
        with self.assertRaises(CVError):
            extract_text("pdf", pdf)  # structurally broken -> safe error, no parser details


class Validation(unittest.TestCase):
    def test_ok(self):
        self.assertEqual(validate_upload("cv.docx", make_docx(CV)).kind, "docx")
        self.assertEqual(validate_upload("cv.PDF", b"%PDF-1.7 x").kind, "pdf")

    def test_rejections(self):
        bad = [("cv.exe", b"MZ"), ("cv.pdf", b"not a pdf"), ("cv.docx", b"PK\x03\x04junk"), ("cv.docx", b"%PDF-1.4"),
               ("cv.pdf", b""), ("noext", b"%PDF-")]
        for name, data in bad:
            with self.assertRaises(CVError, msg=name):
                validate_upload(name, data)

    def test_size_limit_and_zip_without_word_part(self):
        with self.assertRaises(CVError):
            validate_upload("cv.pdf", b"%PDF-" + b"0" * 100, max_bytes=50)
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w") as z:
            z.writestr("hello.txt", "x")
        with self.assertRaises(CVError):
            validate_upload("cv.docx", b.getvalue())

    def test_image_only_pdf_message(self):
        with self.assertRaises(CVError):
            extract_text("docx", make_docx("short"))


class Confirm(unittest.TestCase):
    def test_student_edits_win_and_are_cleaned(self):
        out = merge_confirmed({}, {"skills": ["Python", "python", " ", "SQL"], "degree": "  BS SE ", "projects": ["A", ""]})
        self.assertEqual(out["skills"], ["Python", "SQL"])
        self.assertEqual(out["degree"], "BS SE")
        self.assertEqual(out["projects"], ["A"])
        self.assertIsNone(merge_confirmed({}, {})["degree"])


if __name__ == "__main__":
    unittest.main()
