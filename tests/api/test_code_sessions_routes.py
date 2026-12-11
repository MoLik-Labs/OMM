import asyncio
import uuid
from pathlib import Path

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from fastapi.routing import APIRoute

from oh_my_molik.api.dependencies import app_services
from oh_my_molik.application.code_sessions import CodeService
from oh_my_molik.application.errors import ApplicationUnavailableError
from oh_my_molik.runtime.code_sessions_sqlite import SQLiteCodeStore
from tests.api.support import create_test_app, runtime_for_app
from tests.code_sessions_support import CodexPackets, FakeHarness, close_code_database
from tests.fixture_types import DatabaseFactory
from tests.wire_payload import (
    array_payload,
    int_payload,
    object_array,
    object_payload,
    response_object,
    response_payload,
    string_payload,
)


@pytest_asyncio.fixture
async def code_api(database_factory: DatabaseFactory, tmp_path: Path):
    harness = FakeHarness()
    code = CodeService(
        SQLiteCodeStore(database_factory(tmp_path / "code.db", tmp_path / "code.lock")),
        harness,
    )
    await code.start()
    app = create_test_app(code=code)
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1"
        ) as client:
            yield client, code, harness, tmp_path, app
    finally:
        await code.close()
        await close_code_database(code)
        await runtime_for_app(app).close()


async def create_session(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
):
    client, _, _, folder, _ = code_api
    response = await client.post(
        "/admin/api/code/sessions",
        json={"session_id": str(uuid.uuid4()), "cwd": str(folder), "harness": "codex"},
    )
    assert response.status_code == 201
    return response_payload(response)


@pytest.mark.asyncio
async def test_detail_exposes_child_review_liveness_without_native_source(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
) -> None:
    client, code, harness, _, _ = code_api
    session = await create_session(code_api)
    path = f"/admin/api/code/sessions/{session['id']}"
    await code.send(
        session["id"],
        str(uuid.uuid4()),
        session["revision"],
        "Delegate",
        expected_epoch=code.epoch,
    )
    await asyncio.wait_for(harness.started.wait(), 3)
    connection = harness.connections[0]
    packets = CodexPackets(connection)
    await packets.spawn()
    await packets.review()
    await connection.finish("turn-1")
    detail = response_object(await client.get(path))
    review = array_payload(detail["items"])[-1]
    assert detail.get("active_review_ids") == [object_payload(review)["id"]]
    assert object_payload(review)["kind"] == "subagent_auto_review"
    assert (
        not {"raw", "native_turn_id", "native_item_id", "generation"}
        & object_payload(review).keys()
    )
    await connection.close()
    closed = response_object(await client.get(path))
    assert closed["active_review_ids"] == []
    assert closed["items"] == detail["items"]


@pytest.mark.asyncio
async def test_mode_is_saved_but_native_defaults_stay_private(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
) -> None:
    client, code, harness, _, _ = code_api
    harness.configurations["other/vendor/model"] = "other"
    session = await create_session(code_api)
    path = f"/admin/api/code/sessions/{session['id']}"
    changed = await client.patch(
        path,
        json={
            "expected_revision": session["revision"],
            "mode": "auto_review",
            "model": "other/vendor/model",
        },
    )
    assert changed.status_code == 200
    assert response_object(changed)["mode"] == "auto_review"
    assert response_object(changed)["provider_id"] == "other"
    assert response_object(changed)["model_name"] == "vendor/model"
    for mode in (None, "plan", "never"):
        rejected = await client.patch(
            path,
            json={
                "expected_revision": response_object(changed)["revision"],
                "mode": mode,
            },
        )
        assert rejected.status_code == 422
    await code.send(
        session["id"],
        str(uuid.uuid4()),
        int_payload(response_object(changed)["revision"]),
        "hello",
        expected_epoch=code.epoch,
    )
    await asyncio.wait_for(harness.started.wait(), 3)
    detail = response_object(await client.get(path))
    assert object_payload(detail["run"])["mode"] == "auto_review"
    assert "native_permission_defaults" not in object_payload(detail["session"])
    assert (await code.get_detail(session["id"])).session.native_permission_defaults
    rejected = await client.patch(
        path,
        json={
            "expected_revision": object_payload(detail["session"])["revision"],
            "native_permission_defaults": {},
        },
    )
    assert rejected.status_code == 422


