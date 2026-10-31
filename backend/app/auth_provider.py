"""Pluggable authentication providers.

LocalAuthProvider is for development/demo only. A Microsoft Entra (OIDC) provider is NOT
implemented: it requires tenant/client credentials issued by CUST IT.
"""
from typing import Protocol

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import verify_password
from app.models import User


class AuthProvider(Protocol):
    def authenticate(self, db: Session, email: str, password: str) -> User | None: ...


class LocalAuthProvider:
    def authenticate(self, db: Session, email: str, password: str) -> User | None:
        user = db.scalar(select(User).where(User.email == email.lower()))
        if user is None or not user.is_active or not user.password_hash:
            return None
        return user if verify_password(password, user.password_hash) else None

