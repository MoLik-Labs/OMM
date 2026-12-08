"""Cloud preview UI contract with explicitly mocked inference, not provider smoke."""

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
