"""Owned ACP subprocess lifetime. Commands/configuration come from trusted code.

This is not an HTTP command execution endpoint. The future Hermes factory must
supply the managed provider overlay, version probe and fixed `hermes acp` argv.
"""

import asyncio
import os
import signal
import subprocess
from collections.abc import Awaitable, Callable, Mapping, Sequence
from contextlib import suppress

from oh_my_molik.harnesses.hermes_acp import HermesACPClient


class HermesProcess:
    def __init__(
        self,
        command: Sequence[str],
        env: Mapping[str, str],
        cwd: str,
        on_update: Callable[[dict[str, object]], Awaitable[None]] | None = None,
        *,
        timeout: float = 30,
        on_permission: Callable[[str | int, dict[str, object]], Awaitable[None]]
        | None = None,
    ) -> None:
        if not command:
            raise ValueError("Hermes requires a command")
        self._command = tuple(command)
        self._env = dict(env)
        self._cwd = cwd
        self._on_update = on_update
        self._timeout = timeout
        self._on_permission = on_permission
        self._process: asyncio.subprocess.Process | None = None
        self._client: HermesACPClient | None = None
        self._stderr: asyncio.Task[None] | None = None
        self._closing: asyncio.Task[None] | None = None
        self._started = False

    @property
    def running(self) -> bool:
        return self._process is not None and self._process.returncode is None

    async def start(self) -> HermesACPClient:
        if self._started or self._closing is not None:
            raise RuntimeError("Create a fresh HermesProcess for each launch")
        self._started = True
        try:
            self._process = await asyncio.create_subprocess_exec(
                *self._command,
                env=self._env,
                cwd=self._cwd,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                limit=1024 * 1024,
                start_new_session=os.name != "nt",
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
            )
            assert self._process.stdout is not None
            assert self._process.stdin is not None
            self._stderr = asyncio.create_task(
                self._drain_stderr(), name="omm-hermes-stderr"
            )
            self._client = HermesACPClient(
                self._process.stdout,
                self._process.stdin,
                self._on_update,
                timeout=self._timeout,
                on_permission=self._on_permission,
            )
            await self._client.initialize()
            return self._client
        except BaseException:
            await self.close()
            raise

    async def _drain_stderr(self) -> None:
        assert self._process is not None and self._process.stderr is not None
        # Drain without retaining/logging prompts, provider credentials or tool output.
        while await self._process.stderr.read(8192):
            pass

    async def close(self) -> None:
        if self._closing is None:
            self._closing = asyncio.create_task(self._close(), name="omm-hermes-close")
        await asyncio.shield(self._closing)

    async def _close(self) -> None:
        try:
            if self._client is not None:
                await self._client.close()
        finally:
            process = self._process
            if process is not None:
                if process.stdin is not None:
                    process.stdin.close()
                if os.name != "nt":
                    # Signal the owned group even if its leader already exited.
                    with suppress(ProcessLookupError):
                        os.killpg(process.pid, signal.SIGTERM)
                    try:
                        await asyncio.wait_for(process.wait(), 2)
                    except TimeoutError:
                        pass
                    finally:
                        with suppress(ProcessLookupError):
                            os.killpg(process.pid, signal.SIGKILL)
                elif process.returncode is None:
                    killer = await asyncio.create_subprocess_exec(
                        "taskkill",
                        "/PID",
                        str(process.pid),
                        "/T",
                        "/F",
                        stdout=asyncio.subprocess.DEVNULL,
                        stderr=asyncio.subprocess.DEVNULL,
                        creationflags=subprocess.CREATE_NO_WINDOW,
                    )
                    await killer.wait()
                    if process.returncode is None:
                        with suppress(ProcessLookupError):
                            process.kill()
                await process.wait()
            if self._stderr is not None:
                self._stderr.cancel()
                with suppress(asyncio.CancelledError):
                    await self._stderr
