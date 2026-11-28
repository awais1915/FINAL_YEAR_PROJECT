# Technical audit of the Antigravity-upgraded submission (Stage 1) and Stage 2-5 work

## 0. What the ZIP contained
`backend/` (FastAPI, 11 migrations after this work), `docs/`, `.github/workflows/ci.yml`. **No `frontend/` folder.** The archive also held
`backend/.env`, a `.venv` (about 11,800 files), `.pytest_cache` and `backend/storage/` with uploaded files. It uses Windows backslash paths, so
normal `unzip` flattens it (extract with a path-fixing tool). Consequences: the frontend/UI could not be audited or changed; secrets and
personal data were shipped inside the archive.

## 1. Architecture as found (backend)
My earlier modules are intact (auth, profile/CV, opportunities, AI matching, applications/offers/placement, logs, meetings, evaluation,
analytics, external sync). Antigravity added: academic structure (batches, sections, section allocation, student-sheet imports),
registration, submission tasks (supervisor tasks, student submissions, versions, feedback), role-aware chatbot (grounded + optional LLM),
organisation API client, Microsoft sign-in routes, restrictive marks permissions (coordinator read-only), migrations 0009-0010, about 231 tests
(per their report; not re-run here: needs PostgreSQL). Migration chain 0001..0010 is linear and valid.

## 2. Feature status (backend view; UI could not be assessed)
| Area | Finding |
|---|---|
| Auth, RBAC, audit | Functional; role read from DB per request; login throttle present (in-memory: single process only) |
| Profile/CV, applications, offers, placement, logs, evaluation, notifications, batches/sections, tasks, imports | Functional in code per Antigravity's report; not re-executed here |
| Chatbot | Functional offline; LLM path had issues (section 3) |
| Meetings | **UI-only prototype + Teams-link records**: no real-time, no rooms, no chat; Coordinator could schedule student meetings (violates the new rule) |
| AI/ML | Rule-based + TF-IDF/embedding scoring is real and explainable; no trained-model integration layer existed |
| Frontend | Not provided |

## 3. Security audit (backend)
Scanned: dangerous calls (`eval/exec/subprocess/pickle/yaml.load/os.system`), raw SQL f-strings, hardcoded secrets, download endpoints, rate limiting.
| # | Finding | Severity | Action |
|---|---|---|---|
| S1 | `backend/.env` shipped in the ZIP (weak DB password, placeholder JWT secret, demo passwords) | High | Excluded from the new package; **you must rotate** any secret that was real; `.gitignore` added |
| S2 | `backend/storage/` with uploaded CVs/letters shipped in the ZIP (personal data) | High | Excluded; never share storage; consider deleting those files |
| S3 | `JWT_SECRET` default (50 chars) passed the length check, so production could silently run with the known default | High | **Fixed**: startup rejects default/placeholder secrets, `*` CORS and weak DB passwords outside development (`core/runtime_checks.py`, 24-test suite) |
| S4 | Chatbot sent full database context to a third-party LLM; default model was a paid one; 429/errors swallowed silently | Medium | **Fixed**: context sharing OFF by default, free-tier Gemini default, 429 back-off, status-only logging |
| S5 | Login throttle is per-process memory | Low | Documented; use a shared store (Redis) if running several workers |
| S6 | JWT in browser storage, 8 h lifetime, no refresh | Low | Documented trade-off for the FYP; XSS hardening matters |
| S7 | Download endpoints | OK | permission-checked and path-traversal guarded (`safe_file`) |
| S8 | SQL injection | OK | only parameterised SQLAlchemy / bound params found |
| S9 | Coordinator could host/schedule student meetings | Policy | **Fixed**: meeting routes return 403 for the Coordinator |
| S10 | Test purge helper did not know new meeting tables | Test infra | **Fixed** |

## 4. Work done in this stage (all backend; see docs/MEETINGS.md, CHATBOT.md, ml/README.md)
* Built-in meeting platform backend: rooms, participants, waiting room, host moderation, chat, lock, hand raise, minutes/action items, ICS, history, LiveKit token minting. Migration 0011.
* ML integration architecture: registry with honest statuses, manifest + SHA-256 verification, path-traversal guard, ranker hook, leakage-safe split utilities, Colab workflow and manifest exporter.
* Chatbot hardening and free-tier configuration.
* Startup safety checks, `.env.example`, `.gitignore`, LiveKit docker-compose/config.

## 5. Not done / blocked
Frontend work (dark meeting room, new Meetings page, chatbot UI, charts, buttons, toasts/modals, profile picture UI, notification actions): blocked by the missing frontend.
Real audio/video verification: needs a LiveKit server and two browsers. Existing-module improvements that need UI context (clear-all notifications UI, profile picture, historical-batch UI) are pending the frontend; backend support for them should be audited once the frontend shows what it calls.
