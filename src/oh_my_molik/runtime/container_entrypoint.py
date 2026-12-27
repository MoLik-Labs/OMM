"""Fail-closed defaults for the deliberately public-capable coding container.

Native/source installations retain their existing entrypoint. This container
entrypoint installs nothing, creates no credentials and never prints a secret.
"""

import os
import secrets
import sys
from collections.abc import Mapping

from oh_my_molik.application.admin_credentials import validate_admin_token


def model_api_token(environment: Mapping[str, str]) -> str | None:
    """Container-only friendly name; retain the established runtime variable."""
    named = environment.get("OMM_API_TOKEN")
    legacy = environment.get("ANTHROPIC_AUTH_TOKEN")
    if named is not None and legacy is not None and named != legacy:
        raise ValueError(
            "OMM_API_TOKEN and legacy ANTHROPIC_AUTH_TOKEN disagree; set only one name"
        )
    return named if named is not None else legacy


def validate_environment(environment: Mapping[str, str]) -> None:
    credentials = [
        environment.get("OMM_ADMIN_TOKEN"),
        model_api_token(environment),
        environment.get("OMM_READ_TOKEN"),
    ]
    if not credentials[0] or not credentials[1]:
        raise ValueError(
            "Set separate OMM_ADMIN_TOKEN and ANTHROPIC_AUTH_TOKEN secrets before starting the coding container. "
            "The model API token can also be named OMM_API_TOKEN. Generate it yourself; "
            "no Anthropic account or upstream provider key is required to open Admin."
        )
    credential_names = (
        "OMM_ADMIN_TOKEN",
        "OMM_API_TOKEN" if "OMM_API_TOKEN" in environment else "ANTHROPIC_AUTH_TOKEN",
        "OMM_READ_TOKEN",
    )
    for name, token in zip(credential_names, credentials, strict=True):
        try:
            validate_admin_token(token)
        except ValueError as exc:
            raise ValueError(
                "Container credentials must each contain 32-256 URL-safe ASCII characters: "
                f"{name} is invalid. Use only A-Z, a-z, 0-9, underscore or hyphen; "
                "do not include quotes, spaces, line breaks or a Bearer prefix."
                + (
                    " OMM_READ_TOKEN is optional: remove the variable entirely if unused; do not leave it blank."
                    if name == "OMM_READ_TOKEN"
                    else " Generate a new random OMM token locally; this is not an upstream provider key."
                )
            ) from exc
    for index, token in enumerate(credentials):
        if token is not None and any(
            other is not None and secrets.compare_digest(token, other)
            for other in credentials[index + 1 :]
        ):
            raise ValueError(
                "Admin, model API and optional read-only credentials must be distinct"
            )
    if environment.get("PROXY_AUTH_ENABLED", "").lower() not in {
        "true",
        "1",
        "yes",
        "on",
    }:
        raise ValueError("PROXY_AUTH_ENABLED must be true for the coding container")
    if environment.get("HOST", "0.0.0.0") != "0.0.0.0":
        raise ValueError("The coding container must bind HOST=0.0.0.0")
    try:
        port = int(environment.get("PORT", "8082"))
    except ValueError as exc:
        raise ValueError("PORT must be an integer between 1 and 65535") from exc
    if not 1 <= port <= 65535:
        raise ValueError("PORT must be an integer between 1 and 65535")


def main() -> int:
    try:
        validate_environment(os.environ)
        # Translate only after successful preflight, before exec loads settings.
        os.environ["ANTHROPIC_AUTH_TOKEN"] = model_api_token(os.environ) or ""
    except ValueError as exc:
        print(f"OMM container refused startup: {exc}", file=sys.stderr)
        return 1
    try:
        os.execvp("fcc-server", ["fcc-server"])
    except OSError:
        print("OMM container could not start its installed server", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
