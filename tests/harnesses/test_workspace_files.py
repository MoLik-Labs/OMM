"""Bounded workspace browsing and optimistic text editing."""

from pathlib import Path

import pytest

from oh_my_molik.application.workspace_files import (
    MAX_TEXT_BYTES,
    WorkspaceConflict,
    list_directory,
    read_text_file,
    write_text_file,
)


def test_browse_read_save_and_conflict(tmp_path: Path) -> None:
    (tmp_path / "src").mkdir()
    target = tmp_path / "src" / "hello.py"
    target.write_text("print(1)\n")
    page = list_directory(str(tmp_path), "", 0)
    assert page["entries"] == [{"name": "src", "path": "src", "kind": "directory"}]
    first = read_text_file(str(tmp_path), "src/hello.py")
    saved = write_text_file(
        str(tmp_path), "src/hello.py", "print(2)\n", first["revision"]
    )
    assert saved["revision"] != first["revision"]
    assert target.read_text() == "print(2)\n"
    with pytest.raises(WorkspaceConflict):
        write_text_file(str(tmp_path), "src/hello.py", "lost update", first["revision"])
    assert target.read_text() == "print(2)\n"


@pytest.mark.parametrize(
    "path",
    ["../secret", "/etc/passwd", "a/../b", ".git/config", "a\\b", "a:b", "a\x00b"],
)
def test_rejects_escape_and_git_paths(tmp_path: Path, path: str) -> None:
    with pytest.raises(ValueError):
        read_text_file(str(tmp_path), path)


def test_rejects_binary_and_large_files(tmp_path: Path) -> None:
    (tmp_path / "binary").write_bytes(b"abc\x00def")
    (tmp_path / "large").write_bytes(b"x" * (MAX_TEXT_BYTES + 1))
    for name in ("binary", "large"):
        with pytest.raises(ValueError):
            read_text_file(str(tmp_path), name)


def test_never_follows_symlinks(tmp_path: Path) -> None:
    target = tmp_path / "target.txt"
    target.write_text("original")
    try:
        (tmp_path / "link.txt").symlink_to(target)
    except OSError:
        pytest.skip("Symlinks are unavailable on this platform")
    with pytest.raises(ValueError):
        read_text_file(str(tmp_path), "link.txt")
    with pytest.raises(ValueError):
        write_text_file(str(tmp_path), "link.txt", "overwrite", "hash")
    assert target.read_text() == "original"


def test_directory_pagination_is_bounded(tmp_path: Path) -> None:
    for index in range(205):
        (tmp_path / f"file-{index}").touch()
    first = list_directory(str(tmp_path), "", 0)
    assert len(first["entries"]) == 200
    assert first["next_offset"] == 200
    second = list_directory(str(tmp_path), "", 200)
    assert len(second["entries"]) == 5
    assert second["next_offset"] is None


def test_save_preserves_crlf_bytes_and_executable_permission(tmp_path: Path) -> None:
    import os
    import stat

    target = tmp_path / "script.py"
    target.write_bytes(b"print(1)\r\n")
    if os.name != "nt":
        target.chmod(0o750)
    previous = read_text_file(str(tmp_path), "script.py")
    write_text_file(str(tmp_path), "script.py", "print(2)\r\n", previous["revision"])
    assert target.read_bytes() == b"print(2)\r\n"
    if os.name != "nt":
        assert stat.S_IMODE(target.stat().st_mode) == 0o750
    assert list(tmp_path.glob(".omm-save-*")) == []
