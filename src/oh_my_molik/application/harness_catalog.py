"""Public capabilities, not an installer or arbitrary command execution registry.

Launcher compatibility is distinct from the bidirectional browser session
protocol. Adding a name here never enables native execution or session creation.
"""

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
    *,
    browser_available: bool,
    browser_message: str | None,
    browser_ids: set[str] | None = None,
) -> list[dict[str, str | bool | None]]:
    """Describe implemented surfaces without probing executables or credentials."""
    selectable_ids = {"codex"} if browser_ids is None else browser_ids
    return [
        {
            "id": harness_id,
            "name": name,
            "launcher": launcher,
            "browser_sessions": harness_id == "codex" or harness_id in selectable_ids,
            "selectable": harness_id in selectable_ids and browser_available,
            "workspace_scope": "execution_host",
            "installation": "not_checked",
            "message": (
                browser_message
                if harness_id == "codex" or harness_id in selectable_ids
                else "Experimental Hermes browser adapter is disabled or unavailable. CLI launcher remains supported."
                if harness_id == "hermes"
                else "CLI integration only. A browser session adapter is not implemented."
            ),
        }
        for harness_id, name, launcher in _CLIENTS
    ]
