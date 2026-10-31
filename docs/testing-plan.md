# Testing plan

Rule: a test is "passing" only if it was executed. Current evidence: backend `pytest` 21 passed (auth + 3x3 RBAC + health); frontend `tsc -b && vite build` passes.
No frontend unit or Playwright tests exist yet.

| Layer | Tool | Scope |
|-------|------|-------|
| Backend unit/API | pytest + httpx TestClient | auth, RBAC, scope, state machines, constraints, uploads, AI ranking/fallback, meetings, notification retry |
| Database | pytest against a throw-away schema | unique/partial indexes, transactions (placement verify), audit append-only |
| AI | pytest + `evaluation/` script | Precision@K, Recall@K, nDCG@K, MRR vs keyword and TF-IDF baselines on synthetic labelled data (FR-039); results reported as measured |
| Frontend | Vitest + React Testing Library | forms, guards, loading/error states |
| E2E | Playwright | student -> CV -> recommendation -> apply -> offer -> verify -> metrics; supervisor meeting; denied access; mobile 390 px and desktop 1280 px |
| Security | Bandit, pip-audit, npm audit | run before release |

External-dependent tests (Microsoft login, SMTP, Teams) are **not runnable** without credentials; they will be reported as "not run".
Test data: synthetic, labelled; tests use a dedicated database name so demo data is not touched.

