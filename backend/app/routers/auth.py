import time
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import audit
from app.auth_microsoft import MicrosoftAuthProvider, MicrosoftNotConfigured
from app.auth_provider import LocalAuthProvider
from app.core.config import settings
from app.core.security import create_access_token, hash_password, verify_password
from app.db import get_db
from app.deps import get_current_user, require_roles
from app.models import Role, User
from app.validation import clean_email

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
    email: str = Field(max_length=320)
    password: str = Field(min_length=1, max_length=128)
    role: Role | None = None  # a request, never proof: the stored role decides

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:  # trims, lower-cases and checks the format; never counted as a failed attempt
        return clean_email(v)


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


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)
    confirm_password: str | None = Field(None, max_length=128)  # when sent, it must match (the UI always sends it)

    @model_validator(mode="after")
    def _match(self):
        if self.confirm_password is not None and self.confirm_password != self.new_password:
            raise ValueError("New password and confirmation do not match.")
        return self


@router.post("/change-password")
def change_password(data: ChangePasswordIn, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Signed-in user changes their own password. Requires the current password; plaintext is never stored or logged."""
    if not user.password_hash:
        raise HTTPException(status.HTTP_409_CONFLICT, "This account signs in with Microsoft; change the password in your Microsoft account.")
    key = _throttle_key(request, f"pwchange:{user.id}")
    _check_throttle(key)
    if not verify_password(data.current_password, user.password_hash):
        _FAILS[key].append(time.time())
        audit(db, user, "auth.password_change_failed", "user", user.id)
        db.commit()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is incorrect.")
    if data.new_password == data.current_password:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "New password must be different from the current password.")
    if not (any(c.isalpha() for c in data.new_password) and any(c.isdigit() for c in data.new_password)):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "New password must contain at least one letter and one number.")
    user.password_hash = hash_password(data.new_password)
    _FAILS.pop(key, None)
    audit(db, user, "auth.password_changed", "user", user.id)
    db.commit()
    return {"ok": True, "message": "Password changed successfully."}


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
