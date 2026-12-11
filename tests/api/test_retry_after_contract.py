"""Canonical recovery hints survive pre-commit HTTP error delivery."""

import time
from dataclasses import replace
from typing import override

import pytest

from oh_my_molik.core.failures import ExecutionFailure, FailureKind
from tests.api.test_execution_failure_contract import (
    CanonicalFailureProvider,
    _client_for,
    _messages_payload,
    _responses_payload,
)
from tests.wire_payload import object_payload


class DeadlineProvider(CanonicalFailureProvider):
    @override
    def _failure(self, request_id: str) -> ExecutionFailure:
        return replace(
            super()._failure(request_id), retry_not_before=time.monotonic() + 120
        )


@pytest.mark.parametrize("protocol", ["messages", "responses", "chat"])
@pytest.mark.parametrize("has_hint", [False, True])
def test_precommit_errors_keep_replay_disabled_with_optional_reset_hint(
    protocol: str, has_hint: bool
) -> None:
    provider_type = DeadlineProvider if has_hint else CanonicalFailureProvider
    provider = provider_type(
        [],
        kind=FailureKind.RATE_LIMIT,
        status_code=429,
        message="limited",
        retryable=False,
    )
    resolver_patch, client = _client_for(provider)
    if protocol == "responses":
        path, payload = "/v1/responses", _responses_payload()
    elif protocol == "messages":
        path, payload = "/v1/messages", _messages_payload(stream=False)
    else:
        path = "/v1/chat/completions"
        payload = object_payload(
            {
                "model": "nvidia_nim/test-model",
                "messages": [{"role": "user", "content": "hello"}],
                "stream": False,
                "max_tokens": 32,
            }
        )
    with resolver_patch, client:
        response = client.post(path, json=payload)
    assert response.status_code == 429
    assert response.headers["x-should-retry"] == "false"
    if has_hint:
        assert 1 <= int(response.headers["retry-after"]) <= 120
    else:
        assert "retry-after" not in response.headers
