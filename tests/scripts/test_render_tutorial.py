"""Keep public Render instructions aligned with fail-closed container setup."""

from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
TUTORIALS = [
    "docs/site/src/content/docs/render.md",
    "docs/site/src/content/docs/vi/render.md",
]


@pytest.mark.parametrize("relative", ["README.md", *TUTORIALS])
def test_render_setup_names_independent_credentials_and_exact_recovery(
    relative: str,
) -> None:
    text = (ROOT / relative).read_text(encoding="utf-8")
    for required in (
        "OMM_ADMIN_TOKEN",
        "ANTHROPIC_AUTH_TOKEN",
        "OMM_READ_TOKEN",
        "PROXY_AUTH_ENABLED",
        "OPENAI_API_KEY",
        "generateValue: true",
        "Set separate OMM_ADMIN_TOKEN and ANTHROPIC_AUTH_TOKEN secrets before starting the coding container",
        "/home/omm/workspace",
        "/health",
        "/admin/api/status",
        "401",
        "200",
        "randomBytes(48).toString('base64url')",
    ):
        assert required in text, (relative, required)


@pytest.mark.parametrize("relative", TUTORIALS)
def test_render_web_tutorial_covers_all_startup_refusals(relative: str) -> None:
    text = (ROOT / relative).read_text(encoding="utf-8")
    for error in (
        "Container credentials must each contain 32-256 URL-safe ASCII characters",
        "Admin, model API and optional read-only credentials must be distinct",
        "PROXY_AUTH_ENABLED must be true for the coding container",
        "The coding container must bind HOST=0.0.0.0",
        "PORT must be an integer between 1 and 65535",
    ):
        assert error in text
    assert "curl --user omm" in text  # Prompt, never interpolate a real password.
    assert "10001" in text
    assert "/home/omm/.fcc" in text
    assert "```" in text


@pytest.mark.parametrize("locale", ["", "vi/"])
def test_render_tutorial_is_discoverable_from_localized_overview(locale: str) -> None:
    overview = (ROOT / f"docs/site/src/content/docs/{locale}index.md").read_text(
        encoding="utf-8"
    )
    assert "](render/)" in overview
    assert "health check tại `/admin/api/status`" not in overview
    assert "health check at `/admin/api/status`" not in overview
    assert "without a\nseparate authentication boundary" not in overview
    assert "không\ncó ranh giới xác thực riêng" not in overview


def test_render_tutorial_has_localized_sidebar_and_agent_discovery() -> None:
    config = (ROOT / "docs/site/astro.config.mjs").read_text(encoding="utf-8")
    assert "slug: 'render'" in config
    assert "routeMiddleware: './src/route-middleware.ts'" in config
    discovery = (ROOT / "docs/site/src/pages/llms.txt.ts").read_text(encoding="utf-8")
    assert "new URL('render/', root)" in discovery
    assert "new URL('vi/render/', root)" in discovery


def test_published_tutorial_and_site_instructions_use_current_repository_path() -> None:
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    site = (ROOT / "docs/site/README.md").read_text(encoding="utf-8")
    assert "https://molik-labs.github.io/OMM/render/" in readme
    assert "https://molik-labs.github.io/OMM/vi/render/" in readme
    assert "https://molik-labs.github.io/OMM/" in site
    assert "https://molik-labs.github.io/FCC/" not in site


@pytest.mark.parametrize("relative", ["README.md", *TUTORIALS])
def test_friendly_client_token_is_not_a_provider_account_requirement(
    relative: str,
) -> None:
    text = (ROOT / relative).read_text(encoding="utf-8")
    assert "OMM_API_TOKEN" in text
    assert "ANTHROPIC_AUTH_TOKEN" in text
    assert "legacy" in text
