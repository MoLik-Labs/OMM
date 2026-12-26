"""Check the installed Codex stdio handshake without a task or model request."""

import argparse
import asyncio
import json
import os
import sys
import tempfile
from contextlib import suppress
from pathlib import Path


async def verify(binary: str = "codex") -> None:
    with tempfile.TemporaryDirectory(prefix="omm-codex-smoke-") as directory:
        home = Path(directory)
        (home / ".codex").mkdir()
        # No caller credentials or native profile enter this no-inference probe.
        environment = {
            "PATH": os.environ.get("PATH", ""),
            "HOME": str(home),
            "CODEX_HOME": str(home / ".codex"),
        }
        process = await asyncio.create_subprocess_exec(
            binary,
            "app-server",
            "-c",
            "analytics.enabled=false",
            "-c",
            "feedback.enabled=false",
            cwd=home,
            env=environment,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
            limit=131072,
        )
        try:
            if process.stdin is None or process.stdout is None:
                raise RuntimeError("Codex pipes were not created")
            request = {
                "id": "omm-smoke",
                "method": "initialize",
                "params": {
                    "clientInfo": {
                        "name": "omm_smoke",
                        "title": "OMM deployment smoke",
                        "version": "1.0.0",
                    },
                    "capabilities": {"experimentalApi": True},
                },
            }
            process.stdin.write(json.dumps(request).encode() + b"\n")
            await process.stdin.drain()
            async with asyncio.timeout(15):
                for _ in range(100):
                    line = await process.stdout.readline()
                    if not line:
                        raise RuntimeError("Codex exited before initialization")
                    packet: object = json.loads(line)
                    if isinstance(packet, dict) and packet.get("id") == "omm-smoke":
                        if "error" in packet or not isinstance(
                            packet.get("result"), dict
                        ):
                            raise RuntimeError("Codex rejected initialization")
                        break
                else:
                    raise RuntimeError(
                        "Codex did not return the initialization receipt"
                    )
            process.stdin.write(b'{"method":"initialized"}\n')
            await process.stdin.drain()
            print(
                "PASS Codex app-server stdio initialization. No thread, task or provider call requested."
            )
        finally:
            if process.returncode is None:
                with suppress(ProcessLookupError):
                    process.terminate()
            try:
                await asyncio.wait_for(process.wait(), timeout=5)
            except TimeoutError:
                process.kill()
                await process.wait()


class Options(argparse.Namespace):
    binary: str


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binary", default="codex")
    args = parser.parse_args(namespace=Options())
    try:
        asyncio.run(verify(args.binary))
    except (OSError, RuntimeError, ValueError) as error:
        print(
            f"FAIL Codex stdio smoke: runtime initialization failed ({type(error).__name__})",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
