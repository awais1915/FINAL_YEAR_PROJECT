# Progress Report

## Session 1–2 (Baseline v1)
- Completed core modules M1–M15, migrations `0001`–`0008`, domain state machines (`lifecycle.py`, `grading.py`, `meetings.py`, `opportunities.py`, `cv.py`, `files.py`, `analytics.py`), AI matching (`app/ai/`), and 20 React pages.

## Session 3 (2026-11-11) — Master Change Request (Phases 1–12 Complete & Verified)
- **Phase 1 (Audit & Git Checkpoint):**
  - Audited entire backend, frontend, database schema, and migrations `0001`–`0008`.
  - Created `docs/change-impact-analysis.md` and baseline Git checkpoint commit `d2d98ca`.
- **Phase 2 (Marks & Grading Permissions):**
  - Restricted mark entry, editing, deletion, and finalization (`PUT/PATCH/DELETE /api/students/{id}/evaluation/{comp}` and `POST /api/students/{id}/evaluation/finalize`) exclusively to the assigned `Role.supervisor` (`examiner_only`).
  - Made Coordinator strictly read-only across backend APIs and frontend (`Evaluation.tsx`, `CoordinatorReports.tsx`).
  - Added before/after audit logging and verified with `tests/test_marks_permissions.py` (6 passed).
- **Phase 3 (Professional File Upload Experience):**
  - Added `uploadWithProgress` (`XMLHttpRequest` real upload progress capped at 95% until server confirms `2xx` -> 100%) in `frontend/src/lib/api.ts`.
  - Built reusable `<FileUpload />` (`frontend/src/components/FileUpload.tsx`) with Choose/Replace File, filename + size, allowed formats + max size, progress bar, percentage, retry, and remove buttons.
  - Integrated across `ProfileCV.tsx`, `SelfFound.tsx`, `Resources.tsx`, `CoordinatorOpportunities.tsx`, and `CoordinatorStudents.tsx`.
  - Verified with `tests/test_uploads.py`.
- **Phase 4 (Organisation API Integration):**
  - Implemented configurable adapter `backend/app/integrations/org_api.py` (`ORG_API_*` in `config.py` and `.env.example`) with HTTPS + host allow-list validation, configurable auth header/scheme, timeout, exponential backoff retries, pagination, rate-limit handling, deduplication, and secret-free status reporting in `CoordinatorSources.tsx`.
  - Verified with `tests/test_org_api.py` (4 passed).
- **Phase 5 (Three Role-Specific AI Chatbots):**
  - Implemented `backend/app/ai/chatbot/` (`models.py`, `prompts.py`, `permissions.py`, `retrieval.py`, `context_builder.py`, `response_generator.py`, `service.py`, `router.py`) for Student, Supervisor, and Coordinator roles.
  - Enforced strict role & assignment isolation, student/supervisor lookup by registration number or full name/surname, dynamic permission revalidation, and prompt-injection/secret protection.
  - Added floating draggable/minimizable/expandable `<ChatWidget />` (`frontend/src/components/ChatWidget.tsx`).
  - Verified with `tests/test_chatbot.py` (5 passed).
- **Phases 6, 7, 8, 9 (Batches, Sections, Supervisor Allocation, Bulk Student Sheet Import & Coordinator UI):**
  - Added Alembic migration `0009_batches_sections_import_chat.py` (`batches`, `sections`, `section_moves`, `import_runs`, `chat_messages`, `registrations.batch_id/section_id`, `supervisor_profiles.max_students`, `supervisor_assignments.source`).
  - Added `domain/sectioning.py`, `domain/allocation.py`, `domain/student_sheet.py`, `routers/registration.py`, and `routers/academics.py`.
  - Upgraded `frontend/src/pages/CoordinatorStudents.tsx` with 4 tabs (Student Directory, Bulk Registration, Batches & Sections, Supervisor Allocation).
  - Verified with `tests/domain/test_sectioning_allocation.py` (59 passed), `tests/domain/test_student_sheet.py` (5 passed), and `tests/test_registration_sections_allocation.py` (4 passed).
- **Phases 10 & 11 (Database Verification, Lint, Build & Full Test Suite):**
  - Verified `alembic upgrade head -> downgrade 0008 -> upgrade head` on PostgreSQL 18.6.
  - Verified `npm run lint` (`oxlint`, 0 errors) and `npm run build` (`tsc -b && vite build`, 0 errors).
  - Executed full pytest suite against dedicated `internship_test` PostgreSQL database.
