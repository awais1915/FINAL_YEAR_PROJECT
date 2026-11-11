# Change Impact Analysis — Master Change Request (`FYP_version1`)

## 1. Executive Summary
This document records the comprehensive audit and impact analysis of the existing `FYP_version1` Internship & Placement Management Platform (FastAPI + PostgreSQL 18 + SQLAlchemy 2.0 + Alembic + React 19 + TypeScript + Vite) and maps every requirement in the Master Change Request (Phases 1–12) to its exact architectural and database touchpoints.

---

## 2. Authoritative Sources of Truth (Existing Architecture)
| Domain Entity | Primary Database Table(s) | Authoritative Backend Module(s) | Frontend Consumers |
|---|---|---|---|
| **Authentication & RBAC** | `users`, `student_profiles`, `supervisor_profiles` | `app/core/security.py`, `app/deps.py`, `app/access.py` | `src/lib/api.ts`, `src/pages/LoginPage.tsx` |
| **Student Registrations & Sessions** | `academic_sessions`, `registrations`, `batches` (new), `sections` (new), `section_moves` (new) | `app/routers/registration.py`, `app/routers/academics.py`, `app/routers/portal.py` | `src/pages/CoordinatorStudents.tsx`, `src/lib/useStudents.ts` |
| **Supervisor Assignments** | `supervisor_assignments` (`ended_at IS NULL` = active), `supervisor_profiles.max_students` | `app/routers/academics.py`, `app/routers/supervision.py`, `app/access.py` | `src/pages/CoordinatorStudents.tsx`, `src/pages/SupervisorStudents.tsx` |
| **Marks & Grading** | `evaluations` (`student_id`, `component`, `obtained`, `maximum`, `published`), `system_config` (`grading.weights`, `grading.pass_mark`) | `app/domain/grading.py`, `app/routers/supervision.py`, `app/routers/insights.py` | `src/pages/Evaluation.tsx`, `src/pages/CoordinatorReports.tsx`, `src/pages/StudentResults.tsx` |
| **Organisations & Opportunities** | `organisations`, `opportunities`, `external_source_configs`, `external_sync_runs` | `app/routers/opportunities.py`, `app/routers/integrations.py`, `app/integrations/org_api.py`, `app/services/sync.py` | `src/pages/CoordinatorOpportunities.tsx`, `src/pages/CoordinatorSources.tsx`, `src/pages/StudentOpportunities.tsx` |
| **File Uploads & Documents** | `cv_documents`, `cv_extractions`, `self_found_internships`, `progress_reports`, `resources`, `import_runs` | `app/domain/files.py`, `app/domain/cv.py`, `app/routers/profile.py`, `app/routers/workflow.py`, `app/routers/platform.py`, `app/routers/registration.py` | `src/components/FileUpload.tsx`, `src/lib/api.ts` (`uploadWithProgress`), `ProfileCV.tsx`, `SelfFound.tsx`, `Resources.tsx`, `CoordinatorOpportunities.tsx`, `CoordinatorStudents.tsx` |
| **AI Matching & Role Chatbots** | `ai_match_runs`, `chat_messages` (new) | `app/ai/matching.py`, `app/ai/chatbot/*` | `src/components/ChatWidget.tsx`, `src/pages/Recommendations.tsx` |

---

## 3. Phase-by-Phase Impact Analysis & Backward Compatibility

### Phase 2 — Marks & Grading Permissions
- **Previous State:** `PUT/PATCH/DELETE /api/students/{student_id}/evaluation/{component}` allowed both `Role.supervisor` and `Role.coordinator`, and `POST /api/coordinator/students/{student_id}/evaluation/publish` allowed Coordinator to publish results.
- **Required Change:** Coordinator must be strictly read-only for marks. Only the assigned Supervisor/Examiner (`Role.supervisor` scoped via `require_student_access`) can enter, edit, delete, or finalize marks (`POST /api/students/{student_id}/evaluation/finalize`).
- **Impact & Mitigation:**
  - `backend/app/routers/supervision.py`: Changed write dependencies to `examiner_only = require_roles(Role.supervisor)`. Kept `/api/coordinator/students/{student_id}/evaluation/publish` route defined so clients receive a clean `403` with audit action `evaluation.denied` rather than `404`.
  - Added before/after payload capture in `audit_logs` (`evaluation.score.create`, `evaluation.score.update`, `evaluation.score.delete`, `evaluation.finalize`, `evaluation.denied`).
  - `frontend/src/pages/Evaluation.tsx` & `CoordinatorReports.tsx`: Removed all edit inputs/buttons when `role === 'coordinator'` and added a `Finalise result` button for the assigned Supervisor.

