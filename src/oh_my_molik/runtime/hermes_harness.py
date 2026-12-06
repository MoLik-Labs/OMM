"""Opt-in Hermes ACP bridge for persistent Code sessions.

Experimental until a pinned Hermes release passes the live smoke matrix. OMM
owns its transcript; ACP has no native delete method, so native history is kept
and local deletion is explicitly refused rather than pretending to erase it.
"""

import asyncio
import hashlib
import json
import os
import shutil
import uuid
from collections.abc import Mapping
from contextlib import ExitStack, suppress
from dataclasses import dataclass, field

from oh_my_molik.application.code_sessions.models import (
    CodeCatalog,
    CodeConflictError,
    CodeMode,
    CodeModel,
    CodeUnavailableError,
    CodeValidationError,
    HarnessEvent,
    ItemUpdate,
    NativeThread,
    PromptRequest,
)
from oh_my_molik.application.code_sessions.ports import EventSink, HarnessSelection
from oh_my_molik.application.model_catalog import ModelCatalog, read_model_catalog
from oh_my_molik.application.ports import RequestRuntimePort
from oh_my_molik.cli.launchers.hermes import SPEC
from oh_my_molik.cli.launchers.runner import LaunchContext, _check_native
from oh_my_molik.config.model_refs import split_provider_model_ref
from oh_my_molik.config.server_urls import local_proxy_root_url
from oh_my_molik.core.json_types import JsonObject, JsonValue, load_json_value
from oh_my_molik.harnesses.hermes_acp import HermesACPClient
from oh_my_molik.harnesses.resources import LaunchResources

from .hermes_process import HermesProcess


def _json(value: object) -> JsonObject:
    decoded = load_json_value(json.dumps(value))
    return dict(decoded) if isinstance(decoded, dict) else {}


def _text(value: object) -> str:
    return value if isinstance(value, str) else ""


@dataclass(frozen=True, slots=True)
class HermesSelection:
    context: LaunchContext = field(repr=False)
    model: str
    reasoning_effort: str | None
    mode: CodeMode
    configuration_key: str

    async def open(self, cwd: str, sink: EventSink) -> HermesConnection:
        resources = ExitStack()
        try:
            prepared = SPEC.configure(self.context, ["acp"], LaunchResources(resources))
            for check in (SPEC.compatibility_check, prepared.activation_check):
                if check is not None:
                    await asyncio.to_thread(
                        _check_native,
                        self.context.binary_path,
                        check,
                        prepared.env,
                        exit_code=1,
                    )
            connection = HermesConnection(
                prepared.command,
                prepared.env,
                cwd,
                sink,
                self.configuration_key,
                resources,
                native_model_id=self.context.require_catalog().default_model_id,
            )
            await connection.start()
            return connection
        except BaseException:
            resources.close()
            raise


class HermesHarnessFactory:
    def __init__(self, runtime: RequestRuntimePort) -> None:
        self._runtime = runtime

    def availability(self) -> tuple[bool, str | None]:
        if os.environ.get("OMM_EXPERIMENTAL_HERMES") != "1":
            return False, "Hermes web adapter requires explicit experimental opt-in."
        if not shutil.which("hermes"):
            return False, "Install Hermes Agent on the execution host first."
        return True, None

    def catalog(self) -> CodeCatalog:
        settings = self._runtime.current_settings()
        catalog = read_model_catalog(self._runtime, settings)
        return CodeCatalog(
            settings.model,
            tuple(
                CodeModel(
                    id=model.provider_model_ref,
                    display_name=model.display_name,
                    provider_id=split_provider_model_ref(model.provider_model_ref)[0],
                    model_name=split_provider_model_ref(model.provider_model_ref)[1],
                    context_window_tokens=model.context_window_tokens,
                )
                for model in catalog.models
            ),
        )

    async def prepare(
        self, model: str, reasoning_effort: str | None, mode: CodeMode
    ) -> HermesSelection:
        available, message = self.availability()
        if not available:
            raise CodeUnavailableError(message or "Hermes is unavailable")
        if mode != "config":
            raise CodeValidationError(
                "Hermes currently supports Config mode only; permission requests require explicit approval."
            )
        if reasoning_effort not in (None, "off"):
            raise CodeValidationError(
                "Hermes reasoning effort overrides are not supported yet. Choose Off."
            )
        snapshot = await self._runtime.wait_for_model_catalog(model)
        settings = snapshot.settings
        catalog = read_model_catalog(snapshot, settings)
        selected = next(
            (entry for entry in catalog.models if entry.provider_model_ref == model),
            None,
        )
        if selected is None:
            raise CodeValidationError("This model is unavailable")
        binary = shutil.which("hermes")
        if binary is None:
            raise CodeUnavailableError("Hermes is not installed")
        context = LaunchContext(
            binary,
            settings,
            local_proxy_root_url(settings),
            settings.proxy_auth_token,
            dict(os.environ),
            ModelCatalog(catalog.models, selected.wire_slug),
        )
        # A changed model always opens a new process with a fresh managed overlay.
        fingerprint = hashlib.sha256(
            f"{model}\0{context.proxy_root_url}\0{settings.proxy_auth_token}\0{catalog!r}".encode()
        ).hexdigest()
        return HermesSelection(context, model, None, mode, f"hermes:{fingerprint}")

    async def open_history(self, cwd: str, sink: EventSink) -> HermesConnection:
        raise CodeConflictError(
            "Hermes ACP has no native history deletion API. Native history was retained; deletion is not claimed."
        )


