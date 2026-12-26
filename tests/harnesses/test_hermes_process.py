"""Real subprocess lifecycle, using a deterministic local ACP peer."""

import asyncio
import os
import sys
from pathlib import Path

import pytest

from oh_my_molik.runtime.hermes_process import HermesProcess

PEER = """
import json, sys
for line in sys.stdin:
    message = json.loads(line)
    if 'id' not in message:
        continue
    method = message['method']
    if method == 'initialize':
        result = {'protocolVersion': 1}
    elif method == 'session/new':
        result = {'sessionId': 'native-session'}
    else:
        print(json.dumps({'jsonrpc': '2.0', 'method': 'session/update', 'params': {'sessionId': 'native-session'}}), flush=True)
        result = {'stopReason': 'end_turn'}
    print(json.dumps({'jsonrpc': '2.0', 'id': message['id'], 'result': result}), flush=True)
"""


@pytest.mark.asyncio
async def test_real_process_handshake_prompt_and_cleanup(tmp_path: Path) -> None:
    process = HermesProcess(
        [sys.executable, "-u", "-c", PEER], dict(os.environ), str(tmp_path)
    )
    client = await process.start()
    assert await client.new_session(str(tmp_path)) == "native-session"
    assert (await client.prompt("native-session", "hello"))["stopReason"] == "end_turn"
    assert process.running
    await process.close()
    assert not process.running
    await process.close()


@pytest.mark.asyncio
async def test_bad_handshake_reaps_process(tmp_path: Path) -> None:
    process = HermesProcess(
        [sys.executable, "-u", "-c", "import time; time.sleep(60)"],
        dict(os.environ),
        str(tmp_path),
        timeout=0.05,
    )
    with pytest.raises(TimeoutError):
        await process.start()
    assert not process.running


@pytest.mark.asyncio
async def test_stderr_flood_does_not_block_handshake(tmp_path: Path) -> None:
    command = "import sys; sys.stderr.write('x'*200000); sys.stderr.flush();\n" + PEER
    process = HermesProcess(
        [sys.executable, "-u", "-c", command], dict(os.environ), str(tmp_path)
    )
    try:
        await asyncio.wait_for(process.start(), 5)
    finally:
        await process.close()


@pytest.mark.asyncio
async def test_cancelled_start_reaps_process(tmp_path: Path) -> None:
    process = HermesProcess(
        [sys.executable, "-u", "-c", "import time; time.sleep(60)"],
        dict(os.environ),
        str(tmp_path),
    )
    task = asyncio.create_task(process.start())
    for _ in range(100):
        if process.running:
            break
        await asyncio.sleep(0.01)
    assert process.running
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert not process.running


@pytest.mark.asyncio
async def test_process_cannot_be_started_twice(tmp_path: Path) -> None:
    process = HermesProcess(
        [sys.executable, "-u", "-c", PEER], dict(os.environ), str(tmp_path)
    )
    try:
        await process.start()
        with pytest.raises(RuntimeError):
            await process.start()
    finally:
        await process.close()
