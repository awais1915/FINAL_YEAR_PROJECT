"""Test data helpers: create throw-away students/supervisors directly in the TEST database and clean them up."""
from __future__ import annotations

import uuid

from sqlalchemy import select, text

from app.core.security import create_access_token
from app.db import SessionLocal
from app.models import (AcademicSession, Batch, Registration, Role, StudentProfile, SupervisorAssignment, SupervisorProfile, User)


def bearer(user_id: int, role: str) -> dict:
    return {"Authorization": f"Bearer {create_access_token(user_id, role)}"}


class TestData:
    __test__ = False

    def __init__(self) -> None:
        self.user_ids: list[int] = []
        self.batch_ids: list[int] = []
        self.section_ids: list[int] = []
        self.tag = uuid.uuid4().hex[:6].upper()

    # ---- builders -------------------------------------------------------------------------------------------
    def session_id(self) -> int:
        with SessionLocal() as db:
            s = db.scalar(select(AcademicSession).where(AcademicSession.is_active.is_(True)))
            return s.id

    def batch(self, name: str | None = None) -> int:
        with SessionLocal() as db:
            b = Batch(name=name or f"TB-{self.tag}-{len(self.batch_ids)}", term="Spring", year=2099)
            db.add(b)
            db.commit()
            self.batch_ids.append(b.id)
            return b.id

    def supervisor(self, name: str | None = None, max_students: int | None = None) -> dict:
        n = len(self.user_ids)
        with SessionLocal() as db:
            u = User(email=f"sup{self.tag}{n}@internsync.test".lower(), full_name=name or f"Dr Test Sup {self.tag}{n}", role=Role.supervisor, is_active=True)
            db.add(u)
            db.flush()
            db.add(SupervisorProfile(user_id=u.id, designation="Test", max_students=max_students))
            db.commit()
            self.user_ids.append(u.id)
            return {"id": u.id, "name": u.full_name, "headers": bearer(u.id, "supervisor")}

    def student(self, reg_no: str | None = None, name: str | None = None, supervisor_id: int | None = None,
                batch_id: int | None = None, register: bool = True) -> dict:
        n = len(self.user_ids)
        reg_no = reg_no or f"T{self.tag}-{n:03d}"
        with SessionLocal() as db:
            u = User(email=f"{reg_no.lower()}@internsync.test", full_name=name or f"Test Student {reg_no}", role=Role.student, is_active=True)
            db.add(u)
            db.flush()
            db.add(StudentProfile(user_id=u.id, reg_no=reg_no, semester=7, cgpa=3.0))
            db.flush()
            reg_id = None
            if register:
                r = Registration(student_id=u.id, session_id=self.session_id(), status="registered", batch_id=batch_id)
                db.add(r)
                db.flush()
                reg_id = r.id
                if supervisor_id:
                    db.add(SupervisorAssignment(registration_id=r.id, supervisor_id=supervisor_id, reason="test", source="manual"))
            db.commit()
            self.user_ids.append(u.id)
            return {"id": u.id, "reg_no": reg_no, "name": u.full_name, "registration_id": reg_id, "headers": bearer(u.id, "student")}

    # ---- cleanup --------------------------------------------------------------------------------------------
    def adopt(self, reg_prefix: str, batch_prefix: str | None = None) -> None:
        """Track students (and batches) created through the API so purge() removes them too."""
        with SessionLocal() as db:
            self.user_ids += list(db.scalars(select(User.id).join(StudentProfile, StudentProfile.user_id == User.id)
                                             .where(StudentProfile.reg_no.like(f"{reg_prefix}%"))))
            if batch_prefix:
                self.batch_ids += list(db.scalars(select(Batch.id).where(Batch.name.like(f"{batch_prefix}%"))))
            self.section_ids += list(db.execute(text("SELECT id FROM sections WHERE batch_id = ANY(:b) OR name LIKE :n"),
                                                {"b": self.batch_ids or [-1], "n": f"%{self.tag}%"}).scalars())

    def purge(self) -> None:
        with SessionLocal() as db:
            self.section_ids += list(db.execute(text("SELECT id FROM sections WHERE batch_id = ANY(:b) OR name LIKE :n"),
                                                {"b": self.batch_ids or [-1], "n": f"%{self.tag}%"}).scalars())
            ids = tuple(self.user_ids) or (-1,)
            regs = tuple(db.scalars(select(Registration.id).where(Registration.student_id.in_(ids)))) or (-1,)
            q = lambda sql, **p: db.execute(text(sql), p)  # noqa: E731
            q("UPDATE audit_logs SET actor_id = NULL WHERE actor_id = ANY(:ids)", ids=list(ids))
            q("DELETE FROM section_moves WHERE registration_id = ANY(:r) OR actor_id = ANY(:ids)", r=list(regs), ids=list(ids))
            q("DELETE FROM supervisor_assignments WHERE registration_id = ANY(:r) OR supervisor_id = ANY(:ids)", r=list(regs), ids=list(ids))
            for tbl in ("chat_messages", "notifications", "announcement_reads"):
                q(f"DELETE FROM {tbl} WHERE user_id = ANY(:ids)", ids=list(ids))
            q("DELETE FROM announcements WHERE author_id = ANY(:ids)", ids=list(ids))
            q("DELETE FROM task_submissions WHERE student_id = ANY(:ids) OR reviewed_by = ANY(:ids)", ids=list(ids))
            q("DELETE FROM submission_tasks WHERE supervisor_id = ANY(:ids)", ids=list(ids))
            q("DELETE FROM meetings WHERE organizer_id = ANY(:ids) OR student_id = ANY(:ids) OR id IN "
              "(SELECT meeting_id FROM meeting_participants WHERE user_id = ANY(:ids))", ids=list(ids))  # participants/messages/actions cascade
            for tbl in ("evaluations", "activity_logs", "progress_reports", "cv_documents"):
                q(f"DELETE FROM {tbl} WHERE student_id = ANY(:ids)", ids=list(ids))
            q("DELETE FROM registrations WHERE student_id = ANY(:ids)", ids=list(ids))
            if self.section_ids:
                q("UPDATE registrations SET section_id = NULL WHERE section_id = ANY(:s)", s=self.section_ids)
                q("DELETE FROM sections WHERE id = ANY(:s)", s=self.section_ids)
            q("UPDATE sections SET supervisor_id = NULL WHERE supervisor_id = ANY(:ids)", ids=list(ids))
            q("DELETE FROM student_profiles WHERE user_id = ANY(:ids)", ids=list(ids))
            q("DELETE FROM supervisor_profiles WHERE user_id = ANY(:ids)", ids=list(ids))
            q("DELETE FROM users WHERE id = ANY(:ids)", ids=list(ids))
            if self.batch_ids:
                q("UPDATE registrations SET batch_id = NULL WHERE batch_id = ANY(:b)", b=self.batch_ids)
                q("DELETE FROM sections WHERE batch_id = ANY(:b)", b=self.batch_ids)
                q("DELETE FROM batches WHERE id = ANY(:b)", b=self.batch_ids)
            db.commit()
