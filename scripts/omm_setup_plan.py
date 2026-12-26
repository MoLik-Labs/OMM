"""Offline OMM setup inventory. No installs, project hooks or tool execution."""

import argparse
import json
import sys
from pathlib import Path


class Arguments(argparse.Namespace):
    project: Path = Path.cwd()
    language: list[str]


def main() -> int:
    # Support an uninstalled source checkout without importing server dependencies.
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))
    from oh_my_molik.application.setup_inventory import LANGUAGES, setup_plan

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", type=Path, default=Path.cwd())
    parser.add_argument(
        "--language",
        action="append",
        default=[],
        choices=[item.id for item in LANGUAGES],
    )
    args = parser.parse_args(namespace=Arguments())
    try:
        plan = setup_plan(args.project, tuple(args.language))
    except OSError:
        parser.error("Cannot inspect project: choose an existing, readable directory.")
    except ValueError:
        parser.error("Cannot inspect project: choose an existing, readable directory.")
    print(json.dumps(plan, indent=2, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
