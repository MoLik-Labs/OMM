"""Read-only setup UI: real catalog, explicit documentation choice, no installation."""

from playwright.sync_api import Page, Route, expect


def test_setup_center_requires_explicit_choice_and_acknowledgment(
    page: Page, admin_base_url: str
) -> None:
    catalog_requests: list[str] = []
    page.on(
        "request",
        lambda request: (
            catalog_requests.append(request.url)
            if "/admin/api/setup/catalog" in request.url
            else None
        ),
    )
    page.goto(f"{admin_base_url}/admin/setup")
    expect(
        page.get_by_role("heading", name="Toolchain setup", exact=True)
    ).to_be_visible()
    expect(page.locator("#setupDetails")).to_be_hidden()
    assert catalog_requests == []
    page.locator("#setupLoad").click()
    expect(page.locator("#setupStatus")).to_contain_text("10 instruction entries")
    assert len(catalog_requests) == 1
    expect(page.locator(".toolchain-row")).to_have_count(10)
    row = page.locator('.toolchain-row[data-language="python"]')
    row.focus()
    row.press("Enter")
    expect(page.locator("#setupTitle")).to_have_text("Python")
    expect(page.locator("#setupDetails")).to_be_visible()
    link = page.locator("#setupInstructions")
    expect(link).to_be_hidden()
    assert link.get_attribute("href") is None
    page.locator("#setupConsent").check()
    expect(link).to_have_attribute("href", "https://www.python.org/downloads/")
    expect(link).to_have_attribute("rel", "noopener noreferrer")
    page.locator("#setupLanguage").select_option("rust")
    expect(page.locator('.toolchain-row[data-language="rust"]')).to_have_attribute(
        "aria-pressed", "true"
    )
    expect(page.locator("#setupConsent")).not_to_be_checked()
    expect(link).to_be_hidden()
    assert link.get_attribute("href") is None
    page.set_viewport_size({"width": 390, "height": 844})
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    # Selection and consent trigger no additional API operation.
    assert len(catalog_requests) == 1


def test_setup_center_rejects_unapproved_catalog_links(
    page: Page, admin_base_url: str
) -> None:
    def malicious_catalog(route: Route) -> None:
        route.fulfill(
            json={
                "schema_version": 1,
                "policy": "manual-install-only",
                "automatic_install": False,
                "languages": [
                    {
                        "id": "python",
                        "executable": "python3",
                        "note": "private upstream text",
                        "install_url": "https://unapproved.invalid/install",
                    }
                ],
            }
        )

    page.route("**/admin/api/setup/catalog", malicious_catalog)
    page.goto(f"{admin_base_url}/admin/setup")
    page.locator("#setupLoad").click()
    expect(page.locator("#setupStatus")).to_contain_text("UNAVAILABLE")
    expect(page.locator("#setupStatus")).not_to_contain_text("private upstream")
    expect(page.locator("#setupLanguage")).to_be_disabled()
    expect(page.locator("#setupDetails")).to_be_hidden()
    assert page.locator("#setupInstructions").get_attribute("href") is None


def test_setup_center_empty_catalog_keeps_install_unavailable(
    page: Page, admin_base_url: str
) -> None:
    page.route(
        "**/admin/api/setup/catalog",
        lambda route: route.fulfill(
            json={
                "schema_version": 1,
                "policy": "manual-install-only",
                "automatic_install": False,
                "languages": [],
            }
        ),
    )
    page.goto(f"{admin_base_url}/admin/setup")
    page.locator("#setupLoad").click()
    expect(page.locator("#setupList")).to_contain_text("No instruction guides")
    expect(page.locator("#setupLanguage")).to_be_disabled()
    expect(page.locator("#setupDetails")).to_be_hidden()
    assert page.locator("#setupInstructions").get_attribute("href") is None
