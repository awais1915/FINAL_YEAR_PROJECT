# Phase 0 Audit (2026-11-04)

Scope: existing repo `FINAL_YEAR_PROJECT-main` + `FYP_Material.zip` (Policy, Handbook, SRS v0.1, Proposal, Epics/User Stories docx, logo, login background, UI reference).

## 1. What exists today
| Area | State | Evidence |
|------|-------|----------|
| Backend | FastAPI app, config with production guards (demo auth refused in production), security headers, `/health`. | `app/main.py`, `core/config.py` |
| Auth | Demo login (password) + Microsoft OIDC stub (not operational, needs CUST tenant). RBAC `require_roles` reads role from DB. Login throttle. | `routers/auth.py`, `deps.py` |
| Models | users, student/supervisor/coordinator profiles, academic_sessions, registrations, system_config, audit_logs, supervisor_assignments. | `models.py`, migrations 0001-0003 |
| Portal API | `/api/student/me`, supervisor assigned-students, coordinator student list (scoped queries). | `routers/portal.py` |
| Tests | 29 test functions (auth, route protection, config guards, constraints, audit). Not executed in this audit (see section 4). | `backend/tests/` |
| Frontend | React 19 + Vite + Tailwind 4. Login/role pages, 3 dashboards, responsive layout with nav. Dashboards contain **0 API calls** (static content); all other nav items render a placeholder `ModulePage`. | `frontend/src/pages/*` |
| Docs | requirements-analysis, architecture, database-design, traceability, security, testing, implementation plan (plan marks Phase 3 partial, 4-10 todo). | `docs/` |

## 2. Not built yet (maps to SRS modules)
M2 profile/CV, M3 opportunities and organisations, M4 AI matching, M5 applications, M6 offers/placement verification, M7 groups + assignment UI, M8 weekly logs, M9 meetings, M10 notifications, M11 resources, M12 evaluation/marks/results, M13 analytics (histograms), M14 session lifecycle, M15 audit UI, external opportunity discovery, built-in video meetings.

## 3. Source-of-truth facts to encode as configuration (not code)
- Evaluation weights: On-site supervisor 40, Report+Viva 30, Faculty supervisor 25, Activity log 5; pass >= 50% (Policy 7(h),(i)).
- Biweekly meeting/report cycle: reports + site evaluations after weeks 2, 4, 6; meeting at least every 2 weeks (Handbook). 2026 calendar: registration 16-17 Jul, offer letters 31 Jul, internship 1 Aug-11 Sep, result compile 15 Sep, grades 17 Sep, record to Coordinator 18 Sep.
- Open conflicts G-01..G-13 in SRS 6.6 (who assigns supervisor, grade vs pass/fail, raw-to-weighted conversion, activity-log grading, etc.): implement as configuration, never silently pick.

## 4. Environment constraints found
- Sandbox has **no network**: cannot `pip install` / `npm install`, no PostgreSQL, 1 CPU / 4 GB RAM. FastAPI, SQLAlchemy, pytest, sentence-transformers are not installed here. scikit-learn, openpyxl, python-docx are.
- Consequence: DB-backed backend tests and the frontend build cannot be executed here. Pure-Python logic (state machines, scoring, parsers, normalisers, CSV validation) can be tested here with the stdlib runner. Everything else must be run on the student laptop; reports will say which.

## 5. Conflicts to resolve with the team
1. **Video meetings.** Earlier decision: chat/video/screen sharing/recording out of scope, Teams via pasted link. Add-on spec now asks for LiveKit built-in rooms. Needs a decision (see report).
2. **Roles.** SRS lists Super Admin, Company Representative, HoD; the master prompt fixes exactly three roles. Plan follows the prompt (3 roles); SRS extras are dropped or folded into Coordinator.
3. **Colour rule.** Earlier instruction: no blue, emerald/ivory palette. Existing UI to be checked against it in the design-system pass.
