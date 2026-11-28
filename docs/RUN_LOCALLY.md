# Run on your laptop (Windows / PowerShell)

Needs: Python 3.12, Node 20+, PostgreSQL (port 5432), **Docker Desktop** (only for the meeting media server).

## 1. Database (once)
```
psql -U postgres -c "CREATE DATABASE internship_placement;"
```
## 2. Backend
```
cd backend
python -m venv .venv ; .\.venv\Scripts\Activate.ps1      # if blocked: Set-ExecutionPolicy -Scope Process Bypass
pip install -r requirements.txt
copy .env.example .env
```
Edit `.env`: `POSTGRES_PASSWORD`, `JWT_SECRET` (`python -c "import secrets; print(secrets.token_urlsafe(48))"`), demo passwords, and for meetings
`LIVEKIT_API_KEY=devkey` and `LIVEKIT_API_SECRET=<48+ random chars>` (keep `LIVEKIT_URL=ws://localhost:7880`, `LIVEKIT_HTTP_URL=http://localhost:7880`).
```
alembic upgrade head          # applies up to 0011 (meeting platform)
python -m app.seed            # as in your existing README
uvicorn app.main:app --reload --port 8000
```
## 3. Meeting media server (second terminal)
```
cd infra
$env:LIVEKIT_API_KEY="devkey"; $env:LIVEKIT_API_SECRET="<same secret as .env>"
docker compose -f docker-compose.meetings.yml up
```
## 4. Frontend (third terminal)
```
cd frontend
npm install            # use install, NOT npm ci: livekit-client was added and the lock file is not updated yet
npm run lint ; npm run build ; npm run dev     # http://localhost:5173
```
## 5. Tests
```
cd backend
python -m unittest discover -s tests/domain -t .      # pure logic incl. meeting policy + LiveKit tokens
python -m unittest discover -s tests/ai -t .          # AI, ML registry, leakage checks
pytest -v                                             # DB-backed suites incl. tests/test_meetings_api.py
```
## 6. Two-browser meeting test (this is the real acceptance test)
1. Browser A (normal window): sign in as a **supervisor** that has an assigned student. Meetings > Schedule meeting, pick the student, time = now.
2. Browser B (private window): sign in as that **student**. Meetings > the meeting appears with a notification.
3. A: open the meeting > Start meeting (allow camera/microphone). B: Open lobby > Ask to join. A: Participants panel > Admit.
4. Check both directions: video, audio, mute/unmute, camera off/on, Share screen, Chat, Raise hand (B), Reactions, Lock (A) then a third student cannot join, Remove (A), Leave and Rejoin, End for everyone (A), then open History and see minutes.
5. Negative checks: an unassigned student opens `/meet/<id>` (must say not a participant); the Coordinator opens `/meet/<id>` (redirected) and has no Meetings menu.
6. Poor network: Chrome DevTools > Network > Slow 3G while in a call; use Low bandwidth / Audio only; set Offline for 10 s and confirm "Reconnecting" then recovery.
Send me any failure with the browser console text.

## 7. Common problems
| Symptom | Fix |
|---|---|
| "The meeting server is not configured" | set LIVEKIT_* in `backend/.env` and restart the backend |
| Join works but no video/audio | LiveKit not running or ports 7880/7881/50000-50100 blocked; check `docker compose logs livekit` |
| Camera permission denied | allow it in the browser site settings (http is allowed only on localhost) |
| `Unsafe configuration:` on startup | placeholder JWT secret / weak DB password outside development; fix `.env` |
| `npm ci` fails | run `npm install` |

## AI assistant (local model)
1. Install Ollama (https://ollama.com), then `ollama pull llama3.2:3b` (or a model your RAM can run).
2. In `backend/.env`: `CHATBOT_PROVIDER=ollama`, `CHATBOT_MODEL=llama3.2:3b`, `OLLAMA_BASE_URL=http://localhost:11434`.
3. `alembic upgrade head` (migration 0012 adds conversations). Open **AI Assistant** in the sidebar or the floating button.
Without Ollama the assistant still works from the database/documents and shows "AI model not connected".
