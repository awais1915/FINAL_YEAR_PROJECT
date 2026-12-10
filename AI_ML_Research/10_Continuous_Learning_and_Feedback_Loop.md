# 10 – Continuous Learning and Feedback Loop (proposed future feature)

> **Status: PROPOSED.** Nothing in this file exists in the code yet. No production code was changed. This is the design and plan only.

## 0. Initial AI model vs future continuous learning (keep them separate)

| | **Initial AI model (FYP Part-I/II)** | **Continuous learning (future feature)** |
|---|---|---|
| What | Hybrid explainable scorer: skill overlap (rules) + semantic similarity (pretrained `bge-small-en-v1.5`, TF-IDF fallback) + preferences (rules) | A small **learned re-ranker** trained on InternSync's own feedback, retrained on a schedule |
| Training | None (pretrained model, hand-set weights 50/30/20) | Periodic offline training on logged, cleaned feedback |
| Data | Confirmed CV + internship text | Interactions and outcomes of real students (with consent) |
| Status | Implemented (TF-IDF active; bge-small coded) | Not implemented; design below |
| Risk if it fails | – | Falls back to the initial model automatically |

The learned part never replaces the explainable score. It only **re-orders** results, and only after it has passed evaluation.

## 1. What already exists that we can build on (from the code)

| Existing piece | File | Use for continuous learning |
|---|---|---|
| `ai_match_runs` table: every recommendation run with model info, weights and scored results | `app/models.py`, `app/routers/ai.py` | Record of **what was shown** (needed to know what was *not* clicked) |
| `applications` + `application_history` (submitted → shortlisted → interview → offer / rejected) | `app/models.py` | **Strongest outcome labels** |
| `external_application_claims` ("I applied on the website") | `app/models.py` | Weaker positive signal (student-reported) |
| `feature_row()` / `FEATURE_NAMES` (9 features per pair) | `app/ai/matching.py` | Same features in training and serving |
| Model registry: manifest, SHA-256 checksums, `trained_on`, required metrics, `leakage_checked=true`, "Connected / Model Integration Required" | `app/ai/registry.py`, `ml/export_manifest.py` | Safe **versioned deployment** gate |
| `learned_score` kept separate; broken model never breaks recommendations | `app/ai/matching.py` (`rank`) | Safe serving + fallback |
| Group split by student, duplicate-text check, temporal split, fit-on-train check | `app/ai/ml_data.py` | Leakage-safe training data |
| P@K, R@K, NDCG@K | `app/ai/evaluation.py` | Comparing old vs new model |

**Missing today (must be added):** internship **view / details-open** events, **saved internships**, **explicit relevant/irrelevant feedback**, impression position, a model-version table, and feedback consent.

## 2. Online learning vs periodic offline fine-tuning

| | Online learning | **Periodic offline retraining (recommended)** |
|---|---|---|
| How | Model updates after every click | Collect feedback; retrain e.g. once per month / end of each placement cycle |
| Data needed | Large, continuous traffic | Works with small, batch data |
| Safety | Hard to test each update; one bad user can shift the model | Every new version is evaluated before release |
| Explainability for viva | Hard | Easy: "version 3 trained on cycle Fall-2026 data, NDCG@5 = …" |
| Fits a university with a few hundred students per semester | **No** | **Yes** |

**Recommendation for the FYP:** periodic **offline** retraining of a **small re-ranker** (logistic regression or gradient-boosted trees on the 9 existing features + a few interaction features), triggered by a schedule *and* a minimum-data rule, with an evaluation gate and manual approval by the Coordinator/admin before release. Fine-tuning the embedding model itself is a later, optional step (only with much more data).

## 3. Architecture

```
          ┌─────────────── ONLINE (in the app, every request) ────────────────┐
Student ──► AI Matching page ──► recommendations API ──► active model version │
   │            │  shows ranked list (impressions logged)        ▲            │
   │            ▼                                                │            │
   │   views / saves / "relevant?" / applications ──► feedback_events (PG)   │
          └─────────────────────────────────────────────────────┼────────────┘
                                                                  │ only approved
          ┌──────────── OFFLINE (scheduled batch job / Colab) ────┼────────────┐
          │ 1 export (consented, pseudonymised)                   │            │
          │ 2 clean + build labels                                │            │
          │ 3 group/time split                                    │            │
          │ 4 train candidate model                               │            │
          │ 5 evaluate vs current model  ──fail──► stop, keep old │            │
          │ 6 pass ─► register version (manifest + checksum) ─► admin approves │
          └──────────────────────────────────────────────────────────────────┘
                     rollback = set previous version active (one click)
```

