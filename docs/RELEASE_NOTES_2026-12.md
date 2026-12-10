# Release notes — December 2026 (dashboards, meetings, reports, settings, AI status, responsive UI, Jobicy)

All numbers on every page come from the database. Nothing below adds sample data, fake statuses or placeholder controls.

| Area | What changed | Backend | Migration |
|---|---|---|---|
| Dashboards (all portals) | New KPI cards, panels and status tiles; staggered entrance (reduced-motion safe); cards open the matching module already filtered (`?status=`, `?tab=`); sticky sidebar with its own scroll; Coordinator Action Queue shows only Open Issues and Opportunities Pending Review (the other counters are still returned by `/api/coordinator/analytics`). Coordinator gets a "Student Issues" page (the API already allowed it). | none | none |
| Meetings | Coordinator > Meetings: live / upcoming / history across all sections, section filter, optional join, participant list. Meeting room shows the role (Host / Coordinator) and a live connection indicator; Coordinator cannot raise a hand. | `routers/meetings.py`, `domain/meeting_room.decide_coordinator_join` | none (`meeting_participants.role` gains the value `observer`) |
| Reports & Analytics | Batch → section → students → one student's reports, logs and marks. Section analytics: result distribution, average/highest/lowest, pass/fail, placement progress, weekly logs, report submission per cycle. Read-only. | `GET /api/coordinator/reports/section-analytics`; `/review/log` and `/review/report` are now **supervisor-only** (the Coordinator could previously mark reports reviewed/returned) | none |
| System Settings | Categorised, searchable admin panel with typed forms and validation (weights must total 100, week lists, thresholds, e-mail domains), Coordinator Management, users, sessions, audit log. | `GET/POST /api/coordinator/coordinators` (bcrypt hash, password policy, duplicate check, allowed-domain check, audit without secrets, generated password shown once); the last active Coordinator cannot be deactivated | none |
| AI assistant | Header shows `AI Model: Checking connection… / Connected · Model: <name> / Unavailable / Connection Error` from a real check. | `GET /api/chatbot/status?check=true` (Ollama `/api/tags`, OpenAI-compatible `/models`; no prompt sent; cached 20 s; no keys or URLs returned) | none |
| Responsive | Dialogs become bottom sheets on phones and lock background scroll; mobile drawer locks scroll and closes on Esc; filter rows and tab rows wrap; tables scroll inside their own container; right activity panel only on very wide screens. | none | none |
| Jobicy / external sources | See `docs/EXTERNAL_SOURCES.md`. | `integrations/jobicy.py`, `services/sync.py`, `domain/internship_policy.py` | none |

## Verification done while building (no PostgreSQL, browser or LiveKit available in the build environment)
* TypeScript 7.0.2 type-check of the whole frontend against the real React / React Router / Lucide typings: no errors in changed files.
* Pure-Python tests: internship policy, Jobicy connector, sync scheduling, meeting-room rules, chatbot provider health checks.
* SQLite harness (SQLAlchemy from the project's `.venv`, FastAPI decorators bypassed, so role guards were called directly):
  Jobicy/Jooble pipeline end-to-end, Coordinator meeting oversight and join rules, section analytics, Coordinator creation, AI status.
* **Not done here — run on your machine:** `pytest` on PostgreSQL (includes the new `tests/test_coordinator_admin.py` and updated
  meeting / external-source tests), `npm run lint`, `npm run build`, a browser check at phone/tablet/desktop widths, and a two-browser
  meeting test including the Coordinator joining.

## Update — AI Matching, student next steps, button colours, density
* **Student AI Matching (redesigned):** compact cards (2–3 per row) with score ring, component bars and required-skill coverage; filters
  (search, work mode, strength band, eligible only, hide applied), sorting (score / fewest missing skills / deadline); "Why this match?" detail
  with evidence and Apply (internal) or the source link (external); compare up to 3; profile readiness checklist; **skills to learn next**
  (missing required skills ranked by how many matches they would complete, linked to Learning Resources whose title mentions the skill);
  what-if weight tuning (`?w_skill=&w_semantic=&w_preference=`); match history from stored runs. Applied status shown on each card.
* **Coordinator AI Matching (new):** rank students with a confirmed CV for any published internship (section filter, include placed), plus
  training readiness: logged match runs, real outcome labels by application status, and model-slot status. `GET /api/coordinator/ai/candidates`,
  `GET /api/coordinator/ai/overview`, `GET /api/student/recommendations/history`.
* **Student dashboard:** "Priority Next Steps & Immediate Actions" built from stored records only (pending offers with role / mode / weeks /
  respond-by, returned logs, next weekly log, next meeting, CV confirmation, first application). Recent activity moved off the dashboard
  (it is in Notifications and the header bell).
* **Buttons:** colour follows the action everywhere — green submit/upload/save/create/approve, red delete/reject/remove, light yellow edit/update,
  light blue download/export, amber return/withdraw/archive, purple AI; icon-only buttons are classified by their accessible name.
* **Density:** smaller page and card padding so dashboards fit more on one screen; the Coordinator dashboard no longer repeats registration stages.
