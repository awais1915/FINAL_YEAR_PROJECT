import time
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import audit
from app.auth_microsoft import MicrosoftAuthProvider, MicrosoftNotConfigured
from app.auth_provider import LocalAuthProvider
from app.core.config import settings
from app.core.security import create_access_token
from app.db import get_db
from app.deps import get_current_user, require_roles
from app.models import Role, User

router = APIRouter(prefix="/api/auth", tags=["auth"])
provider = LocalAuthProvider()
microsoft = MicrosoftAuthProvider()

# Minimal in-memory brute-force guard (per process). Replace with a shared store if scaled out.
_FAILS: dict[str, list[float]] = defaultdict(list)
MAX_FAILS, WINDOW = 5, 15 * 60


def _throttle_key(request: Request, email: str) -> str:
    return f"{request.client.host if request.client else '?'}|{email.lower()}"


def _check_throttle(key: str) -> None:
    now = time.time()
    _FAILS[key] = [t for t in _FAILS[key] if now - t < WINDOW]
    if len(_FAILS[key]) >= MAX_FAILS:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many failed attempts. Try again later.")


class LoginIn(BaseModel):
    email: str
    password: str
    role: Role | None = None  # a request, never proof: the stored role decides


class DemoLoginIn(BaseModel):
    role: Role


class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    role: Role

    model_config = {"from_attributes": True}


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


def _require_demo_mode() -> None:
    if not settings.demo_auth_active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")


@router.get("/mode")
def auth_mode():
    """Public: tells the login page which options to show. Contains no credentials."""
    return {
        "mode": settings.auth_mode,
        "demo": settings.demo_auth_active,
        "microsoft_configured": settings.microsoft_configured,
        "env": settings.env,
        # Emails only (never passwords), and only while demo auth is active
        "demo_accounts": [{"role": r.value, "email": f"{r.value}@internsync.demo"} for r in Role]
        if settings.demo_auth_active else [],
    }


@router.post("/login", response_model=TokenOut)
def login(data: LoginIn, request: Request, db: Session = Depends(get_db)):
    _require_demo_mode()  # password login exists for demo mode only; Microsoft mode uses SSO
    key = _throttle_key(request, data.email)
    _check_throttle(key)
    user = provider.authenticate(db, data.email, data.password)
    if user is None:
        _FAILS[key].append(time.time())
        audit(db, None, "auth.login_failed", "user", None, {"email": data.email.lower()})
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    if data.role is not None and data.role != user.role:
        audit(db, user, "auth.role_mismatch", "user", user.id, {"requested": data.role.value})
        db.commit()
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"This account is not a {data.role.value} account")
    _FAILS.pop(key, None)
    audit(db, user, "auth.login", "user", user.id, {"mode": "demo"})
    db.commit()
    return TokenOut(access_token=create_access_token(user.id, user.role.value), user=user)


@router.post("/demo-login", response_model=TokenOut)
def demo_login(data: DemoLoginIn, db: Session = Depends(get_db)):
    """One-click demo sign-in for the three seeded demo accounts. Exists only when AUTH_MODE=demo."""
    _require_demo_mode()
    email = f"{data.role.value}@internsync.demo"
    user = db.scalar(select(User).where(User.email == email))
    if user is None or not user.is_active or user.role != data.role:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Demo account not seeded. Run: python -m app.seed")
    audit(db, user, "auth.demo_login", "user", user.id)
    db.commit()
    return TokenOut(access_token=create_access_token(user.id, user.role.value), user=user)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user


@router.get("/microsoft/status")
def microsoft_status():
    return {
        "configured": settings.microsoft_configured,
        "message": "Microsoft sign-in is pending CUST IT configuration." if not settings.microsoft_configured
        else "Configured, but the OIDC flow is not implemented yet.",
    }


@router.get("/microsoft/login")
def microsoft_login():
    try:
        return {"url": microsoft.login_url()}
    except MicrosoftNotConfigured as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e))
    except NotImplementedError as e:
        raise HTTPException(status.HTTP_501_NOT_IMPLEMENTED, str(e))


# Role-scoped probe endpoints used to verify RBAC
@router.get("/probe/student")
def probe_student(user: User = Depends(require_roles(Role.student))):
    return {"ok": True}


@router.get("/probe/supervisor")
def probe_supervisor(user: User = Depends(require_roles(Role.supervisor))):
    return {"ok": True}


@router.get("/probe/coordinator")
def probe_coordinator(user: User = Depends(require_roles(Role.coordinator))):
    return {"ok": True}
