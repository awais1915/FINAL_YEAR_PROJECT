# Deploying InternSync on Vercel

InternSync is deployed as **one Vercel project with two services** (Vercel Services, currently in Beta):

| Service | Folder | Public path |
|---|---|---|
| `frontend` (React + Vite) | `frontend/` | everything except the paths below |
| `backend` (FastAPI) | `backend/` (entry `backend/main.py`) | `/api/*`, `/health`, `/health/live` |

Because both share one domain, the frontend calls the API with relative URLs. **Do not set `VITE_API_URL`.**

The database is a hosted PostgreSQL (Neon, added from the Vercel Marketplace).

## 1. Create the project

1. Sign in at vercel.com with GitHub.
2. Add New → Project → import `awais1915/FINAL_YEAR_PROJECT`.
3. Keep **Root Directory** = repository root. `vercel.json` defines the two services.
4. Deploy. The first deploy may fail until the database and variables below are set; that is expected.

## 2. Add the database

1. In the project, open Storage → Create → **Neon (Postgres)** (free plan) and connect it to the project.
2. Neon adds `DATABASE_URL` to the project.
3. Copy its value into a new variable named **`DATABASE_URL_OVERRIDE`** (that is the name the backend reads).

## 3. Environment variables (Project → Settings → Environment Variables)

| Name | Value |
|---|---|
| `DATABASE_URL_OVERRIDE` | Neon connection string (pooled), from step 2 |
| `ENV` | `staging` |
| `AUTH_MODE` | `demo` |
| `DEMO_AUTH_STAGING_ENABLED` | `true` |
| `JWT_SECRET` | a new random value, at least 32 characters. Generate it on your PC: `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
| `CORS_ORIGINS` | `https://<your-project>.vercel.app` |
| `UPLOAD_DIR` | `/tmp/storage` |
| `AI_MODEL` | `tfidf` |
| `JOOBLE_API_KEY` | optional, only if you use Jooble sync |

Never commit these values to Git. After changing variables, use Deployments → … → **Redeploy**.

## 4. Put data in the database

**Option A: copy your local database.** Run this in CMD on your PC. Each command asks for the local Postgres password; type it there, not in any chat.

```
pg_dump -h localhost -U postgres --no-owner --no-acl -Fc -f internsync.dump internship_placement
pg_restore --no-owner --no-acl -d "<Neon connection string, unpooled>" internsync.dump
```

`pg_restore` needs PostgreSQL client tools of the same or newer major version than Neon's server. Uploaded CV files from `backend\storage` are **not** copied; only database rows are.

**Option B: fresh demo data.** In CMD, inside `backend` with the venv active:

```
set DATABASE_URL_OVERRIDE=<Neon connection string, unpooled>
alembic upgrade head
python -m app.seed
python -m app.seed_samples
```

## 5. Check

- `https://<your-project>.vercel.app/health` should show `"database": "connected"`.
- Then open the site and sign in.

## Known limits on Vercel

- **Meetings (LiveKit)** need a separate always-on media server, so they do not run on Vercel. The meetings page shows "Meeting server is offline".
- **Uploaded files** (CVs, attachments) go to `/tmp` and disappear when the function restarts. Permanent uploads need object storage (for example Vercel Blob); that is a code change not yet made.
- The **in-process sync scheduler** does not run on serverless. Run sync manually, or later add a Vercel Cron/Schedule.
- **Privacy:** demo mode has one-click sign-in. Anyone with the URL can enter as a coordinator. If the database holds real student data, keep the URL private or turn on Deployment Protection.
