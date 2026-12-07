"""Admin security boundary without loading the full runtime."""

import base64

import httpx
import pytest
from starlette.types import Receive, Scope, Send

from oh_my_molik.api.admin_access import AdminAccessMiddleware

TOKEN = "test-only-" + "a" * 40


async def application(scope: Scope, receive: Receive, send: Send) -> None:
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": b"ok"})


@pytest.mark.asyncio
async def test_requires_admin_token_but_keeps_liveness_public() -> None:
    app = AdminAccessMiddleware(application, token=TOKEN)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="https://omm.test"
    ) as client:
        for path in ("/admin", "/admin/api/status", "/admin/api/code/sessions"):
            rejected = await client.get(path)
            assert rejected.status_code == 401
            assert rejected.headers["cache-control"] == "no-store"
            assert "Basic" in rejected.headers["www-authenticate"]
        assert (await client.get("/health")).status_code == 200
        assert (await client.get("/v1/models")).status_code == 200
        assert (await client.get("/admin?token=" + TOKEN)).status_code == 401


@pytest.mark.asyncio
async def test_browser_basic_and_api_bearer_auth() -> None:
    app = AdminAccessMiddleware(application, token=TOKEN)
    basic = base64.b64encode(f"omm:{TOKEN}".encode()).decode()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="https://omm.test"
    ) as client:
        for authorization in (f"Bearer {TOKEN}", f"Basic {basic}"):
            response = await client.get(
                "/admin", headers={"Authorization": authorization}
            )
            assert response.status_code == 200
            assert response.headers["x-frame-options"] == "DENY"
            assert response.headers["referrer-policy"] == "no-referrer"
        wrong_user = base64.b64encode(f"other:{TOKEN}".encode()).decode()
        assert (
            await client.get("/admin", headers={"Authorization": f"Basic {wrong_user}"})
        ).status_code == 401
        assert (
            await client.get("/admin", headers={"Authorization": "Basic !!!"})
        ).status_code == 401
        assert (
            await client.get(
                "/admin",
                headers=[
                    ("Authorization", f"Bearer {TOKEN}"),
                    ("Authorization", f"Bearer {TOKEN}"),
                ],
            )
        ).status_code == 401


@pytest.mark.asyncio
async def test_blocks_cross_site_mutations_even_with_valid_credentials() -> None:
    app = AdminAccessMiddleware(application, token=TOKEN)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="https://omm.test"
    ) as client:
        headers = {"Authorization": f"Bearer {TOKEN}"}
        for origin in (
            "https://attacker.test",
            "null",
            "https://omm.test.attacker.test",
        ):
            assert (
                await client.post(
                    "/admin/api/code/sessions", headers=headers | {"Origin": origin}
                )
            ).status_code == 403
        assert (
            await client.post(
                "/admin/api/code/sessions",
                headers=headers | {"Origin": "https://omm.test"},
            )
        ).status_code == 200
        assert (
            await client.post(
                "/admin/api/code/sessions",
                headers=headers | {"Sec-Fetch-Site": "cross-site"},
            )
        ).status_code == 403
        assert (
            await client.post("/admin/api/code/sessions", headers=headers)
        ).status_code == 200


def test_rejects_weak_or_malformed_config_without_echoing_secret() -> None:
    for secret in ("freecc", "", "secret with spaces" * 4, "x" * 257):
        with pytest.raises(ValueError) as error:
            AdminAccessMiddleware(application, token=secret)
        assert secret not in str(error.value) or not secret


@pytest.mark.asyncio
async def test_legacy_local_mode_is_unchanged_when_not_configured() -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(
            app=AdminAccessMiddleware(application, token=None)
        ),
        base_url="http://localhost",
    ) as client:
        assert (await client.get("/admin")).status_code == 200


@pytest.mark.asyncio
async def test_future_admin_websocket_routes_cannot_bypass_guard() -> None:
    from starlette.types import Message

    messages: list[Message] = []

    async def receive() -> Message:
        return {"type": "websocket.connect"}

    async def send(message: Message) -> None:
        messages.append(message)

    await AdminAccessMiddleware(application, token=TOKEN)(
        {"type": "websocket", "path": "/admin/api/terminal"}, receive, send
    )
    assert messages == [{"type": "websocket.close", "code": 1008}]
