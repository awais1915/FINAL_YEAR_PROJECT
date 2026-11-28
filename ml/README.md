# Training models in Google Colab and connecting them

You train; the application only loads **verified** models. Until then every ML slot shows **Model Not Connected** and the app keeps
its transparent rule-based logic (never fake predictions). Check status any time: `GET /api/ai/models`.

## Model slots (contracts live in `backend/app/ai/registry.py`)
| id | purpose | input | output | works today without ML |
|---|---|---|---|---|
| `skill_extractor` | find skills in CV text (NER) | redacted CV text | skills + offsets + confidence | rule-based taxonomy |
| `cv_section_parser` | label CV lines by section | lines | section labels | heading-based parser |
| `match_ranker` | rank (student, opportunity) pairs | feature rows from `app.ai.matching.feature_row` | score 0..1 | weighted explainable score |

## Workflow
1. Export training data from the system (consented, anonymised: no names/emails/phone) as rows with a `student_id`.
2. In Colab copy `backend/app/ai/ml_data.py` and, for the ranker, `backend/app/ai/matching.py` (`feature_row`, `FEATURE_NAMES`) so training and serving use the same features.
3. Split with `group_split(records, "student_id", text_key="cv_text")` then `check_no_leakage(...)`; fit scalers/vectorisers on TRAIN only and call `assert_fit_on_train`; call `forbid_target_columns` for label-derived columns (e.g. `placed`).
4. Train and evaluate on the untouched test split; record real metrics (e.g. NDCG@5). Do not tune on test.
5. Save the model (`joblib.dump` for scikit-learn; keep exactly ONE model file in the folder) and run `python ml/export_manifest.py <model_dir> match_ranker 1.0.0 --dataset-version d1 --train N --val N --test N --metrics '{"ndcg@5":0.0}'` (use your real numbers) to create `manifest.json` with SHA-256 checksums.
6. Copy the folder to `backend/models/match_ranker/` (or set `ML_MODELS_DIR`) and restart the backend.
7. `GET /api/ai/models` must say **Connected**; a wrong checksum, missing metrics or `leakage_checked=false` shows **Model Integration Required** and the model is not loaded.

`joblib` files are Python pickles: only load files you produced yourself. The backend verifies checksums but cannot make an untrusted pickle safe.
A learned score appears as a separate `learned_score` field next to the explainable score; it is not a probability of getting hired unless you calibrate it.
