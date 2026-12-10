# 01 – Project AI Analysis (what really exists today)

This file is based on reading the actual source code of InternSync (backend `backend/app/`, frontend `frontend/src/`, `ml/`). Nothing here is taken only from the documentation.

Status words used in this file:

| Word | Meaning |
|---|---|
| **Implemented** | Code exists and works in the running app. |
| **Implemented, not switched on** | Code exists, but a package or model is not installed, so the app uses a fallback. |
| **Planned / proposed** | Only a design or a slot exists. Nothing is trained or connected. |

---

## 1. Project in one paragraph

InternSync is a web system for the CUST Department of Software Engineering. It has three roles: **Student**, **Internship Coordinator** and **Faculty Supervisor**. Students make a profile, upload a CV, find internships and apply. The Coordinator adds and publishes internships, follows applications and gives final approval of placements. The Supervisor verifies placements, reviews weekly logs, holds meetings and gives marks.

## 2. Technology stack (from the code)

| Part | Technology |
|---|---|
| Frontend | React 19 + TypeScript, Vite, Tailwind CSS |
| Backend | Python, FastAPI, SQLAlchemy 2, Alembic migrations |
| Database | PostgreSQL (JSONB columns for skills, preferences, CV data) |
| AI / NLP libraries | scikit-learn (TF-IDF), optional `sentence-transformers` |
| CV reading | `pypdf` (PDF), `python-docx` (DOCX) |

## 3. Where the AI-related code lives

| File | What it does |
|---|---|
| `backend/app/domain/cv.py` | Checks the uploaded file, extracts text from PDF/DOCX, removes contact details (email/phone), splits the CV into sections by headings, finds the degree. |
| `backend/app/domain/skills.py` | A skill dictionary (taxonomy) of 45 canonical skills, each with synonyms (for example `ReactJS → React`, `Postgres → SQL`). Finds skills in text by matching words. |
| `backend/app/ai/embeddings.py` | Text-similarity "backends": **TF-IDF** (scikit-learn) and **Sentence-Transformer** embeddings (default model name `BAAI/bge-small-en-v1.5`). |
| `backend/app/ai/matching.py` | The matching engine: eligibility check, skill score, semantic score, preference score, final 0–100 score, and the explanation (matched skills, missing skills, evidence, suggestions). |
| `backend/app/ai/evaluation.py` | Ranking metrics: Precision@K, Recall@K, NDCG@K. |
| `backend/app/ai/synthetic_data.py` | A tiny, hand-made test set (9 fictional students, 14 fictional internships, hand-given relevance labels). |
| `backend/app/ai/ml_data.py` | Utilities for training **outside** the app (Google Colab) without data leakage (group split by student, duplicate-text check). |
| `backend/app/ai/registry.py` + `ml/README.md` | "Model slots" for 3 future trained models, with a manifest + checksum check. |
| `backend/app/routers/ai.py` | API: student recommendations, coordinator "best students for an internship", model status. |
| `backend/app/ai/chatbot/` | Role-based AI Assistant (retrieval from the database and documents; a language model is optional). |
| `frontend/src/pages/Recommendations.tsx` | Student **AI Matching** page: scores, "Why this match?", compare up to 3, tune weights. |
| `frontend/src/pages/CoordinatorAIMatching.tsx` | Coordinator **AI Matching** page: rank students for one internship. |

## 4. How data is stored (database)

| Table / column | Content |
|---|---|
| `cv_documents` | File info only (name, size, SHA-256, version). The file is stored on disk. |
| `cv_extractions.extracted` | What the system found in the CV (skills, education, projects, experience, certifications, degree). |
| `cv_extractions.confirmed` | The same data **after the student reviewed and edited it**. Matching uses **only** this confirmed data. |
| `student_profiles.preferences` | Preferred domains, work modes, locations (JSON). |
| `opportunities` | `title`, `description`, `required_skills` (list), `preferred_skills` (list), `domain`, `work_mode`, `location`, `duration_weeks`, `application_deadline`, `status`. |
| `ai_match_runs` | A log of every matching run (model info, weights, results). Useful later as training data. |

## 5. Feature-by-feature status

