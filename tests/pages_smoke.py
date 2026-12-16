"""Check the public GitHub Pages build under a project URL prefix."""
import os
import shutil

from playwright.sync_api import expect, sync_playwright

URL = os.getenv("RR_PAGES_URL", "http://127.0.0.1:4100/RepoResilience-AI-/")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), args=["--no-sandbox"])
        page = browser.new_page()
        errors = []
        api_requests = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda request: api_requests.append(request.url) if "/api/" in request.url else None)
        page.goto(URL)
        expect(page.get_by_text("No account required.", exact=False)).to_be_visible()
        page.get_by_role("button", name="Open Continuity Lab").click()
        expect(page.get_by_role("heading", name="Continuity Lab")).to_be_visible()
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
        page.get_by_role("button", name="Apply demo billing rule change").click()
        expect(page.get_by_text("Review required", exact=True)).to_have_count(2)
        page.get_by_role("button", name="Evidence ledger", exact=True).click()
        expect(page.get_by_text("Chain verified")).to_be_visible()
        page.reload()
        expect(page.get_by_role("heading", name="Continuity Lab")).to_be_visible()
        assert not api_requests, api_requests
        assert not errors, errors
        print("PASS public GitHub Pages demo workflow")
        browser.close()
