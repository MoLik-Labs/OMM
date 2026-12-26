"""Hermes adapter end-to-end with a real deterministic ACP subprocess."""

import asyncio
import os
import sys
from pathlib import Path

import pytest

from oh_my_molik.application.code_sessions.models import (
    CodeConflictError,
    CodeValidationError,
    HarnessEvent,
)
from oh_my_molik.runtime.hermes_harness import HermesConnection
from tests.code_sessions_support import FakeHarness

PEER = Path(__file__).with_name("hermes_fake_process.py")


@pytest.mark.asyncio
async def test_native_session_stream_and_explicit_permission(tmp_path: Path) -> None:
    events: list[HarnessEvent] = []
    finished = asyncio.Event()

    async def sink(event: HarnessEvent) -> None:
        events.append(event)
        if event.prompt is not None:
            request_id = event.prompt.request_id
            with pytest.raises(CodeValidationError):
                connection.prepare_answer(request_id, {"choice": "not-offered"})
            response = connection.prepare_answer(request_id, {"choice": "once"})
            await connection.respond(request_id, response)
            with pytest.raises(CodeConflictError):
                connection.prepare_answer(request_id, {"choice": "once"})
        if event.kind == "turn_completed":
            finished.set()

    connection = HermesConnection(
        [sys.executable, "-u", str(PEER)],
        dict(os.environ),
        str(tmp_path),
        sink,
        "test",
        native_model_id="model",
    )
    try:
        await connection.start()
        native = await connection.create_thread()
        assert native.permission_defaults == {"engine": "hermes", "mode": "config"}
        selection = await FakeHarness().prepare("provider/model", None, "config")
        assert (
            await connection.start_turn("hello", selection, "turn-test", {})
            == "turn-test"
        )
        await asyncio.wait_for(finished.wait(), 5)
        assert events[-1].status == "completed"
        assert any(
            event.item is not None
            and event.item.text == "Hello from ACP"
            and event.item.kind == "text"
            for event in events
        )
        assert any(event.kind == "resolved" for event in events)
        await connection.resume_thread(native.id)
        with pytest.raises(CodeConflictError):
            await connection.delete_thread(native.id)
    finally:
        await connection.close()


@pytest.mark.asyncio
async def test_cancel_works_while_permission_pending(tmp_path: Path) -> None:
    waiting = asyncio.Event()
    finished = asyncio.Event()
    events: list[HarnessEvent] = []

    async def sink(event: HarnessEvent) -> None:
        events.append(event)
        if event.prompt is not None:
            waiting.set()
        if event.kind == "turn_completed":
            finished.set()

    connection = HermesConnection(
        [sys.executable, "-u", str(PEER)], dict(os.environ), str(tmp_path), sink, "test"
    )
    try:
        await connection.start()
        await connection.create_thread()
        selection = await FakeHarness().prepare("provider/model", None, "config")
        await connection.start_turn("hello", selection, "turn-test", {})
        await asyncio.wait_for(waiting.wait(), 5)
        await connection.interrupt("turn-test")
        await asyncio.wait_for(finished.wait(), 5)
        assert events[-1].status == "interrupted"
    finally:
        await connection.close()
