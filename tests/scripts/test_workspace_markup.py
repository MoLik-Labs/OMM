"""Static shell contracts catch navigation and asset drift without the server runtime."""

from collections.abc import Callable
from html.parser import HTMLParser
from pathlib import Path
from typing import TYPE_CHECKING, cast

import pytest

if TYPE_CHECKING:
    from typing import override
else:
    override = cast(Callable[[object], object], lambda method: method)

ASSETS = Path(__file__).resolve().parents[2] / "src/oh_my_molik/api/admin_static"
PAGES = {
    "setup_center.html": "/admin/setup",
    "cloud_lab.html": "/admin/cloud-lab",
    "workflow_preview.html": "/admin/workflows",
}


class WorkspaceMarkup(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.ids: list[str] = []
        self.references: list[str] = []
        self.assets: list[str] = []
        self.nav: list[tuple[str, str | None]] = []
        self.in_nav = False
        self.headings = 0
        self.inline_handlers: list[str] = []

    @override
    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        if identifier := values.get("id"):
            self.ids.append(identifier)
        for key in ("aria-labelledby", "aria-describedby", "for"):
            if reference := values.get(key):
                self.references.extend(reference.split())
        self.inline_handlers.extend(key for key, _ in attrs if key.startswith("on"))
        if tag == "h1":
            self.headings += 1
        if tag == "nav" and "console-nav" in (values.get("class") or "").split():
            self.in_nav = True
        if self.in_nav and tag == "a":
            self.nav.append((values.get("href") or "", values.get("aria-current")))
        if tag == "script" and (source := values.get("src")):
            self.assets.append(source)
        if tag == "link" and values.get("rel") == "stylesheet":
            self.assets.append(values.get("href") or "")

    @override
    def handle_endtag(self, tag: str) -> None:
        if tag == "nav":
            self.in_nav = False


def parse(name: str) -> WorkspaceMarkup:
    parser = WorkspaceMarkup()
    parser.feed((ASSETS / name).read_text(encoding="utf-8"))
    return parser


@pytest.mark.parametrize("name", PAGES)
def test_workspace_identifiers_and_accessible_references(name: str) -> None:
    page = parse(name)
    assert len(page.ids) == len(set(page.ids))
    assert page.headings == 1
    assert "main-content" in page.ids
    assert set(page.references) <= set(page.ids)
    assert not page.inline_handlers


@pytest.mark.parametrize("name", PAGES)
def test_shared_versioned_assets_exist_in_source(name: str) -> None:
    page = parse(name)
    prefix = "/admin/assets/__FCC_VERSION__/"
    assert prefix + "workspace.css" in page.assets
    assert prefix + "workspace_shell.js" in page.assets
    for asset in page.assets:
        assert asset.startswith(prefix)
        filename = asset.removeprefix(prefix)
        assert "/" not in filename
        assert (ASSETS / filename).is_file()


def test_workspace_navigation_is_consistent_and_current_route_is_unique() -> None:
    expected = [href for href, _ in parse("setup_center.html").nav]
    assert len(expected) == len(set(expected))
    for name, path in PAGES.items():
        page = parse(name)
        assert [href for href, _ in page.nav] == expected
        assert [href for href, state in page.nav if state == "page"] == [path]


def test_code_page_loads_draft_and_workflow_helpers_before_session_controller() -> None:
    page = parse("index.html")
    prefix = "/admin/assets/__FCC_VERSION__/"
    controller = page.assets.index(prefix + "code_sessions.js")
    for name in ("code_session_state.js", "code_workflow_picker.js"):
        assert page.assets.index(prefix + name) < controller
    for asset in page.assets:
        assert asset.startswith(prefix)
        assert (ASSETS / asset.removeprefix(prefix)).is_file()
