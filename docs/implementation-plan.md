# Implementation plan

Status legend: Done = built **and** tested; Partial = built, not fully tested; Todo.

| Phase | Scope | Status |
|-------|-------|--------|
| 1 | Inspect repo and documents, architecture, design system, these docs | Done (docs written; SRS 8.16+ review pending, see requirements-analysis) |
| 2 | Responsive UI foundations, role selection (login), navigation, role layouts | Partial: login page, 3 role layouts with mobile drawer, placeholder pages. Not built: design-system pass, TanStack Query client, breadcrumbs, toasts, skeletons, error/404/403 pages |
| 3 | Schema, migrations, backend auth + authorization, core APIs | Partial: users/profiles migration, dev login, `require_roles` RBAC, 21 passing tests. Not built: Microsoft OIDC (blocked on CUST), resource-scope checks, sessions, audit log, system_config, registrations |
| 4 | Student profile, CV upload, opportunities, organisations, coordinator imports | Todo |
| 5 | CV extraction, skills taxonomy, matching, explanations, evaluation harness | Todo |
| 6 | Applications, offers, placement verification, statistics | Todo |
| 7 | Supervisor assignment, meetings, reports, evaluations, issues | Todo |
| 8 | Notifications, reports, announcements, resources, analytics | Todo |
| 9 | End-to-end tests, responsive inspection, security review | Todo |
| 10 | Final documentation, diagrams, demo script | Todo |

## Working rules
- Preserve working M1 features (dev login, 3 roles, layouts). Changes to them are justified in commit notes.
- Each phase ends with tests run and a status report; nothing is "done" without a passing test.
- Missing external config shows a setup message, not a crash.
- Next action: finish Phase 3 backbone (config/audit/registrations, resource-scope tests), then Phase 4.