@pytest.mark.asyncio
async def test_code_library_has_one_harness_and_no_native_work_on_open(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
) -> None:
    client, _, harness, _, _ = code_api
    bootstrap = await client.get("/admin/api/code/bootstrap")
    assert response_object(bootstrap)["harnesses"] == [{"id": "codex", "name": "Codex"}]
    discovery = response_object(bootstrap)
    entries = object_array(discovery["harness_catalog"])
    assert [entry["id"] for entry in entries if entry["browser_sessions"]] == ["codex"]
    assert object_payload(discovery["workspace"])["scope"] == "execution_host"
    session = await create_session(code_api)
    detail = await client.get(f"/admin/api/code/sessions/{session['id']}")
    assert detail.status_code == 200
    assert detail.headers["cache-control"] == "no-store"
    assert response_object(detail)["items"] == []
    assert harness.connections == []
    page = await client.get(f"/admin/code/{session['id']}")
    assert page.status_code == 200


@pytest.mark.asyncio
async def test_context_usage_and_raw_provider_capacity_are_public_session_state(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
) -> None:
    client, code, harness, _, _ = code_api
    harness.context_windows[harness.model] = 100_000
    harness.configurations["unknown/model"] = "unknown"
    bootstrap = response_object(await client.get("/admin/api/code/bootstrap"))
    models = {
        object_payload(model)["id"]: model
        for model in array_payload(bootstrap["models"])
    }
    assert object_payload(models[harness.model])["context_window_tokens"] == 100_000
    assert object_payload(models["unknown/model"])["context_window_tokens"] is None

    session = await create_session(code_api)
    assert session["context_used_tokens"] is None
    await code.send(
        session["id"],
        str(uuid.uuid4()),
        session["revision"],
        "hello",
        expected_epoch=code.epoch,
    )
    await harness.started.wait()
    await harness.connections[0].context_usage("turn-1", 12_438)

    detail = response_object(
        await client.get(f"/admin/api/code/sessions/{session['id']}")
    )
    assert object_payload(detail["session"])["context_used_tokens"] == 12_438
    library = response_object(await client.get("/admin/api/code/sessions"))
    assert object_array(library["sessions"])[0]["context_used_tokens"] == 12_438


@pytest.mark.asyncio
async def test_http_send_competition_and_safe_item_projection(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
) -> None:
    client, code, harness, _, _ = code_api
    session = await create_session(code_api)
    path = f"/admin/api/code/sessions/{session['id']}"
    responses = await asyncio.gather(
        *(
            client.post(
                path + "/turns",
                json={
                    "operation_id": str(uuid.uuid4()),
                    "expected_revision": session["revision"],
                    "expected_epoch": code.epoch,
                    "text": text,
                },
            )
            for text in ("one", "two")
        )
    )
    assert sorted(response.status_code for response in responses) == [202, 409]
    await harness.started.wait()
    await harness.connections[0].text(
        "turn-1", "answer", "**safe** <script>bad()</script>", complete=True
    )
    await harness.connections[0].finish("turn-1")
    detail = response_object(await client.get(path))
    item = array_payload(detail["items"])[-1]
    assert "<strong>safe</strong>" in string_payload(object_payload(item)["html"])
    assert "<script>" not in string_payload(object_payload(item)["html"])
    assert "raw" not in object_payload(item)
    assert object_payload(detail["run"])["status"] == "completed"


