"""Migration compatibility gate; TypeScript itself never starts a Python process."""

import json
from pathlib import Path

from oh_my_molik.application.workflow_registry import workflow_catalog

ROOT = Path(__file__).resolve().parents[2]


def test_typescript_catalog_snapshot_matches_established_workflow_registry() -> None:
    snapshot = ROOT / "ohmymolik/control-plane/data/workflows.json"
    assert json.loads(snapshot.read_text(encoding="utf-8")) == workflow_catalog()
