"""Publish bounded JUnit failures as CI annotations when log access is limited."""

import sys
import xml.etree.ElementTree as ET
from pathlib import Path


def annotations(path: Path) -> list[str]:
    if not path.is_file():
        return []
    root = ET.parse(path).getroot()
    result: list[str] = []
    for case in root.iter("testcase"):
        for tag in ("failure", "error"):
            failure = case.find(tag)
            if failure is None:
                continue
            name = f"{case.get('classname', '')}.{case.get('name', '')}"
            text = failure.get("message", "") or failure.text or "Test failed"
            # Keep the assertion header; never dump the whole captured output.
            message = f"{name}: {text}"[:1600]
            escaped = (
                message.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
            )
            result.append(f"::error::{escaped}")
            if len(result) == 8:
                return result
    return result


if __name__ == "__main__":
    for annotation in annotations(Path(sys.argv[1])):
        print(annotation)