```mermaid
flowchart LR
  A[Student actions] --> B[(feedback_events)]
  R[(ai_match_runs + impressions)] --> C
  B --> C[Batch export + cleaning]
  D[(applications + history)] --> C
  C --> E[Labelled pairs]
  E --> F[Train candidate]
  F --> G{Evaluation gate}
  G -- fail --> H[Keep current version]
  G -- pass --> I[(model_versions: candidate)]
  I --> J{Admin approves}
  J -- yes --> K[Active version]
  K -. problem .-> L[Rollback to previous]
```

## 4. Database design (proposed new tables, PostgreSQL)

Added later through a **new Alembic migration** (no change to existing tables).

```sql
-- 1. What was shown (so "not clicked" can be interpreted fairly)
CREATE TABLE rec_impressions (
  id            BIGSERIAL PRIMARY KEY,
  match_run_id  INT REFERENCES ai_match_runs(id) ON DELETE CASCADE,
  student_id    INT REFERENCES student_profiles(user_id) ON DELETE CASCADE,
  opportunity_id INT REFERENCES opportunities(id) ON DELETE CASCADE,
  position      SMALLINT NOT NULL,          -- 1 = top of list
  score         NUMERIC(5,1),               -- explainable score shown
  learned_score NUMERIC(6,4),               -- if a learned model was active
  model_version TEXT NOT NULL,              -- e.g. 'hybrid-1.0' or 'ranker-3'
  shown_at      TIMESTAMPTZ DEFAULT now()
);

-- 2. Student interactions and explicit feedback
CREATE TABLE feedback_events (
  id            BIGSERIAL PRIMARY KEY,
  student_id    INT REFERENCES student_profiles(user_id) ON DELETE CASCADE,
  opportunity_id INT REFERENCES opportunities(id) ON DELETE CASCADE,
  impression_id BIGINT REFERENCES rec_impressions(id) ON DELETE SET NULL,
  event_type    TEXT NOT NULL CHECK (event_type IN
                ('view_details','save','unsave','apply_internal','apply_external_claim',
                 'feedback_relevant','feedback_not_relevant','dismiss')),
  reason        TEXT CHECK (reason IN ('skills_mismatch','location','work_mode','domain','already_applied','other')),
  dwell_ms      INT,                         -- time details were open (view_details only)
  source        TEXT DEFAULT 'ai_matching',  -- which page
  created_at    TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX ON feedback_events (student_id, opportunity_id);
CREATE INDEX ON feedback_events (created_at);

-- 3. Saved internships (also a normal feature for students)
CREATE TABLE saved_opportunities (
  student_id INT REFERENCES student_profiles(user_id) ON DELETE CASCADE,
  opportunity_id INT REFERENCES opportunities(id) ON DELETE CASCADE,
  saved_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (student_id, opportunity_id)
);

-- 4. Consent for using interactions to improve the model (own table, so existing tables stay unchanged)
CREATE TABLE ml_consent (
  student_id INT PRIMARY KEY REFERENCES student_profiles(user_id) ON DELETE CASCADE,
  granted    BOOLEAN NOT NULL,
  changed_at TIMESTAMPTZ DEFAULT now()
);

-- 5. Model versions, evaluation results and rollback
CREATE TABLE model_versions (
  id              SERIAL PRIMARY KEY,
  model_id        TEXT NOT NULL,             -- 'match_ranker'
  version         TEXT NOT NULL,             -- '3.0.0'
  status          TEXT NOT NULL CHECK (status IN ('candidate','rejected','approved','active','retired')),
  artifact_sha256 TEXT NOT NULL,
  dataset_version TEXT NOT NULL,             -- e.g. 'fb-2027-03-31'
  train_rows INT, val_rows INT, test_rows INT,
  metrics         JSONB NOT NULL,            -- e.g. {"ndcg@5": .., "p@5": .., "baseline_ndcg@5": ..}
  gate_passed     BOOLEAN NOT NULL,
  approved_by     INT REFERENCES users(id),
  created_at      TIMESTAMPTZ DEFAULT now(),
  activated_at    TIMESTAMPTZ,
  UNIQUE (model_id, version)
);
-- at most one active version per model
CREATE UNIQUE INDEX one_active_model ON model_versions (model_id) WHERE status = 'active';
```

Retention: raw `feedback_events` kept for e.g. 2 academic years, then aggregated or deleted; deleted when the student's account is deleted (`ON DELETE CASCADE`).

## 5. Signals: what counts as positive or negative

