"""Workspace upload safety contracts, independent of harness installation."""

from pathlib import Path

import pytest

from oh_my_molik.application.workspace_uploads import MAX_UPLOAD_BYTES, store_upload


def test_upload_preserves_bytes_without_overwriting(tmp_path: Path) -> None:
    first = store_upload(str(tmp_path), "hello.py", b"print('hello')\n")
    second = store_upload(str(tmp_path), "hello.py", b"different")
    assert first != second
    assert (tmp_path / first).read_bytes() == b"print('hello')\n"
    assert (tmp_path / second).read_bytes() == b"different"


@pytest.mark.parametrize(
    "name", ["../secret", "/tmp/file", "a/b", "a\\b", ".git", "..", "", "a\x00b"]
)
def test_rejects_unsafe_names(tmp_path: Path, name: str) -> None:
    with pytest.raises(ValueError):
        store_upload(str(tmp_path), name, b"data")
    assert list(tmp_path.iterdir()) == []


def test_rejects_large_upload_before_writing(tmp_path: Path) -> None:
    with pytest.raises(ValueError):
        store_upload(str(tmp_path), "large.bin", b"x" * (MAX_UPLOAD_BYTES + 1))
    assert list(tmp_path.iterdir()) == []
