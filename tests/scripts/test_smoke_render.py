"""Exercise the deployment verifier against bounded fixtures, never providers."""

import json
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import TYPE_CHECKING, cast

import pytest

from scripts import smoke_render

if TYPE_CHECKING:
    from typing import override
else:
    from collections.abc import Callable

    override = cast(Callable[[object], object], lambda method: method)

ADMIN = "test-admin-" + "a" * 40
READER = "test-reader-" + "b" * 40
ASSETS = Path(__file__).resolve().parents[2] / "src/oh_my_molik/api/admin_static"
PAGES = {
    "/admin/code": "index.html",
    "/admin/setup": "setup_center.html",
    "/admin/cloud-lab": "cloud_lab.html",
    "/admin/workflows": "workflow_preview.html",
}


class Fixture:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str | None]] = []
        self.overrides: dict[str, smoke_render.Reply] = {}

    def get(self, path: str, token: str | None = None) -> smoke_render.Reply:
        self.calls.append((path, token))
        if path in self.overrides and (token or path in {"/health", "/admin"}):
            return self.overrides[path]
        if path == "/health":
            return smoke_render.Reply(200, b'{"status":"healthy"}', {})
        if not token:
            return smoke_render.Reply(401, b"protected", {})
        headers = {"cache-control": "no-store", "x-frame-options": "DENY"}
        if token == READER and path != "/admin/api/status":
            return smoke_render.Reply(403, b"scope denied", headers)
        if path in PAGES:
            body = (
                (ASSETS / PAGES[path])
                .read_text()
                .replace("__FCC_VERSION__", "1.2.3")
                .encode()
            )
            return smoke_render.Reply(200, body, headers)
        if path.startswith("/admin/assets/1.2.3/"):
            name = path.rsplit("/", 1)[-1]
            content_type = (
                "text/javascript"
                if name.endswith(".js")
                else "text/css"
                if name.endswith(".css")
                else "image/svg+xml"
            )
            source = (
                ASSETS.parents[1] / "assets" / name
                if name == "app-icon.svg"
                else ASSETS / name
            )
            return smoke_render.Reply(
                200,
                source.read_bytes(),
                {**headers, "content-type": content_type},
            )
        payload: dict[str, dict[str, object]] = {
            "/admin/api/status": {},
            "/admin/api/workflows": {"execution_enabled": False},
            "/admin/api/code/bootstrap": {"available": True},
        }
        return smoke_render.Reply(200, json.dumps(payload[path]).encode(), headers)


@pytest.fixture
def deployment(monkeypatch: pytest.MonkeyPatch) -> Fixture:
    fixture = Fixture()

    def get(
        probe: smoke_render.Probe, path: str, token: str | None = None
    ) -> smoke_render.Reply:
        return fixture.get(path, token)

    monkeypatch.setattr(smoke_render.Probe, "get", get)
    return fixture


def test_full_read_only_smoke_covers_real_workspace_markup_and_assets(
    deployment: Fixture,
) -> None:
    smoke_render.verify("https://omm.example", ADMIN, READER, wait_seconds=0)
    assert all(path.startswith("/") for path, _ in deployment.calls)
    assert any(
        path.endswith("/code_workflow_picker.js") and token == ADMIN
        for path, token in deployment.calls
    )
    assert any(
        path.endswith("/workflow_preview_client.js") and token == ADMIN
        for path, token in deployment.calls
    )
    assert not any("prepare" in path or "turns" in path for path, _ in deployment.calls)


@pytest.mark.parametrize(
    "url",
    [
        "http://remote.example",
        "https://user:secret@omm.example",
        "https://omm.example/path",
        "https://omm.example?token=secret",
        "https://omm.example#secret",
        "ftp://omm.example",
        "//omm.example",
    ],
)
def test_credentials_only_go_to_root_https_origins(url: str) -> None:
    with pytest.raises(smoke_render.SmokeFailure):
        smoke_render.origin(url)


def test_broken_health_and_unprotected_admin_fail_closed(deployment: Fixture) -> None:
    deployment.overrides["/health"] = smoke_render.Reply(
        200, b'{"status":"starting"}', {}
    )
    with pytest.raises(smoke_render.SmokeFailure, match="liveness"):
        smoke_render.verify("http://127.0.0.1", ADMIN, wait_seconds=0)
    deployment.overrides.clear()
    deployment.overrides["/admin"] = smoke_render.Reply(200, b"private upstream", {})
    with pytest.raises(smoke_render.SmokeFailure, match="401"):
        smoke_render.verify("http://127.0.0.1", ADMIN, wait_seconds=0)


def test_external_asset_is_rejected_before_credentials_can_leave_origin(
    deployment: Fixture,
) -> None:
    deployment.overrides["/admin/code"] = smoke_render.Reply(
        200,
        b'<script src="https://other.example/steal.js"></script>',
        {"x-frame-options": "DENY"},
    )
    with pytest.raises(smoke_render.SmokeFailure, match="non-local"):
        smoke_render.verify("https://omm.example", ADMIN, wait_seconds=0)
    assert not any("other.example" in path for path, _ in deployment.calls)


def test_wrong_asset_type_and_missing_coding_runtime_are_not_success(
    deployment: Fixture,
) -> None:
    deployment.overrides["/admin/assets/1.2.3/code_sessions.js"] = smoke_render.Reply(
        200, b"not JavaScript", {"content-type": "text/html"}
    )
    with pytest.raises(smoke_render.SmokeFailure, match="content type"):
        smoke_render.verify("https://omm.example", ADMIN, wait_seconds=0)
    deployment.overrides.clear()
    deployment.overrides["/admin/api/code/bootstrap"] = smoke_render.Reply(
        200, b'{"available":false}', {}
    )
    with pytest.raises(smoke_render.SmokeFailure, match="runtime/storage"):
        smoke_render.verify("https://omm.example", ADMIN, wait_seconds=0)


def test_json_requires_an_object() -> None:
    for body in (b"[]", b"null", b"not json", b"\xff"):
        with pytest.raises(smoke_render.SmokeFailure):
            smoke_render.Reply(200, body, {}).as_object()


@pytest.fixture
def local_server() -> Iterator[tuple[str, list[str]]]:
    paths: list[str] = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            paths.append(self.path)
            self.send_response(302 if self.path == "/redirect" else 200)
            self.send_header("Location", "/must-not-follow")
            self.end_headers()
            self.wfile.write(
                b"x" * (smoke_render.MAX_RESPONSE_BYTES + 1)
                if self.path == "/oversized"
                else b"test"
            )

        @override
        def log_message(self, format: str, *args: object) -> None:
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}", paths
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


def test_real_http_probe_never_follows_redirect_with_credential(
    local_server: tuple[str, list[str]],
) -> None:
    url, paths = local_server
    reply = smoke_render.Probe(url).get("/redirect", ADMIN)
    assert reply.status == 302
    assert paths == ["/redirect"]


def test_real_http_probe_caps_response(local_server: tuple[str, list[str]]) -> None:
    url, _ = local_server
    with pytest.raises(smoke_render.SmokeFailure, match="size limit"):
        smoke_render.Probe(url).get("/oversized", ADMIN)
