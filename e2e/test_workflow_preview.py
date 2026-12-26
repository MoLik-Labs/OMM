"""Workflow browser is catalog-only: no tasks, provider calls or permissions."""

from playwright.sync_api import Page, Route, expect


def test_workflow_preview_uses_registry_without_task_submission(
    page: Page, admin_base_url: str
) -> None:
    requests: list[str] = []
    page.on(
        "request",
        lambda request: (
            requests.append(f"{request.method} {request.url}")
            if "/admin/api/" in request.url or "/v1/" in request.url
            else None
        ),
    )
    page.goto(f"{admin_base_url}/admin/workflows")
    expect(
        page.get_by_role("heading", name="Workflow recipes", exact=True)
    ).to_be_visible()
    assert requests == []
    expect(page.locator("#workflowCopy")).to_be_disabled()
    page.locator("#workflowLoad").click()
    expect(page.locator(".recipe-choice")).to_have_count(10)
    choice = page.locator('.recipe-choice[data-workflow="debug"]')
    choice.focus()
    choice.press("Enter")
    expect(page.locator("#workflowTitle")).to_have_text("Debug")
    expect(page.locator("#workflowSteps li")).to_have_count(3)
    expect(choice).to_have_attribute("aria-pressed", "true")
    page.locator("#workflowProfile").select_option("local-expanded")
    expect(page.locator("#budgetInput")).to_have_text("65,536")
    expect(page.locator("#localBudgetWarning")).to_be_visible()
    expect(page.locator("#workflowCopy")).to_be_enabled()
    page.set_viewport_size({"width": 390, "height": 844})
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert len(requests) == 1
    assert requests[0].startswith("GET ")
    assert requests[0].endswith("/admin/api/workflows")


def test_workflow_registry_failure_disables_previous_selection(
    page: Page, admin_base_url: str
) -> None:
    page.goto(f"{admin_base_url}/admin/workflows")
    page.locator("#workflowLoad").click()
    page.locator('.recipe-choice[data-workflow="plan"]').click()
    expect(page.locator("#workflowCopy")).to_be_enabled()
    page.route(
        "**/admin/api/workflows",
        lambda route: route.fulfill(status=500, body="private upstream details"),
    )
    page.locator("#workflowLoad").click()
    expect(page.locator("#workflowStatus")).to_contain_text("UNAVAILABLE")
    expect(page.locator("#workflowStatus")).not_to_contain_text("private")
    expect(page.locator("#workflowCopy")).to_be_disabled()
    expect(page.locator("#recipeDetails")).to_be_hidden()
    expect(page.locator("#workflowProfile")).to_be_disabled()


def test_workflow_registry_text_is_not_html(page: Page, admin_base_url: str) -> None:
    def catalog(route: Route) -> None:
        route.fulfill(
            json={
                "schema_version": 1,
                "execution_enabled": False,
                "workflows": [
                    {
                        "id": "plan",
                        "title": "<b>Plan</b>",
                        "steps": ["<script>not executable</script>"],
                        "deliverable": "<img src=x onerror=alert(1)>",
                    }
                ],
                "profiles": [
                    {
                        "id": "balanced",
                        "input_tokens": 100,
                        "output_tokens": 100,
                        "reserve_tokens": 100,
                    }
                ],
            }
        )

    page.route("**/admin/api/workflows", catalog)
    page.goto(f"{admin_base_url}/admin/workflows")
    page.locator("#workflowLoad").click()
    page.locator('.recipe-choice[data-workflow="plan"]').click()
    expect(page.locator("#workflowTitle")).to_have_text("<b>Plan</b>")
    expect(page.locator("#workflowSteps")).to_contain_text(
        "<script>not executable</script>"
    )
    expect(page.locator("#workflowSteps script")).to_have_count(0)
    expect(page.locator("#workflowTitle b")).to_have_count(0)
    expect(page.locator("#workflowDeliverable img")).to_have_count(0)
