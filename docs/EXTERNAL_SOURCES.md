# External internship sources

## Policy (enforced in `backend/app/domain/internship_policy.py`)
| Rule | Behaviour |
|---|---|
| Internships only | The source's employment type (`jobType`/`jobTypeSlugs`), the title and the full description are inspected. **Rejected** only when none indicates an internship (or the title is clearly senior). Title "Intern" but type "Full-Time" -> kept, flagged `type_conflict`. Internship described only in the description -> kept, flagged `internship_inferred_from_description`. |
| 6-8 weeks | Duration read from a structured field, else from the description (next to internship wording). Explicitly outside 6-8 weeks (e.g. "3-6 month internship") -> **rejected**. Missing, unclear, conflicting or approximate ("about 2 months", "4-8 weeks") -> **kept** as `pending_review` with **Duration Verification Required** (never rejected for a missing duration). |
| Never fabricated | Duration, stipend, deadline, eligibility and company are stored only when the source states them; otherwise `NULL`. The exact source text behind the duration is kept (`duration_basis`). |
| Location priority | Islamabad/Rawalpindi, then other Pakistani cities, then international remote. Used to sort both the Coordinator and Student lists. |
| Pakistan eligibility | Never assumed. **Confirmed**: source names Pakistan or says Worldwide / Anywhere / all countries. **Unconfirmed** (kept, flagged): APAC, Asia, EMEA, "international", or no region stated. **Rejected** (`region_excludes_pakistan`): the source restricts the role to named countries/regions without Pakistan (e.g. "Philippines", "USA"). The Coordinator can confirm eligibility only with written evidence. Approve-All never publishes unconfirmed external records. |
| Student visibility | `published` (Coordinator approved) **and** duration verified (6-8 weeks) **and** deadline not passed **and** (synchronised records without deadline) re-seen by the source within `EXTERNAL_MAX_AGE_DAYS`. The same rule is applied by the listing, detail, AI recommendations, apply and "I applied" endpoints. |

Everything that passes is stored as `pending_review`. A record with an unverified duration cannot be approved/published (HTTP 409) until the Coordinator enters the confirmed 6-8 weeks plus where it was checked (PATCH `duration_weeks` + `duration_evidence`).

## Flow
`Jooble / Jobicy -> connector -> policy.evaluate -> duplicate check -> opportunities (pending_review) -> Coordinator Dashboard -> approve & publish -> Student Portal (search, filters, AI recommendations, apply)`

* Duplicates: unique indexes on (source, external id) and (organisation, normalised title, not archived); a race only skips the record (savepoint). Cross-source duplicates (same company + title) are counted, not re-inserted.
* Every fetched row gets exactly one outcome + reason, stored in `sync_runs.stats`:
  `summary` = fetched / eligible / pending_verification / rejected / duplicate / updated / failed (always sums to fetched;
  `unaccounted` must be 0), `skip_reasons` (`outcome:reason` counts), `review_flags`, `fetch` (requests, raw rows, queries,
  cross-query duplicates) and `records` (per-record id, title, outcome, reason; first 1,000). Coordinator > External Sources shows
  the counts, the reason breakdown, every record (`GET /api/coordinator/sources/{key}/runs/{id}`) and the run history.
  The server log has one line per run: `sync[jobicy] ok: fetched=.. eligible=.. pending_verification=.. rejected=.. duplicate=.. updated=.. failed=..`.
* Previously fetched opportunities are never deleted; changed source facts update the row (a Coordinator-verified duration is never overwritten).
* Scheduling: `SYNC_SCHEDULER_ENABLED=true` (in-process, advisory-lock protected) **or** `python -m app.services.sync` from Windows Task Scheduler/cron. A source runs only when enabled, terms reviewed, and its interval (>= 1 h) elapsed; automated runs never start at minute :00 (Jobicy fair-use guidance). Enable scheduling only after a manual run has been checked.
* Secrets: `JOOBLE_API_KEY` is read from `backend/.env` only, never logged, never returned by the API.

## Setup
1. Jooble: request a free key at https://jooble.org/api/about, put it in `backend/.env` as `JOOBLE_API_KEY=...` (keys are per country site; set `JOOBLE_BASE_URL` accordingly).
2. `alembic upgrade head` (migration 0013).
3. Coordinator > External Sources: tick "terms reviewed", Enable, **Synchronise now**.
4. Coordinator > Internship Opportunities: review "pending review" items.

## Jobicy connector (updated 2026-12-04)
* Endpoint: `GET https://jobicy.com/api/jobs` (documented at https://jobicy.com/jobs-rss-feed; no key; last 7 days only).
* Queries per run, each with `geo=apac,anywhere&count=100`, following `nextCursor` (max 5 pages each): `type=internship`, `tag=internship`, `tag=trainee`.
* Fair use: 1 s between requests, HTTP 429 is never retried (Retry-After is reported), one automated pass per hour at most.
* Attribution: listings are labelled "Listing via Jobicy" for students and the apply link stays on the original Jobicy job page.
* Source facts only: salary is stored only from `salaryMin/salaryMax/salaryCurrency/salaryPeriod`; Jobicy has no duration field.
* Live check 2026-12-04 (`type=internship&geo=apac,anywhere`): 2 listings. One restricted to the Philippines (-> `region_excludes_pakistan`),
  one for Hong Kong/Malaysia/Singapore stating a "3-6 month internship program" (-> `duration_out_of_range`). Expect very few or zero kept records.

## Earlier live API test (2026-11-28, old endpoint)
### Jobicy (`https://jobicy.com/api/v2/remote-jobs`, no key)
* Unfiltered + 9 filtered queries returned 428 unique remote jobs: 384 Full-Time, 30 Contract, 11 Part-Time, **3 Internship**.
* `geo=pakistan` / `geo=asia` are rejected by the API (HTTP 400): no country filter for Pakistan.
* Connector run (tags internship/intern/trainee, 120 unique listings) through the strict policy:
  117 not internships (tag search is fuzzy), 2 internships rejected for duration (3-6 months, 6 months), 1 internship not open to Pakistan (Singapore).
* **Genuine 6-8 week internships returned: 0.** Jobicy is a remote full-time job board; it is kept as a source but will almost never yield qualifying records. It does not fill the portal with ordinary jobs.

### Jooble (`POST https://jooble.org/api/{key}`)
* **Not tested live: no API key is configured** (keys are issued by e-mail by Jooble; it cannot be created automatically). The connector, filtering and storage are covered by tests using the documented response format. Once the key is set, run a sync and read the filter breakdown to see the real yield.
* Expectation (unverified): Jooble snippets are short and seldom state a duration, so most Jooble internships will be marked **Duration Verification Required** and wait for the Coordinator.
* Rows Jooble returns without a company name are recorded as `failed:missing_company` (a company is never invented). Before 2026-12-04 such rows were
  counted as "skipped" without a reason, which is the most likely explanation for unexplained skipped records; the next run's reason breakdown shows the exact split.

### Not used
General job boards (Remotive, Arbeitnow) have no reliable internship data or unclear reuse terms: left disabled.
