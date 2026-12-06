"""Hermes ACP wire contract without requiring a Hermes installation."""

import asyncio

import pytest

from oh_my_molik.harnesses.hermes_acp import HermesACPClient


class MemoryWriter:
    def __init__(self) -> None:
        self.lines: list[bytes] = []

    def write(self, data: bytes) -> None:
        self.lines.append(data)

    async def drain(self) -> None:
        pass


@pytest.mark.asyncio
async def test_initialize_new_prompt_and_deny_unhandled_permissions() -> None:
    import json

    reader = asyncio.StreamReader()
    writer = MemoryWriter()
    updates: list[dict[str, object]] = []

    async def update(params: dict[str, object]) -> None:
        updates.append(params)

    client = HermesACPClient(reader, writer, update, timeout=1)
    task = asyncio.create_task(client.initialize())
    await asyncio.sleep(0)
    request: object = json.loads(writer.lines[-1])
    assert isinstance(request, dict)
    assert request["method"] == "initialize"
    assert request["params"]["clientCapabilities"] == {}
    reader.feed_data(b'{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1}}\n')
    await task
    task = asyncio.create_task(client.new_session("/workspace"))
    await asyncio.sleep(0)
    assert json.loads(writer.lines[-1])["params"]["mcpServers"] == []
    reader.feed_data(b'{"jsonrpc":"2.0","id":2,"result":{"sessionId":"s1"}}\n')
    assert await task == "s1"
    task = asyncio.create_task(client.prompt("s1", "Read file"))
    await asyncio.sleep(0)
    reader.feed_data(
        b'{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s1"}}\n'
    )
    reader.feed_data(
        b'{"jsonrpc":"2.0","id":99,"method":"session/request_permission","params":{}}\n'
    )
    reader.feed_data(b'{"jsonrpc":"2.0","id":3,"result":{"stopReason":"end_turn"}}\n')
    assert (await task)["stopReason"] == "end_turn"
    assert updates == [{"sessionId": "s1"}]
    assert json.loads(writer.lines[-1])["result"]["outcome"]["outcome"] == "cancelled"
    await client.close()


@pytest.mark.asyncio
async def test_timeout_cleans_pending_and_close_is_idempotent() -> None:
    client = HermesACPClient(asyncio.StreamReader(), MemoryWriter(), timeout=0.01)
    with pytest.raises(TimeoutError):
        await client.initialize()
    assert client.pending_count == 0
    await client.close()
    await client.close()
    with pytest.raises(ConnectionError):
        await client.initialize()


@pytest.mark.asyncio
async def test_eof_fails_inflight_request() -> None:
    reader = asyncio.StreamReader()
    client = HermesACPClient(reader, MemoryWriter(), timeout=1)
    task = asyncio.create_task(client.initialize())
    await asyncio.sleep(0)
    reader.feed_eof()
    with pytest.raises(ConnectionError):
        await task
    await client.close()


@pytest.mark.asyncio
async def test_invalid_frame_fails_closed() -> None:
    reader = asyncio.StreamReader()
    client = HermesACPClient(reader, MemoryWriter(), timeout=1)
    task = asyncio.create_task(client.initialize())
    await asyncio.sleep(0)
    reader.feed_data(b"not json\n")
    with pytest.raises(ValueError):
        await task
    await client.close()


@pytest.mark.asyncio
async def test_cancel_is_notification_not_shell_command() -> None:
    import json

    writer = MemoryWriter()
    client = HermesACPClient(asyncio.StreamReader(), writer)
    await client.cancel("s1")
    assert json.loads(writer.lines[-1]) == {
        "jsonrpc": "2.0",
        "method": "session/cancel",
        "params": {"sessionId": "s1"},
    }
    await client.close()


@pytest.mark.asyncio
async def test_timeout_also_bounds_blocked_stdin() -> None:
    class BlockedWriter:
        def write(self, data: bytes) -> None:
            pass

        async def drain(self) -> None:
            await asyncio.Event().wait()

    client = HermesACPClient(asyncio.StreamReader(), BlockedWriter(), timeout=0.01)
    start = asyncio.get_running_loop().time()
    try:
        with pytest.raises(TimeoutError):
            await asyncio.wait_for(client.initialize(), 0.5)
        assert asyncio.get_running_loop().time() - start < 0.3
        assert client.pending_count == 0
    finally:
        await client.close()


@pytest.mark.asyncio
async def test_interactive_permission_does_not_block_reader_and_cannot_replay() -> None:
    reader = asyncio.StreamReader()
    writer = MemoryWriter()
    permissions: list[str | int] = []

    async def permission(request_id: str | int, params: dict[str, object]) -> None:
        permissions.append(request_id)

    client = HermesACPClient(reader, writer, on_permission=permission, timeout=1)
    task = asyncio.create_task(client.initialize())
    await asyncio.sleep(0)
    reader.feed_data(
        b'{"jsonrpc":"2.0","id":99,"method":"session/request_permission","params":{}}\n'
    )
    reader.feed_data(b'{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1}}\n')
    await task
    assert permissions == [99]
    await client.respond_permission(99, {"outcome": {"outcome": "cancelled"}})
    with pytest.raises(ConnectionError):
        await client.respond_permission(99, {"outcome": {"outcome": "cancelled"}})
    await client.close()


@pytest.mark.asyncio
async def test_callback_failure_fails_pending_request_without_leaking_reader_task() -> (
    None
):
    reader = asyncio.StreamReader()

    async def update(params: dict[str, object]) -> None:
        raise LookupError("test callback failure")

    client = HermesACPClient(reader, MemoryWriter(), update, timeout=1)
    task = asyncio.create_task(client.initialize())
    await asyncio.sleep(0)
    reader.feed_data(b'{"jsonrpc":"2.0","method":"session/update","params":{}}\n')
    with pytest.raises(LookupError):
        await task
    await client.close()
