# Known issues and limitations

| # | Issue | Impact | Plan |
|---|-------|--------|------|
| K1 | Migrations 0004-0008 were never run on PostgreSQL (0007 builds tables from the model definitions) | First `alembic upgrade head` may fail | Run on laptop; send me the error |
| K2 | Frontend never built with Vite and never opened in a browser; type-checked only against stubbed typings | Possible real type/runtime/layout errors | `npm run build`, then walk the checklist |
| K3 | All DB-backed pytest suites (about 50 tests) unexecuted; SQLAlchemy queries in the new routers are unrun | Likely a few query/validation bugs | `pytest -v`, send failures |
| K4 | CV extraction is rule-based; scanned PDFs unsupported (no OCR) | Skills may be missed; student review step compensates | Optional OCR later |
| K5 | BGE/MiniLM comparison not run; evaluation is TF-IDF on a small synthetic set | Model choice unproven | `python -m app.ai.run_evaluation` on laptop |
| K6 | Microsoft SSO not operational | Demo login only | Needs CUST Entra app registration |
| K7 | No email delivery; notifications are in-app only | Users must open the app | Graph/SMTP integration later |
| K8 | Jobicy endpoint/response format unverified offline; sync is manual or CLI/Task Scheduler | Connector may need field fixes | Test live on laptop; read provider terms first |
| K9 | No malware scanning of uploads | Deployment requirement | ClamAV in production |
| K10 | Logs/reports require a VERIFIED placement (config-free rule) | Demo needs the full placement flow first | Follow the demo script |
| K11 | Eligibility thresholds (CGPA, credit hours) unset: checks skipped | Import cannot flag ineligible students | Coordinator sets them in Settings once CUST confirms |
| K12 | Marks scale per component is entered freely (obtained/maximum); raw-to-weighted rule is proportional | SRS conflict G-05 unresolved | Confirm with CUST |
| K13 | Frontend uses window.confirm/prompt for confirmations | Functional but plain | Replace with modal component later |
