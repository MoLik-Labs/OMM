"""Cloud preview UI contract with explicitly mocked inference, not provider smoke."""

import pytest
from playwright.sync_api import Page, Route, expect

from tests.wire_payload import object_payload


def test_cloud_lab_selects_opencode_and_renders_text_safely(
    page: Page, admin_base_url: str
) -> None:
    def inventory(route: Route) -> None:
        assert route.request.headers["x-fcc-model-view"] == "responses"
        route.fulfill(
            json={
                "data": [
                    {"id": "wire-groq", "provider_model_ref": "groq/example"},
                    {"id": "wire-oc", "provider_model_ref": "opencode_zen/example"},
                    {"id": "wire-local", "provider_model_ref": "ollama/example"},
                ]
            }
        )

    def completion(route: Route) -> None:
        assert route.request.headers["x-omm-route-mode"] == "strict"
        payload = object_payload(route.request.post_data_json)
        assert payload["model"] == "wire-oc"
        assert payload["stream"] is False
        route.fulfill(
            json={
                "choices": [{"message": {"content": "<script>not executed</script>"}}]
            }
        )

    page.route("**/v1/models", inventory)
    page.route("**/v1/chat/completions", completion)
    page.goto(f"{admin_base_url}/admin/cloud-lab")
    page.locator("#load").click()
    expect(page.locator("#model")).to_have_value("wire-oc")
    expect(page.locator("#model option")).to_have_count(2)
    page.locator("#prompt").fill("Write a test")
    page.locator("#consent").check()
    page.locator("#send").click()
    expect(page.locator("#response")).to_have_text("<script>not executed</script>")
    expect(page.locator("#response script")).to_have_count(0)
    expect(page.locator("#status")).to_contain_text("COMPLETE")


def test_cloud_lab_reports_quota_without_retry(page: Page, admin_base_url: str) -> None:
    attempts: list[str] = []

    def quota(route: Route) -> None:
        attempts.append(route.request.url)
        route.fulfill(status=429, json={"error": "private upstream detail"})

    page.route("**/v1/models", quota)
    page.goto(f"{admin_base_url}/admin/cloud-lab")
    page.locator("#load").click()
    expect(page.locator("#status")).to_contain_text("429")
    expect(page.locator("#status")).not_to_contain_text("private upstream detail")
    expect(page.locator("#send")).to_be_disabled()
    assert len(attempts) == 1


def test_cloud_lab_cooldown_blocks_replay_and_filter_resets_consent(
    page: Page, admin_base_url: str
) -> None:
    page.route(
        "**/v1/models",
        lambda route: route.fulfill(
            json={
                "data": [
                    {"id": "first", "provider_model_ref": "opencode_zen/example"},
                    {"id": "second", "provider_model_ref": "open_router/example:free"},
                ]
            }
        ),
    )
    requests: list[str] = []

    def limited(route: Route) -> None:
        requests.append(route.request.url)
        route.fulfill(status=429, headers={"Retry-After": "3600"}, body="private")

    page.route("**/v1/chat/completions", limited)
    page.goto(f"{admin_base_url}/admin/cloud-lab")
    page.locator("#load").click()
    expect(page.locator("#model")).to_have_value("first")
    page.locator("#prompt").fill("Test quota handling")
    page.locator("#consent").check()
    page.locator("#send").click()
    expect(page.locator("#cooldown")).to_contain_text("Model:")
    expect(page.locator("#send")).to_be_disabled()
    assert len(requests) == 1
    # Filtering changes the effective destination, so prior consent is invalid.
    page.locator("#freeOnly").check()
    expect(page.locator("#model")).to_have_value("second")
    expect(page.locator("#consent")).not_to_be_checked()
    page.locator("#freeOnly").uncheck()
    page.locator("#model").select_option("first")
    expect(page.locator("#send")).to_be_disabled()


@pytest.mark.parametrize("finish_reason", ["stop", "length"])
def test_cloud_lab_streaming_requires_terminal_and_renders_plain_text(
    page: Page, admin_base_url: str, finish_reason: str
) -> None:
    page.route(
        "**/v1/models",
        lambda route: route.fulfill(json={"data": [{"id": "opencode_zen/test"}]}),
    )

    def stream(route: Route) -> None:
        payload = object_payload(route.request.post_data_json)
        assert payload["stream"] is True
        assert route.request.headers["x-omm-route-mode"] == "strict"
        route.fulfill(
            content_type="text/event-stream",
            body=(
                'data: {"choices":[{"delta":{"content":"<script>Xin chào</script>"},"finish_reason":null}]}\r\n\r\n'
                f'data: {{"choices":[{{"delta":{{}},"finish_reason":"{finish_reason}"}}]}}\r\n\r\n'
                "data: [DONE]\r\n\r\n"
            ),
        )

    page.route("**/v1/chat/completions", stream)
    page.goto(f"{admin_base_url}/admin/cloud-lab")
    page.locator("#load").click()
    expect(page.locator("#model")).to_have_value("opencode_zen/test")
    page.locator("#stream").check()
    page.locator("#prompt").fill("Test streaming")
    page.locator("#consent").check()
    page.locator("#send").click()
    expect(page.locator("#status")).to_contain_text(
        "TRUNCATED" if finish_reason == "length" else "COMPLETE"
    )
    expect(page.locator("#response")).to_have_text("<script>Xin chào</script>")
    expect(page.locator("#response script")).to_have_count(0)
    expect(page.locator("#timing")).to_contain_text("FIRST TEXT")
    expect(page.locator("#download")).to_be_enabled()
    with page.expect_download() as download_info:
        page.locator("#download").click()
    download = download_info.value
    assert download.suggested_filename == "omm-response.txt"
    assert download.path().read_text(encoding="utf-8") == "<script>Xin chào</script>"
    page.locator("#clear").click()
    expect(page.locator("#copy")).to_be_disabled()
    expect(page.locator("#download")).to_be_disabled()


def test_cloud_lab_locks_destination_and_consent_until_request_finishes(
    page: Page, admin_base_url: str
) -> None:
    page.route(
        "**/v1/models",
        lambda route: route.fulfill(json={"data": [{"id": "opencode_zen/test"}]}),
    )
    pending: list[Route] = []

    def hold_request(route: Route) -> None:
        pending.append(route)
        page.evaluate("window.cloudRequestHeld = true")

    page.route("**/v1/chat/completions", hold_request)
    page.goto(f"{admin_base_url}/admin/cloud-lab")
    page.locator("#load").click()
    expect(page.locator("#model")).to_have_value("opencode_zen/test")
    page.locator("#prompt").fill("Test busy-state controls")
    page.locator("#consent").check()
    page.locator("#send").click()
    page.wait_for_function("window.cloudRequestHeld === true")
    for field in ("filter", "freeOnly", "consent", "apiKey", "stream", "model"):
        expect(page.locator(f"#{field}")).to_be_disabled()
    expect(page.locator("#stop")).to_be_enabled()
    assert len(pending) == 1
    pending[0].fulfill(json={"choices": [{"message": {"content": "done"}}]})
    expect(page.locator("#status")).to_contain_text("COMPLETE")
    for field in ("filter", "freeOnly", "consent", "apiKey", "stream", "model"):
        expect(page.locator(f"#{field}")).to_be_enabled()
