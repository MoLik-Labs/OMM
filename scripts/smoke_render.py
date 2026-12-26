"""Read-only deployment smoke: no inference, uploads, writes or provider credentials.

Use OMM_ADMIN_TOKEN (and optionally OMM_READ_TOKEN) from the environment, never
from command arguments. Redirects are deliberately not followed with credentials.
This checks serving/auth/coding discovery, not real model execution or persistence.
"""

import argparse
import http.client
import json
import os
import re
import sys
import time
from dataclasses import dataclass
from urllib.parse import urlsplit

MAX_RESPONSE_BYTES = 2 * 1024 * 1024
ASSET_PATH = re.compile(
    r"/admin/assets/[a-zA-Z0-9.+_-]{1,128}/[a-zA-Z0-9_.-]+\.(?:js|css|svg)"
)


class SmokeFailure(Exception):
    """A safe, local diagnostic; never contains a response body or credential."""


@dataclass(frozen=True)
class Reply:
    status: int
    body: bytes
    headers: dict[str, str]

    def as_object(self) -> dict[str, object]:
        try:
            value: object = json.loads(self.body)
        except ValueError as exc:
            raise SmokeFailure("Expected a valid JSON object") from exc
        if not isinstance(value, dict):
            raise SmokeFailure("Expected a JSON object")
        return {str(key): item for key, item in value.items()}


def origin(value: str) -> tuple[str, str, int | None]:
    parsed = urlsplit(value)
    if (
        not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or parsed.path not in {"", "/"}
        or parsed.query
        or parsed.fragment
        or parsed.scheme not in {"http", "https"}
        or (
            parsed.scheme == "http"
            and parsed.hostname not in {"127.0.0.1", "localhost", "::1"}
        )
    ):
        raise SmokeFailure(
            "Use a root HTTPS origin (HTTP is allowed only for loopback CI)"
        )
    try:
        port = parsed.port
    except ValueError as exc:
        raise SmokeFailure("Invalid service port") from exc
    return parsed.scheme, parsed.hostname, port