| Feature | Status | What it really is |
|---|---|---|
| CV upload, type/size checks | Implemented | Normal software |
| Text extraction from PDF/DOCX | Implemented | Normal software (libraries) |
| Contact details removed before processing | Implemented | Rules (regular expressions) |
| Section detection (Education, Projects, …) | Implemented | Rules (heading words) |
| Skill extraction | Implemented | **Rule-based** dictionary + synonyms. Not machine learning. |
| Student reviews and confirms extracted data | Implemented | Human-in-the-loop step |
| Skill-overlap score | Implemented | Rule-based calculation |
| Preference score (domain / mode / location) | Implemented | Rule-based calculation |
| **Semantic text similarity** | Implemented. The **embedding model** (`bge-small`) is coded but **not switched on**: `sentence-transformers` is optional in `requirements.txt` and not installed, so the app **automatically uses TF-IDF**. The demo screen shows "Method: tfidf-cosine". | TF-IDF = classical statistical text method. Embeddings = pretrained neural model (AI/ML). |
| Final 0–100 score with explanation | Implemented | Weighted formula (weights 50/30/20 are configurable assumptions) |
| Coordinator: rank students for an internship | Implemented | Same scorer, reverse direction |
| Evaluation metrics (P@K, R@K, NDCG@K) | Implemented | Code exists; only a tiny synthetic test set exists |
| Trained models (skill extractor, section parser, match ranker) | **Planned** | Slots exist; every slot shows "Model Not Connected: training pending". No model has been trained. |
| AI Assistant (chatbot) | Implemented (retrieval and access rules). The language model is **optional and not configured** in the demo, so answers come straight from the database (the screen says "AI model not connected"). | Retrieval + permission rules; LLM optional |

**Honest summary for the viva:** today the "AI" in matching is a **hybrid, explainable scorer**. Its skill and preference parts are rules. Its text-similarity part currently runs on **TF-IDF**, and the code is ready to use a **pretrained sentence-embedding model** (`BAAI/bge-small-en-v1.5`) as soon as the package is installed. No model has been trained or fine-tuned yet.

## 6. The real problem AI should solve

### 6.1 The problem
Each semester many students look for 6–8 week internships. Internship descriptions and CVs are written in free text, with different words for the same thing. A Coordinator cannot read every CV against every internship. Students do not know which internships suit them, or which skills they are missing.

### 6.2 Why keyword matching is not enough
- Same meaning, different words: "front-end developer" vs "UI engineer", "built REST endpoints" vs "API development". Keyword or TF-IDF matching only sees **shared words**, so it gives these pairs a similarity of zero or near zero.
- A dictionary can only know skills that someone typed into it (InternSync's taxonomy has 45 skills). A new tool name is invisible to it.
- Keyword matching cannot use the meaning of project descriptions ("made a sentiment classifier on tweets" is relevant to an NLP internship even if the word "NLP" is missing).

### 6.3 How AI understands skills and requirements
A **sentence-embedding model** turns a piece of text into a list of numbers (a vector, 384 numbers for `bge-small`). Texts with similar meaning get vectors that point in similar directions. We compare a student's confirmed profile text with an internship text using **cosine similarity** (a number from 0 to 1 after clamping). The model was pretrained on very large text collections, so it already knows that "frontend" and "user interface" are related.

### 6.4 How relevant internships are found and ranked
1. **Eligibility first (rules):** only published internships, deadline not passed. Ineligible ones are shown separately, never hidden silently.
2. **Score each internship:** skill overlap (rules) + semantic similarity (AI) + preferences (rules).
3. **Sort** by the final score, highest first.
4. **Explain** each result: matched required skills, missing skills, text-similarity %, preference notes, and evidence lines from the student's own projects.

### 6.5 Benefits
| For | Benefit |
|---|---|
| Students | See the most relevant internships first, understand **why**, and see which skills to learn next. |
| Coordinator | Sees the best-matched students for an internship (decision support), saving reading time. |
| University | More consistent and faster placement process; data (with consent) to improve matching over time. |

### 6.6 Without AI
The system still works: students can search and filter, and the skill-overlap score still runs. But it would only find exact or listed synonym words. Good matches written in different words would be ranked low, and new skills outside the dictionary would be ignored.

## 7. Normal software vs rules vs AI (do not mix them)

| Normal software | Rule-based filtering / scoring | Actual AI / ML |
|---|---|---|
| Login, roles, application status workflow, file upload, notifications, meetings | 6–8 week duration check, deadline check, published-only, location/work-mode/domain preference match, skill dictionary + synonyms, skill-overlap ratio | Semantic similarity with a pretrained sentence-embedding model (`bge-small-en-v1.5`, planned to be switched on); TF-IDF is a classical statistical baseline; future trained ranker (planned) |

The application status workflow, duration validation and location filters are **not AI**, and we should never call them AI.

## 8. How AI results appear in the UI (already built)

- **Student › AI Matching:** score out of 100 for each internship, bands Strong (70+), Good (50–69), Low (<50); "Why this match?" window with the three component scores, matched and missing skills, evidence; "Compare" up to 3 internships; "Tune weights" (what-if view); "Skills to learn next"; profile readiness.
- **Coordinator › AI Matching:** choose an internship, see ranked students with score, matched/missing required skills, and a footnote: "Relevance score … Not a probability of getting the internship."
- The page always shows which method was used (for example "Method: tfidf-cosine").
