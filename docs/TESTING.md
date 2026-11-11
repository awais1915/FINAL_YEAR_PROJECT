# Testing guide

## A. Runs anywhere (no database): domain rules
```
cd backend
python -m unittest discover -s tests/domain -t . -v
python -m unittest discover -s tests/ai -t . -v
```
Needs only Python 3.12 + `python-docx` + `openpyxl` + `pypdf`. Covers lifecycle, grading, meetings, opportunities/import, skills, CV validation/extraction.

## B. Needs PostgreSQL (run on your laptop)
```
cd backend
python -m venv .venv && .venv\Scripts\activate        # Windows (use source .venv/bin/activate on Linux/macOS)
pip install -r requirements.txt
copy .env.example .env                                  # fill DB password, JWT secret, DEMO_*_PASSWORD
alembic upgrade head                                    # applies 0001..0008
python -m app.seed
pytest -v
```
## C. Frontend
```
cd frontend
npm install
npm run lint
npm run build        # runs tsc -b then vite build
```
## Status of each suite (update after every run)
| Suite | Last executed | Result |
|-------|---------------|--------|
| A. domain unit tests | build sandbox | 48 run, 48 OK |
| A. Jobicy + sync policy (mocked) | build sandbox | 14 run, 14 OK |
| A. TypeScript check vs stub typings | build sandbox | 0 errors in new code (not a Vite build) |
| A. AI unit tests (tests/ai) | build sandbox, session 1 | 16 run, 16 OK (embedding model fallback path exercised; real BGE/MiniLM not loaded) |
| B. test_auth, test_backbone (29) | not executed by assistant | unverified |
| B. test_opportunities_api (7), test_profile_api (5), test_ai_api (2), test_journey_api (7) | not executed by assistant | unverified |
| C. lint / build | not executed by assistant | unverified |
Record your own results here when you run them.
