# AI module (`backend/app/ai/`)

## Design
| File | Role |
|------|------|
| `embeddings.py` | Similarity backends behind one interface. `SentenceTransformerBackend` (BGE-small default, MiniLM, BGE-base; CPU; loaded once; embeddings cached by content hash) and `TfidfBackend` (scikit-learn, deterministic). `get_backend()` falls back to TF-IDF automatically and logs why. |
| `matching.py` | Explainable scoring. Eligibility is separate from score. Components: skill (required 1.0, preferred 0.5), semantic similarity, preferences (only those the student set). Missing components are excluded and weights renormalised, never counted as zero. Defaults 0.5 / 0.3 / 0.2, configurable via `MatchConfig`; `min_required_ratio` makes a share of required skills mandatory when the university decides. |
| `evaluation.py` | Precision@K, Recall@K, NDCG@K (undefined values are excluded, not zero). |
| `synthetic_data.py` | 9 fictional students x 14 fictional roles with hand-assigned relevance labels. |
| `run_evaluation.py` | `python -m app.ai.run_evaluation [--models bge-small minilm]` |
| `routers/ai.py` | `GET /api/student/recommendations` (confirmed profile + published open opportunities only; snapshot stored in `ai_match_runs` with model, config, component scores; CV text is not stored). `GET /api/coordinator/ai/status`. |

Input to matching is only the student-**confirmed** profile. Evidence shown to the student is quoted from the student's own project/experience lines; if none mentions a skill the UI says "Listed in your confirmed skills". Scores are labelled as relevance, not probability of selection.

## Model selection: status
Initial candidate: `BAAI/bge-small-en-v1.5` (as decided). **The comparison with MiniLM and BGE-base has NOT been run**: the build sandbox has no internet and no `sentence-transformers`, so those weights were never loaded or timed. No claim of one model being better is made. To run on your laptop:
```
pip install sentence-transformers
python -m app.ai.run_evaluation --models bge-small minilm bge-base
```
Also note latency and RAM (Task Manager) for each, then choose and set `AI_MODEL` in `.env`. Model cards state approximate sizes (MiniLM-L6 ~22M parameters, BGE-small ~33M, BGE-base ~110M); verify licences on each model card before submission.

## Evaluation actually executed (build sandbox, TF-IDF only, synthetic set, 9 students)
| Method | P@1 | P@3 | R@3 | NDCG@3 | NDCG@5 |
|--------|-----|-----|-----|--------|--------|
| Skill overlap only | 1.00 | 0.778 | 0.861 | 0.956 | 0.969 |
| TF-IDF text similarity only | 1.00 | 0.704 | 0.787 | 0.932 | 0.953 |
| Combined (default weights) | 1.00 | 0.778 | 0.861 | 0.960 | 0.982 |
Embedding models: **not run**.

**How to read this:** the set is tiny and labelled by the developers from the same skill vocabulary the matcher uses, so near-perfect numbers show the pipeline behaves sensibly, not real-world accuracy. Do not quote them as accuracy. Next step: add consented real examples (e.g. past placements) and evaluate separately; consider supervised learning only if enough labelled data exists.

## Limits
Rule-based CV extraction (taxonomy of ~45 skills) misses unlisted skills; students correct this in the review step. Semantic similarity is only as good as the text provided. Opportunity eligibility fields beyond status/deadline (degree, CGPA) are not modelled yet because the sources do not define them.
