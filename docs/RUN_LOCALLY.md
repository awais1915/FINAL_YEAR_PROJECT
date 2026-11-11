# Run on your laptop (Windows / PowerShell)  - checkpoint session1c

Needs: Python 3.12, Node.js 20+, PostgreSQL running on port 5432. Folder names below assume you unzipped to `D:\FYP\`.

## 1. Database (once)
In pgAdmin or `psql`: create an empty database named `internship_placement`.
```
psql -U postgres -c "CREATE DATABASE internship_placement;"
```

## 2. Backend
```
cd D:\FYP\FINAL_YEAR_PROJECT-main\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1          # if blocked:  Set-ExecutionPolicy -Scope Process Bypass
pip install -r requirements.txt
copy .env.example .env
```
Open `backend\.env` and set: `POSTGRES_PASSWORD`, `JWT_SECRET` (run `python -c "import secrets; print(secrets.token_urlsafe(48))"`), and the three `DEMO_*_PASSWORD` values (you choose them, 8+ characters). Leave `AUTH_MODE=demo`.
```
alembic upgrade head                   # applies 0001..0008
python -m app.seed                     # 3 demo users + demo students
python -m app.seed_samples             # 14 clearly-labelled FICTIONAL sample opportunities
uvicorn app.main:app --reload --port 8000
# optional, external job sources (after enabling a source in the UI):  python -m app.services.sync
```
Check http://localhost:8000/health  (database: connected) and http://localhost:8000/docs.

## 3. Frontend (second terminal)
```
cd D:\FYP\FINAL_YEAR_PROJECT-main\frontend
npm install
npm run lint
npm run build
npm run dev
```
Open http://localhost:5173.

## 4. Automated checks
```
cd backend
python -m unittest discover -s tests/domain -t .      # 48 tests, no DB needed
python -m unittest tests.test_jobicy tests.test_sync_logic   # 14 tests, mocked, no network
python -m unittest discover -s tests/ai -t .          # 16 tests, no DB needed
pytest -v                                             # DB tests (needs steps 1-2 done)
```

## 5. Manual checklist (tick each; tell me what fails)
Demo logins: `student@internsync.demo`, `supervisor@internsync.demo`, `coordinator@internsync.demo`, with the passwords you put in `.env`. Pick the matching role on the first screen.
- [ ] Each of the 3 roles can log in; a wrong role/password is refused.
- [ ] Coordinator > Opportunities: sample records appear as "published". Add one manually: it shows "pending review"; Approve, then Publish.
- [ ] Coordinator: Template button downloads CSV; upload it, "Check file" shows rows, Import adds them as pending review. A file with a bad row imports nothing.
- [ ] Student > Discover Internships: only published items; search, filter and pagination work; "Go to application page" opens a new tab.
- [ ] Student > Profile & CV: save preferences; upload a PDF/DOCX CV (try a .exe: must be refused); review extracted skills; Confirm.
- [ ] Student > AI Matching: before confirming the CV you get a clear message; after confirming you get ranked results with "Why this match?".
- [ ] A pending (unpublished) opportunity never appears for the student.
- [ ] Supervisor/Coordinator cannot open Student pages (403 / redirect).
All menu pages are now API-connected. Follow docs/DEMO_SCRIPT.md for the full journey (apply > offer > verify > logs > meetings > evaluation > result).

## 6. Optional: real embedding models
```
pip install sentence-transformers
python -m app.ai.run_evaluation --models bge-small minilm bge-base
```
First run downloads model weights (internet needed). Set `AI_MODEL` in `.env` to your choice. Without this, matching uses the TF-IDF fallback.

## 7. Common problems
| Symptom | Fix |
|---------|-----|
| `password authentication failed` | wrong `POSTGRES_PASSWORD` in `.env` |
| `alembic ... Can't locate revision` or a migration error | send me the full message; 0004-0006 were never run before |
| `ModuleNotFoundError` | venv not active; run `pip install -r requirements.txt` again |
| 401 on every request | backend not running or JWT_SECRET changed; log in again |
| Frontend `Network error` | backend not on port 8000 |
| `npm run build` type error | send me the exact lines |
| Upload fails 422 | scanned/image PDFs are unsupported; use a text-based CV |
To reset sample data: `python -m app.seed_samples --remove`.

## 8. What to send me after running
1. Output of `alembic upgrade head`, `pytest -v`, `npm run lint`, `npm run build` (copy any error text).
2. Which checklist items failed.
