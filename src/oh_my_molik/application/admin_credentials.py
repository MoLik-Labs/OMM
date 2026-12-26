"""Admin credential format validation shared by server and local CLI probes."""

import re


def validate_admin_token(token: str | None) -> None:
    if token is not None and re.fullmatch(r"[A-Za-z0-9_-]{32,256}", token) is None:
        raise ValueError(
            "OMM_ADMIN_TOKEN must contain 32-256 URL-safe ASCII characters"
        )
