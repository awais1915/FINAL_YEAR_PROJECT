"""CUST absolute grading scale (Grading Policy for Undergrade Programs, 08-Jan-2021)."""
import pytest

from app.domain.grading import grade_scale, letter_grade


@pytest.mark.parametrize("pct,letter,points,standing", [
    (100, "A", 4.0, "Excellent"), (86, "A", 4.0, "Excellent"), (85.99, "A-", 3.67, "Excellent"), (82, "A-", 3.67, "Excellent"),
    (81, "B+", 3.33, "Good"), (78, "B+", 3.33, "Good"), (77, "B", 3.0, "Good"), (74, "B", 3.0, "Good"), (70, "B-", 2.67, "Good"),
    (69, "C+", 2.33, "Satisfactory"), (66, "C+", 2.33, "Satisfactory"), (62, "C", 2.0, "Satisfactory"), (58, "C-", 1.67, "Satisfactory"),
    (57, "D+", 1.33, "Poor but passing"), (54, "D+", 1.33, "Poor but passing"), (50, "D", 1.0, "Poor but passing"),
    (49.99, "F", 0.0, "Fail"), (0, "F", 0.0, "Fail"),
])
def test_bands(pct, letter, points, standing):
    g = letter_grade(pct)
    assert (g["letter"], g["points"], g["standing"]) == (letter, points, standing)


def test_incomplete_and_invalid():
    assert letter_grade(None) is None
    with pytest.raises(ValueError):
        letter_grade(101)


def test_scale_labels():
    s = grade_scale()
    assert [r["marks"] for r in s][:3] == ["86-100%", "82-85%", "78-81%"]
    assert s[-1]["marks"] == "Below 50%" and s[-2]["marks"] == "50-53%" and len(s) == 11
