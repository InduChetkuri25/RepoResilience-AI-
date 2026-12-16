import hashlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

from fastapi.testclient import TestClient

from backend import main, store

HEADERS = {"X-RepoResilience": "1"}


def archive(files):
    payload = io.BytesIO()
    with ZipFile(payload, "w") as output:
        for path, source in files.items():
            output.writestr(path, source)
    return payload.getvalue()


class PlatformTests(unittest.TestCase):
    def setUp(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        self.path = Path(temp) / "test.db"
        self.enterContext(patch.object(store, "DB", self.path))
        self.enterContext(patch.object(main, "AUTH_ATTEMPTS", main.defaultdict(main.deque)))
        self.client = self.enterContext(TestClient(main.app, headers=HEADERS))

    def account(self, email="developer@example.test"):
        return {"email": email, "name": "Developer", "password": "test-password-123"}

    def create(self, email="developer@example.test"):
        response = self.client.post("/api/auth/register", json=self.account(email))
        self.assertEqual(response.status_code, 201)

    def upload(self, payload, name="demo"):
        return self.client.post("/api/repositories", params={"name": name}, content=payload)

    def demo(self):
        response = self.client.post("/api/auth/demo")
        self.assertEqual(response.status_code, 201, response.text)
        return self.client.get("/api/repositories").json()[0]["id"]

    def test_registration_login_signout_and_revocation(self):
        self.assertEqual(self.client.get("/api/repositories").status_code, 401)
        self.create()
        self.assertEqual(self.client.get("/api/auth/me").json()["name"], "Developer")
        previous = self.client.cookies.get(main.COOKIE)
        self.assertEqual(self.client.post("/api/auth/logout").status_code, 204)
        self.client.cookies.set(main.COOKIE, previous)
        self.assertEqual(self.client.get("/api/auth/me").status_code, 401)
        self.client.cookies.clear()
        invalid = {**self.account(), "password": "wrong-password-123"}
        self.assertEqual(self.client.post("/api/auth/login", json=invalid).status_code, 401)
        self.assertEqual(self.client.post("/api/auth/login", json=self.account()).status_code, 200)

    def test_cross_site_mutation_rejected(self):
        response = TestClient(main.app).post("/api/auth/register", json=self.account())
        self.assertEqual(response.status_code, 403)

    def test_import_find_dependencies_and_source_citations(self):
        self.create()
        created = self.upload(archive({
            ".env": "SECRET=abc", "billing.py": "from decimal import Decimal\ndef invoice():\n    return Decimal(1)\n",
            "app.js": "import {total} from './data.js';\nconst api_key = 'secret value';\n",
        }))
        self.assertEqual(created.status_code, 201, created.text)
        path = "/api/repositories/" + str(created.json()["id"])
        details = self.client.get(path).json()
        self.assertEqual(details["languages"], {"JavaScript": 1, "Python": 1})
        self.assertEqual(details["files"][1]["imports"], ["decimal"])
        self.assertEqual(details["files"][1]["symbols"], [{"name": "invoice", "line": 2}])
        citation = self.client.get(path + "/search", params={"q": "invoice"}).json()["citations"][0]
        self.assertEqual((citation["path"], citation["line"]), ("billing.py", 2))
        self.assertNotIn("secret value", self.client.get(path + "/source", params={"path": "app.js"}).text)
        self.assertEqual(self.client.get(path + "/source", params={"path": ".env"}).status_code, 404)

    def test_path_validation_and_invalid_upload(self):
        self.create()
        self.assertEqual(self.upload(archive({"../unsafe.py": "pass"})).status_code, 422)
        self.assertEqual(self.upload(b"not a zip").status_code, 422)
        self.assertEqual(self.upload(archive({"empty.bin": "binary"})).status_code, 422)
        self.assertEqual(self.client.get("/api/repositories").json(), [])

    def test_repository_object_access_is_private(self):
        self.create()
        repo_id = self.upload(archive({"hello.py": "print('hello')"})).json()["id"]
        self.create("other@example.test")
        path = f"/api/repositories/{repo_id}"
        for endpoint in ("", "/source?path=hello.py", "/search?q=hello", "/capsule"):
            self.assertEqual(self.client.get(path + endpoint).status_code, 404)
        self.assertEqual(self.client.put(path, content=archive({"other.py": "pass"})).status_code, 404)
        self.assertEqual(self.client.get("/api/repositories").json(), [])

    def test_snapshot_reindex_updates_source_and_persists(self):
        self.create()
        first = self.upload(archive({"first.py": "pass"})).json()
        path = f"/api/repositories/{first['id']}"
        revised = self.client.put(path, content=archive({"second.py": "print(2)"})).json()
        self.assertNotEqual(first["snapshot"], revised["snapshot"])
        with TestClient(main.app, headers=HEADERS) as restarted:
            self.assertEqual(restarted.post("/api/auth/login", json=self.account()).status_code, 200)
            self.assertEqual(restarted.get(path).json()["files"][0]["path"], "second.py")
            self.assertEqual(restarted.get("/api/evidence").json()["verified"], True)

    def test_demo_recovery_reverification_and_capsule(self):
        repo_id = self.demo()
        path = f"/api/repositories/{repo_id}"
        original = self.client.get(path).json()
        self.assertEqual(len(original["git_sha"]), 40)
        before = self.client.post(path + "/blackout", params={"maintainer": "Maya Chen"}).json()
        self.assertEqual(before["gaps"], ["billing.py"])
        body = {"maintainer": "Alex Rivera", "path": "billing.py", "repair": "truncate"}
        failed = self.client.post(path + "/recovery", json=body).json()
        self.assertFalse(failed["passed"])
        body["repair"] = "half-up"
        passed = self.client.post(path + "/recovery", json=body).json()
        self.assertTrue(passed["passed"])
        self.assertEqual(sum(check["passed"] for check in passed["baseline"]), 1)
        self.assertEqual(sum(check["passed"] for check in passed["recovery"]), 3)
        after = self.client.post(path + "/blackout", params={"maintainer": "Maya Chen"}).json()
        self.assertEqual(after["gaps"], [])
        revised = self.client.post(path + "/demo-revision").json()
        self.assertNotEqual(revised["commit"], original["git_sha"])
        details = self.client.get(path).json()
        self.assertTrue(details["demo_revised"])
        self.assertEqual({item["status"] for item in details["credentials"]}, {"Review required"})
        repeated = self.client.post(path + "/recovery", json=body).json()
        self.assertTrue(repeated["passed"])
        self.assertEqual(len(repeated["recovery"]), 4)
        output = self.client.get(path + "/capsule")
        self.assertEqual(output.status_code, 200)
        with ZipFile(io.BytesIO(output.content)) as capsule:
            for line in capsule.read("SHA256SUMS").decode().splitlines():
                expected, filename = line.split("  ")
                self.assertEqual(hashlib.sha256(capsule.read(filename)).hexdigest(), expected)
            self.assertFalse(json.loads(capsule.read("repository.json"))["source_included"])
            self.assertTrue(store.verify(json.loads(capsule.read("evidence.json"))))

    def test_evidence_integrity_detects_modified_payload(self):
        self.demo()
        with store.database() as db:
            db.execute("UPDATE events SET payload = '{}'")
        self.assertFalse(self.client.get("/api/evidence").json()["verified"])
        repo_id = self.client.get("/api/repositories").json()[0]["id"]
        self.assertEqual(self.client.get(f"/api/repositories/{repo_id}/capsule").status_code, 409)