class HermesConnection:
    def __init__(
        self,
        command: list[str],
        env: Mapping[str, str],
        cwd: str,
        sink: EventSink,
        configuration_key: str,
        resources: ExitStack | None = None,
        *,
        native_model_id: str = "",
    ) -> None:
        self.generation = str(uuid.uuid4())
        self.thread_id: str | None = None
        self._cwd, self._sink, self._key = cwd, sink, configuration_key
        self._native_model_id = native_model_id
        self._resources = resources or ExitStack()
        self._process = HermesProcess(
            command, env, cwd, self._update, on_permission=self._permission
        )
        self._client: HermesACPClient | None = None
        self._turn: str | None = None
        self._task: asyncio.Task[None] | None = None
        self._texts: dict[str, str] = {}
        self._tools: dict[str, JsonObject] = {}
        self._permissions: dict[str | int, set[str]] = {}

    async def start(self) -> None:
        try:
            self._client = await self._process.start()
        except BaseException:
            await self.close()
            raise

    @property
    def client(self) -> HermesACPClient:
        if self._client is None:
            raise CodeUnavailableError("Hermes has not started")
        return self._client

    def supports(self, selection: HarnessSelection) -> bool:
        return (
            self._process.running
            and isinstance(selection, HermesSelection)
            and selection.configuration_key == self._key
        )

    async def create_thread(self) -> NativeThread:
        self.thread_id = await self.client.new_session(self._cwd)
        await self.client.request(
            "session/set_mode", {"sessionId": self.thread_id, "modeId": "default"}
        )
        return NativeThread(
            self.thread_id, permission_defaults={"engine": "hermes", "mode": "config"}
        )

    async def resume_thread(self, thread_id: str) -> NativeThread:
        await self.client.load_session(thread_id, self._cwd)
        # Reassert the managed model on a loaded native session, never silently
        # continue using a model from the previous Hermes process.
        model = self._native_model_id
        await self.client.request(
            "session/set_model", {"sessionId": thread_id, "modelId": model}
        )
        await self.client.request(
            "session/set_mode", {"sessionId": thread_id, "modeId": "default"}
        )
        self.thread_id = thread_id
        return NativeThread(
            thread_id, permission_defaults={"engine": "hermes", "mode": "config"}
        )

    async def read_thread(self, thread_id: str) -> NativeThread:
        raise CodeConflictError("Hermes native history reconciliation is not supported")

    async def delete_thread(self, thread_id: str) -> None:
        raise CodeConflictError(
            "Hermes native history deletion is not supported; nothing was erased"
        )

    async def start_turn(
        self,
        text: str,
        selection: HarnessSelection,
        client_id: str,
        permission_defaults: JsonObject,
    ) -> str:
        if self.thread_id is None or (self._task is not None and not self._task.done()):
            raise CodeConflictError("Hermes session is not ready for another turn")
        self._turn = client_id
        self._texts.clear()
        self._tools.clear()
        self._task = asyncio.create_task(
            self._run(text, client_id), name="omm-hermes-turn"
        )
        return client_id

    async def _run(self, text: str, turn_id: str) -> None:
        try:
            assert self.thread_id is not None
            await self._sink(
                HarnessEvent(
                    self.generation, self.thread_id, "turn_started", turn_id=turn_id
                )
            )
            result = await self.client.prompt(self.thread_id, text)
            reason = result.get("stopReason")
            status = (
                "interrupted"
                if reason == "cancelled"
                else "completed"
                if reason == "end_turn"
                else "failed"
            )
            await self._sink(
                HarnessEvent(
                    self.generation,
                    self.thread_id,
                    "turn_completed",
                    turn_id=turn_id,
                    status=status,
                    message=None
                    if status != "failed"
                    else "Hermes stopped before normal completion.",
                )
            )
        except asyncio.CancelledError:
            raise
        except Exception:
            await self._process.close()
            # Do not expose native error text containing tokens or paths.
            await self._sink(
                HarnessEvent(
                    self.generation,
                    self.thread_id,
                    "turn_completed",
                    turn_id=turn_id,
                    status="failed",
                    message="Hermes connection failed. The prompt was not retried.",
                )
            )

    async def _update(self, params: dict[str, object]) -> None:
        if params.get("sessionId") != self.thread_id or self._turn is None:
            return
        update = _json(params.get("update"))
        kind = update.get("sessionUpdate")
        if kind in {"agent_message_chunk", "agent_thought_chunk"}:
            item_id = "reasoning" if kind == "agent_thought_chunk" else "answer"
            content = _json(update.get("content"))
            if content.get("type") != "text":
                return
            text = self._texts.get(item_id, "") + _text(content.get("text"))
            if len(text) > 2_000_000:
                raise ValueError("Hermes message exceeds the transcript limit")
            self._texts[item_id] = text
            item = ItemUpdate(
                self._turn,
                item_id,
                "reasoning" if item_id == "reasoning" else "text",
                text=text,
            )
        elif kind in {"tool_call", "tool_call_update"}:
            tool_id = _text(update.get("toolCallId"))
            if not tool_id:
                return
            if tool_id not in self._tools and len(self._tools) >= 1000:
                raise ValueError("Hermes tool count exceeds the per-turn limit")
            update = {**self._tools.get(tool_id, {}), **update}
            if len(json.dumps(update)) > 2_000_000:
                raise ValueError("Hermes tool output exceeds the per-item limit")
            self._tools[tool_id] = update
            item = ItemUpdate(
                self._turn,
                f"tool:{tool_id}",
                "command",
                title=_text(update.get("title")) or "Hermes tool",
                detail=json.dumps(update, ensure_ascii=False),
                complete=update.get("status") in {"completed", "failed"},
            )
        else:
            return
        await self._sink(
            HarnessEvent(
                self.generation, self.thread_id, "item", turn_id=self._turn, item=item
            )
        )

    async def _permission(
        self, request_id: str | int, params: dict[str, object]
    ) -> None:
        if params.get("sessionId") != self.thread_id or self._turn is None:
            await self.client.respond_permission(
                request_id, {"outcome": {"outcome": "cancelled"}}
            )
            return
        options = params.get("options")
        choices: list[JsonValue] = []
        allowed: set[str] = set()
        if isinstance(options, list):
            for value in options:
                option = _json(value)
                option_id = _text(option.get("optionId"))
                if option_id:
                    allowed.add(option_id)
                    choices.append(
                        {
                            "id": option_id,
                            "label": _text(option.get("name")) or option_id,
                        }
                    )
        choices.append({"id": "omm-cancel", "label": "Cancel request"})
        self._permissions[request_id] = allowed
        prompt = PromptRequest(
            request_id,
            "approval",
            {
                "title": "Hermes permission requested",
                "detail": json.dumps(params.get("toolCall", {}), ensure_ascii=False),
                "choices": choices,
            },
            {},
            turn_id=self._turn,
        )
        await self._sink(
            HarnessEvent(
                self.generation,
                self.thread_id,
                "prompt",
                turn_id=self._turn,
                prompt=prompt,
            )
        )

    def prepare_answer(self, request_id: str | int, answer: JsonObject) -> JsonObject:
        if request_id not in self._permissions:
            raise CodeConflictError("This Hermes permission request has expired")
        choice = answer.get("choice")
        if choice == "omm-cancel":
            return {"outcome": {"outcome": "cancelled"}}
        if not isinstance(choice, str) or choice not in self._permissions[request_id]:
            raise CodeValidationError(
                "Choose one of the offered Hermes permission options"
            )
        return {"outcome": {"outcome": "selected", "optionId": choice}}

    async def respond(self, request_id: str | int, response: JsonObject) -> None:
        await self.client.respond_permission(request_id, dict(response))
        self._permissions.pop(request_id, None)
        await self._sink(
            HarnessEvent(
                self.generation,
                self.thread_id,
                "resolved",
                turn_id=self._turn,
                request_id=request_id,
            )
        )

    async def interrupt(self, turn_id: str) -> None:
        if turn_id == self._turn and self.thread_id is not None:
            await self.client.cancel(self.thread_id)

    async def close(self) -> None:
        if self._task is not None:
            self._task.cancel()
            with suppress(asyncio.CancelledError):
                await self._task
        try:
            await self._process.close()
        finally:
            self._permissions.clear()
            self._resources.close()
