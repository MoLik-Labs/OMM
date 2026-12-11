"""Bounded local workspace file operations for trusted admin sessions.

Symlinks and .git are not traversed. This is not a sandbox against concurrent
malicious local processes: the workspace/runner must remain trusted.
"""

import hashlib
import os
import stat
import tempfile
import threading
from pathlib import Path
from typing import TypedDict

MAX_TEXT_BYTES = 512 * 1024
PAGE_SIZE = 200
_MAX_OFFSET = 10_000
_WRITE_LOCK = threading.Lock()


class WorkspaceConflict(ValueError):
    """The file changed since the editor loaded it."""


class WorkspaceEntry(TypedDict):
    name: str
    path: str
    kind: str


class DirectoryPage(TypedDict):
    path: str
    entries: list[WorkspaceEntry]
    next_offset: int | None


class TextFile(TypedDict):
    path: str
    content: str
    revision: str
    size: int


def _path(cwd: str, relative: str, *, allow_root: bool = False) -> Path:
    root = Path(cwd).resolve(strict=True)
    if not root.is_dir():
        raise ValueError("Workspace is not a directory")
    if relative == "" and allow_root:
        return root
    parts = relative.split("/")
    if (
        not relative
        or len(relative) > 4096
        or any(
            part in {"", ".", ".."}
            or part.casefold() == ".git"
            or part.endswith((" ", "."))
            for part in parts
        )
        or any(char in relative for char in "\\:")
        or any(ord(char) < 32 for char in relative)
    ):
        raise ValueError("Choose a relative workspace path without .git or traversal")
    target = root
    for part in parts:
        target = target / part
        if target.is_symlink():
            raise ValueError("Symlinks cannot be opened in the workspace editor")
    if not target.resolve(strict=True).is_relative_to(root):
        raise ValueError("Path is outside the workspace")
    return target


def list_directory(cwd: str, relative: str, offset: int) -> DirectoryPage:
    if not 0 <= offset <= _MAX_OFFSET:
        raise ValueError("Directory offset is out of range")
    directory = _path(cwd, relative, allow_root=True)
    entries: list[WorkspaceEntry] = []
    next_offset: int | None = None
    # Offset is in native directory order, not a snapshot. Refresh after changes.
    with os.scandir(directory) as iterator:
        for index, entry in enumerate(iterator):
            if index < offset:
                continue
            if index >= offset + PAGE_SIZE:
                next_offset = index if index <= _MAX_OFFSET else None
                break
            if entry.name.casefold() == ".git":
                continue
            kind = (
                "symlink"
                if entry.is_symlink()
                else "directory"
                if entry.is_dir(follow_symlinks=False)
                else "file"
                if entry.is_file(follow_symlinks=False)
                else "special"
            )
            entries.append(
                {
                    "name": entry.name,
                    "path": f"{relative}/{entry.name}" if relative else entry.name,
                    "kind": kind,
                }
            )
    return {"path": relative, "entries": entries, "next_offset": next_offset}


def _read(target: Path, relative: str) -> TextFile:
    # Nonblocking open also prevents hanging on FIFOs swapped in by tools.
    descriptor = os.open(
        target,
        os.O_RDONLY
        | getattr(os, "O_NOFOLLOW", 0)
        | getattr(os, "O_NONBLOCK", 0)
        | getattr(os, "O_BINARY", 0),
    )
    with os.fdopen(descriptor, "rb") as source:
        if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
            raise ValueError("Only regular text files can be opened")
        content = source.read(MAX_TEXT_BYTES + 1)
    if len(content) > MAX_TEXT_BYTES:
        raise ValueError("Text editor limit is 512 KiB per file")
    if b"\x00" in content:
        raise ValueError("Binary files cannot be opened in the text editor")
    try:
        text = content.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ValueError("Only UTF-8 text files can be edited") from exc
    return {
        "path": relative,
        "content": text,
        "revision": hashlib.sha256(content).hexdigest(),
        "size": len(content),
    }


def read_text_file(cwd: str, relative: str) -> TextFile:
    return _read(_path(cwd, relative), relative)


def write_text_file(
    cwd: str, relative: str, text: str, expected_revision: str
) -> TextFile:
    content = text.encode("utf-8")
    if len(content) > MAX_TEXT_BYTES or "\x00" in text:
        raise ValueError("Save UTF-8 text without NUL bytes, at most 512 KiB")
    # Serializes OMM writes. External processes do not participate in this lock;
    # optimistic revision checking cannot replace a workspace isolation boundary.
    with _WRITE_LOCK:
        target = _path(cwd, relative)
        previous = _read(target, relative)
        if previous["revision"] != expected_revision:
            raise WorkspaceConflict(
                "File changed on the server. Reload and compare before saving."
            )
        mode = stat.S_IMODE(target.stat().st_mode) & 0o777
        descriptor, temporary = tempfile.mkstemp(prefix=".omm-save-", dir=target.parent)
        try:
            with os.fdopen(descriptor, "wb") as output:
                output.write(content)
                output.flush()
                os.fsync(output.fileno())
            os.chmod(temporary, mode)
            # Recheck to catch common external-editor changes during the write.
            if _read(_path(cwd, relative), relative)["revision"] != expected_revision:
                raise WorkspaceConflict(
                    "File changed while saving; your write was cancelled."
                )
            os.replace(temporary, target)
        finally:
            Path(temporary).unlink(missing_ok=True)
    return {
        "path": relative,
        "content": text,
        "revision": hashlib.sha256(content).hexdigest(),
        "size": len(content),
    }
