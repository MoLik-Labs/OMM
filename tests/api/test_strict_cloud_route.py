"""Per-request strict Chat routing leaves server configuration unchanged."""

import pytest

from oh_my_molik.application.routing import ModelRouter, RoutedChatRequest
from oh_my_molik.config.model_refs import ModelFallback
from oh_my_molik.config.settings import Settings
from oh_my_molik.core.chat_completions.request import ChatRequest
from oh_my_molik.core.failures import FailureKind
from tests.api.test_execution_failure_contract import (
    CanonicalFailureProvider,
    _client_for,
)


@pytest.mark.parametrize("mode", [None, "configured", "strict"])
def test_chat_route_mode_reaches_application_router(
    mode: str | None, monkeypatch: pytest.MonkeyPatch
) -> None:
    settings = Settings(
        MODEL="nvidia_nim/test-model",
        MODEL_FALLBACKS=(ModelFallback(model="groq/backup"),),
    )
    seen: list[int] = []
    original = ModelRouter.resolve_chat_request

    def capture(self: ModelRouter, request: ChatRequest) -> RoutedChatRequest:
        routed = original(self, request)
        seen.append(len(routed.resolved.fallbacks))
        return routed

    monkeypatch.setattr(ModelRouter, "resolve_chat_request", capture)
    provider = CanonicalFailureProvider(
        [],
        kind=FailureKind.RATE_LIMIT,
        status_code=429,
        message="limited",
        retryable=False,
    )
    resolver_patch, client = _client_for(provider, settings=settings)
    with resolver_patch, client:
        response = client.post(
            "/v1/chat/completions",
            headers={"X-OMM-Route-Mode": mode} if mode else {},
            json={
                "model": "nvidia_nim/test-model",
                "messages": [{"role": "user", "content": "hi"}],
            },
        )
    assert response.status_code == 429
    assert seen == [0 if mode == "strict" else 1]
    assert settings.model_fallbacks is not None
    assert len(settings.model_fallbacks) == 1
    if mode == "strict":
        assert len(provider.stream_kwargs) == 1


def test_unknown_route_mode_is_rejected_before_execution() -> None:
    provider = CanonicalFailureProvider(
        [],
        kind=FailureKind.RATE_LIMIT,
        status_code=429,
        message="must not execute",
        retryable=False,
    )
    resolver_patch, client = _client_for(provider)
    with resolver_patch, client:
        response = client.post(
            "/v1/chat/completions",
            headers={"X-OMM-Route-Mode": "unlimited"},
            json={
                "model": "nvidia_nim/test-model",
                "messages": [{"role": "user", "content": "hi"}],
            },
        )
    assert response.status_code == 422
    assert not provider.stream_kwargs
