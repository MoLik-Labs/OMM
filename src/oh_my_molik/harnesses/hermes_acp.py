"""Hermes ACP JSONL client; transport only, not a browser-session adapter.

The caller owns the process and bounded reader (recommended limit: 1 MiB).
No filesystem/terminal capabilities are advertised. Unhandled permission requests
are cancelled, never silently approved. A fresh client is required after EOF.
"""

import asyncio
import json
from collections.abc import Awaitable, Callable
from contextlib import suppress
from typing import Protocol


class ACPWriter(Protocol):
    def write(self, data: bytes) -> None: ...

    async def drain(self) -> None: ...


def _object(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ValueError("ACP requires JSON objects")
    result: dict[str, object] = {}
    for key, item in value.items():
        if not isinstance(key, str):
            raise ValueError("ACP object keys must be strings")
        result[key] = item
    return result


class HermesACPClient:
    """One connection, bounded concurrent RPCs, ordered update delivery.

    The update callback must not await another RPC on this client. A future UI
    adapter must enqueue/project events without blocking the wire reader.
    """

    def __init__(
        self,
        reader: asyncio.StreamReader,
        writer: ACPWriter,
        on_update: Callable[[dict[str, object]], Awaitable[None]] | None = None,
        *,
        timeout: float = 30,
        on_permission: Callable[[str | int, dict[str, object]], Awaitable[None]]
        | None = None,
    ) -> None:
        self._reader = reader
        self._writer = writer
        self._on_update = on_update
        self._timeout = timeout
        self._on_permission = on_permission
        self._permissions: set[str | int] = set()
        self._sequence = 0
        self._pending: dict[int, asyncio.Future[dict[str, object]]] = {}
        self._lock = asyncio.Lock()
        self._task: asyncio.Task[None] | None = None
        self._closed = False

    @property
    def pending_count(self) -> int:
        return len(self._pending)

    async def _write(self, value: dict[str, object]) -> None:
        async with self._lock:
            self._writer.write((json.dumps(value) + "\n").encode())
            await self._writer.drain()

    async def request(
        self, method: str, params: dict[str, object], *, timeout: float | None = None
    ) -> dict[str, object]:
        if self._closed:
            raise ConnectionError("Hermes ACP connection is closed")
        if len(self._pending) >= 32:
            raise RuntimeError("Too many outstanding Hermes ACP requests")
        if self._task is None:
            self._task = asyncio.create_task(self._read(), name="omm-hermes-acp")
        self._sequence += 1
        request_id = self._sequence
        future: asyncio.Future[dict[str, object]] = (
            asyncio.get_running_loop().create_future()
        )
        self._pending[request_id] = future
        try:
            async with asyncio.timeout(self._timeout):
                await self._write(
                    {
                        "jsonrpc": "2.0",
                        "id": request_id,
                        "method": method,
                        "params": params,
                    }
                )
            return await asyncio.wait_for(
                future, self._timeout if timeout is None else timeout
            )
        finally:
            self._pending.pop(request_id, None)
            if not future.done():
                future.cancel()

    async def initialize(self) -> dict[str, object]:
        result = await self.request(
            "initialize",
            {
                "protocolVersion": 1,
                "clientCapabilities": {},
                "clientInfo": {"name": "oh-my-molik", "version": "0.1"},
            },
        )
        if result.get("protocolVersion") != 1:
            await self.close()
            raise ValueError("Unsupported Hermes ACP protocol version")
        return result

    async def new_session(self, cwd: str) -> str:
        result = await self.request("session/new", {"cwd": cwd, "mcpServers": []})
        session_id = result.get("sessionId")
        if not isinstance(session_id, str) or not session_id:
            raise ValueError("Hermes did not return a sessionId")
        return session_id

    async def load_session(self, session_id: str, cwd: str) -> dict[str, object]:
        return await self.request(
            "session/load", {"sessionId": session_id, "cwd": cwd, "mcpServers": []}
        )

    async def prompt(self, session_id: str, text: str) -> dict[str, object]:
        return await self.request(
            "session/prompt",
            {
                "sessionId": session_id,
                "prompt": [{"type": "text", "text": text}],
            },
            timeout=3600,
        )

    async def cancel(self, session_id: str) -> None:
        if self._closed:
            raise ConnectionError("Hermes ACP connection is closed")
        await asyncio.wait_for(
            self._write(
                {
                    "jsonrpc": "2.0",
                    "method": "session/cancel",
                    "params": {"sessionId": session_id},
                }
            ),
            self._timeout,
        )

    async def respond_permission(
        self, request_id: str | int, result: dict[str, object]
    ) -> None:
        if self._closed or request_id not in self._permissions:
            raise ConnectionError("Hermes permission request is no longer active")
        # Claim before yielding: even a failed write must not be replayed.
        self._permissions.remove(request_id)
        async with asyncio.timeout(self._timeout):
            await self._write({"jsonrpc": "2.0", "id": request_id, "result": result})

    async def _read(self) -> None:
        try:
            while line := await self._reader.readline():
                if len(line) > 1024 * 1024:
                    raise ValueError("Hermes ACP frame exceeds 1 MiB")
                decoded: object = json.loads(line)
                message = _object(decoded)
                if message.get("jsonrpc") != "2.0":
                    raise ValueError("Invalid Hermes JSON-RPC version")
                request_id = message.get("id")
                if isinstance(request_id, bool):
                    raise ValueError("Boolean JSON-RPC IDs are invalid")
                method = message.get("method")
                if isinstance(method, str):
                    if isinstance(request_id, (str, int)):
                        response: dict[str, object] = {
                            "jsonrpc": "2.0",
                            "id": request_id,
                        }
                        if (
                            method == "session/request_permission"
                            and self._on_permission is not None
                        ):
                            if (
                                request_id in self._permissions
                                or len(self._permissions) >= 32
                            ):
                                raise RuntimeError(
                                    "Too many outstanding permission requests"
                                )
                            self._permissions.add(request_id)
                            await self._on_permission(
                                request_id, _object(message.get("params"))
                            )
                            continue
                        if method == "session/request_permission":
                            response["result"] = {"outcome": {"outcome": "cancelled"}}
                        else:
                            response["error"] = {
                                "code": -32601,
                                "message": "Client method not supported",
                            }
                        await self._write(response)
                    elif method == "session/update" and self._on_update is not None:
                        await self._on_update(_object(message.get("params")))
                elif isinstance(request_id, int) and not isinstance(request_id, bool):
                    future = self._pending.get(request_id)
                    if future is not None and not future.done():
                        if "error" in message:
                            future.set_exception(
                                RuntimeError("Hermes ACP request failed")
                            )
                        else:
                            future.set_result(_object(message.get("result")))
        except Exception as exc:
            self._fail(exc)
        finally:
            self._closed = True
            self._fail(ConnectionError("Hermes ACP stream disconnected"))

    def _fail(self, error: Exception) -> None:
        for future in self._pending.values():
            if not future.done():
                future.set_exception(error)

    async def close(self) -> None:
        self._closed = True
        self._permissions.clear()
        self._fail(ConnectionError("Hermes ACP connection closed"))
        if self._task is not None:
            self._task.cancel()
            with suppress(asyncio.CancelledError):
                await self._task
