# 02 – Dataset Research and Selection

## 1. What data does InternSync's AI actually need?

Our matching compares **a student profile** with **an internship description**. To test (and later improve) it we need:

1. **Pairs of (CV text, job/internship text) with a human label** saying how well they fit. This lets us measure ranking quality and, later, train a ranker.
2. **A large, clean list of skill names with their synonyms**, so different spellings of the same skill become one skill.

A large pile of CVs *without* labels (for example, resumes sorted into job categories) does not directly help matching. So we chose datasets for these two needs, not for size.

## 2. Datasets we looked at

| Dataset | Type | Verified facts | Decision |
|---|---|---|---|
| **cnamuangtoun/resume-job-description-fit** (Hugging Face) | CV–job pairs with fit labels | 6,241 train + 1,759 test rows; columns `resume_text`, `job_description_text`, `label`; CSV, 68.6 MB | **Selected (Dataset 1)** |
| **ESCO v1.2.1 skills classification** (European Commission) | Official skills vocabulary with synonyms | Free download (CSV and other formats); skills file `skills_en`; a "digital skills" file with 1,201 digital skills/knowledge concepts; ~13,939 skills on the ESCO portal | **Selected (Dataset 2)** |
| Kaggle "Resume Dataset" (snehaanbhawal) | 2,484 resumes in 24 categories (`ID`, `Resume_str`, `Resume_html`, `Category`) | Scraped from livecareer.com; mostly non-IT categories; no job pairs or fit labels | Not selected: classification only, no matching labels, unclear licence |
| LinkedIn Job Postings 2023–2024 (Kaggle, arshkon; HF mirror `xanderios/linkedin-job-postings`) | Real job posts | HF mirror: 33,246 rows, 27 columns; only **387** rows have experience level "Internship"; `skills_desc` missing in ~99% rows; no licence on the mirror | Not selected now: no fit labels, very few internships. Could be used later as extra internship texts for testing only. |
| `0xnbk/resume-ats-score-v1-en`, `scmlewis/Resume_Screening_Data_Classification` | Generated scores / template-made pairs | Scores or texts appear machine-generated | Not selected: labels are not human judgements |
| ResuméAtlas (13,389 resumes, 43 classes) | Resume classification | Classification, not matching; CC BY-NC-ND per paper | Not selected |

## 3. Dataset 1 – Resume–Job Description Fit

| Item | Detail |
|---|---|
| 1. Exact name | `cnamuangtoun/resume-job-description-fit` |
| 2. Source URL | https://huggingface.co/datasets/cnamuangtoun/resume-job-description-fit |
| 3. Download | `datasets.load_dataset("cnamuangtoun/resume-job-description-fit")` or the CSV files from the "Files and versions" tab of the page above |
| 4. Size | 68,616,017 bytes download (≈ 68.6 MB, CSV) — from the Hugging Face dataset-server API |
| 5. Records | train **6,241**, test **1,759** (total 8,000) |
| 6. All attributes | `resume_text` (string), `job_description_text` (string), `label` (string) |
| 7. Important attributes | All three. `label` has 3 values: **No Fit, Potential Fit, Good Fit** |
| 8. Discard | Nothing to drop as a column. Inside the text we drop names, emails, phone numbers (privacy), and repeated whitespace. |
| 9. Why suitable | It has exactly the shape of our problem: one CV text, one job text, and a graded human-style label. The 3 grades map directly to the graded relevance (0/1/2) already used by `backend/app/ai/evaluation.py`. Many resumes are paired with many jobs (the viewer shows only 642 different resumes and 280 different job descriptions in the train split), so we can **rank** jobs for each resume, just like our student page does. |
| 10. Limitations | (a) Jobs are mostly **full-time US jobs** (software, data, accounting, business analyst…), **not internships**. (b) **No licence and no dataset card** are published, and the label method is not described. (c) A public model card that used this dataset reports **~99.8% resume overlap between the official train and test splits**, so the official split leaks. We must make our own **resume-level group split** (see file 06). (d) Only ~642 different resumes → small for training a big model. |
| 11. Licence | **Not specified** on Hugging Face (licence field is empty). Use only for academic evaluation inside the FYP, cite the source, do not redistribute the data, and do not ship it inside the app. Ask the author if wider use is needed. |