class Probe:
    def __init__(self, base_url: str):
        self.scheme, self.host, self.port = origin(base_url)

    def get(self, path: str, token: str | None = None) -> Reply:
        if (
            not path.startswith("/")
            or path.startswith("//")
            or "\r" in path
            or "\n" in path
        ):
            raise SmokeFailure("Invalid local probe path")
        connection_type = (
            http.client.HTTPSConnection
            if self.scheme == "https"
            else http.client.HTTPConnection
        )
        connection = connection_type(self.host, self.port, timeout=5)
        headers = {"Accept": "*/*"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        try:
            connection.request("GET", path, headers=headers)
            response = connection.getresponse()
            body = response.read(MAX_RESPONSE_BYTES + 1)
            if len(body) > MAX_RESPONSE_BYTES:
                raise SmokeFailure("Probe response exceeded the size limit")
            return Reply(
                response.status,
                body,
                {key.lower(): value for key, value in response.getheaders()},
            )
        finally:
            connection.close()


def require(condition: bool, message: str) -> None:
    if not condition:
        raise SmokeFailure(message)


def verify(
    base_url: str,
    admin_token: str,
    read_token: str | None = None,
    wait_seconds: float = 90,
) -> None:
    require(bool(admin_token), "OMM_ADMIN_TOKEN must be set in the environment")
    probe = Probe(base_url)
    deadline = time.monotonic() + wait_seconds
    while True:
        try:
            health = probe.get("/health")
            if health.status == 200 and health.as_object() == {"status": "healthy"}:
                break
        except (OSError, http.client.HTTPException, SmokeFailure) as _error:
            pass
        if time.monotonic() >= deadline:
            raise SmokeFailure(
                "Public liveness did not become healthy before the deadline"
            )
        time.sleep(min(1, max(0, deadline - time.monotonic())))
    for path in (
        "/admin",
        "/admin/api/status",
        "/admin/api/code/bootstrap",
        "/v1/models",
    ):
        require(
            probe.get(path).status == 401,
            "Unauthenticated Admin/model API must return 401",
        )
    status = probe.get("/admin/api/status", admin_token)
    require(status.status == 200, "Admin credential was not accepted")
    require(
        status.headers.get("cache-control") == "no-store",
        "Protected responses must not be cached",
    )
    assets: set[str] = set()
    for path in ("/admin/code", "/admin/setup", "/admin/cloud-lab", "/admin/workflows"):
        page = probe.get(path, admin_token)
        require(page.status == 200, "A workspace page is unavailable")
        require(
            page.headers.get("x-frame-options") == "DENY",
            "Admin framing protection is missing",
        )
        try:
            html = page.body.decode("utf-8", errors="strict")
        except UnicodeError as exc:
            raise SmokeFailure("Workspace page is not valid UTF-8") from exc
        references = re.finditer(r'<(?:script|link)\b[^>]+(?:src|href)="([^"]+)"', html)
        require(bool(references), "Workspace page has no versioned assets")
        for match in references:
            asset = match.group(1)
            require(
                ASSET_PATH.fullmatch(asset) is not None,
                "Unexpected/non-local workspace asset reference",
            )
            assets.add(asset)
    names = {asset.rsplit("/", 1)[-1] for asset in assets}
    require(
        {
            "code_sessions.js",
            "code_session_state.js",
            "code_workflow_picker.js",
            "workspace.css",
        }
        <= names,
        "Required coding/workspace assets are missing",
    )
    for asset in tuple(assets):
        if asset.endswith("/workflow_preview.js"):
            assets.add(
                asset.removesuffix("workflow_preview.js") + "workflow_preview_client.js"
            )
    for asset in sorted(assets):
        require(
            probe.get(asset).status == 401,
            "Static Admin assets must require authentication",
        )
        reply = probe.get(asset, admin_token)
        require(
            reply.status == 200 and bool(reply.body),
            "A versioned workspace asset is unavailable",
        )
        expected = (
            "javascript"
            if asset.endswith(".js")
            else "text/css"
            if asset.endswith(".css")
            else "image/svg+xml"
        )
        require(
            expected in reply.headers.get("content-type", ""),
            "A workspace asset has an incorrect content type",
        )
    workflows = probe.get("/admin/api/workflows", admin_token)
    require(
        workflows.status == 200
        and workflows.as_object().get("execution_enabled") is False,
        "Workflow catalog is unavailable or unexpectedly enables execution",
    )
    coding = probe.get("/admin/api/code/bootstrap", admin_token)
    require(
        coding.status == 200 and coding.as_object().get("available") is True,
        "Browser coding runtime/storage is unavailable",
    )
    if read_token:
        require(
            read_token != admin_token,
            "Read-only and Admin credentials must be distinct",
        )
        require(
            probe.get("/admin/api/status", read_token).status == 200,
            "Read-only status access failed",
        )
        require(
            probe.get("/admin/api/config", read_token).status == 403,
            "Read-only scope is too broad",
        )
    print(
        f"PASS deployment smoke: public health, protected Admin/model API, {len(assets)} assets, workflow catalog, coding discovery. No inference or writes."
    )


class Options(argparse.Namespace):
    base_url: str
    wait_seconds: float


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8082")
    parser.add_argument("--wait-seconds", type=float, default=90)
    args = parser.parse_args(namespace=Options())
    try:
        require(
            0 <= args.wait_seconds <= 600, "Wait must be between zero and 600 seconds"
        )
        verify(
            args.base_url,
            os.environ.get("OMM_ADMIN_TOKEN", ""),
            os.environ.get("OMM_READ_TOKEN"),
            args.wait_seconds,
        )
    except (SmokeFailure, OSError, ValueError, http.client.HTTPException) as exc:
        # Do not print network exception details: callers may provide malformed
        # URLs/credentials, and upstream bodies are not safe deployment logs.
        message = (
            str(exc)
            if isinstance(exc, SmokeFailure)
            else "Connection or response validation failed"
        )
        print(f"FAIL deployment smoke: {message}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
