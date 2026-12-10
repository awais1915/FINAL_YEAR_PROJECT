"""Coordinator bulk student registration from the official CSV/XLSX sheet (SRS Module 1/14).

Flow: upload -> preview (full-file validation, nothing written except a validation-history row) -> commit.
Commit re-validates the WHOLE file and registers everybody in ONE transaction, or nobody (no partial registration).
Existing students are linked by their unique registration number; no accounts, emails or passwords are ever invented.
"""
import io
import csv

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.access import config_value
from app.audit import audit
from app.db import get_db
from app.deps import require_roles
from app.domain import files as filelib
from app.domain import student_sheet as ss
from app.domain.sectioning import Candidate, PlanError, plan_sections
from app.models import AcademicSession, Batch, ImportRun, Registration, Role, StudentProfile, User
from app.routers.insights import _safe

router = APIRouter(prefix="/api/coordinator/import/students", tags=["registration"])
coord = require_roles(Role.coordinator)
MAX_BYTES = 5 * 1024 * 1024
ALLOWED = {"csv", "xlsx"}


def active_session(db: Session) -> AcademicSession:
    s = db.scalar(select(AcademicSession).where(AcademicSession.is_active.is_(True)))
    if s is None:
        raise HTTPException(409, "Create and activate an academic session before importing students.")
    return s


def _eligibility(db: Session) -> dict:
    return {"min_cgpa": config_value(db, "eligibility.min_cgpa", None), "min_credit_hours": config_value(db, "eligibility.min_credit_hours", None)}


async def _validated(db: Session, file: UploadFile, default_batch: str | None):
    content = await file.read(MAX_BYTES + 1)
    if len(content) > MAX_BYTES:
        raise HTTPException(413, "File too large (maximum 5 MB).")
    name = file.filename or "students"
    try:
        filelib.validate_document(name, content, ALLOWED, MAX_BYTES)
    except filelib.FileError as e:
        raise HTTPException(422, str(e))
    session = active_session(db)
    try:
        sheet = ss.read_sheet(name, content, config_value(db, "import.student_columns", None))
    except ss.SheetError as e:
        raise HTTPException(422, str(e))
    existing = {}
    for uid, email, full_name, reg in db.execute(select(User.id, User.email, User.full_name, StudentProfile.reg_no)
                                                 .join(StudentProfile, StudentProfile.user_id == User.id)).all():
        existing[reg.upper()] = ss.ExistingStudent(uid, email, full_name, False)
    registered = set(db.scalars(select(Registration.student_id).where(Registration.session_id == session.id)))
    for st in existing.values():
        st.registered_in_session = st.user_id in registered
    emails = {e.lower(): None for e in db.scalars(select(User.email))}
    for reg, st in existing.items():
        emails[st.email.lower()] = reg
    domains = config_value(db, "auth.allowed_email_domains", None)
    ctx = ss.ImportContext(existing, emails, domains if isinstance(domains, list) else None, _eligibility(db),
                           (default_batch or "").strip() or None, session.name)
    return name, session, sheet, ss.validate_sheet(sheet, ctx)


def _summary(db: Session, rows: list[ss.SheetRow], capacity: int | None, strategy: str, session: AcademicSession) -> dict:
    ok = [r for r in rows if not r.issues]
    batch_counts: dict[str, int] = {}
    for r in ok:
        batch_counts[r.data["batch"]] = batch_counts.get(r.data["batch"], 0) + 1
    known = {b.lower() for b in db.scalars(select(Batch.name))}
    out = {"total": len(rows), "valid": len(ok), "invalid": len(rows) - len(ok),
           "new_students": sum(1 for r in ok if r.action == "create"), "existing_students": sum(1 for r in ok if r.action == "link"),
           "duplicates": sum(1 for r in rows for i in r.issues if "duplicate" in i.message or "already" in i.message),
           "batch_counts": batch_counts, "new_batches": sorted(b for b in batch_counts if b.lower() not in known),
           "session": session.name, "projected_sections": None}
    if capacity and ok:
        ids = {b: i for i, b in enumerate(sorted(batch_counts, key=str.lower), start=1)}
        cands = [Candidate(r.row, r.data["reg_no"], ids[r.data["batch"]], r.data["batch"]) for r in ok]
        try:
            plan = plan_sections(cands, capacity, strategy)
            out["projected_sections"] = {"strategy": strategy, "capacity": capacity,
                                         "sections": [{"name": s.name, "size": len(s.members), "batch_mix": s.batch_mix} for s in plan.new_sections]}
        except PlanError as e:
            raise HTTPException(422, str(e))
    return out


def _issues(rows: list[ss.SheetRow]) -> list[dict]:
    return [i.as_dict() for r in rows for i in r.issues]


def _row_out(r: ss.SheetRow) -> dict:
    return {"row": r.row, "name": (r.data or {}).get("full_name"), "reg_no": (r.data or {}).get("reg_no"), "batch": (r.data or {}).get("batch"),
            "action": r.action, "errors": [f"{i.column_label}: {i.message}" for i in r.issues], "warnings": r.warnings}


def _record(db: Session, user: User, name: str, status: str, rows: list[ss.SheetRow], summary: dict, created=0, linked=0, extra=None) -> ImportRun:
    run = ImportRun(actor_id=user.id, filename=name[:200], status=status, total=summary["total"], valid=summary["valid"], invalid=summary["invalid"],
                    created=created, linked=linked, summary={**summary, **(extra or {})}, errors=_issues(rows)[:500])
    db.add(run)
    db.flush()
    return run


