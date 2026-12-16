import os
import shutil
from urllib.parse import urljoin

from playwright.sync_api import expect, sync_playwright

BASE = os.getenv("RR_BROWSER_URL", "http://127.0.0.1:3000")


def desktop(browser):
    page = browser.new_page(viewport={"width": 1440, "height": 1000})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(BASE)
    page.get_by_role("button", name="Open Continuity Lab").click()
    expect(page.get_by_role("heading", name="Continuity Lab")).to_be_visible()
    page.get_by_role("button", name="View architecture").click()
    expect(page.get_by_role("heading", name="Import map")).to_be_visible()
    page.get_by_role("button", name="Source search").click()
    page.get_by_role("textbox", name="Search terms").fill("checkout rounding")
    page.get_by_role("button", name="Search", exact=True).click()
    page.locator(".citation").first.click()
    expect(page.locator(".code-lines .highlight")).to_be_visible()

    page.get_by_role("button", name="Continuity lab", exact=True).click()
    page.get_by_role("button", name="Run simulation").click()
    expect(page.get_by_text("1 uncovered of 1 evaluated")).to_be_visible()
    page.get_by_label("Replacement maintainer").fill("Alex Rivera")
    page.get_by_label("Source path for invoice calculation").fill("billing.py")
    page.get_by_label("Rounding treatment").select_option("half-up")
    page.get_by_role("button", name="Verify recovery").click()
    expect(page.get_by_text("Synthetic credential recorded")).to_be_visible()
    page.get_by_role("button", name="Run simulation").click()
    expect(page.get_by_text("0 uncovered of 1 evaluated")).to_be_visible()
    expect(page.get_by_text("Previous run: 1 uncovered")).to_be_visible()
    page.get_by_role("button", name="Apply demo billing rule change").click()
    expect(page.get_by_text("Review required", exact=True)).to_have_count(2)
    page.get_by_role("button", name="Verify recovery").click()
    expect(page.get_by_text("Threshold invoice remains taxable", exact=False)).to_be_visible()
    page.get_by_role("button", name="Evidence ledger", exact=True).click()
    expect(page.get_by_text("Chain verified")).to_be_visible()
    with page.expect_download() as download:
        page.get_by_role("link", name="Download emergency inventory").click()
    assert download.value.suggested_filename.endswith("-capsule.zip")
    assert not errors, errors
    page.close()


def android(browser, playwright):
    context = browser.new_context(**playwright.devices["Pixel 7"])
    page = context.new_page()
    page.goto(BASE)
    manifest_href = page.locator('link[rel="manifest"]').get_attribute("href")
    manifest = context.request.get(urljoin(BASE, manifest_href)).json()
    assert manifest["display"] == "standalone"
    assert {icon["sizes"] for icon in manifest["icons"]} == {"192x192", "512x512"}
    for icon in manifest["icons"]:
        assert context.request.get(urljoin(BASE, icon["src"])).ok
    page.evaluate("async () => Boolean(await navigator.serviceWorker.ready)")
    page.get_by_role("button", name="Open Continuity Lab").click()
    expect(page.get_by_role("heading", name="Continuity Lab")).to_be_visible()
    page.get_by_role("button", name="Open navigation").click()
    page.get_by_role("button", name="Source explorer").click()
    expect(page.get_by_role("heading", name="Source explorer")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    context.set_offline(True)
    page.reload(wait_until="domcontentloaded")
    expect(page.get_by_text("The workspace server is unreachable.", exact=False)).to_be_visible()
    context.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), args=["--no-sandbox"])
        try:
            desktop(browser)
            print("PASS laptop end-to-end workflow")
            android(browser, playwright)
            print("PASS Android viewport, install manifest and offline shell")
        finally:
            browser.close()
