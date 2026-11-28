# External internship sources (strict policy)

## Policy (enforced in `backend/app/domain/internship_policy.py`)
| Rule | Behaviour |
|---|---|
| Internships only | Title or the source's own type must say intern / internship / trainee. Sources typing it Full-Time / Part-Time / Contract / Freelance are rejected. |
| 6-8 weeks | Duration read from a structured field, else from the description (next to internship wording). Explicitly outside 6-8 weeks -> **rejected**. Missing, unclear, conflicting or approximate ("about 2 months", "4-8 weeks") -> stored as **Duration Verification Required**. |
| Never fabricated | Duration, stipend, deadline, eligibility and company are stored only when the source states them; otherwise `NULL`. The exact source text behind the duration is kept (`duration_basis`). |
| Location priority | Islamabad/Rawalpindi, then other Pakistani cities, then international remote. Used to sort both the Coordinator and Student lists. |
| Remote | Kept only if the source says Pakistan / Worldwide / Anywhere / Asia is eligible. US-only, UK-only etc. are rejected. |
| Student visibility | `published` (Coordinator approved) **and** duration verified (6-8 weeks) **and** deadline not passed **and** (synchronised records without deadline) re-seen by the source within `EXTERNAL_MAX_AGE_DAYS`. The same rule is applied by the listing, detail, AI recommendations, apply and "I applied" endpoints. |

Everything that passes is stored as `pending_review`. A record with an unverified duration cannot be approved/published (HTTP 409) until the Coordinator enters the confirmed 6-8 weeks plus where it was checked (PATCH `duration_weeks` + `duration_evidence`).

## Flow
`Jooble / Jobicy -> connector -> policy.evaluate -> duplicate check -> opportunities (pending_review) -> Coordinator Dashboard -> approve & publish -> Student Portal (search, filters, AI recommendations, apply)`

* Duplicates: unique indexes on (source, external id) and (organisation, normalised title, not archived); a race only skips the record (savepoint). Cross-source duplicates (same company + title) are counted, not re-inserted.
* Every run stores counts and a filter breakdown in `sync_runs.stats` (shown on Coordinator > External Sources).
* Scheduling: `SYNC_SCHEDULER_ENABLED=true` (in-process, advisory-lock protected) **or** `python -m app.services.sync` from Windows Task Scheduler/cron. A source runs only when enabled, terms reviewed, and its interval (>= 1 h) elapsed.
* Secrets: `JOOBLE_API_KEY` is read from `backend/.env` only, never logged, never returned by the API.

## Setup
1. Jooble: request a free key at https://jooble.org/api/about, put it in `backend/.env` as `JOOBLE_API_KEY=...` (keys are per country site; set `JOOBLE_BASE_URL` accordingly).
2. `alembic upgrade head` (migration 0013).
3. Coordinator > External Sources: tick "terms reviewed", Enable, **Synchronise now**.
4. Coordinator > Internship Opportunities: review "pending review" items.

## Live API test (2026-11-28)
### Jobicy (`https://jobicy.com/api/v2/remote-jobs`, no key)
* Unfiltered + 9 filtered queries returned 428 unique remote jobs: 384 Full-Time, 30 Contract, 11 Part-Time, **3 Internship**.
* `geo=pakistan` / `geo=asia` are rejected by the API (HTTP 400): no country filter for Pakistan.
* Connector run (tags internship/intern/trainee, 120 unique listings) through the strict policy:
  117 not internships (tag search is fuzzy), 2 internships rejected for duration (3-6 months, 6 months), 1 internship not open to Pakistan (Singapore).
* **Genuine 6-8 week internships returned: 0.** Jobicy is a remote full-time job board; it is kept as a source but will almost never yield qualifying records. It does not fill the portal with ordinary jobs.

### Jooble (`POST https://jooble.org/api/{key}`)
* **Not tested live: no API key is configured** (keys are issued by e-mail by Jooble; it cannot be created automatically). The connector, filtering and storage are covered by tests using the documented response format. Once the key is set, run a sync and read the filter breakdown to see the real yield.
* Expectation (unverified): Jooble snippets are short and seldom state a duration, so most Jooble internships will be marked **Duration Verification Required** and wait for the Coordinator.

### Not used
General job boards (Remotive, Arbeitnow) have no reliable internship data or unclear reuse terms: left disabled.
