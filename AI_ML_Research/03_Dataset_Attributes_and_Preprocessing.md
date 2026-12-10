# 03 – Dataset Attributes and Preprocessing

## 1. Attribute selection – Dataset 1 (resume–job fit)

| Original attribute | Keep/Remove | Reason | Used for |
|---|---|---|---|
| `resume_text` | **Keep** (cleaned) | The student side of the pair | Skill extraction → skill list; full text → embedding |
| `job_description_text` | **Keep** (cleaned) | The internship/job side | Skill extraction → required skills; text → embedding |
| `label` (No Fit / Potential Fit / Good Fit) | **Keep** | The human-style relevance grade | Evaluation labels; optional ranker training target |
| Names, emails, phone numbers, addresses inside `resume_text` | **Remove** | Privacy; not useful for matching; can cause unfair bias | – |
| Company "about us" boilerplate inside job text | Remove if easy (optional) | Adds noise unrelated to the role | – |
| *(new)* `resume_id` | **Create** | Hash of the normalised resume text, to group the same CV | Leakage-safe split |
| *(new)* `job_id` | **Create** | Hash of the normalised job text | Ranking per job; grouping |
| *(new)* `relevance` | **Create** | `No Fit=0, Potential Fit=1, Good Fit=2` | Same scale as `evaluation.py` |
| *(new)* `skills`, `required_skills` | **Create** | Output of our skill extractor (`app/domain/skills.py`, expanded with ESCO) | Skill-overlap feature, explanations |
| *(new)* `is_tech` | **Create** | Rule: job text has at least one software/IT skill | Filter to relevant jobs |
| *(new)* `entry_level_hint` | **Create (optional)** | Rule: words like "intern", "graduate", "0–2 years" | Optional subset closer to internships |

## 2. Attribute selection – Dataset 2 (ESCO skills)

(Field names follow ESCO's documentation; exact CSV header spellings to be confirmed after download.)

| Original attribute | Keep/Remove | Reason | Used for |
|---|---|---|---|
| Concept URI | **Keep** | Unique ID of a skill | Join key |
| Preferred term | **Keep** | The canonical skill name | Canonical name in our taxonomy |
| Non-preferred terms (synonyms) | **Keep** | Other spellings/names | Synonym list in `skills.py` |
| Hidden terms | Keep (optional) | Common misspellings | Extra synonyms |
| Skill type (knowledge / skill-competence) | Keep | To filter | Keep mostly knowledge & skills for IT |
| Membership in the **digital skills** collection | **Keep** | Focus on IT skills (1,201 concepts) | Filter |
| Description, definition, scope note | Remove | Long text not needed for matching | – |
| Reusability level, occupation links, qualification files, other languages | Remove | Not needed now | – |

## 3. Combining the two datasets (and why we do NOT merge them)

The two datasets have different shapes and purposes, so we never join them row by row.

```
ESCO skills (vocabulary) ──► expands our skill dictionary (skills.py)
                                      │
Dataset 1 text ──► skill extractor ───┘──► skills / required_skills for each pair
```

ESCO only **improves the tool** we run on Dataset 1 (and later on real CVs). Merging unrelated resume collections just to have more rows is not done.

## 4. Cleaning steps (in order)

1. **Load** Dataset 1 with pandas / `datasets`.
2. **Normalise text:** fix encoding, collapse spaces, keep line breaks where sections exist.
3. **Remove personal data:** emails, phones, URLs. (Our app already has `redact_contacts()` in `app/domain/cv.py`; reuse the same rules.)
4. **Missing values:** drop rows where either text is empty or very short (for example under 100 characters) or the label is not one of the 3 values. Report how many were dropped.
5. **Duplicates:**
   - Exact duplicate rows (same resume, same job, same label) → keep one.
   - Same resume + same job but **different labels** → conflicting; drop or keep the majority label, and report the count.
   - Same resume appearing many times with different jobs → **this is normal**, keep it, but use `resume_id` for grouping in the split (file 06).
   - Use `text_fingerprint()` from `app/ai/ml_data.py` (lower-case, punctuation-insensitive hash) so lightly edited copies count as the same CV.
6. **Inconsistent skill names:** run every text through the same skill extractor; map synonyms to one canonical name (`ReactJS`, `React.js` → `React`; `Postgres`, `MySQL` → `SQL` as our taxonomy does). Add useful ESCO synonyms to the taxonomy after a manual review.
7. **Irrelevant job categories:** mark `is_tech` with the skill extractor (job has at least one IT/software skill). Report results for (a) all rows and (b) tech rows. Do not silently delete non-tech rows: they are useful as **true negatives** for a software student.
8. **Label check:** print the label counts per class and per split (we have not seen the class balance yet; it must be measured, not assumed).

## 5. Jobs are not internships – how we handle it honestly

- Dataset 1 contains general (often senior) job posts. We **never call them internships** in reports or in the app.
- We use them only to test the **matching method** (does the model put "Good Fit" jobs above "No Fit" jobs?).
- Optional closer subset: rows where the job text contains entry-level hints ("intern", "graduate", "entry level", "0–2 years"). Report its size separately.
- Real internship testing will use InternSync's own published internships (Coordinator-added and the verified 6–8 week external listings), with labels from real outcomes or from supervisor judgement.

## 6. Output files after preprocessing (planned)

| File | Columns |
|---|---|
| `pairs_clean.parquet` | `resume_id, job_id, resume_text, job_text, relevance, skills, required_skills, is_tech, entry_level_hint` |
| `split.json` | lists of `resume_id` for train / validation / test |
| `skills_taxonomy_v2.json` | canonical skill → synonyms (our 45 + reviewed ESCO additions) |
| `preprocess_report.md` | rows dropped and why, duplicate counts, label counts per split |
