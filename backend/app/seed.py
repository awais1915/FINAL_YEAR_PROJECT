"""Seed DEMO data. Run: python -m app.seed   (development / controlled staging only)

Demo passwords come from DEMO_*_PASSWORD in the environment (.env), never from source code.
All people and student records below are FICTIONAL sample data.
"""
from sqlalchemy import select

from app.core.config import settings
from app.core.security import hash_password
from app.db import SessionLocal
from app.models import (AcademicSession, Batch, CoordinatorProfile, Registration, Role, Section, StudentProfile,
                        SupervisorAssignment, SupervisorProfile, SystemConfig, User)

# (email, name, role) - the three demo logins
DEMO_LOGINS = [
    ("student@internsync.demo", "Ayesha Khan (Demo Student)", Role.student),
    ("supervisor@internsync.demo", "Dr. Ahmed Raza (Demo Supervisor)", Role.supervisor),
    ("coordinator@internsync.demo", "Demo Internship Coordinator", Role.coordinator),
]
LEGACY_EMAILS = {  # earlier dev accounts, renamed in place so ids and history are preserved
    "student@demo.cust.local": "student@internsync.demo",
    "supervisor@demo.cust.local": "supervisor@internsync.demo",
    "coordinator@demo.cust.local": "coordinator@internsync.demo",
}
# Second supervisor exists only to prove scoping; no password, cannot log in.
OTHER_SUPERVISOR = ("supervisor2@internsync.demo", "Dr. Sana Malik (Sample Supervisor, no login)")

# (reg_no, name, semester, cgpa, registration status, owner: 1 = demo supervisor, 2 = other supervisor, academic_cohort)
SAMPLE_STUDENTS = [
    ("SAMPLE-1002", "Bilal Ahmed", 7, 3.40, "seeking_placement", 1, "Fall 2024"),
    ("SAMPLE-1003", "Hira Siddiqui", 7, 3.72, "placement_pending_verification", 1, "Fall 2024"),
    ("SAMPLE-1004", "Usman Tariq", 6, 3.05, "in_progress", 1, "Spring 2024"),
    ("SAMPLE-1005", "Fatima Noor", 7, 3.88, "approved", 2, "Fall 2023"),
    ("SAMPLE-1006", "Zain Abbas", 7, 2.95, "registered", 2, "Fall 2024"),
    ("SAMPLE-1007", "Maryam Iqbal", 6, 3.51, "seeking_placement", 2, "Spring 2024"),
    ("SAMPLE-1008", "Hamza Sheikh", 7, 3.20, "in_progress", 2, "Fall 2023"),
]

# Values quoted from the CUST Internship Policy and Faculty Supervisor Handbook. Items marked "needs confirmation"
# are NOT official: the documents do not state them.
POLICY_CONFIG = {
    "evaluation.weights": ({"onsite_supervisor": 40, "report_viva": 30, "faculty_evaluation": 25, "activity_log": 5},
                           "Policy 7(h); Handbook 2"),
    "evaluation.pass_mark_percent": (50, "Policy 7(i)"),
    "internship.min_weeks": (6, "Policy 3 (6-8 weeks)"),
    "meetings.min_interval_days": (14, "Policy 5.2(a); Handbook 1 (every 2 weeks)"),
    "reports.fortnightly_weeks": ([2, 4, 6], "Handbook 2"),
    "site_supervisor_contacts_required": (2, "Handbook 1 (once during, once at end)"),
    "eligibility.min_credit_hours": (None, "Policy 6(a): department-defined, value not provided; needs confirmation"),
    "matching.weights": ({"skills": 0.5, "semantic": 0.35, "preference": 0.15},
                         "Team default (SRS FR-034), not an official rule; needs tuning"),
}

SESSION_2026 = {
    "registration": ["2026-07-16", "2026-07-17"], "offer_letter_due": "2026-07-31",
    "internship": ["2026-08-01", "2026-09-11"],
    "report_due": {"1": "2026-08-14", "2": "2026-08-28", "3": "2026-09-11"},
    "final_review": "2026-09-14", "results_compiled": "2026-09-15", "grades_notified": "2026-09-17",
    "record_to_coordinator": "2026-09-18",
}


def _passwords() -> dict[Role, str]:
    pw = {
        Role.student: settings.demo_student_password,
        Role.supervisor: settings.demo_supervisor_password,
        Role.coordinator: settings.demo_coordinator_password,
    }
    if not all(pw.values()):
        raise SystemExit("Set DEMO_STUDENT_PASSWORD, DEMO_SUPERVISOR_PASSWORD and DEMO_COORDINATOR_PASSWORD in .env")
    return pw


def _ensure_user(db, email, name, role, password=None) -> User:
    user = db.scalar(select(User).where(User.email == email))
    if user is None:
        user = User(email=email, full_name=name, role=role)
        db.add(user)
    user.full_name = name
    user.is_active = True
    if password:
        user.password_hash = hash_password(password)  # bcrypt; plaintext is never stored
    db.flush()
    return user