@pytest.mark.asyncio
async def test_code_commands_reject_unplanned_fields_and_other_harnesses(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
) -> None:
    client, code, _, folder, _ = code_api
    response = await client.post(
        "/admin/api/code/sessions",
        json={"session_id": str(uuid.uuid4()), "cwd": str(folder), "harness": "cline"},
    )
    assert response.status_code == 422
    session = await create_session(code_api)
    response = await client.post(
        f"/admin/api/code/sessions/{session['id']}/turns",
        json={
            "operation_id": str(uuid.uuid4()),
            "expected_revision": session["revision"],
            "expected_epoch": code.epoch,
            "text": "hi",
            "model": "override",
        },
    )
    assert response.status_code == 422


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "headers",
    [
        {"host": "fcc.example.trycloudflare.com"},
        {"origin": "https://fcc.example.trycloudflare.com"},
    ],
)
async def test_code_routes_accept_tunnel_clients(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
    headers: dict[str, str],
) -> None:
    from oh_my_molik.api.code_sessions_routes import router as code_router

    client, _, harness, _, _ = code_api
    for path in (
        "/admin/code",
        "/admin/api/code/bootstrap",
        "/admin/api/code/sessions",
    ):
        response = await client.get(path, headers=headers)
        assert response.status_code == 200
    # The SSE route shares the same router, which no longer carries the
    # loopback dependency, so tunnel clients are not rejected there either.
    events_route = next(
        route
        for route in code_router.routes
        if getattr(route, "path", "") == "/admin/api/code/events"
    )
    assert not code_router.dependencies
    assert isinstance(events_route, APIRoute)
    assert not events_route.dependencies
    assert harness.connections == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "origin",
    [
        "https://fcc.example.trycloudflare.com",
        "https://fcc.example.ngrok.app",
        "https://fcc.example.ts.net",
    ],
)
async def test_remote_clients_can_create_and_read_code_sessions(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
    origin: str,
) -> None:
    _, _, harness, folder, app = code_api
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app, client=("203.0.113.10", 54321)),
        base_url=origin,
        headers={"Origin": origin, "X-Forwarded-Proto": "https"},
    ) as remote:
        bootstrap = await remote.get("/admin/api/code/bootstrap")
        assert bootstrap.status_code == 200
        response = await remote.post(
            "/admin/api/code/sessions",
            json={
                "session_id": str(uuid.uuid4()),
                "cwd": str(folder),
                "harness": "codex",
            },
        )
        assert response.status_code == 201
        session = response_object(response)
        detail = await remote.get(f"/admin/api/code/sessions/{session['id']}")
        assert detail.status_code == 200
        assert detail.headers["cache-control"] == "no-store"
        assert harness.connections == []


@pytest.mark.asyncio
@pytest.mark.parametrize("cancelled", [False, True])
async def test_folder_selection_only_returns_to_requesting_form(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
    monkeypatch: pytest.MonkeyPatch,
    cancelled: bool,
) -> None:
    client, _, harness, folder, app = code_api
    selected = None if cancelled else str(folder)
    hints = []

    async def pick(initial_path: str):
        hints.append(initial_path)
        return selected

    monkeypatch.setattr(app_services(app).admin, "pick_folder", pick)
    response = await client.post(
        "/admin/api/code/folder-picker", json={"initial_path": str(folder)}
    )
    assert response.status_code == 200
    assert response_payload(response) == {"path": selected}
    assert response.headers["cache-control"] == "no-store"
    assert hints == [str(folder)]
    assert (
        response_object(await client.get("/admin/api/code/sessions"))["sessions"] == []
    )
    assert harness.connections == []


