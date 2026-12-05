"""Public capabilities, not an installer or arbitrary command execution registry.

Launcher compatibility is distinct from the bidirectional browser session
protocol. Adding a name here never enables native execution or session creation.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from oh_my_molik.core.json_types import JsonObject

_CLIENTS = (
    ("codex", "Codex", "fcc-codex"),
    ("claude", "Claude Code", "fcc-claude"),
    ("opencode", "OpenCode", "fcc-opencode"),
    ("aider", "Aider", "fcc-aider"),
    ("pi", "Pi", "fcc-pi"),
    ("cline", "Cline", "fcc-cline"),
    ("hermes", "Hermes", "fcc-hermes"),
    ("dsh", "DeepSeek Harness", "fcc-dsh"),
    ("grok", "Grok", "fcc-grok"),
    ("muse", "Muse", "fcc-muse"),
    ("antigravity", "Antigravity", "fcc-agy"),
)


def harness_catalog(
    *, browser_available: bool, browser_message: str | None
) -> list[JsonObject]:
    """Describe implemented surfaces without probing executables or credentials."""
    return [
        {
            "id": harness_id,
            "name": name,
            "launcher": launcher,
            "browser_sessions": harness_id == "codex",
            "selectable": harness_id == "codex" and browser_available,
            "workspace_scope": "execution_host",
            "installation": "not_checked",
            "message": (
                browser_message
                if harness_id == "codex"
                else "CLI integration only. A browser session adapter is not implemented."
            ),
        }
        for harness_id, name, launcher in _CLIENTS
    ]
