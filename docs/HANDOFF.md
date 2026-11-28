# Handoff note (paste this into a NEW chat together with the project zip)

Project: AI-Powered Internship Placement Management System (CUST FYP). Roles: Student, Faculty Supervisor, Coordinator. Backend FastAPI + PostgreSQL + Alembic (0001..0012), frontend React/Vite/Tailwind. The sidebar stays blue.
Read first: docs/audit-v2.md, docs/implementation-status.md, docs/known-issues.md, docs/decision-log.md, docs/MEETINGS.md, docs/CHATBOT_ARCHITECTURE.md, docs/RUN_LOCALLY.md.

Done (code written, mostly NOT executed on a real DB/browser): meeting platform (LiveKit, dark room), AI assistants (policy, RAG, providers, conversations, chat page), ML registry for Colab models, security fixes, design system.
Never verified by the assistant: PostgreSQL migrations, DB-backed pytest, `npm run build`, real audio/video, a real LLM.
Next steps: 1) run `pip install -r requirements.txt`, `alembic upgrade head`, `pytest -v`, `npm install`, `npm run lint`, `npm run build` and send the errors; 2) two-browser meeting test (RUN_LOCALLY section 6); 3) `ollama pull` a model and test the assistant; 4) fix findings.
Rules: do not fake data/AI/predictions; Coordinator has no meetings and read-only marks; chat conversations are owner-only; keep decisions in docs/decision-log.md.