**Rule 1: a click is not a positive label.** A student may open an internship just to read it and then decide it is not suitable.

| Signal | Label use | Strength | Notes |
|---|---|---|---|
| Coordinator records **offer** / student **accepts offer** | Positive | Very strong (grade 2) | Real outcome |
| **Shortlisted / interview scheduled** | Positive | Strong (grade 2) | Real outcome |
| **Applied** (internal, with consent) | Positive | Medium (grade 1) | Student judged it relevant enough to apply |
| "I applied on the website" claim | Positive | Weak–medium (grade 1, lower weight) | Student-reported, not verified |
| **Explicit "Relevant"** button | Positive | Medium (grade 1) | Direct opinion, can be noisy |
| **Saved** (and not unsaved within 7 days) | Positive | Weak (grade 1, low weight) | Interest, not fit |
| View details with long dwell time | **Not a label**; used only as a feature or tie-breaker | Very weak | Never a positive by itself |
| **Explicit "Not relevant"** (with reason) | Negative | Medium (grade 0) | Reason helps: "location" is a preference issue, not a skills issue |
| **Rejected** by coordinator after application | **Not automatically negative for relevance** | – | Rejection can be due to competition or seats; use only in a separate "outcome" model, if ever |
| Shown in top 5 but **no interaction**, student was active that week | Weak negative (sampled) | Weak | Only with position correction (see §6.3) |
| Shown at position 30+ and not clicked | **Ignored** | – | The student probably never saw it |
| Withdrawn application | Ignored or weak negative | Weak | Reasons vary |

Graded labels match the existing evaluation code: 2 = strong, 1 = relevant, 0 = not relevant.

## 6. Preparing and cleaning feedback data

1. **Export only consented students** (`ml_consent.granted = true`) and only within the chosen date window.
2. **Pseudonymise:** replace `student_id` with a salted hash; drop names, emails, reg numbers. Use only the confirmed profile fields the matcher already uses.
3. **Join** impressions → events → applications/outcomes per (student, internship, run).
4. **One label per pair:** take the **strongest** signal (offer > shortlist > apply > relevant/save > not-relevant).
5. **Conflicts:** "Not relevant" but later applied → keep the application (actions beat clicks). Save then unsave → ignore.
6. **De-duplicate:** repeated views, double clicks within seconds, repeated "relevant" on the same item → count once.
7. **Remove noise / abuse:** students with hundreds of events in minutes, all-items-"not relevant" patterns, test/demo accounts, the Coordinator's own test students.
8. **Position bias (§6.3):** keep `position` so the model or the weighting can correct for "top items get more clicks just because they are on top".
9. **Features:** recompute `feature_row()` with the **profile and internship as they were at that time** (from the match-run snapshot), not today's version, to avoid using future information.
10. **Split:** **by time** (train on older cycles, test on the most recent) **and** by student group (`group_split`, `check_no_leakage`). Fit scalers on train only.

### 6.3 Position bias (simple explanation)
Students click the first items more, whatever their quality. If we learn only from clicks, the model learns to copy its own old ranking. Fixes we can use: ignore deep positions, weight clicks lower at top positions (inverse propensity weighting), and occasionally (small %, clearly bounded) show a lightly shuffled order among close scores to learn fairly. For the FYP, the first two are enough.

## 7. Periodic retraining pipeline

**Trigger (both must be true):**
- Schedule: once per month or at the end of each placement cycle, **and**
- Minimum data: e.g. ≥ 300 labelled pairs from ≥ 50 different students, with ≥ 30 positive outcomes (thresholds are proposals to adjust).
If not enough data → skip, log "insufficient feedback", keep the current model.

**Steps (a script run by the admin or a scheduled task, or in Google Colab):**
1. Export → clean → label (§6) → `dataset_version` with row counts.
2. Train a **candidate** re-ranker on the 9 existing features (+ optional: saved count, interaction-free flags). Model: logistic regression first (simple, explainable coefficients); gradient boosting only if clearly better.
3. Evaluate (§8). Save artifact, create `manifest.json` with `ml/export_manifest.py` (real metrics, split sizes, `leakage_checked=true`).
4. Insert into `model_versions` as `candidate` (or `rejected` if the gate failed).
5. **Human approval** (Coordinator/admin screen) → `active`. The previous active version becomes `retired` but files are kept.

Never: retrain after each interaction; auto-activate without approval.

## 8. Evaluation gate (new model vs current model)

Same held-out **latest-period test set** for both models:

