"""Deterministic ACP process for tests; not an implementation of Hermes Agent."""

import json
import sys

pending: object = None
session = "hermes-native-test"


def emit(value: object) -> None:
    print(json.dumps(value), flush=True)


def reply(request_id: object, result: object) -> None:
    emit({"jsonrpc": "2.0", "id": request_id, "result": result})


def finish() -> None:
    emit(
        {
            "jsonrpc": "2.0",
            "method": "session/update",
            "params": {
                "sessionId": session,
                "update": {
                    "sessionUpdate": "agent_message_chunk",
                    "content": {"type": "text", "text": "Hello from ACP"},
                },
            },
        }
    )
    reply(pending, {"stopReason": "end_turn"})


for line in sys.stdin:
    message: object = json.loads(line)
    assert isinstance(message, dict)
    method = message.get("method")
    request_id: object = message.get("id")
    if method == "initialize":
        reply(request_id, {"protocolVersion": 1})
    elif method == "session/new":
        reply(request_id, {"sessionId": session})
    elif method in {"session/load", "session/set_model", "session/set_mode"}:
        reply(request_id, {})
    elif method == "session/prompt":
        pending = request_id
        emit(
            {
                "jsonrpc": "2.0",
                "id": "permission-1",
                "method": "session/request_permission",
                "params": {
                    "sessionId": session,
                    "toolCall": {"toolCallId": "tool-1", "title": "Read workspace"},
                    "options": [
                        {"optionId": "once", "name": "Allow once", "kind": "allow_once"}
                    ],
                },
            }
        )
    elif method == "session/cancel":
        reply(pending, {"stopReason": "cancelled"})
    elif request_id == "permission-1":
        finish()
