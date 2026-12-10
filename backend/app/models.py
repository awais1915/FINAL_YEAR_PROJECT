import enum
from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, Enum, ForeignKey, Index, Integer, Numeric, String, Text, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


class Role(str, enum.Enum):
    student = "student"
    supervisor = "supervisor"
    coordinator = "coordinator"


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(150))
    password_hash: Mapped[str | None] = mapped_column(String(255))  # dev login only
    ms_oid: Mapped[str | None] = mapped_column(String(64), unique=True)  # future Entra SSO
    role: Mapped[Role] = mapped_column(Enum(Role, name="role"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    student_profile: Mapped["StudentProfile | None"] = relationship(back_populates="user", uselist=False)
    supervisor_profile: Mapped["SupervisorProfile | None"] = relationship(back_populates="user", uselist=False)
    coordinator_profile: Mapped["CoordinatorProfile | None"] = relationship(back_populates="user", uselist=False)


class StudentProfile(Base):
    __tablename__ = "student_profiles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    reg_no: Mapped[str] = mapped_column(String(30), unique=True)
    department: Mapped[str] = mapped_column(String(100), default="Software Engineering")
    academic_cohort: Mapped[str | None] = mapped_column(String(60))  # Academic intake cohort, e.g. 'Fall 2024', 'Spring 2024'
    semester: Mapped[int | None] = mapped_column(Integer)
    cgpa: Mapped[float | None] = mapped_column(Numeric(3, 2))
    phone: Mapped[str | None] = mapped_column(String(30))
    # Student-set matching preferences: {"domains": [], "work_modes": [], "locations": []}
    preferences: Mapped[dict | None] = mapped_column(JSONB)
    photo_stored_name: Mapped[str | None] = mapped_column(String(80))  # profile picture (storage/photos), never the URL
    personal_email: Mapped[str | None] = mapped_column(String(255))  # optional; the university email stays on users.email
    user: Mapped[User] = relationship(back_populates="student_profile")


class SupervisorProfile(Base):
    __tablename__ = "supervisor_profiles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    department: Mapped[str] = mapped_column(String(100), default="Software Engineering")
    designation: Mapped[str | None] = mapped_column(String(100))
    phone: Mapped[str | None] = mapped_column(String(30))
    # Maximum concurrently assigned students; NULL = no limit configured (never assumed).
    max_students: Mapped[int | None] = mapped_column(Integer)
    user: Mapped[User] = relationship(back_populates="supervisor_profile")


class CoordinatorProfile(Base):
    __tablename__ = "coordinator_profiles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    department: Mapped[str] = mapped_column(String(100), default="Software Engineering")
    user: Mapped[User] = relationship(back_populates="coordinator_profile")


class AcademicSession(Base):
    """Internship cycle with a configurable calendar (Handbook 2026 calendar is loaded as data)."""

    __tablename__ = "academic_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True)
    department: Mapped[str] = mapped_column(String(100), default="Software Engineering")
    calendar: Mapped[dict] = mapped_column(JSONB, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class Registration(Base):
    """A student's internship registration for one session; supervisors/placements hang off this."""

    __tablename__ = "registrations"
    __table_args__ = (UniqueConstraint("student_id", "session_id", name="uq_registration_student_session"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.user_id", ondelete="CASCADE"))
    session_id: Mapped[int] = mapped_column(ForeignKey("academic_sessions.id"))
    status: Mapped[str] = mapped_column(String(30), default="registered")
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("batches.id", ondelete="SET NULL"), index=True)
    section_id: Mapped[int | None] = mapped_column(ForeignKey("sections.id", ondelete="SET NULL"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Batch(Base):
    """Academic intake (e.g. 'Spring 2024'). Names are data entered by the Coordinator, never hard-coded."""

    __tablename__ = "batches"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(60), unique=True)
    term: Mapped[str | None] = mapped_column(String(30))
    year: Mapped[int | None] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Section(Base):
    """A group of registered students inside one session/internship batch. Every section has an assigned supervisor,
    and a supervisor cannot be assigned to multiple sections within the same internship batch."""

    __tablename__ = "sections"
    __table_args__ = (
        UniqueConstraint("session_id", "name", name="uq_section_session_name"),
        Index("uq_section_batch_supervisor", "batch_id", "supervisor_id", unique=True,
              postgresql_where=text("batch_id IS NOT NULL AND supervisor_id IS NOT NULL")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("academic_sessions.id"), index=True)
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("batches.id", ondelete="SET NULL"))
    supervisor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    capacity: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SectionMove(Base):
    """Append-only record of every section assignment change (never silently move a student)."""

    __tablename__ = "section_moves"

    id: Mapped[int] = mapped_column(primary_key=True)
    registration_id: Mapped[int] = mapped_column(ForeignKey("registrations.id", ondelete="CASCADE"), index=True)
    from_section_id: Mapped[int | None] = mapped_column(Integer)
    to_section_id: Mapped[int | None] = mapped_column(Integer)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    reason: Mapped[str | None] = mapped_column(String(200))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ImportRun(Base):
    """History of Coordinator student-sheet imports (validation reports and results)."""

    __tablename__ = "import_runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    kind: Mapped[str] = mapped_column(String(20), default="students")
    filename: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(15))  # validated | rejected | committed
    total: Mapped[int] = mapped_column(Integer, default=0)
    valid: Mapped[int] = mapped_column(Integer, default=0)
    invalid: Mapped[int] = mapped_column(Integer, default=0)
    created: Mapped[int] = mapped_column(Integer, default=0)
    linked: Mapped[int] = mapped_column(Integer, default=0)
    summary: Mapped[dict | None] = mapped_column(JSONB)
    errors: Mapped[list | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ChatConversation(Base):
    """One AI-assistant conversation. Owned by exactly one user; nobody else (including the Coordinator) can read it."""

    __tablename__ = "chat_conversations"
    __table_args__ = (Index("ix_chat_conv_user", "user_id", "updated_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(120), default="New conversation")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class ChatMessage(Base):
    """Per-user chatbot history. Only the owner can read it; the bot always re-queries fresh permitted data."""

    __tablename__ = "chat_messages"
    __table_args__ = (Index("ix_chat_user_id", "user_id", "id"), Index("ix_chat_conversation", "conversation_id", "id"))

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    conversation_id: Mapped[int | None] = mapped_column(ForeignKey("chat_conversations.id", ondelete="CASCADE"))
    sender: Mapped[str] = mapped_column(String(10))  # user | assistant
    content: Mapped[str] = mapped_column(Text)
    meta: Mapped[dict | None] = mapped_column(JSONB)  # assistant messages: intent, provider status, citations (no private data)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SystemConfig(Base):
    """Policy values stored as data, never hard-coded (weights, intervals, thresholds)."""

    __tablename__ = "system_config"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[dict] = mapped_column(JSONB)
    source: Mapped[str] = mapped_column(String(200))  # e.g. "Policy 7(h)" or "default (needs confirmation)"
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AuditLog(Base):
    """Append-only: the application exposes no update or delete operation for this table."""

    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    actor_role: Mapped[str | None] = mapped_column(String(20))
    action: Mapped[str] = mapped_column(String(100), index=True)
    entity: Mapped[str | None] = mapped_column(String(60))
    entity_id: Mapped[str | None] = mapped_column(String(60))
    detail: Mapped[dict | None] = mapped_column(JSONB)



class SupervisorAssignment(Base):
    """Individual link between one registration and one Faculty Supervisor (SRS 8.7). History is kept:
    reassignment closes the row (ended_at) instead of deleting it. At most one open row per registration."""

    __tablename__ = "supervisor_assignments"
    __table_args__ = (
        Index("uq_one_open_assignment", "registration_id", unique=True, postgresql_where=text("ended_at IS NULL")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    registration_id: Mapped[int] = mapped_column(ForeignKey("registrations.id", ondelete="CASCADE"))
    supervisor_id: Mapped[int] = mapped_column(ForeignKey("supervisor_profiles.user_id"))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reason: Mapped[str | None] = mapped_column(String(200))
    source: Mapped[str] = mapped_column(String(10), default="manual", server_default="manual")  # manual | auto


class Organisation(Base):
    """Host organisation. Created by the Coordinator (manual/import); never auto-verified."""

    __tablename__ = "organisations"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    normalized_name: Mapped[str] = mapped_column(String(200), unique=True, index=True)
    website_url: Mapped[str | None] = mapped_column(String(2048))
    careers_url: Mapped[str | None] = mapped_column(String(2048))
    description: Mapped[str | None] = mapped_column(Text)
    industry: Mapped[str | None] = mapped_column(String(100))
    city: Mapped[str | None] = mapped_column(String(100))
    country: Mapped[str | None] = mapped_column(String(100))
    source_type: Mapped[str] = mapped_column(String(20), default="manual")  # manual | import | external
    verification_status: Mapped[str] = mapped_column(String(20), default="unverified")  # unverified | verified
    verified_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Opportunity(Base):
    """An internship opportunity of one organisation. Students only ever see status == 'published'."""

    __tablename__ = "opportunities"
    __table_args__ = (
        Index("uq_opportunity_org_title_live", "organisation_id", "normalized_title", unique=True,
              postgresql_where=text("status <> 'archived'")),
        Index("uq_opportunity_source_ext_id", "source_name", "external_source_id", unique=True,
              postgresql_where=text("external_source_id IS NOT NULL")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    organisation_id: Mapped[int] = mapped_column(ForeignKey("organisations.id", ondelete="RESTRICT"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    normalized_title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    required_skills: Mapped[list] = mapped_column(JSONB, default=list)
    preferred_skills: Mapped[list] = mapped_column(JSONB, default=list)
    domain: Mapped[str | None] = mapped_column(String(100))
    work_mode: Mapped[str] = mapped_column(String(10), default="unknown")  # onsite|remote|hybrid|unknown
    duration_weeks: Mapped[int | None] = mapped_column(Integer)
    location: Mapped[str | None] = mapped_column(String(150))
    stipend: Mapped[str | None] = mapped_column(String(100))
    application_deadline: Mapped[date | None] = mapped_column(Date)
    application_method: Mapped[str] = mapped_column(String(10), default="external")  # internal | external
    application_url: Mapped[str | None] = mapped_column(String(2048))
    status: Mapped[str] = mapped_column(String(20), default="pending_review", index=True)
    source_name: Mapped[str] = mapped_column(String(50), default="manual")  # manual | csv | xlsx | jobicy ...
    external_source_id: Mapped[str | None] = mapped_column(String(100))
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Source-independent type (internship | graduate | entry_level | experienced | unknown). For external records this is an
    # INFERENCE stored with its basis in `classification`; the Coordinator may correct it.
    opportunity_type: Mapped[str | None] = mapped_column(String(20))
    classification: Mapped[dict | None] = mapped_column(JSONB)
    # Strict internship policy (docs/EXTERNAL_SOURCES.md): only 'verified' 6-8 week internships can reach students.
    duration_status: Mapped[str] = mapped_column(String(15), default="unverified", server_default="unverified")  # verified | unverified
    duration_basis: Mapped[str | None] = mapped_column(Text)  # exact source text (or coordinator evidence) behind the duration
    duration_source: Mapped[str | None] = mapped_column(String(20))  # structured | description | coordinator
    eligibility_status: Mapped[str] = mapped_column(String(15), default="unknown", server_default="unknown")  # confirmed | unconfirmed | not_eligible (legacy rows: unknown)
    eligibility_note: Mapped[str | None] = mapped_column(String(400))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class CVDocument(Base):
    """One uploaded CV version. File lives outside the web root under a random name; history is kept."""

    __tablename__ = "cv_documents"
    __table_args__ = (
        UniqueConstraint("student_id", "version", name="uq_cv_student_version"),
        Index("uq_one_current_cv", "student_id", unique=True, postgresql_where=text("is_current")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.user_id", ondelete="CASCADE"), index=True)
    version: Mapped[int] = mapped_column(Integer)
    original_name: Mapped[str] = mapped_column(String(200))
    stored_name: Mapped[str] = mapped_column(String(80), unique=True)
    file_kind: Mapped[str] = mapped_column(String(10))  # pdf | docx
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    is_current: Mapped[bool] = mapped_column(Boolean, default=True)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # soft delete: history is kept


class CVExtraction(Base):
    """Rule-based extraction (`extracted`) and the student-reviewed version (`confirmed`).
    Only `confirmed` data may feed matching. Full CV text is not stored."""

    __tablename__ = "cv_extractions"

    cv_id: Mapped[int] = mapped_column(ForeignKey("cv_documents.id", ondelete="CASCADE"), primary_key=True)
    extracted: Mapped[dict] = mapped_column(JSONB)
    confirmed: Mapped[dict | None] = mapped_column(JSONB)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AIMatchRun(Base):
    """Reproducibility snapshot of one recommendation run: model, config and per-opportunity score components.
    CV text and evidence are NOT stored here."""

    __tablename__ = "ai_match_runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.user_id", ondelete="CASCADE"), index=True)
    model_info: Mapped[dict] = mapped_column(JSONB)
    config: Mapped[dict] = mapped_column(JSONB)
    results: Mapped[list] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# ======================= Module 5-14 tables (migration 0007) =======================
class Application(Base):
    """Internal application to a published opportunity. Student consent is mandatory and timestamped."""

    __tablename__ = "applications"
    __table_args__ = (
        Index("uq_live_application", "student_id", "opportunity_id", unique=True,
              postgresql_where=text("status not in ('withdrawn','rejected','expired','offer_declined')")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.user_id", ondelete="CASCADE"), index=True)
    opportunity_id: Mapped[int] = mapped_column(ForeignKey("opportunities.id", ondelete="RESTRICT"), index=True)
    status: Mapped[str] = mapped_column(String(30), default="submitted", index=True)
    consent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(Text)
    cv_id: Mapped[int | None] = mapped_column(ForeignKey("cv_documents.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class ApplicationHistory(Base):
    __tablename__ = "application_history"

    id: Mapped[int] = mapped_column(primary_key=True)
    application_id: Mapped[int] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"), index=True)
    from_status: Mapped[str | None] = mapped_column(String(30))
    to_status: Mapped[str] = mapped_column(String(30))
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str | None] = mapped_column(String(300))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ExternalApplicationClaim(Base):
    """Student-REPORTED external application (never treated as verified)."""

    __tablename__ = "external_application_claims"
    __table_args__ = (UniqueConstraint("student_id", "opportunity_id", name="uq_ext_claim"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.user_id", ondelete="CASCADE"))
    opportunity_id: Mapped[int] = mapped_column(ForeignKey("opportunities.id", ondelete="CASCADE"))
    reported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Offer(Base):
    """An internship offer. An uploaded letter is NOT proof of acceptance or placement."""

    __tablename__ = "offers"

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.user_id", ondelete="CASCADE"), index=True)
    application_id: Mapped[int | None] = mapped_column(ForeignKey("applications.id"))
    source: Mapped[str] = mapped_column(String(20))  # application | self_found
    organisation_name: Mapped[str] = mapped_column(String(200))
    role_title: Mapped[str] = mapped_column(String(200))
    work_mode: Mapped[str] = mapped_column(String(10), default="unknown")
    start_date: Mapped[date | None] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)
    letter_stored_name: Mapped[str | None] = mapped_column(String(80), unique=True)
    letter_original_name: Mapped[str | None] = mapped_column(String(200))
    student_decision: Mapped[str] = mapped_column(String(10), default="pending")  # pending | accepted | declined
    review_status: Mapped[str] = mapped_column(String(10), default="pending")  # pending | verified | rejected
    review_note: Mapped[str | None] = mapped_column(String(500))
    decision_deadline: Mapped[date | None] = mapped_column(Date)  # optional date by which the student must respond
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Placement(Base):
    """Authoritative placement record (SRS Module 6). Created only after the student ACCEPTS an offer."""

    __tablename__ = "placements"
    __table_args__ = (
        Index("uq_one_live_placement", "student_id", unique=True, postgresql_where=text("status <> 'cancelled'")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.user_id", ondelete="CASCADE"), index=True)
    offer_id: Mapped[int] = mapped_column(ForeignKey("offers.id"), unique=True)
    status: Mapped[str] = mapped_column(String(25), default="offer_uploaded", index=True)
    verified_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(String(500))
    # Handbook: the faculty supervisor records the approved on-site supervisor and visit details.
    site_supervisor_name: Mapped[str | None] = mapped_column(String(150))
    site_supervisor_email: Mapped[str | None] = mapped_column(String(150))
    site_supervisor_phone: Mapped[str | None] = mapped_column(String(30))
    site_visit_notes: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ActivityLog(Base):
    __tablename__ = "activity_logs"
    __table_args__ = (UniqueConstraint("student_id", "week_no", name="uq_log_student_week"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.user_id", ondelete="CASCADE"), index=True)
    week_no: Mapped[int] = mapped_column(Integer)
    summary: Mapped[str] = mapped_column(Text)
    hours: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(15), default="draft")  # draft | submitted | reviewed | returned
    feedback: Mapped[str | None] = mapped_column(Text)
    reviewed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class ProgressReport(Base):
    __tablename__ = "progress_reports"
    __table_args__ = (UniqueConstraint("student_id", "cycle_no", name="uq_report_student_cycle"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.user_id", ondelete="CASCADE"), index=True)
    cycle_no: Mapped[int] = mapped_column(Integer)  # 1..3 (after weeks 2, 4, 6)
    content: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(15), default="draft")  # draft | submitted | reviewed | returned
    feedback: Mapped[str | None] = mapped_column(Text)
    reviewed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Meeting(Base):
    """A meeting hosted by a Faculty Supervisor for their assigned students, held in the built-in room (LiveKit).
    `provider` is 'internsync' for new meetings; 'teams'/'other' only exist on records created before the built-in room.
    The Coordinator has no direct student-meeting module."""

    __tablename__ = "meetings"

    id: Mapped[int] = mapped_column(primary_key=True)
    organizer_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    student_id: Mapped[int | None] = mapped_column(ForeignKey("student_profiles.user_id", ondelete="CASCADE"), index=True)  # legacy 1:1 meetings
    section_id: Mapped[int | None] = mapped_column(ForeignKey("sections.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(15), default="followup")  # introductory | followup | visit
    agenda: Mapped[str | None] = mapped_column(Text)
    scheduled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)  # stored in UTC
    duration_min: Mapped[int] = mapped_column(Integer, default=30)
    provider: Mapped[str] = mapped_column(String(10), default="internsync")
    link: Mapped[str | None] = mapped_column(String(2048))  # legacy external link; unused by built-in meetings
    room_name: Mapped[str | None] = mapped_column(String(64), unique=True)
    waiting_room: Mapped[bool] = mapped_column(Boolean, default=True)
    locked: Mapped[bool] = mapped_column(Boolean, default=False)
    allow_screen_share: Mapped[bool] = mapped_column(Boolean, default=True)  # for students; the host can always share
    allow_chat: Mapped[bool] = mapped_column(Boolean, default=True)
    status: Mapped[str] = mapped_column(String(12), default="scheduled")  # scheduled | live | ended | cancelled (legacy: completed)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    minutes: Mapped[str | None] = mapped_column(Text)
    attendance: Mapped[str | None] = mapped_column(String(10))  # legacy 1:1 attendance
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class MeetingParticipant(Base):
    """Who may be in a meeting. A user without a row cannot get a room token, whatever the meeting id."""

    __tablename__ = "meeting_participants"
    __table_args__ = (UniqueConstraint("meeting_id", "user_id", name="uq_meeting_participant"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    meeting_id: Mapped[int] = mapped_column(ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(12), default="participant")  # host | participant
    status: Mapped[str] = mapped_column(String(10), default="invited")  # invited | waiting | admitted | denied | removed
    hand_raised: Mapped[bool] = mapped_column(Boolean, default=False)
    attended: Mapped[bool] = mapped_column(Boolean, default=False)
    first_joined_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_joined_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    left_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MeetingAttendanceSession(Base):
    """One continuous stay in a meeting room: a row per join, closed on leave / removal / meeting end. Gives the real
    join, leave and rejoin times for the attendance sheet (MeetingParticipant only keeps the first and the latest)."""

    __tablename__ = "meeting_attendance_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    meeting_id: Mapped[int] = mapped_column(ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    left_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    end_reason: Mapped[str | None] = mapped_column(String(12))  # left | ended | removed | dropped (connection lost, then rejoined)


class MeetingMessage(Base):
    __tablename__ = "meeting_messages"

    id: Mapped[int] = mapped_column(primary_key=True)
    meeting_id: Mapped[int] = mapped_column(ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    sender_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(8), default="chat")  # chat | system
    body: Mapped[str] = mapped_column(String(2000))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class MeetingActionItem(Base):
    __tablename__ = "meeting_action_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    meeting_id: Mapped[int] = mapped_column(ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    text: Mapped[str] = mapped_column(String(500))
    due_date: Mapped[date | None] = mapped_column(Date)
    done: Mapped[bool] = mapped_column(Boolean, default=False)


class Evaluation(Base):
    """One component score. Missing component = no row (never stored as zero)."""

    __tablename__ = "evaluations"
    __table_args__ = (UniqueConstraint("student_id", "component", name="uq_eval_student_component"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.user_id", ondelete="CASCADE"), index=True)
    component: Mapped[str] = mapped_column(String(30))
    obtained: Mapped[float] = mapped_column(Numeric(6, 2))
    maximum: Mapped[float] = mapped_column(Numeric(6, 2))
    comments: Mapped[str | None] = mapped_column(Text)
    entered_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    published: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(30))
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str | None] = mapped_column(String(500))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Announcement(Base):
    __tablename__ = "announcements"

    id: Mapped[int] = mapped_column(primary_key=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    audience: Mapped[str] = mapped_column(String(12), default="all")  # all | students | supervisors
    # academic | assignment | weekly_submission | meeting | internship | general
    category: Mapped[str] = mapped_column(String(30), default="general", server_default="general")
    priority: Mapped[str] = mapped_column(String(10), default="normal", server_default="normal")  # normal | important
    # Supervisor announcements reach only their assigned students (optionally one section). NULL = all of them.
    section_id: Mapped[int | None] = mapped_column(ForeignKey("sections.id", ondelete="SET NULL"))
    attachment_stored_name: Mapped[str | None] = mapped_column(String(80))
    attachment_original_name: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class AnnouncementRead(Base):
    __tablename__ = "announcement_reads"

    announcement_id: Mapped[int] = mapped_column(ForeignKey("announcements.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    read_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SubmissionTask(Base):
    """A reporting task created ONCE by a supervisor. Audience is computed live: the supervisor's currently assigned
    students (optionally only one section). No per-student rows are created until a student submits."""

    __tablename__ = "submission_tasks"

    id: Mapped[int] = mapped_column(primary_key=True)
    supervisor_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    section_id: Mapped[int | None] = mapped_column(ForeignKey("sections.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(30), default="weekly_log")  # weekly_log | progress_report | final_report | other
    allowed_types: Mapped[list] = mapped_column(JSONB)
    max_mb: Mapped[int] = mapped_column(Integer, default=10)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))  # UTC; enforced by the backend
    status: Mapped[str] = mapped_column(String(10), default="open")  # open | closed (manual close; never deleted)
    student_extensions: Mapped[dict] = mapped_column(JSONB, default=dict)  # {"<student_id>": "<iso until>"}
    attachment_stored_name: Mapped[str | None] = mapped_column(String(80))
    attachment_original_name: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class TaskSubmission(Base):
    """One uploaded file for a task. Re-submissions add a new version; earlier versions are kept (is_current=False)."""

    __tablename__ = "task_submissions"
    __table_args__ = (Index("uq_task_submission_current", "task_id", "student_id", unique=True, postgresql_where=text("is_current")),)

    id: Mapped[int] = mapped_column(primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("submission_tasks.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.user_id", ondelete="CASCADE"), index=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    is_current: Mapped[bool] = mapped_column(Boolean, default=True)
    stored_name: Mapped[str] = mapped_column(String(80), unique=True)
    original_name: Mapped[str] = mapped_column(String(200))
    file_kind: Mapped[str] = mapped_column(String(10))
    size_bytes: Mapped[int] = mapped_column(Integer)
    comment: Mapped[str | None] = mapped_column(String(1000))
    status: Mapped[str] = mapped_column(String(20), default="submitted")  # submitted | late | reviewed | needs_revision
    feedback: Mapped[str | None] = mapped_column(Text)
    reviewed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Resource(Base):
    __tablename__ = "resources"

    id: Mapped[int] = mapped_column(primary_key=True)
    uploader_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(String(500))
    category: Mapped[str] = mapped_column(String(30), default="general")  # template | policy | guide | general
    audience: Mapped[str] = mapped_column(String(12), default="all")
    stored_name: Mapped[str] = mapped_column(String(80), unique=True)
    original_name: Mapped[str] = mapped_column(String(200))
    file_kind: Mapped[str] = mapped_column(String(10))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class IssueReport(Base):
    __tablename__ = "issue_reports"

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.user_id", ondelete="CASCADE"), index=True)
    subject: Mapped[str] = mapped_column(String(200))
    details: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(10), default="open")  # open | resolved
    response: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ExternalSource(Base):
    """Configured external opportunity source. Permission-gated sources stay disabled."""

    __tablename__ = "external_sources"

    key: Mapped[str] = mapped_column(String(30), primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    permitted: Mapped[bool] = mapped_column(Boolean, default=False)  # terms reviewed and use allowed
    note: Mapped[str | None] = mapped_column(String(500))
    interval_hours: Mapped[int] = mapped_column(Integer, default=24)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SyncRun(Base):
    __tablename__ = "sync_runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    source_key: Mapped[str] = mapped_column(String(30), index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ok: Mapped[bool] = mapped_column(Boolean, default=False)
    fetched: Mapped[int] = mapped_column(Integer, default=0)
    created: Mapped[int] = mapped_column(Integer, default=0)
    updated: Mapped[int] = mapped_column(Integer, default=0)
    duplicates: Mapped[int] = mapped_column(Integer, default=0)
    invalid: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(String(300))
    stats: Mapped[dict | None] = mapped_column(JSONB)  # summary, skip_reasons, review_flags, fetch meta, per-record decisions (services/sync.py)
