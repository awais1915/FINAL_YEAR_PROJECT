"""Phase 2: the Coordinator is read-only for marks; only the assigned supervisor enters/edits/finalises them."""
from sqlalchemy import select

from app.db import SessionLocal
from app.models import AuditLog
from tests.test_auth import auth_header, client

COMPONENTS = {"onsite_supervisor": (30, 40), "report_viva": (24, 30), "faculty_evaluation": (20, 25), "activity_log": (4, 5)}


def _url(sid, comp=None):
    return f"/api/students/{sid}/evaluation" + (f"/{comp}" if comp else "")


def test_coordinator_cannot_write_marks_by_any_method(td):
    sup = td.supervisor()
    st = td.student(supervisor_id=sup["id"])
    c = auth_header("coordinator")
    body = {"obtained": 10, "maximum": 40}
    assert client.put(_url(st["id"], "onsite_supervisor"), json=body, headers=c).status_code == 403
    assert client.patch(_url(st["id"], "onsite_supervisor"), json=body, headers=c).status_code == 403
    assert client.delete(_url(st["id"], "onsite_supervisor"), headers=c).status_code == 403
    assert client.post(_url(st["id"]) + "/finalize", headers=c).status_code == 403
    assert client.post(f"/api/coordinator/students/{st['id']}/evaluation/publish", headers=c).status_code == 403
    # nothing was written
    assert client.get(_url(st["id"]), headers=c).json()["components"]["onsite_supervisor"] is None


def test_coordinator_can_view_everything_read_only(td):
    sup = td.supervisor()
    st = td.student(supervisor_id=sup["id"])
    client.put(_url(st["id"], "onsite_supervisor"), json={"obtained": 30, "maximum": 40}, headers=sup["headers"])
    c = auth_header("coordinator")
    r = client.get(_url(st["id"]), headers=c)
    assert r.status_code == 200 and r.json()["components"]["onsite_supervisor"]["obtained"] == 30
    assert client.get("/api/coordinator/results", headers=c).status_code == 200
    assert client.get("/api/coordinator/export/results", headers=c).status_code == 200


def test_students_cannot_write_marks(td):
    sup = td.supervisor()
    st = td.student(supervisor_id=sup["id"])
    assert client.put(_url(st["id"], "activity_log"), json={"obtained": 5, "maximum": 5}, headers=st["headers"]).status_code == 403
    assert client.post(_url(st["id"]) + "/finalize", headers=st["headers"]).status_code == 403


def test_supervisor_scope_and_weighted_total_and_finalize(td):
    sup, other = td.supervisor(), td.supervisor()
    st = td.student(supervisor_id=sup["id"])
    # a supervisor cannot touch a student who is not assigned to them (404: same answer as missing)
    assert client.put(_url(st["id"], "onsite_supervisor"), json={"obtained": 1, "maximum": 40}, headers=other["headers"]).status_code == 404
    assert client.put(_url(st["id"], "onsite_supervisor"), json={"obtained": 50, "maximum": 40}, headers=sup["headers"]).status_code == 422
    assert client.put(_url(st["id"], "nonsense"), json={"obtained": 1, "maximum": 4}, headers=sup["headers"]).status_code == 404
    for i, (comp, (o, m)) in enumerate(COMPONENTS.items()):
        r = client.put(_url(st["id"], comp), json={"obtained": o, "maximum": m, "comments": "ok"}, headers=sup["headers"])
        assert r.status_code == 200
        assert r.json()["complete"] is (i == len(COMPONENTS) - 1)
    res = client.get(_url(st["id"]), headers=sup["headers"]).json()
    # 30/40*40 + 24/30*30 + 20/25*25 + 4/5*5 = 30 + 24 + 20 + 4 = 78 (policy weights preserved)
    assert res["weighted_percent"] == 78.0 and res["passed"] is True and res["published"] is False
    # student sees nothing until finalised
    assert client.get(_url(st["id"]), headers=st["headers"]).json()["components"]["onsite_supervisor"] is None
    # another supervisor cannot finalise
    assert client.post(_url(st["id"]) + "/finalize", headers=other["headers"]).status_code == 404
    assert client.post(_url(st["id"]) + "/finalize", headers=sup["headers"]).status_code == 200
    # after finalisation nobody can edit or delete (supervisor gets 409, coordinator 403)
    assert client.put(_url(st["id"], "activity_log"), json={"obtained": 1, "maximum": 5}, headers=sup["headers"]).status_code == 409
    assert client.delete(_url(st["id"], "activity_log"), headers=sup["headers"]).status_code == 409
    assert client.put(_url(st["id"], "activity_log"), json={"obtained": 1, "maximum": 5}, headers=auth_header("coordinator")).status_code == 403
    assert client.get(_url(st["id"]), headers=st["headers"]).json()["weighted_percent"] == 78.0


def test_finalize_requires_complete_marks(td):
    sup = td.supervisor()
    st = td.student(supervisor_id=sup["id"])
    client.put(_url(st["id"], "activity_log"), json={"obtained": 4, "maximum": 5}, headers=sup["headers"])
    assert client.post(_url(st["id"]) + "/finalize", headers=sup["headers"]).status_code == 409


def test_mark_changes_are_audited(td):
    sup = td.supervisor()
    st = td.student(supervisor_id=sup["id"])
    client.put(_url(st["id"], "activity_log"), json={"obtained": 4, "maximum": 5}, headers=sup["headers"])
    client.put(_url(st["id"], "activity_log"), json={"obtained": 5, "maximum": 5}, headers=sup["headers"])
    client.delete(_url(st["id"], "activity_log"), headers=sup["headers"])
    client.put(_url(st["id"], "activity_log"), json={"obtained": 3, "maximum": 5}, headers=auth_header("coordinator"))
    with SessionLocal() as db:
        rows = db.scalars(select(AuditLog).where(AuditLog.entity == "evaluation", AuditLog.entity_id == f"{st['id']}:activity_log").order_by(AuditLog.id)).all()
    assert [r.action for r in rows] == ["evaluation.score.create", "evaluation.score.update", "evaluation.score.delete"]
    assert rows[1].detail["before"]["obtained"] == 4 and rows[1].detail["after"]["obtained"] == 5

