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

## Session 4 (2026-11-18) — Portal UI/UX Redesign & Module Enhancement (Parts A–H Complete)
- **Part A (Global UI/UX Redesign):**
  - Updated branding to **"Internship Placement"** across the portal while keeping the blue (`bg-navy`) sidebar and role-based navigation.
  - Redesigned `StudentHome.tsx`, `SupervisorHome.tsx`, `CoordinatorHome.tsx`, and `StudentOpportunities.tsx` with clean university portal aesthetics, semantic status badges (`format.ts`), and responsive SVG `LineChart`, `DonutChart`, `BarChart`, and `HBars` (`charts.tsx`) driven by live database counts.
- **Part B (Separate Applications & Offers + Enhanced Profile & CV):**
  - Separated `StudentApplications.tsx` (search, status filter, view timeline modal, edit cover note, withdraw with confirmation modal) and `StudentOffers.tsx` (received offers, deadlines, details modal, download offer letter, accept/reject with confirmation modal).
  - Enhanced `ProfileCV.tsx` and `routers/profile.py` with profile photo upload/preview/replace/delete (`POST/DELETE /api/student/profile/photo`, `GET /api/students/{id}/photo`), personal email (`personal_email`), CV soft-delete (`DELETE /api/student/cv/{id}`) preserving version numbers, and 10-section editable extraction review (`summary`, `degree`, `education`, `skills`, `languages`, `tools`, `projects`, `experience`, `certifications`, `achievements`).
- **Part C (Unified Weekly Logs & Progress Reports + Supervisor Submission Tasks):**
  - Added Alembic migration `0010_portal_redesign_tasks_announcements.py` (`submission_tasks`, `task_submissions`, `announcement_reads`, `student_profiles.photo_stored_name/personal_email`, `cv_documents.deleted_at`, `offers.decision_deadline`, `announcements.category/priority/section_id/attachment_*`).
  - Created `routers/tasks.py` and updated `StudentLogs.tsx` and `SupervisorProgress.tsx` with supervisor task creation (`POST /api/tasks`), automatic student visibility (`GET /api/student/tasks`), file submission with version history (`POST /api/student/tasks/{id}/submit`), supervisor monitoring table (`GET /api/tasks/{id}`), Student Status & Internship Dossier modal (`GET /api/students/{id}/dossier`), deadline extension/reactivation (`PATCH /api/tasks/{id}`), and per-student reopening (`POST /api/tasks/{id}/reopen-student`).
- **Part D & E (Separate Meetings & Announcements + Notifications Management):**
  - Separated `Meetings.tsx` and `Announcements.tsx` into distinct sidebar modules across all roles.
  - Added clickable Teams/Zoom-inspired **Meeting Room UI Prototype** in `Meetings.tsx` (all 20 interactive controls, clearly labeled as a future-ready WebRTC/LiveKit UI prototype).
  - Enhanced `Announcements.tsx` with supervisor/coordinator publishing, section scoping, categories, priorities, attachment upload/download, and student mark-as-read.
  - Enhanced `Notifications.tsx` with category filters (`Academic Updates`, `Unread`, `Applications & Placement`), mark-read, individual clear (`DELETE /api/notifications/{id}`), and Clear All with confirmation (`DELETE /api/notifications`).
- **Part F & H (In-App Modals/Dialogs & Verification):**
  - Replaced all browser-native `window.confirm` and `window.prompt` calls with `<ConfirmDialog />`, `<PromptDialog />`, and `<Modal />` (`components/Dialog.tsx`).
  - Added `tests/test_portal_redesign.py` and verified full backend suite (`231 passed`) and frontend build (`oxlint` 0 errors, `tsc -b && vite build` 0 errors).

## Session 3: Antigravity upgrade audit + meeting/AI/security backend
See docs/audit-v2.md. Executed here: meeting-room/LiveKit/runtime-check tests 24 OK; AI + registry + leakage tests 33 OK. DB-backed suites and the whole frontend: not executed / not provided.
**Next:** receive the frontend, build the meeting room UI, Meetings page, chatbot UI, charts, button system, toasts/modals; run `pytest` and the two-browser meeting test on your machine.

## Session 5: role-based AI assistants
Added: pure access policy, provider layer (Ollama/OpenAI-compatible), RAG with citations, conversations (migration 0012), card-based replies, Chat page, shared floating widget. Executed: AI/ML/chatbot logic 62 tests OK; markdown parser 22 assertions OK; frontend type-check 0 errors in new code. Not executed: DB-backed tests, real model, browser. See docs/CHATBOT_ARCHITECTURE.md.