| Check | Pass rule (proposed) |
|---|---|
| NDCG@5 | New ≥ current + 0.02 (a real, not tiny, gain) |
| Precision@5, Recall@5, MRR | Not worse than current by more than 0.01 |
| Baseline sanity | New must beat the pure explainable hybrid score |
| Stability | Bootstrap over students: gain is positive in ≥ 90% of resamples |
| Fairness check | Gain does not come only from one group (e.g. one section, one domain); no group's NDCG drops > 0.05 |
| Coverage | Top-5 lists still cover a reasonable variety of internships (not the same 3 for everyone) |
| Speed | Scoring 100 internships stays under the agreed time (e.g. 200 ms on the server) |
| Integrity | Manifest valid, checksum matches, metrics recorded, leakage check true (already enforced by `registry.py`) |

Optional after approval: **shadow mode** for 1–2 weeks — the new model scores in the background and is logged but not shown; compare with live outcomes before switching.

## 9. Versioning and rollback

- Each version: folder `backend/models/match_ranker/<version>/` with the artifact + `manifest.json` (SHA-256).
- `model_versions` holds status and metrics; exactly one `active` per model (unique index).
- Every impression stores `model_version`, so any result can be traced.
- **Rollback:** set the previous version back to `active` (one admin action); the app reloads it. If no version is valid, the app already falls back to the explainable hybrid score.
- **Automatic safety:** if the active model fails to load or errors, `rank()` drops `learned_score` and keeps working (already coded).

## 10. Risks and how we handle them

| Risk | Handling |
|---|---|
| **Privacy** | Opt-in consent table; pseudonymised exports; only matcher fields; retention limit; delete on account deletion; no data to external services; explain in the privacy notice. |
| **Insufficient feedback** (small university) | Minimum-data rule; keep the hybrid model; pool several cycles; use strong outcomes over clicks; Dataset 1 only as a temporary benchmark. |
| **Biased data** (popular internships get more clicks; position bias; some sections more active) | Position correction; per-group evaluation; cap examples per student; never use name, gender, CGPA or photo as features. |
| **Feedback loop** (model learns from its own ranking) | Log impressions with position; ignore deep positions; bounded exploration; compare with the non-learned baseline every time. |
| **Incorrect / malicious feedback** | De-duplicate; rate limits; outlier students removed; actions (apply, offer) beat clicks; explicit feedback has lower weight than outcomes. |
| **Concept drift** (new technologies, new organisations) | Time-based split; monthly/cycle retrain; ESCO/taxonomy updates. |
| **Untested model in production** | Evaluation gate + human approval + shadow mode + rollback. |

## 11. Implementation plan (future, small steps)

| Phase | Work | Changes production code? |
|---|---|---|
| 0 (now) | This design document | No |
| 1 | Add "Relevant / Not relevant" buttons and "Save" on AI Matching cards; log `view_details`; consent toggle in Profile | Yes (later, with approval) |
| 2 | Migration for `rec_impressions`, `feedback_events`, `saved_opportunities`, `ml_consent`, `model_versions` | Yes (later) |
| 3 | Export + cleaning script (reuse `ml_data.py`); monthly report of signal counts | Offline only |
| 4 | Train/evaluate script with the gate; extend `export_manifest.py` to write gate results | Offline only |
| 5 | Admin "Model versions" panel: approve, activate, rollback (extend the existing Model slots panel) | Yes (later) |
| 6 | Shadow mode, per-group monitoring | Yes (later) |

## 12. Viva answer – "How will your AI system improve itself over time?"

**Short answer (say this):**
"Right now our matching uses a pretrained embedding model plus explainable rules — it does not learn by itself. Our plan is periodic offline learning: we will collect consented feedback such as applications, shortlisting, offers, saved internships and 'relevant / not relevant' clicks. Every month or each placement cycle, if there is enough data, we train a small re-ranking model, test it against the current one on the most recent data, and only a version that is clearly better and approved by the admin goes live. Every version is stored, so we can roll back in one step."

**If asked "why not online learning?":**
"Online learning updates the model after every click. With a few hundred students, that would make the model unstable and easy to mislead, and we could not test each update. Periodic offline retraining is safer, testable and enough for a university."

**If asked "is every click a positive example?":**
"No. A click only means the student looked. We treat real actions like applying, shortlisting and offers as positive, an explicit 'not relevant' as negative, and use views only as weak extra information."

**If asked "what if there is not enough feedback?":**
"Then we skip retraining and keep the current model. The explainable hybrid score always works without any learned model."

**Example:** If many students who know Flutter mark Android internships as relevant and get shortlisted, the next ranker version learns to place those internships a bit higher for similar students — but only after it is tested and approved.
