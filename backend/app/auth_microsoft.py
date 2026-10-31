"""Microsoft Entra ID (university SSO) provider - architecture placeholder.

Intentionally kept separate from demo authentication so SSO can be added without touching it. NOT operational:
it needs CUST IT to provide MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET and MS_REDIRECT_URI.

Planned flow (to implement once credentials exist): authorization-code flow with PKCE -> backend exchanges the code
-> validates the ID token (signature via tenant JWKS, issuer, audience, tenant id, expiry) -> looks the identity up
in the approved roster (users.ms_oid / email) -> issues the same application session token as demo mode.
The role always comes from the users table, never from the token or the request.
"""
from app.core.config import settings


class MicrosoftNotConfigured(RuntimeError):
    pass


class MicrosoftAuthProvider:
    def ensure_configured(self) -> None:
        if not settings.microsoft_configured:
            raise MicrosoftNotConfigured(
                "Microsoft sign-in is not configured. Set MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET and "
                "MS_REDIRECT_URI (provided by CUST IT) and AUTH_MODE=microsoft."
            )

    def login_url(self) -> str:
        self.ensure_configured()
        raise NotImplementedError("Microsoft OIDC flow is not implemented yet")

