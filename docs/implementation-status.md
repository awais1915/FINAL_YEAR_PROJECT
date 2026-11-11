# Implementation status (build checkpoint "full-scope v1")

Legend: **Verified-here** = executed successfully in the build sandbox; **Built** = code complete, needs your laptop run (PostgreSQL/network/browser) to verify.
All DB-backed API behaviour is **Built, not yet executed anywhere**. The frontend was type-checked against stubbed third-party typings (React, router, lucide), never built with Vite.

| Epic / Module | Backend | Frontend | Executed-here evidence | Status |
|---|---|---|---|---|
| E1 Auth, roles, student import | demo login + RBAC (existing); `platform.py` student CSV/XLSX import, supervisor accounts, activate/deactivate | Students & Supervisors page | import validation unit tests | Built. **Microsoft SSO blocked** (needs CUST tenant) |
| E2 Profile and CV | `profile.py`, `domain/cv.py` | ProfileCV | 12 CV unit tests | Built |
| E3 Organisations and opportunities | `opportunities.py` (+PATCH, type filter), import preview/commit | Student Discover, Coordinator Opportunities | 12 unit tests | Built |
| E4 AI matching | `app/ai/*`, `ai.py` | Recommendations | 16 AI tests; TF-IDF evaluation | Built. BGE/MiniLM comparison NOT run |
| E5 Applications | `workflow.py` (consent, duplicates, history, external claims) | Discover apply box, Applications page | lifecycle unit tests | Built |
| E6 Offers and placement | `workflow.py` (self-found upload, accept/decline, verify/approve/cancel, transactions) | Applications, Self-Found, Placement Workspace | lifecycle + analytics unit tests | Built |
| E7 Supervisor assignment | `supervision.py` (assign, reassign with history, auto-balance, workload) | Students & Supervisors | - | Built |
| E8 Logs and reports | `supervision.py` (weeks/cycles from config, draft/submit/review/return) | StudentLogs, SupervisorProgress | - | Built |
| E9 Meetings | `supervision.py` (Teams/other link validation, UTC, reschedule, cancel, minutes, action items, .ics, compliance) | Meetings | meeting-rule + link unit tests | Built. Built-in video out of scope (decision D-001) |
| E10 Notifications | `platform.py`, `access.notify` (in-app) | Notifications | - | Built. **Email delivery not implemented** |
| E11 Resources and announcements | `platform.py` | Resources, Announcements | file validation unit tests | Built |
| E12 Evaluation and results | `supervision.py` (component scores, weights from config, publish gate, missing != 0) | EvaluationPage/Panel, StudentResults | 6 grading unit tests | Built |
| E13 Analytics, histograms, exports | `insights.py` (live counts, histograms, CSV with formula-injection guard) | Home dashboards x3, Reports | histogram/placement unit tests | Built |
| E14 Sessions and configuration | `platform.py` | Settings | - | Built |
| E15 Audit | `audit()` on every write; viewer in `platform.py` | Settings > Audit | - | Built |
| External discovery | `integrations/jobicy.py`, `services/sync.py`, `integrations.py` | External Sources | 14 mocked tests (success, empty, malformed, timeout, rate-limit, duplicates) | Built. **Live Jobicy call never made**; Remotive/Arbeitnow not implemented (terms/permission) |
| Site-supervisor record (assumed from Handbook) | `supervision.py` | SupervisorStudents | - | Built |

Not built: Microsoft SSO, email/Graph delivery, built-in video/LiveKit, OCR for scanned CVs, malware scanning, scheduled background sync (CLI only), student groups beyond supervisor assignment.