**How we use it:** mainly as an **evaluation benchmark** (and, only if needed, for training the small "match ranker"). We never present these jobs as real internships.

## 4. Dataset 2 – ESCO skills vocabulary

| Item | Detail |
|---|---|
| 1. Exact name | ESCO (European Skills, Competences, Qualifications and Occupations) classification, version **v1.2.1** |
| 2. Source URL | https://esco.ec.europa.eu/en/use-esco/download |
| 3. Download | Choose: Version v1.2.1 → Content: classification → Language: en → File type: CSV. The portal emails a download link (free). |
| 4. Size | Not measured yet (file not downloaded in this session). |
| 5. Records | ESCO portal shows **13,939** skills; the `digitalSkillsCollection` file lists **1,201** digital skills/knowledge concepts (ESCO site). |
| 6. Attributes | ESCO documents these fields for every skill: preferred term, non-preferred terms (synonyms), hidden terms, description, definition, scope note, skill type (knowledge vs skill/competence), reusability level, related occupations. **The exact CSV column names must be checked after download** (in ESCO CSV files they appear as `preferredLabel`, `altLabels`, etc., but we have not opened the file yet). |
| 7. Important attributes | preferred term, non-preferred terms (synonyms), skill type, concept URI (unique ID) |
| 8. Discard | description/definition/scope notes (not needed for matching), multilingual files, qualification files |
| 9. Why suitable | Our skill dictionary has only 45 skills. ESCO gives a large, official list with synonyms, so "PostgreSQL", "Postgres" and "SQL database" can be grouped, and new skills can be found in CVs and internship texts. The digital-skills subset keeps it focused on IT. |
| 10. Limitations | European labour-market focus; some modern tool names may be missing or very granular; synonyms need a manual check before adding to our taxonomy. Not a training dataset (no labels). |
| 11. Licence | ESCO FAQ: under Commission Decision 2011/833/EU it "can be downloaded, used, reproduced and reused for any purpose … free of charge". Required credit line: *"This service uses the ESCO classification of the European Commission."* |

## 5. Why one + one, and not more

- Dataset 1 gives **labels** to measure and improve matching.
- Dataset 2 gives **clean skill names** to improve skill extraction and skill overlap.
- They are **not merged into one table**. They play different roles (see file 03). Adding unrelated resume collections would only increase row count, not quality.

## 6. Our own data (the most valuable later)

With student consent, InternSync already records match runs (`ai_match_runs`) and real application outcomes (shortlisted, offer, rejected). After one or two placement cycles this becomes the **best** training data, because it is local, recent and about real internships. The Coordinator AI Matching page already counts "Outcome labels". Until then, Dataset 1 is a stand-in for evaluation.

## 7. Verification log

| Fact | How verified |
|---|---|
| Dataset 1 rows, columns, size, empty licence | Hugging Face dataset-server `/info` API and dataset page (Dec 2026) |
| Dataset 1 unique resumes/jobs (642 / 280) | Hugging Face dataset viewer for the train split |
| Dataset 1 label names | Dataset viewer + model cards trained on it |
| Dataset 1 split leakage (~99.8%) | Reported in the `parvez30/careerlens-fit-classifier` model card — **to be re-checked by us** in Colab |
| LinkedIn mirror counts (33,246 rows; 387 internships; skills_desc 99% missing) | Hugging Face dataset-server `/info` and `/statistics` |
| ESCO version, 1,201 digital skills, reuse terms | ESCO official website and FAQ |
| ESCO exact CSV column names | **Not verified** — confirm after download |

Dataset files were **not downloaded** during this research (only metadata was checked online).
