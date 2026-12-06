"""Bounded, non-overwriting imports into a server-side coding workspace."""

import tempfile
from pathlib import Path

MAX_UPLOAD_BYTES = 8 * 1024 * 1024


def store_upload(cwd: str, name: str, content: bytes) -> str:
    """Save in a fresh private directory; never extract archives or execute files.

    The workspace and processes running inside it are trusted admin resources,
    not an isolation boundary against a malicious local process.
    """
    if (
        not name
        or len(name) > 200
        or name in {".", "..", ".git"}
        or any(char in name for char in "/\\:")
        or any(ord(char) < 32 for char in name)
    ):
        raise ValueError(
            "Choose a plain filename without folders or control characters."
        )
    if len(content) > MAX_UPLOAD_BYTES:
        raise ValueError("Each file must be at most 8 MiB.")
    root = Path(cwd).resolve(strict=True)
    directory = Path(tempfile.mkdtemp(prefix="omm-upload-", dir=root))
    target = directory / name
    try:
        with target.open("xb") as output:
            output.write(content)
    except OSError:
        target.unlink(missing_ok=True)
        directory.rmdir()
        raise
    return target.relative_to(root).as_posix()
