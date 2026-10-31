# Security plan

| Area | Control | Status |
|------|---------|--------|
| AuthN | Microsoft Entra OIDC (auth code + PKCE), backend validates token; dev login only when `AUTH_MODE=dev`; production refuses dev mode | Dev login done; Entra not operational (needs CUST IT) |
| AuthZ | Role + scope + state checks server-side; role read from DB; route-listing test asserts every non-public route has an auth dependency (FR-004) | Role checks done and tested (3x3 matrix); scope/state pending |
| Onboarding | No first-login admin; first coordinator via CLI; roster-based access; self role changes impossible | Todo |
| Sessions | Short-lived access token; idle timeout; revoke on logout; rate-limited login | Access token only |
| Input | Pydantic validation, parameterised SQLAlchemy | In place |
| XSS | React escaping; no `dangerouslySetInnerHTML`; CSP header | CSP todo |
| CSRF | Bearer header (no cookie auth) so classic CSRF does not apply; revisit if cookies are adopted | Design |
| CORS | Explicit origin list from env | Done |
| Headers | HSTS, X-Content-Type-Options, frame-ancestors, referrer policy | Todo |
| Rate limits | Login, upload, export endpoints | Todo |
| Files | Extension + MIME + signature checks, size limit, random names, outside web root, authorised download only, path-traversal tests | Todo |
| Consent | Disclosure checked at request time; revocable | Todo |
| Audit | Append-only log for privileged actions | Todo |
| Secrets | `.env` git-ignored; `.env.example` placeholders; none in frontend | Done |
| Privacy | CV text never in logs; data minimisation; retention settings | Todo |
| Dependencies | `pip-audit`, `npm audit`, Bandit | Todo |

## Mandatory authorization tests
1. Student cannot read another student's CV/offer. 2. Supervisor cannot read an unassigned student's records.
3. A student cannot grant themselves a role. 4. Non-coordinators cannot run coordinator actions (3x3 matrix exists).
5. Unauthenticated requests get 401 (exists for probes and `/me`).

