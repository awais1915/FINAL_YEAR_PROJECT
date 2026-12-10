# 05 – AI Architecture and Workflow

Legend: ✅ implemented today · 🔌 implemented in code but not switched on · 📝 planned

## 1. Simple architecture (whiteboard version)

```
 ┌──────────────┐     ┌────────────────────────────────────────────┐     ┌───────────────┐
 │  React UI    │     │              FastAPI backend               │     │  PostgreSQL   │
 │ Student /    │◄──► │  CV module → Skill extractor → Matching    │◄──► │ CV data,      │
 │ Coordinator  │     │  engine (rules + text similarity) → API    │     │ internships,  │
 └──────────────┘     │            │                               │     │ match runs    │
                      │            ▼                               │     └───────────────┘
                      │  Embedding model (bge-small, CPU) 🔌       │
                      │  TF-IDF fallback ✅                        │
                      └────────────────────────────────────────────┘
```

## 2. Technical workflow

```mermaid
flowchart TD
  A[Student uploads CV<br/>PDF/DOCX ✅] --> B[Validate type/size<br/>extract text pypdf / python-docx ✅]
  B --> C[Remove email/phone ✅]
  C --> D[Find sections by headings ✅<br/>find skills with taxonomy + synonyms ✅]
  D --> E[Student reviews & confirms details ✅]
  E --> F[Confirmed profile JSON<br/>skills, degree, projects, experience]
  G[Coordinator adds internship<br/>title, description, required/preferred skills ✅] --> H[Internship JSON]
  F --> I[Build profile text ✅]
  H --> J[Build internship text ✅]
  I --> K[Embeddings bge-small 🔌<br/>or TF-IDF ✅]
  J --> K
  K --> L[Cosine similarity = semantic score]
  F --> M[Skill overlap score ✅]
  H --> M
  F --> N[Preference score ✅]
  H --> N
  H --> O[Eligibility rules ✅<br/>published, deadline]
  L --> P[Weighted score 0-100 ✅]
  M --> P
  N --> P
  O --> Q[Rank: eligible first, then by score ✅]
  P --> Q
  Q --> R[API JSON with reasons ✅]
  R --> S[UI: score, Why this match?, missing skills ✅]
  Q -. later .-> T[Learned ranker 📝]
```

## 3. Step-by-step

| # | Step | How (in InternSync) | Status |
|---|---|---|---|
| 1 | Student uploads CV | PDF/DOCX, max 5 MB, checked in `app/domain/cv.py` | ✅ |
| 2 | Extract text | `pypdf` / `python-docx`; zip-bomb and page limits | ✅ |
| 3 | Extract information | Contact details removed; sections found by heading words; degree found; skills found with the taxonomy (`app/domain/skills.py`, 45 skills + synonyms) | ✅ (rules). 📝 expand with ESCO; optional ML skill extractor |
| 4 | Structure the profile | Student edits and **confirms**; stored in `cv_extractions.confirmed` | ✅ |
| 5 | Process internship text | Title, domain, description and required/preferred skill lists entered by the Coordinator or imported | ✅ |
| 6 | Identify required skills | Coordinator lists them; external listings use the same skill extractor | ✅ |
| 7 | Text → numbers | `student_text()` and `opportunity_text()` build one text each; the backend turns them into vectors | ✅ TF-IDF, 🔌 bge-small |
| 8 | Compare | Cosine similarity (vectors are normalised, so it is a dot product), clamped to 0..1 | ✅ |
| 9 | Combine structured + semantic | Weighted average of the available components | ✅ |
| 10 | Rank | Eligible internships first, sorted by score; ineligible ones listed with reasons | ✅ |
| 11 | Return to backend/API | `GET /api/student/recommendations`, `GET /api/coordinator/ai/candidates` | ✅ |
| 12 | Show in UI | AI Matching pages with explanations | ✅ |

## 4. Matching formula (as coded in `app/ai/matching.py`)

