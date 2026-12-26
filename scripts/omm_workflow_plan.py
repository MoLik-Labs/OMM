"""Prepare an OMM task recipe from stdin. Does not execute tasks or contact a model."""

import argparse
import json
import sys
from pathlib import Path


class Arguments(argparse.Namespace):
    workflow: str
    profile: str
    context_window: int
    max_output_tokens: int


def main() -> int:
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))
    from oh_my_molik.application.workflow_registry import (
        RESOURCE_PROFILES,
        WORKFLOWS,
        prepare_workflow,
    )

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workflow", required=True, choices=list(WORKFLOWS))
    parser.add_argument(
        "--profile", default="balanced", choices=list(RESOURCE_PROFILES)
    )
    parser.add_argument("--context-window", type=int, default=32768)
    parser.add_argument("--max-output-tokens", type=int, default=8192)
    args = parser.parse_args(namespace=Arguments())
    # Keep task text out of command-line arguments and read only a bounded amount.
    task = sys.stdin.read(8001)
    try:
        result = prepare_workflow(
            args.workflow,
            args.profile,
            task,
            context_window=args.context_window,
            max_output_tokens=args.max_output_tokens,
        )
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps(result, indent=2, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
