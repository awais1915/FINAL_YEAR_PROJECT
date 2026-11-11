# Progress report

## Session 1 (2026-11-04)
**Completed:** Phase 0 audit; decisions D-001..D-005; `app/domain/` with `lifecycle.py` (application + placement state machines per SRS 8.16), `grading.py` (configurable weights, missing components never counted as 0), `meetings.py` (14-day interval rule, handbook biweekly deadlines, Teams link validator).

**Tests executed in sandbox:** `python3 -m unittest discover -s tests/domain -t .` -> 18 run, 18 OK.

**Not run (needs your laptop):** existing 29 backend tests (need PostgreSQL + installed deps), frontend `npm run build`/`lint`, any migration.

**Known issues:** SRS 8.16 has no `Expired` after `Offer accepted` and no Interview->Offer actor other than company; mapped to Coordinator (D-002). Frontend dashboards are still static. No migration added yet this session.

## Session 1, part 2: Module 3 (organisations + opportunities)
**Added:** `domain/opportunities.py` (normalisation, URL safety, row validation, CSV/XLSX parsing, duplicate keys, status lifecycle); models `Organisation`, `Opportunity`; migration `0004`; router `routers/opportunities.py` (student list/detail of published only; coordinator CRUD, verify org, status changes, import preview + atomic commit, template); frontend `lib/useApi.ts`, `components/States.tsx`, `pages/StudentOpportunities.tsx`, `pages/CoordinatorOpportunities.tsx`, `api.ts` FormData fix; requirements `python-multipart`, `openpyxl`.
**Executed here:** domain tests -> 30 run, 30 OK (incl. xlsx parsing, SSRF-style URL rejection, duplicates, lifecycle). `py_compile` of models, router, migration, tests OK.
**NOT executed (run on laptop):** `pip install -r requirements.txt`; `alembic upgrade head` (0004 is hand-written, never run against PostgreSQL); `pytest` (new `tests/test_opportunities_api.py` has 7 DB-backed tests); `npm run build` and `npm run lint` (new TSX files were never type-checked).
**Known issues:** no sample opportunities seeded yet (page is empty until coordinator adds/imports); no edit (PATCH) endpoint for organisations/opportunities yet; organisation approval status is not separate from verification yet; applications not built, so "internal" apply shows a not-available note.

## Next steps (resume here)
0. Laptop: run the 4 commands above and send me any errors; I fix them first.
1. Seed sample opportunities; PATCH endpoints; then Module 2: student profile, skills, CV upload + extraction (migration 0005).
2. Frontend: Student Profile & CV page; 403/404 pages; toasts.
3. AI module in `backend/ai/` (bge-small vs MiniLM comparison on synthetic set).

## Remaining modules (rough effort, sessions)
M2 profile/CV 1; M3 opportunities+import 1; M4 AI 1-2; M5/M6 applications+offers 1; M7-M9 groups, logs, meetings 1-2; M12 evaluation 1; M13 analytics/histograms 1; M10/M11 notifications+resources 1; external job discovery 1; final docs/zip 1. About 9-11 sessions.

## Session 1, part 3: Module 2 (profile + CV)
**Added:** `domain/skills.py` (taxonomy, 40+ skills, literal-match only), `domain/cv.py` (PDF/DOCX validation by extension AND magic bytes, zip-bomb guard, text extraction, section parsing, contact-detail redaction, student-confirmed merge), models `CVDocument`/`CVExtraction` + `student_profiles.preferences`, migration `0005`, `routers/profile.py` (profile, upload with versioning + row lock, extraction, confirm, owner/coordinator/assigned-supervisor download with path-traversal guard), `pages/ProfileCV.tsx`, config `upload_dir`/`cv_max_bytes`.
**Executed here:** domain tests 42 run, 42 OK. A real privacy defect (email/phone leaking into evidence snippets) was caught by a test and fixed with `redact_contacts`. `py_compile` OK on all new Python.
**Not executed:** everything listed in docs/known-issues.md K1-K3.
**Docs added:** TESTING.md, known-issues.md, implementation-status.md.

## Session 1, part 4: Module 4 (AI matching)
**Added:** `app/ai/` (embeddings with automatic TF-IDF fallback, explainable matching, ranking metrics, synthetic dataset, evaluation script), model `AIMatchRun` + migration `0006`, `routers/ai.py`, `pages/Recommendations.tsx` (real API; old hardcoded "92% Match" and mock profile blocks removed from `ModulePage.tsx`), `docs/ai-module.md`.
**Executed here:** `tests/ai` 16 run, 16 OK; domain 42 OK; evaluation script run (TF-IDF only, numbers in docs/ai-module.md); `py_compile` OK.
**Not executed:** BGE/MiniLM (not installed), migrations, DB API tests, frontend build (see known-issues K1-K3, K5).

## Resume here (next session)
1. If you ran the laptop checks, send me errors first.
2. Module 5/6: applications (internal apply with consent, external-link tracking), offers, placement verification wired to `domain/lifecycle.py` (migration 0007).
3. Then M7-M9 (assignment UI, weekly logs, meetings), M12 (evaluation API), M13 (analytics + histograms), M10/M11, external discovery, final packaging.

## Session 2: full-scope build ("full-scope v1")
**Added (backend):** migrations 0007 (16 workflow tables) and 0008 (opportunity type/classification); `routers/workflow.py`, `supervision.py`, `platform.py`, `insights.py`, `integrations.py`; `access.py`; `domain/files.py`, `analytics.py`, `students_import.py`; `integrations/jobicy.py`, `policy.py`; `services/sync.py`; PATCH endpoints for opportunities/organisations; site-supervisor record.
**Added (frontend):** 20 API-connected pages replacing every placeholder and the three static dashboards; charts (SVG bar/histogram) built from live data; shared helpers (`api.downloadFile`, `useFlash`, `useStudents`, `common`, `charts`).
**Executed here:** domain 48 OK, AI 16 OK, Jobicy+sync 14 OK; `py_compile` on all Python OK; TypeScript type-check of the whole frontend against stub typings: 0 errors in new code (4 diagnostics remain, all stub artifacts in older files).
**Not executed:** everything in known-issues K1-K3, K8.
**Next:** laptop run, fix findings, then polish (email delivery, SSO when CUST provides credentials, modals).
