# 06 – Training and Evaluation Plan

All steps here are **planned** unless marked "done". No model has been trained or fine-tuned.

## 1. What has already been run (done, small sanity check only)

InternSync has a tiny **synthetic** test set (`app/ai/synthetic_data.py`): 9 fictional students, 14 fictional internships, relevance labels given by hand by the developers (2 = strong fit, 1 = plausible, 0 = not relevant). We ran the existing evaluation code on it on **10 Dec 2026** with the **TF-IDF** backend:

| Method | P@1 | P@3 | NDCG@3 | P@5 | R@5 | NDCG@5 |
|---|---|---|---|---|---|---|
| Hybrid score (skill 50 / text 30 / pref 20) | 1.00 | 0.78 | 0.96 | 0.53 | 0.96 | 0.98 |
| Skills only | 1.00 | 0.78 | 0.96 | 0.51 | 0.94 | 0.97 |
| TF-IDF text only | 1.00 | 0.70 | 0.93 | 0.49 | 0.89 | 0.95 |

**How to talk about these numbers:** they only show the code works as expected on an easy, hand-made set. The set is tiny and was written by us, so the numbers are **not evidence of real-world accuracy** and must not be presented as model accuracy. (Precision@5 cannot reach 1.0 here because most students have only 2–3 relevant internships.)

## 2. Experiment 1 (planned, main): compare similarity methods on Dataset 1

**Goal:** choose the semantic backend with evidence: TF-IDF vs all-MiniLM-L6-v2 vs bge-small-en-v1.5 (all used as pretrained, no training).

Steps:
1. Preprocess Dataset 1 as in file 03 → `relevance` 0/1/2, `resume_id`, `job_id`.
2. **Split by resume (group split)**, 70 / 15 / 15, with `group_split(records, "resume_id", text_key="resume_text")` from `app/ai/ml_data.py`, then `check_no_leakage(...)`.
   - Why: the same resume appears with many jobs. If one copy is in train and another in test, the test is not fair. A public model card reports ~99.8% resume overlap between the dataset's own train/test, so we **do not use the official split** (we will confirm this overlap ourselves).
3. For each resume in the **test** group: rank all jobs paired with it by each method → compute **NDCG@5, Precision@5, Recall@5, MRR** with `app/ai/evaluation.py` (MRR to be added: 1 / rank of the first Good Fit).
4. Also run the reverse direction (for each job, rank its resumes) — this is the Coordinator view.
5. Report results for **all rows** and for the **tech-only** subset.
6. Measure **inference time**: average ms to embed one CV and to score 100 internships on a normal laptop CPU.

Decision rule (set before seeing results): choose the method with the best NDCG@5 on validation; if two are within 0.01, choose the faster one. Report the test result only once, at the end.

## 3. Experiment 2 (planned): check the weights

Grid-search `w_skill, w_semantic, w_preference` (steps of 0.1, sum = 1) on the **validation** group only; keep 50/30/20 unless another setting is clearly better. Preference cannot be tested on Dataset 1 (it has no student preferences), so it is tested later on real InternSync data.

## 4. Experiment 3 (optional, planned): train the small "match ranker"

1. For every pair compute `feature_row()` from `app/ai/matching.py` (9 features). Using the same function in training and in the app avoids **train/serve skew**.
2. Target: `relevance ≥ 1` (fit) for logistic regression, or the 0/1/2 grade for a ranking model.
3. Fit only on the train group (`assert_fit_on_train`), tune on validation, test once.
4. Save with `joblib`, create `manifest.json` with `ml/export_manifest.py` (records dataset version, split sizes, `leakage_checked=true` and the **real** metrics), copy to `backend/models/match_ranker/`.
5. The app checks the checksum and shows "Connected (v1.0.0)". The learned score is shown **next to** the explainable score, not instead of it, and is only used for ordering if it beats the hand-set weights on test.

## 5. Experiment 4 (optional, later): fine-tune the embedding model

Only if Experiment 1 shows embeddings help but still miss obvious matches. Use `sentence-transformers` training with (resume, Good Fit job) as positives and No Fit jobs as negatives, group split by resume, small learning rate, few epochs, early stopping on validation NDCG. With only ~642 distinct resumes the risk of over-fitting is high, so the fine-tuned model must beat the pretrained one on the **untouched test group** to be used.

## 6. Metrics: which ones apply

| Metric | Use it? | Why |
|---|---|---|
| **NDCG@K** | **Yes (main)** | Our labels are graded (0/1/2) and order matters |
| **Precision@K** | Yes | "Of the top K shown, how many are relevant?" — what a student sees |
| **Recall@K** | Yes | "Did we find most of the relevant ones in the top K?" |
| **MRR** | Yes | How high the first good match appears |
| Inference time | Yes | Must be fast enough for a web page |
| F1-score / accuracy | Only for the optional classifier ranker | Matching is a ranking task, not mainly classification |

## 7. Real-time recommendations (how it runs in the app)

1. Student opens AI Matching → API loads the confirmed profile and all published, open internships.
2. Embedding model (loaded once) embeds the student text; internship vectors come from the cache.
3. Scores, ranking and explanations are computed in Python and returned as JSON; the run is logged in `ai_match_runs`.
4. To be measured: response time with bge-small on the demo machine (planned metric).

## 8. Data leakage checklist

- [ ] Split by `resume_id` (and by text fingerprint for near-duplicates), never by row.
- [ ] Vectoriser / scaler fitted on train only.
- [ ] No label-derived columns as features (`forbid_target_columns`).
- [ ] Weights and thresholds tuned on validation, not test.
- [ ] Test results reported once.
- [ ] For real InternSync data later: split by student **and by time** (train on earlier semesters, test on a later one).

## 9. Timeline (proposed, FYP Part-II)

| Week | Work |
|---|---|
| 1 | Install `sentence-transformers`, switch on bge-small, check fallback still works |
| 2 | Download and preprocess Dataset 1 and ESCO; preprocessing report |
| 3 | Experiment 1 (methods) + inference time |
| 4 | Experiment 2 (weights); expand taxonomy with reviewed ESCO synonyms |
| 5–6 | Optional Experiment 3 (ranker); write results honestly in the report |
| Later | Collect consented real outcomes; re-evaluate on real internships |