### Phase 3 — Professional File Upload Experience
- **Previous State:** Raw `<input type="file" />` elements using `fetch()` without byte-level upload progress, percentage, or retry UI.
- **Required Change:** Real HTTP byte-transfer progress (`XMLHttpRequest.upload.onprogress`), capped at 95% until the server confirms a `2xx` response, with client+server file type and size validation, retry on failure, and remove/replace support.
- **Impact & Mitigation:**
  - Added `uploadWithProgress` to `frontend/src/lib/api.ts` and reusable `<FileUpload />` in `frontend/src/components/FileUpload.tsx`.
  - Integrated across `ProfileCV.tsx`, `SelfFound.tsx`, `Resources.tsx`, `CoordinatorOpportunities.tsx`, and `CoordinatorStudents.tsx`.
  - Extended `backend/app/domain/files.py` to support `.csv` text validation alongside `.pdf`, `.docx`, `.xlsx`, `.png`, `.jpg`.

### Phase 4 — Organisation API Integration
- **Previous State:** Only `jobicy` public feed was implemented; `remotive` and `arbeitnow` were stubbed. No configurable university/partner Organisation API adapter existed.
- **Required Change:** Add configurable `ORG_API_*` environment variables (`ORG_API_BASE_URL`, `ORG_API_KEY`, `ORG_API_AUTH_HEADER`, `ORG_API_AUTH_SCHEME`, `ORG_API_ORGANISATIONS_PATH`, `ORG_API_OPPORTUNITIES_PATH`, timeouts, retries, pagination) that normalize and deduplicate external organisation & opportunity records into the review queue while functioning normally when unconfigured.
- **Impact & Mitigation:**
  - Added `backend/app/integrations/org_api.py`, wired into `app/services/sync.py` and `app/routers/integrations.py`, and exposed secret-free status in `GET /api/coordinator/sources` (`org_api` key).

### Phase 5 — Three Role-Specific AI Chatbots
- **New Capability:** Modular chatbot package under `backend/app/ai/chatbot/` (`router.py`, `service.py`, `permissions.py`, `retrieval.py`, `context_builder.py`, `response_generator.py`, `prompts.py`, `models.py`) and floating draggable/minimizable `<ChatWidget />` in `frontend/src/components/ChatWidget.tsx`.
- **Security Controls:**
  - Re-evaluates role and student/supervisor assignment scope on every query directly from PostgreSQL (`permissions.py`).
  - Blocks cross-student, cross-supervisor, and coordinator-only queries for unauthorized roles, recording `chatbot.denied` in `audit_logs`.
  - Blocks prompt-injection and secret/env/token extraction attempts before any retrieval or LLM call.
  - Works out-of-the-box with deterministic grounded synthesis when `CHATBOT_LLM_BASE_URL` / `CHATBOT_LLM_API_KEY` are not configured.

### Phases 6, 7, 8, 9 — Batches, Sections, Supervisor Allocation & Bulk Student Sheet Import
- **Database Migration (`0009_batches_sections_import_chat.py`):**
  - Added `batches`, `sections`, `section_moves`, `import_runs`, `chat_messages`.
  - Added nullable `batch_id` and `section_id` to `registrations` (preserving all existing registrations).
  - Added nullable `max_students` to `supervisor_profiles` and `source` (`'manual'` default) to `supervisor_assignments`.
- **Domain & Router Separation:**
  - Pure deterministic planners in `app/domain/sectioning.py`, `app/domain/allocation.py`, and `app/domain/student_sheet.py`.
  - Removed duplicate legacy `/coordinator/import/students/*` routes from `app/routers/platform.py` and replaced them with `app/routers/registration.py` and `app/routers/academics.py`.
  - Preserved legacy `POST /api/coordinator/assignments` and `POST /api/coordinator/assignments/auto` in `app/routers/supervision.py` for backward compatibility.