```
skill      = (matched required + 0.5 × matched preferred) / (number required + 0.5 × number preferred)
semantic   = cosine similarity(profile text, internship text)            (0..1)
preference = share of the student's set preferences that match (domain, work mode, location)

score = 100 × (w_skill·skill + w_semantic·semantic + w_pref·preference) / (sum of weights of AVAILABLE parts)
default weights: w_skill = 0.50, w_semantic = 0.30, w_pref = 0.20
```

- If a part cannot be computed (for example the student set no preferences), it is **left out and the weights are re-normalised**. Missing information is never guessed as zero.
- The weights 50/30/20 are **initial assumptions chosen by us**. They are **not** scientifically validated. They are configurable, students can try other weights in "Tune weights", and file 06 explains how we will test them.
- The score is a **relevance score, not a probability** of getting the internship. The UI says this.

## 5. Example (real output of the current code, TF-IDF backend)

**Student profile (confirmed):**
```json
{ "skills": ["Python", "SQL", "FastAPI", "Git", "HTML"],
  "degree": "BS Software Engineering",
  "projects": ["Library management REST API in FastAPI with PostgreSQL",
               "Student attendance web app in HTML and JavaScript"] }
preferences: domains = [Software Engineering], work modes = [hybrid], locations = [Islamabad]
```

**Internship:**
```json
{ "title": "Backend Developer Intern", "domain": "Software Engineering",
  "description": "Build and test REST endpoints for an internal tool using Python and a relational database. Containerise services with Docker.",
  "required_skills": ["Python", "SQL", "REST APIs"], "preferred_skills": ["Docker", "Git"],
  "work_mode": "hybrid", "location": "Islamabad" }
```

**Result (computed by running `matching.rank` on 10 Dec 2026):**
```
score = 55.0
components: skill 0.625, semantic 0.126 (TF-IDF), preference 1.0
matched required: Python, SQL      missing required: REST APIs      missing preferred: Docker
reasons: "You list 2 of 3 required skills." · "Text similarity … 13%." · domain, work mode, location match
suggestion: "Learning REST APIs would strengthen this match."
evidence: SQL → "project: Library management REST API in FastAPI with PostgreSQL"
```
Check: 0.5×0.625 + 0.3×0.126 + 0.2×1.0 = 0.550 → 55.0 ✔

**What this example teaches (important for the viva):**
- The student clearly built a REST API, but "REST APIs" is missing because it was not in the confirmed skill list. Rules only see the list.
- TF-IDF text similarity is only 13% although the project is very relevant, because the words differ ("REST API in FastAPI" vs "REST endpoints … relational database"). A **meaning-based embedding model is expected** to give a higher similarity here. This is exactly why we plan to switch on `bge-small` and **measure** the difference (file 06). We have not measured it yet.

## 6. How the "WHY" explanation is produced

Already built and shown in the "Why this match?" window:
- The three component scores and the weights used.
- Matched required skills, missing required skills, missing preferred skills.
- **Evidence:** a line from the student's own projects/experience that mentions the skill.
- Preference notes (domain / work mode / location match or not).
- Suggestions: the top missing required skills to learn.
- "Skills to learn next" across all eligible matches (`skill_gaps()`).

## 7. Recommended Python libraries

| Library | Use | Already in project? |
|---|---|---|
| `fastapi`, `sqlalchemy` | API and database | Yes |
| `pypdf`, `python-docx` | CV text extraction | Yes |
| `scikit-learn` | TF-IDF baseline, logistic regression for the planned ranker | Yes |
| `sentence-transformers` | Load `BAAI/bge-small-en-v1.5` | **Optional line in requirements; to be installed** |
| `datasets`, `pandas` | Load and clean Dataset 1 (in Colab) | Colab only |
| `numpy` | Vector maths | Comes with the above |
| `joblib` | Save the planned ranker | Optional |

## 8. Integration with FastAPI (already designed)

- The model is loaded **once per process** (`get_backend()`), on CPU, and internship embeddings are **cached** by text hash, so each request only embeds the student text.
- If the model cannot load (package missing, no internet to download weights, low memory) the backend **logs it and uses TF-IDF**; the API never crashes.
- The method used is returned in the API (`similarity_backend`) and shown in the UI.
- Setting to choose the model: `AI_MODEL=bge-small | minilm | bge-base | tfidf`.
