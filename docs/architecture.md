# Architecture

Modular monolith (SRS 10.1), runnable on an 8 GB laptop.

```mermaid
flowchart LR
  B[Browser: React + TS + Vite] -->|REST /api, Bearer token| API
  subgraph API[FastAPI]
    R[Routers] --> S[Services] --> M[SQLAlchemy models]
    S --> AI[matching package]
    S --> N[notifications]
    S --> F[file storage]
  end
  M --> PG[(PostgreSQL)]
  F --> D[(private upload dir)]
  AUTH[Microsoft Entra OIDC] -. needs CUST IT .-> API
```

## Layers
- `backend/app/routers` thin HTTP layer; `services` hold business rules (state machines, placement derivation);
  `models` SQLAlchemy 2.0; `schemas` Pydantic; `matching/` pure-Python package with no FastAPI imports so it is testable alone.
- Frontend: React Router, TanStack Query (typed API client), React Hook Form + Zod, Tailwind + shadcn-style components,
  Recharts. Mobile-first (rule in `PROJECT_RULES.md`).

## Roles and authorization (3 roles)
Student, Faculty Supervisor, Internship Coordinator. Three server-side checks on every request (SRS 7.1):
**role permission**, **data scope** (own records / assigned students / department), **state** (e.g. submitted evaluation is read-only).
Role is read from the DB user row, never from the request or token claims.

## Authentication
| Mode | Status |
|------|--------|
| Microsoft Entra ID (OIDC, auth-code + PKCE, backend validates ID token: issuer, tenant, audience, signature via JWKS) | Designed; **not operational** until CUST IT supplies tenant/client IDs and redirect URIs |
| Local development login (bcrypt, seeded demo users) | Works; enabled only when `AUTH_MODE=dev`; the app refuses to start with `ENV=production` and `AUTH_MODE=dev` |

First-time onboarding: a Microsoft identity that is not on the approved roster (imported student/faculty list) is denied; a pending
"access request" can be reviewed by the Coordinator. The first Coordinator is created by an explicit CLI command, not by first login.

## AI service
`matching/`: text extraction -> section parsing -> taxonomy skill normalisation -> eligibility filters -> score
(skill coverage + semantic similarity + preference fit; weights in config) -> explanation. Sentence-Transformers
(all-MiniLM-L6-v2) is lazy-loaded; if it fails, a TF-IDF/keyword fallback is used and the response says so.

## Files
Uploads live outside the web root under random names with checksum; access only through authorised API endpoints.

## Notifications
In-app first (database). Email via SMTP behind an interface with retry/back-off and a delivery-status table; "delivered" is only claimed if the
provider confirms. Dev uses a local mail catcher or log sink.

## Meetings
Records plus external link (Teams/other). No hosted video. Teams link creation via Graph is a later optional integration requiring tenant permissions.

## Laptop profile (8 GB)
Native PostgreSQL, one uvicorn worker, lazy model load, background tasks via FastAPI `BackgroundTasks` (no Redis/Celery in v1).

