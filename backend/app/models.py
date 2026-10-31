import enum
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Enum, ForeignKey, Index, Integer, Numeric, String, UniqueConstraint, func, text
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
    semester: Mapped[int | None] = mapped_column(Integer)
    cgpa: Mapped[float | None] = mapped_column(Numeric(3, 2))
    phone: Mapped[str | None] = mapped_column(String(30))
    user: Mapped[User] = relationship(back_populates="student_profile")


class SupervisorProfile(Base):
    __tablename__ = "supervisor_profiles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    department: Mapped[str] = mapped_column(String(100), default="Software Engineering")
    designation: Mapped[str | None] = mapped_column(String(100))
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
