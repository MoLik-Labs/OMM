"""Explicit admin credential boundary, independent of model proxy credentials.

Compatibility mode is unchanged when token=None. A public deployment must set
OMM_ADMIN_TOKEN and terminate TLS at a trusted ingress; this is not a sandbox,
rate limiter or multi-user identity system. Tokens never come from query strings.
"""

import base64
import secrets
from urllib.parse import urlsplit

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from oh_my_molik.application.admin_credentials import validate_admin_token

_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


class AdminAccessMiddleware:
    def __init__(self, app: ASGIApp, *, token: str | None) -> None:
        validate_admin_token(token)
        self._app = app
        self._token = token.encode("ascii") if token is not None else None

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        path: str = scope.get("path", "")
        if self._token is None or not (path == "/admin" or path.startswith("/admin/")):
            await self._app(scope, receive, send)
            return
        # WebSocket authentication/ownership will be designed with the PTY
        # transport. Do not let a future route bypass the HTTP credential guard.
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        if scope["type"] != "http":
            await self._app(scope, receive, send)
            return
        headers: list[tuple[bytes, bytes]] = scope.get("headers", [])
        credentials = [
            value for key, value in headers if key.lower() == b"authorization"
        ]
        if len(credentials) != 1 or not self._matches(credentials[0]):
            await self._reject(send, 401)
            return
        method: str = scope.get("method", "GET")
        if method not in _SAFE_METHODS and not self._same_origin(headers):
            await self._reject(send, 403)
            return

        async def guarded_send(message: Message) -> None:
            if message["type"] == "http.response.start":
                message = dict(message)
                existing: list[tuple[bytes, bytes]] = message.get("headers", [])
                protected = {
                    b"cache-control",
                    b"x-content-type-options",
                    b"x-frame-options",
                    b"referrer-policy",
                }
                message["headers"] = [
                    (key, value)
                    for key, value in existing
                    if key.lower() not in protected
                ] + [
                    (b"cache-control", b"no-store"),
                    (b"x-content-type-options", b"nosniff"),
                    (b"x-frame-options", b"DENY"),
                    (b"referrer-policy", b"no-referrer"),
                ]
            await send(message)

        await self._app(scope, receive, guarded_send)

    def _matches(self, credential: bytes) -> bool:
        assert self._token is not None
        if len(credential) > 1024:
            return False
        parts = credential.split()
        if len(parts) != 2:
            return False
        scheme, value = parts
        if scheme.lower() == b"basic":
            try:
                decoded = base64.b64decode(value, validate=True)
            except ValueError:
                return False
            user, separator, value = decoded.partition(b":")
            if user != b"omm" or not separator:
                return False
        elif scheme.lower() != b"bearer":
            return False
        return secrets.compare_digest(value, self._token)

    @staticmethod
    def _same_origin(headers: list[tuple[bytes, bytes]]) -> bool:
        origins = [value for key, value in headers if key.lower() == b"origin"]
        sites = [value for key, value in headers if key.lower() == b"sec-fetch-site"]
        if any(value.lower() == b"cross-site" for value in sites) or len(origins) > 1:
            return False
        if not origins:
            # Non-browser API clients may omit Origin. Authentication still
            # applies; browser cross-site mutations carry Origin/Fetch Metadata.
            return True
        hosts = [value for key, value in headers if key.lower() == b"host"]
        if len(hosts) != 1:
            return False
        try:
            origin = urlsplit(origins[0].decode("ascii"))
            return (
                origin.scheme in {"http", "https"}
                and origin.username is None
                and origin.password is None
                and not origin.path
                and not origin.query
                and not origin.fragment
                and origin.netloc.lower() == hosts[0].decode("ascii").lower()
            )
        except ValueError:
            return False

    @staticmethod
    async def _reject(send: Send, status: int) -> None:
        headers = [
            (b"content-type", b"application/json"),
            (b"cache-control", b"no-store"),
            (b"x-content-type-options", b"nosniff"),
        ]
        if status == 401:
            headers.append(
                (
                    b"www-authenticate",
                    b'Basic realm="Oh My Molik Admin", charset="UTF-8"',
                )
            )
        await send(
            {"type": "http.response.start", "status": status, "headers": headers}
        )
        await send(
            {
                "type": "http.response.body",
                "body": b'{"detail":"Admin authentication required"}'
                if status == 401
                else b'{"detail":"Cross-site admin mutation rejected"}',
            }
        )
