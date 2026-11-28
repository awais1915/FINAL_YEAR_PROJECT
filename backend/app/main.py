from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.core.config import settings
from app.db import engine
from app.ai.chatbot import router as chatbot_router
from app.routers import ai, auth, insights, integrations, opportunities, platform, portal, profile, supervision, workflow
from app.routers import academics, meetings, registration, tasks
from app.services.scheduler import lifespan

settings.validate_runtime()

app = FastAPI(title="Internship Placement System API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"
    if settings.env == "production":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


app.include_router(auth.router)
app.include_router(portal.router)
app.include_router(opportunities.router)
app.include_router(profile.router)
app.include_router(ai.router)
for _r in (workflow.router, supervision.router, platform.router, insights.router, integrations.router, registration.router, academics.router, tasks.router, meetings.router, chatbot_router.router):
    app.include_router(_r)


@app.get("/health")
def health():
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return {"status": "ok", "database": "connected", "auth_mode": settings.auth_mode, "env": settings.env}


@app.get("/health/live")
def live():
    """Liveness probe: does not touch the database."""
    return {"status": "alive"}