def _ensure_student_profile(db, user, reg_no, semester, cgpa, academic_cohort="Fall 2024"):
    prof = db.get(StudentProfile, user.id)
    if prof is None:
        prof = StudentProfile(user_id=user.id, reg_no=reg_no, semester=semester, cgpa=cgpa, academic_cohort=academic_cohort)
        db.add(prof)
    elif not prof.academic_cohort:
        prof.academic_cohort = academic_cohort
    db.flush()


def _ensure_supervisor_profile(db, user, designation, phone=None):
    prof = db.get(SupervisorProfile, user.id)
    if prof is None:
        prof = SupervisorProfile(user_id=user.id, designation=designation, phone=phone)
        db.add(prof)
    elif phone and not prof.phone:
        prof.phone = phone
    db.flush()


def main() -> None:
    if settings.env == "production":
        raise SystemExit("Refusing to seed demo data in production")
    pw = _passwords()
    with SessionLocal() as db:
        for old, new in LEGACY_EMAILS.items():
            u = db.scalar(select(User).where(User.email == old))
            if u and not db.scalar(select(User).where(User.email == new)):
                u.email = new
        db.flush()

        users = {}
        for email, name, role in DEMO_LOGINS:
            users[role] = _ensure_user(db, email, name, role, pw[role])
        _ensure_student_profile(db, users[Role.student], "DEMO-0001", 7, 3.55, "Fall 2024")
        _ensure_supervisor_profile(db, users[Role.supervisor], "Assistant Professor", "+92-51-111878787")
        if db.get(CoordinatorProfile, users[Role.coordinator].id) is None:
            db.add(CoordinatorProfile(user_id=users[Role.coordinator].id))
        other = _ensure_user(db, OTHER_SUPERVISOR[0], OTHER_SUPERVISOR[1], Role.supervisor)
        _ensure_supervisor_profile(db, other, "Lecturer", "+92-51-111878788")

        for key, (value, source) in POLICY_CONFIG.items():
            if db.get(SystemConfig, key) is None:
                db.add(SystemConfig(key=key, value=value, source=source))
        session = db.scalar(select(AcademicSession).where(AcademicSession.name == "SE Internship 2026"))
        if session is None:
            session = AcademicSession(name="SE Internship 2026", calendar=SESSION_2026)
            db.add(session)
        db.flush()

        demo_batch = db.scalar(select(Batch).where(Batch.name == "Summer Internship 2026"))
        if demo_batch is None:
            demo_batch = Batch(name="Summer Internship 2026", term="Summer", year=2026, is_active=True)
            db.add(demo_batch)
            db.flush()

        sec_a = db.scalar(select(Section).where(Section.session_id == session.id, Section.name == "Section A"))
        if sec_a is None:
            sec_a = Section(session_id=session.id, batch_id=demo_batch.id, supervisor_id=users[Role.supervisor].id, name="Section A", capacity=35)
            db.add(sec_a)
            db.flush()
        else:
            sec_a.batch_id = demo_batch.id
            sec_a.supervisor_id = users[Role.supervisor].id

        sec_b = db.scalar(select(Section).where(Section.session_id == session.id, Section.name == "Section B"))
        if sec_b is None:
            sec_b = Section(session_id=session.id, batch_id=demo_batch.id, supervisor_id=other.id, name="Section B", capacity=35)
            db.add(sec_b)
            db.flush()
        else:
            sec_b.batch_id = demo_batch.id
            sec_b.supervisor_id = other.id

        def register(student_user_id, status, supervisor_user_id, section_id):
            reg = db.scalar(select(Registration).where(
                Registration.student_id == student_user_id, Registration.session_id == session.id))
            if reg is None:
                reg = Registration(student_id=student_user_id, session_id=session.id, status=status,
                                   batch_id=demo_batch.id, section_id=section_id)
                db.add(reg)
                db.flush()
            else:
                if reg.batch_id is None:
                    reg.batch_id = demo_batch.id
                if reg.section_id is None:
                    reg.section_id = section_id
            has_open = db.scalar(select(SupervisorAssignment).where(
                SupervisorAssignment.registration_id == reg.id, SupervisorAssignment.ended_at.is_(None)))
            if has_open is None:
                db.add(SupervisorAssignment(registration_id=reg.id, supervisor_id=supervisor_user_id,
                                            reason="Demo seed assignment"))

        register(users[Role.student].id, "seeking_placement", users[Role.supervisor].id, sec_a.id)
        for reg_no, name, sem, cgpa, status, owner, cohort in SAMPLE_STUDENTS:
            email = f"{reg_no.lower()}@internsync.demo"
            su = _ensure_user(db, email, f"{name} (Sample)", Role.student)  # no password: cannot log in
            _ensure_student_profile(db, su, reg_no, sem, cgpa, cohort)
            register(su.id, status, users[Role.supervisor].id if owner == 1 else other.id, sec_a.id if owner == 1 else sec_b.id)
        db.commit()
    print("Seeded DEMO users, sample students, assignments and policy configuration.")


if __name__ == "__main__":
    main()
