"""Test device-only ZIP import, encrypted storage and workspace unlocking in Chrome."""
import io
import os
import re
import shutil
from urllib.parse import urlparse
from zipfile import ZIP_DEFLATED, ZipFile

from playwright.sync_api import expect, sync_playwright

URL = os.getenv("RR_PAGES_URL", "http://127.0.0.1:4100/RepoResilience-AI-/")
PASSPHRASE = "synthetic local workspace passphrase"


def archive(path):
    result = io.BytesIO()
    with ZipFile(result, "w", compression=ZIP_DEFLATED) as zip_file:
        zip_file.writestr(path, "from decimal import Decimal\ndef invoice_total():\n    return Decimal('123.45')\n")
    return {"name": "source.zip", "mimeType": "application/zip", "buffer": result.getvalue()}


def unlock(page, passphrase):
    page.get_by_label("Workspace passphrase").fill(passphrase)
    page.get_by_role("button", name="Unlock workspace").click()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), args=["--no-sandbox"])
        page = browser.new_page()
        requests = []
        errors = []
        page.on("request", lambda request: requests.append((request.method, request.url)))
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(URL)
        page.get_by_label("Workspace passphrase").fill(PASSPHRASE)
        page.get_by_label("Confirm passphrase").fill(PASSPHRASE)
        page.get_by_role("button", name="Create workspace").click()
        page.get_by_role("button", name="Import repository", exact=True).click()
        page.get_by_label("Repository name").fill("My local repository")
        page.get_by_label("ZIP archive").set_input_files(archive("../escape.py"))
        page.get_by_role("button", name="Index snapshot").click()
        expect(page.get_by_role("alert")).to_contain_text(re.compile("unsafe (filename|or oversized path)", re.IGNORECASE))
        page.get_by_label("ZIP archive").set_input_files(archive("src/billing.py"))
        page.get_by_role("button", name="Index snapshot").click()
        expect(page.get_by_role("heading", name="My local repository")).to_be_visible()
        page.get_by_role("button", name="Source search").click()
        page.get_by_label("Search terms").fill("invoice total")
        page.get_by_role("button", name="Search", exact=True).click()
        page.get_by_role("button", name="src/billing.py:2", exact=False).first.click()
        expect(page.locator(".code-lines .highlight")).to_contain_text("invoice_total")
        ciphertext_only = page.evaluate("""async () => new Promise((resolve, reject) => {
          const open = indexedDB.open('reporesilience-ai-local-workspace-v1');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const request = open.result.transaction('vault').objectStore('vault').get('current');
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              const record = request.result;
              resolve(record.ciphertext instanceof ArrayBuffer &&
                !JSON.stringify(record).includes('My local repository') &&
                !new TextDecoder().decode(record.ciphertext).includes('invoice_total'));
              open.result.close();
            };
          };
        })""")
        assert ciphertext_only
        page.get_by_role("button", name="Lock workspace").click()
        expect(page.get_by_role("heading", name="Unlock your local workspace")).to_be_visible()
        unlock(page, "an incorrect passphrase")
        expect(page.get_by_role("alert")).to_contain_text("could not unlock")
        unlock(page, PASSPHRASE)
        expect(page.get_by_role("heading", name="My local repository")).to_be_visible()
        page.get_by_role("button", name="Evidence ledger").click()
        expect(page.get_by_text("Chain verified")).to_be_visible()
        expect(page.get_by_text("Local snapshot indexed", exact=True)).to_be_visible()
        page.reload()
        expect(page.get_by_role("heading", name="Unlock your local workspace")).to_be_visible()
        unlock(page, PASSPHRASE)
        expect(page.get_by_role("heading", name="My local repository")).to_be_visible()
        page.get_by_role("button", name="Update snapshot").click()
        page.get_by_label("ZIP archive").set_input_files(archive("revised.py"))
        page.get_by_role("button", name="Index snapshot").click()
        expect(page.get_by_role("dialog")).to_have_count(0)
        page.get_by_role("button", name="Browse source").click()
        expect(page.get_by_role("button", name="revised.py")).to_be_visible()
        assert all(method == "GET" and urlparse(url).netloc == urlparse(URL).netloc
                   and "/api/" not in url for method, url in requests), requests
        assert not errors, errors
        print("PASS Chrome-only encrypted ZIP workspace, update, evidence, lock, refresh, and no uploads")
        browser.close()