@router.get("/template")
def students_template(user: User = Depends(coord)):
    return {"filename": "students_import_template.csv", "csv": ss.template_csv(),
            "columns": {c: ss.DEFAULT_ALIASES[c][:4] for c in ss.CANON}, "required": ss.REQUIRED}


@router.post("/preview")
async def students_preview(file: UploadFile = File(...), default_batch: str | None = Form(None), section_capacity: int | None = Form(None, ge=1, le=500),
                           strategy: str = Form("mixed", pattern="^(mixed|separate)$"), user: User = Depends(coord), db: Session = Depends(get_db)):
    name, session, sheet, rows = await _validated(db, file, default_batch)
    summary = _summary(db, rows, section_capacity, strategy, session)
    run = _record(db, user, name, "validated", rows, summary)
    audit(db, user, "students.import.validate", "import", run.id, {"total": summary["total"], "invalid": summary["invalid"]})
    db.commit()
    return {**summary, "import_id": run.id, "filename": name, "can_commit": summary["invalid"] == 0 and summary["total"] > 0,
            "ignored_columns": sheet.ignored_columns, "rows": [_row_out(r) for r in rows], "issues": _issues(rows)}


@router.post("/commit", status_code=201)
async def students_commit(file: UploadFile = File(...), default_batch: str | None = Form(None), user: User = Depends(coord), db: Session = Depends(get_db)):
    name, session, sheet, rows = await _validated(db, file, default_batch)  # the whole file is validated again; the preview is never trusted
    summary = _summary(db, rows, None, "mixed", session)
    bad = [r for r in rows if r.issues]
    if bad:
        run = _record(db, user, name, "rejected", rows, summary)
        audit(db, user, "students.import.rejected", "import", run.id, {"invalid_rows": len(bad)})
        db.commit()
        raise HTTPException(422, detail={"message": f"{len(bad)} row(s) have errors. No students were registered. Fix the file and upload it again.",
                                         "import_id": run.id, "issues": _issues(rows)[:200]})
    try:
        batches = {b.name.lower(): b for b in db.scalars(select(Batch))}
        created = linked = 0
        results = []
        for r in rows:
            d = r.data
            b = batches.get(d["batch"].lower())
            if b is None:
                term, _, year = d["batch"].rpartition(" ")
                b = Batch(name=d["batch"], term=term or None, year=int(year) if year.isdigit() else None)
                db.add(b)
                db.flush()
                batches[d["batch"].lower()] = b
            if d["user_id"] is None:
                u = User(email=d["email"], full_name=d["full_name"], role=Role.student, is_active=True)  # no password: sign-in is via the university account
                db.add(u)
                db.flush()
                db.add(StudentProfile(user_id=u.id, reg_no=d["reg_no"], academic_cohort=d["batch"], semester=d["semester"], cgpa=d["cgpa"]))
                db.flush()
                uid, created = u.id, created + 1
            else:
                uid, linked = d["user_id"], linked + 1
                sp = db.get(StudentProfile, uid)
                if d.get("batch") and not sp.academic_cohort:
                    sp.academic_cohort = d["batch"]
                if d["semester"] is not None:
                    sp.semester = d["semester"]
                if d["cgpa"] is not None:
                    sp.cgpa = d["cgpa"]
            db.add(Registration(student_id=uid, session_id=session.id, status="registered", batch_id=b.id))
            results.append({"row": r.row, "reg_no": d["reg_no"], "name": d["full_name"], "batch": b.name, "action": r.action, "warnings": r.warnings})
        run = _record(db, user, name, "committed", rows, summary, created, linked, {"results": results})
        audit(db, user, "students.import", "import", run.id, {"rows": len(rows), "created": created, "linked": linked, "session": session.name})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "The data changed while importing (a duplicate was created elsewhere). Nothing was registered; please upload again.")
    except Exception:
        db.rollback()
        raise
    return {"import_id": run.id, "created": created, "linked": linked, "registered": created + linked, "session": session.name,
            "batch_counts": summary["batch_counts"], "new_batches": summary["new_batches"],
            "next": "Create sections and assign supervisors under Students & Supervisors."}


@router.get("/runs")
def import_runs(user: User = Depends(coord), db: Session = Depends(get_db)):
    rows = db.scalars(select(ImportRun).where(ImportRun.kind == "students").order_by(ImportRun.id.desc()).limit(50)).all()
    names = {u.id: u.full_name for u in db.scalars(select(User).where(User.id.in_({r.actor_id for r in rows if r.actor_id} or {-1})))}
    return {"items": [{"id": r.id, "filename": r.filename, "status": r.status, "total": r.total, "valid": r.valid, "invalid": r.invalid,
                       "created": r.created, "linked": r.linked, "by": names.get(r.actor_id), "at": r.created_at} for r in rows]}


@router.get("/runs/{run_id}/report")
def import_report(run_id: int, user: User = Depends(coord), db: Session = Depends(get_db)):
    run = db.get(ImportRun, run_id)
    if run is None or run.kind != "students":
        raise HTTPException(404, "Import not found")
    buf = io.StringIO()
    w = csv.writer(buf)
    if run.status == "committed":
        w.writerow(["row", "reg_no", "name", "batch", "result", "warnings"])
        for x in (run.summary or {}).get("results", []):
            w.writerow([_safe(v) for v in (x["row"], x["reg_no"], x["name"], x["batch"], "registered (new account)" if x["action"] == "create" else "registered (linked existing)", "; ".join(x.get("warnings", [])))])
    else:
        w.writerow(["row", "column", "problem"])
        for i in run.errors or []:
            w.writerow([_safe(i["row"]), _safe(i["column_label"]), _safe(i["message"])])
    return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="import-{run.id}-{"result" if run.status == "committed" else "errors"}.csv"'})

