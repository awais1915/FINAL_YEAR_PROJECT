# InternSync – AI-Powered Internship Placement and Monitoring System

Final Year Project (BS Software Engineering), Capital University of Science and Technology (CUST), Islamabad.

InternSync manages the whole internship cycle of a university department in one web portal: students build a profile and upload a CV, find and apply for 6–8 week internships, get placements verified and approved, and then submit weekly logs, attend online meetings with their supervisor and receive their final evaluation. An explainable AI matcher ranks internships for each student (and students for each internship), and a role-aware AI assistant answers questions from the user's own data.

---

## Roles

| Role | Main work |
|---|---|
| **Student** | Profile and CV, AI internship matching, discover and apply, offers, self-found internship verification, weekly logs, tasks, meetings, issues, results |
| **Internship Coordinator** | Sessions, batches and sections, student import, internship opportunities and external sources, applications pipeline, placement approval, supervisor allocation, AI candidate matching, announcements, evaluation settings, audit log |
| **Faculty Supervisor** | Placement verification, weekly log review, submission tasks, online meetings and attendance, marks, student progress |

## Features (15 epics)

| # | Epic |
|---|---|
| E1 | Login and Account Security |
| E2 | Student Profile and CV |
| E3 | Internship Opportunities (manual, CSV import, Jooble / Jobicy sources, strict 6–8 week rule) |
| E4 | AI Internship Matching |
| E5 | Internship Applications |
| E6 | Offers and Placement Approval |
| E7 | Students Sections |
| E8 | Supervisor Allocation |
| E9 | Weekly Progress Reports |
| E10 | Online Meetings and Attendance (self-hosted LiveKit) |
| E11 | Announcements and Resources |
| E12 | Evaluation Result |
| E13 | Dashboards view |
| E14 | AI Assistant (Chatbot) |
| E15 | System Settings and Audit Log |

## AI in InternSync (honest summary)

- **Matching score (0–100):** 50% skill overlap (rule-based skill taxonomy with synonyms) + 30% text similarity + 20% preferences (domain, work mode, location). Missing parts are left out and the weights re-normalised, never guessed as zero. Every result explains *why*: matched and missing skills, evidence from the student's projects, suggestions.
- **Text similarity:** the code uses the pretrained sentence-embedding model `BAAI/bge-small-en-v1.5` (via `sentence-transformers`) and automatically falls back to **TF-IDF** when that package is not installed. The UI always shows which method was used.
- **No model has been trained or fine-tuned yet.** Model slots for future trained models exist and show "Model Not Connected".
- The score is a **relevance score, not a probability** of getting the internship.
- Research, datasets, evaluation plan and the continuous-learning design are in [`AI_ML_Research/`](AI_ML_Research/README.md).

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, React Router, lucide-react, livekit-client |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2, Alembic, Pydantic Settings, PyJWT, bcrypt |
| Database | PostgreSQL (JSONB) |
| AI / documents | scikit-learn (TF-IDF), optional sentence-transformers, pypdf, python-docx, openpyxl |
| Meetings | LiveKit media server (self-hosted; Windows binary or Docker) |
| Assistant | Retrieval over the user's permitted data + optional local LLM (Ollama) or OpenAI-compatible API |
| CI | GitHub Actions (backend tests on PostgreSQL) |

## Project structure

```
backend/            FastAPI app (app/), Alembic migrations, tests, knowledge base for the assistant
  app/ai/           matching, embeddings, evaluation, model registry, chatbot
  app/domain/       business rules (CV parsing, skills, meetings, workflow ...)
  app/routers/      REST API
frontend/           React + TypeScript single-page app (src/pages, src/components, src/meeting)
infra/              LiveKit config, docker-compose, start-meeting-server.cmd / .ps1
ml/                 offline training notes and model manifest tool
docs/               architecture, run guide, meetings, chatbot, security, decisions, known issues
AI_ML_Research/     AI component research (datasets, model choice, evaluation, viva notes)
document/           FYP report (Chapters 1-2 with test cases), presentation, alpha testing report
run-project.cmd     Windows: start backend + frontend and open Chrome
```

## Run locally (Windows)

**Needs:** Python 3.12, Node.js 20+, PostgreSQL (port 5432). Meetings also need the LiveKit server (see step 4).

**1. Database (once)**
```cmd
psql -U postgres -c "CREATE DATABASE internship_placement;"
```

**2. Backend**
```cmd
cd backend
python -m venv .venv
.venv\Scripts\activate.bat
pip install -r requirements.txt
copy .env.example .env
```
Edit `backend\.env`: your PostgreSQL password, a long random `JWT_SECRET`, the demo account passwords (`DEMO_*_PASSWORD`) and, for meetings, `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` (secret ≥ 32 characters).
Generate random values with: `python -c "import secrets; print(secrets.token_urlsafe(48))"`
```cmd
alembic upgrade head
python -m app.seed
python -m app.seed_samples
uvicorn app.main:app --reload --port 8000
```
`app.seed` creates the demo users; `app.seed_samples` adds clearly labelled **fictional** sample internships.

**3. Frontend** (new terminal)
```cmd
cd frontend
npm install
npm run dev
```
Open http://localhost:5173 and sign in with the demo accounts (`student@internsync.demo`, `supervisor@internsync.demo`, `coordinator@internsync.demo`) using the passwords you set in `backend\.env`.

**4. Meeting server (optional, for online meetings)**
Put `livekit-server.exe` (from the `windows_amd64.zip` on https://github.com/livekit/livekit/releases/latest) in `infra\livekit\bin\`, or start Docker Desktop, then:
```cmd
infra\start-meeting-server.cmd
```
Details and the two-browser test: [`docs/MEETINGS.md`](docs/MEETINGS.md) and [`docs/RUN_LOCALLY.md`](docs/RUN_LOCALLY.md).

**Shortcut:** after the first setup, double-click `run-project.cmd` to start backend and frontend and open Chrome.

## Tests

```cmd
cd backend
pytest -q
```
Covers domain rules, AI matching/evaluation/leakage checks, and the API (the CI workflow runs them on PostgreSQL).

## Documentation

| File | Content |
|---|---|
| [`docs/architecture.md`](docs/architecture.md) | System architecture |
| [`docs/RUN_LOCALLY.md`](docs/RUN_LOCALLY.md) | Full local setup and troubleshooting |
| [`docs/MEETINGS.md`](docs/MEETINGS.md) | Meeting platform and media server |
| [`docs/CHATBOT_ARCHITECTURE.md`](docs/CHATBOT_ARCHITECTURE.md) | AI assistant design |
| [`docs/ai-module.md`](docs/ai-module.md) | AI matching module |
| [`docs/security-plan.md`](docs/security-plan.md) | Security plan |
| [`docs/known-issues.md`](docs/known-issues.md) | Known issues |
| [`AI_ML_Research/`](AI_ML_Research/README.md) | AI research, datasets, model selection, evaluation, viva Q&A |

## Security notes

- `backend/.env`, uploaded files (`storage/`), virtual environments and `node_modules` are **not** committed (see `.gitignore`). Never commit real passwords, API keys or student data.
- Demo login (`AUTH_MODE=demo`) is for development only and is refused in production; production uses Microsoft sign-in.
- Sample organisations and internships created by `seed_samples` are fictional.

## Team

Muhammad Awais · Shiza Tariq · Hammad Ali — Department of Software Engineering, CUST.