@pytest.mark.asyncio
async def test_folder_picker_errors_use_admin_detail(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _, _, _, app = code_api

    async def pick(_initial_path):
        raise ApplicationUnavailableError("A folder picker is already open")

    monkeypatch.setattr(app_services(app).admin, "pick_folder", pick)
    response = await client.post("/admin/api/code/folder-picker", json={})
    assert response.status_code == 503
    assert response_payload(response) == {"detail": "A folder picker is already open"}


@pytest.mark.asyncio
async def test_folder_picker_only_opens_on_an_explicit_post(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _, _, _, app = code_api

    async def unexpected(_initial_path):
        pytest.fail("A passive or malformed request opened a dialog")

    monkeypatch.setattr(app_services(app).admin, "pick_folder", unexpected)
    for payload in ({"initial_path": "x" * 4097}, {"other": True}):
        response = await client.post("/admin/api/code/folder-picker", json=payload)
        assert response.status_code == 422
    assert (await client.get("/admin/api/code/folder-picker")).status_code == 405
    assert (await client.get("/admin/code")).status_code == 200
    assert (await client.get("/admin/api/code/bootstrap")).status_code == 200


@pytest.mark.asyncio
async def test_workspace_upload_returns_real_path_and_never_overwrites(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
) -> None:
    client, _, _, folder, _ = code_api
    session = await create_session(code_api)
    url = f"/admin/api/code/sessions/{session['id']}/files"
    first = await client.post(url, params={"name": "sample.py"}, content=b"print(1)")
    assert first.status_code == 201
    path = string_payload(response_object(first)["path"])
    assert (folder / path).read_bytes() == b"print(1)"
    second = await client.post(url, params={"name": "sample.py"}, content=b"print(2)")
    assert second.status_code == 201
    assert string_payload(response_object(second)["path"]) != path
    assert (folder / path).read_bytes() == b"print(1)"
    rejected = await client.post(url, params={"name": "../escape.py"}, content=b"bad")
    assert rejected.status_code == 400


@pytest.mark.asyncio
async def test_workspace_upload_is_bounded(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
) -> None:
    client, _, _, _, _ = code_api
    session = await create_session(code_api)
    response = await client.post(
        f"/admin/api/code/sessions/{session['id']}/files",
        params={"name": "large.bin"},
        content=b"x" * (8 * 1024 * 1024 + 1),
    )
    assert response.status_code == 413


@pytest.mark.asyncio
async def test_workspace_browse_edit_and_conflict(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
) -> None:
    client, _, _, folder, _ = code_api
    (folder / "hello.txt").write_text("before", encoding="utf-8")
    session = await create_session(code_api)
    base = f"/admin/api/code/sessions/{session['id']}/workspace"
    listing = await client.get(base)
    assert listing.status_code == 200
    assert any(
        entry["name"] == "hello.txt"
        for entry in object_array(response_object(listing)["entries"])
    )
    opened = await client.get(f"{base}/file", params={"path": "hello.txt"})
    assert opened.status_code == 200
    original = response_object(opened)
    payload = {
        "path": "hello.txt",
        "content": "after",
        "expected_revision": original["revision"],
    }
    saved = await client.put(f"{base}/file", json=payload)
    assert saved.status_code == 200
    assert (folder / "hello.txt").read_text() == "after"
    stale = await client.put(f"{base}/file", json=payload | {"content": "stale"})
    assert stale.status_code == 409
    escaped = await client.get(f"{base}/file", params={"path": "../hello.txt"})
    assert escaped.status_code == 400


@pytest.mark.asyncio
async def test_workspace_save_is_blocked_while_session_runs(
    code_api: tuple[httpx.AsyncClient, CodeService, FakeHarness, Path, FastAPI],
) -> None:
    client, code, harness, folder, _ = code_api
    (folder / "busy.txt").write_text("before", encoding="utf-8")
    session = await create_session(code_api)
    base = f"/admin/api/code/sessions/{session['id']}"
    opened = response_object(
        await client.get(f"{base}/workspace/file", params={"path": "busy.txt"})
    )
    run = await code.send(
        string_payload(session["id"]),
        str(uuid.uuid4()),
        int_payload(session["revision"]),
        "Work",
        expected_epoch=code.epoch,
    )
    await asyncio.wait_for(harness.wait_inputs(1), 5)
    blocked = await client.put(
        f"{base}/workspace/file",
        json={
            "path": "busy.txt",
            "content": "must not write",
            "expected_revision": opened["revision"],
        },
    )
    assert blocked.status_code == 409
    assert (folder / "busy.txt").read_text() == "before"
    await code.stop(string_payload(session["id"]), run.id)
