import hashlib
import hmac
import io
import json
import os
import re
import secrets
import time
from collections import Counter, defaultdict, deque
from contextlib import asynccontextmanager
from threading import Lock
from zipfile import ZIP_DEFLATED, ZipFile

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .analysis import MAX_ARCHIVE, describe, digest, query, read_zip
from .demo import demo_archive, run_recovery
from .store import ROOT, canonical, database, migrate, record, timestamp, verify

COOKIE = "rr_session"
SESSION_TTL = 7 * 86400
AUTH_ATTEMPTS = defaultdict(deque)
AUTH_LOCK = Lock()
STATIC = ROOT / "frontend" / "dist"


@asynccontextmanager
async def lifespan(app):
    migrate()
    yield


app = FastAPI(title="RepoResilience AI", lifespan=lifespan, docs_url="/api/docs",
              openapi_url="/api/openapi.json", redoc_url=None)


@app.middleware("http")
async def protect(request, call_next):
    if (request.url.path.startswith("/api/") and request.method not in {"GET", "HEAD", "OPTIONS"}
            and request.headers.get("x-reporesilience") != "1"):
        return JSONResponse({"detail": "Missing workspace request header."}, status_code=403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    if request.url.path.startswith("/api/") or request.url.path in {"/", "/index.html", "/sw.js"}:
        response.headers["Cache-Control"] = "no-store"
    return response


class Account(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=10, max_length=128)
    name: str = Field(default="", max_length=60)


class Assessment(BaseModel):
    maintainer: str = Field(min_length=2, max_length=60)
    path: str = Field(max_length=512)
    repair: str = Field(pattern="^(half-up|truncate)$")


def password_hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1).hex()


def start_session(db, response, request, user):
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM sessions WHERE expires < ?", (int(time.time()),))
    db.execute("INSERT INTO sessions VALUES (?, ?, ?)", (digest(token.encode()), user["id"],
                                                        int(time.time()) + SESSION_TTL))
    response.set_cookie(COOKIE, token, httponly=True, samesite="strict",
                        secure=request.url.scheme == "https" or os.getenv("RR_SECURE_COOKIE") == "1",
                        max_age=SESSION_TTL)
    return {key: user[key] for key in ("id", "name", "demo")}


def current_user(request: Request):
    token = request.cookies.get(COOKIE, "")
    with database() as db:
        user = db.execute("""SELECT users.* FROM users JOIN sessions ON users.id = sessions.user_id
                            WHERE sessions.token = ? AND expires > ?""",
                          (digest(token.encode()), int(time.time()))).fetchone()
    if user is None:
        raise HTTPException(401, "Sign in to open your workspace.")
    return user


def auth_limit(request):
    now = time.monotonic()
    key = request.client.host if request.client else "unknown"
    with AUTH_LOCK:
        if len(AUTH_ATTEMPTS) >= 4096 and key not in AUTH_ATTEMPTS:
            for address in list(AUTH_ATTEMPTS):
                if now - AUTH_ATTEMPTS[address][-1] > 60:
                    del AUTH_ATTEMPTS[address]
            if len(AUTH_ATTEMPTS) >= 4096:
                raise HTTPException(429, "Please retry in a minute.")
        attempts = AUTH_ATTEMPTS[key]
        while attempts and now - attempts[0] > 60:
            attempts.popleft()
        if len(attempts) >= 16:
            raise HTTPException(429, "Please retry in a minute.")
        attempts.append(now)


def owned(db, repo_id, user):
    repo = db.execute("SELECT * FROM repositories WHERE id = ? AND user_id = ?",
                      (repo_id, user["id"])).fetchone()
    if repo is None:
        raise HTTPException(404, "Repository not found.")
    return repo


def files_for(db, repo_id):
    return db.execute("SELECT * FROM files WHERE repo_id = ? ORDER BY path", (repo_id,)).fetchall()


def import_files(db, repo_id, files):
    db.execute("DELETE FROM files WHERE repo_id = ?", (repo_id,))
    db.executemany("INSERT INTO files VALUES (?, ?, ?, ?, ?)",
                   ((repo_id, path, source, sha, json.dumps(describe(path, source)))
                    for path, (source, sha) in files.items()))
    return digest(canonical({path: sha for path, (_, sha) in files.items()}))


def store_import(user, payload, name, repo_id=None):
    try:
        files = read_zip(payload)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        if repo_id is None:
            if db.execute("SELECT COUNT(*) FROM repositories WHERE user_id = ?",
                          (user["id"],)).fetchone()[0] >= 10:
                raise HTTPException(409, "Workspace repository limit reached (10).")
            if db.execute("SELECT 1 FROM repositories WHERE user_id = ? AND name = ?",
                          (user["id"], name)).fetchone():
                raise HTTPException(409, "A repository with this name already exists. Update it from its overview.")
            repo_id = db.execute("INSERT INTO repositories(user_id, name, snapshot) VALUES (?, ?, '')",
                                 (user["id"], name)).lastrowid
        else:
            repo = owned(db, repo_id, user)
            if repo["demo"]:
                raise HTTPException(409, "The bundled demo cannot be replaced.")
        snapshot = import_files(db, repo_id, files)
        db.execute("UPDATE repositories SET snapshot = ? WHERE id = ?", (snapshot, repo_id))
        record(db, user["id"], "Snapshot indexed", repository=repo_id, snapshot=snapshot, files=len(files))
        return {"id": repo_id, "snapshot": snapshot, "files": len(files)}


async def upload(request):
    chunks = bytearray()
    async for chunk in request.stream():
        if len(chunks) + len(chunk) > MAX_ARCHIVE:
            raise HTTPException(413, "ZIP exceeds the 8 MiB upload limit.")
        chunks.extend(chunk)
    return bytes(chunks)


@app.get("/api/health")
def health():
    with database() as db:
        db.execute("SELECT 1").fetchone()
    return {"status": "ok", "storage": "SQLite"}


@app.post("/api/auth/register", status_code=201)
def register(body: Account, request: Request, response: Response):
    auth_limit(request)
    email = body.email.strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email) or email.endswith("@demo.invalid"):
        raise HTTPException(422, "Enter a valid email address.")
    salt = secrets.token_bytes(16)
    encoded = salt.hex() + ":" + password_hash(body.password, salt)
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        if db.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
            raise HTTPException(409, "An account with this email already exists.")
        cursor = db.execute("INSERT INTO users(email, name, password) VALUES (?, ?, ?)",
                            (email, body.name.strip() or email.split("@")[0], encoded))
        user = db.execute("SELECT * FROM users WHERE id = ?", (cursor.lastrowid,)).fetchone()
        return start_session(db, response, request, user)


@app.post("/api/auth/login")
def login(body: Account, request: Request, response: Response):
    auth_limit(request)
    with database() as db:
        user = db.execute("SELECT * FROM users WHERE email = ? AND demo = 0",
                          (body.email.strip().lower(),)).fetchone()
        salt, expected = user["password"].split(":") if user else ("00" * 16, "0" * 128)
        if not hmac.compare_digest(password_hash(body.password, bytes.fromhex(salt)), expected) or user is None:
            raise HTTPException(401, "Email or password is incorrect.")
        return start_session(db, response, request, user)


@app.post("/api/auth/demo", status_code=201)
def demo(request: Request, response: Response):
    auth_limit(request)
    sha, payload = demo_archive()
    files = read_zip(payload)
    with database() as db:
        user_id = db.execute("INSERT INTO users(email, name, password, demo) VALUES (?, ?, '', 1)",
                             (secrets.token_hex(12) + "@demo.invalid", "Demo workspace",)).lastrowid
        repo_id = db.execute("""INSERT INTO repositories(user_id, name, snapshot, git_sha, demo)
                             VALUES (?, 'Continuity Lab', '', ?, 1)""", (user_id, sha)).lastrowid
        snapshot = import_files(db, repo_id, files)
        db.execute("UPDATE repositories SET snapshot = ? WHERE id = ?", (snapshot, repo_id))
        baseline = run_recovery("half-up")
        if not all(check["passed"] for check in baseline["recovery"]):
            raise HTTPException(503, "Demo baseline verification failed.")
        db.execute("INSERT INTO credentials VALUES (?, ?, ?, ?, ?, ?)",
                   (repo_id, "billing.py", "Maya Chen", files["billing.py"][1],
                    "Synthetic reference exercise", timestamp()))
        record(db, user_id, "Synthetic baseline verified", repository=repo_id, commit=sha,
               maintainer="Maya Chen", checks=baseline["recovery"])
        user = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return start_session(db, response, request, user)


@app.get("/api/auth/me")
def session(user=Depends(current_user)):
    return {key: user[key] for key in ("id", "name", "demo")}


@app.post("/api/auth/logout", status_code=204)
def logout(request: Request, response: Response):
    with database() as db:
        db.execute("DELETE FROM sessions WHERE token = ?", (digest(request.cookies.get(COOKIE, "").encode()),))
    response.delete_cookie(COOKIE)


@app.get("/api/repositories")
def repositories(user=Depends(current_user)):
    with database() as db:
        return [dict(repo) for repo in db.execute("""
            SELECT repositories.*, (SELECT count(*) FROM files WHERE repo_id = repositories.id) AS file_count
            FROM repositories WHERE user_id = ? ORDER BY id
        """, (user["id"],))]


@app.post("/api/repositories", status_code=201)
async def add_repository(request: Request, name: str = Query(min_length=1, max_length=80),
                         user=Depends(current_user)):
    if not name.strip():
        raise HTTPException(422, "Enter a repository name.")
    return await run_in_threadpool(store_import, user, await upload(request), name.strip())


@app.put("/api/repositories/{repo_id}")
async def update_repository(repo_id: int, request: Request, user=Depends(current_user)):
    return await run_in_threadpool(store_import, user, await upload(request), "", repo_id)


@app.get("/api/repositories/{repo_id}")
def repository(repo_id: int, user=Depends(current_user)):
    with database() as db:
        repo = owned(db, repo_id, user)
        rows = files_for(db, repo_id)
        files = [{"path": row["path"], "digest": row["digest"], **json.loads(row["metadata"])} for row in rows]
        credentials = [dict(item) for item in db.execute("SELECT * FROM credentials WHERE repo_id = ?", (repo_id,))]
    hashes = {file["path"]: file["digest"] for file in files}
    for credential in credentials:
        credential["status"] = "Verified" if hashes.get(credential["module"]) == credential["digest"] else "Review required"
    return {**dict(repo), "files": files, "languages": dict(Counter(file["language"] for file in files)),
            "credentials": credentials, "demo_revised": bool(repo["demo"] and any(
                row["path"] == "billing.py" and "subtotal < Decimal" in row["source"] for row in rows
            ))}


@app.get("/api/repositories/{repo_id}/source")
def source(repo_id: int, path: str = Query(max_length=512), user=Depends(current_user)):
    with database() as db:
        owned(db, repo_id, user)
        file = db.execute("SELECT source FROM files WHERE repo_id = ? AND path = ?", (repo_id, path)).fetchone()
    if file is None:
        raise HTTPException(404, "Source file not found.")
    return {"path": path, "source": file["source"]}


@app.get("/api/repositories/{repo_id}/search")
def search(repo_id: int, q: str = Query(min_length=2, max_length=250), user=Depends(current_user)):
    with database() as db:
        owned(db, repo_id, user)
        return {"method": "Keyword retrieval", "citations": query(files_for(db, repo_id), q)}


@app.post("/api/repositories/{repo_id}/blackout")
def blackout(repo_id: int, maintainer: str = Query(min_length=1, max_length=60), user=Depends(current_user)):
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        repo = owned(db, repo_id, user)
        credentials = db.execute("""SELECT module, maintainer FROM credentials c JOIN files f
              ON c.repo_id = f.repo_id AND c.module = f.path AND c.digest = f.digest
              WHERE c.repo_id = ?""", (repo_id,)).fetchall()
        if not credentials:
            raise HTTPException(409, "There is no verified maintainer evidence for this snapshot.")
        maintainers = defaultdict(set)
        for row in credentials:
            maintainers[row["module"]].add(row["maintainer"])
        if not any(maintainer in people for people in maintainers.values()):
            raise HTTPException(422, "Select a maintainer with verified evidence.")
        gaps = [module for module, people in maintainers.items() if people == {maintainer}]
        result = {"maintainer": maintainer, "gaps": gaps, "modules_evaluated": len(maintainers),
                  "snapshot": repo["snapshot"], "simulation": True}
        record(db, user["id"], "Blackout simulated", repository=repo_id, **result)
        return result



@app.post("/api/repositories/{repo_id}/demo-revision")
def demo_revision(repo_id: int, user=Depends(current_user)):
    with database() as db:
        repo = owned(db, repo_id, user)
        if not repo["demo"]:
            raise HTTPException(409, "This revision is available only in Continuity Lab.")
    sha, payload = demo_archive(revised=True)
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        repo = owned(db, repo_id, user)
        if sha != repo["git_sha"]:
            snapshot = import_files(db, repo_id, read_zip(payload))
            db.execute("UPDATE repositories SET snapshot = ?, git_sha = ? WHERE id = ?",
                       (snapshot, sha, repo_id))
            record(db, user["id"], "Synthetic billing rule changed", repository=repo_id,
                   previous_commit=repo["git_sha"], commit=sha, path="billing.py", snapshot=snapshot)
        return {"commit": sha}

@app.post("/api/repositories/{repo_id}/recovery")
def recovery(repo_id: int, body: Assessment, user=Depends(current_user)):
    name = body.maintainer.strip()
    if len(name) < 2 or name.casefold() == "maya chen":
        raise HTTPException(422, "Enter a distinct replacement maintainer name.")
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        repo = owned(db, repo_id, user)
        if not repo["demo"]:
            raise HTTPException(409, "The recovery exercise is available in Continuity Lab.")
        revised = db.execute(
            "SELECT instr(source, 'subtotal < Decimal') AS revised FROM files WHERE repo_id = ? AND path = 'billing.py'",
            (repo_id,),
        ).fetchone()["revised"] > 0
        results = run_recovery(body.repair, revised=revised)
        matched = body.path.strip() == "billing.py"
        passed = matched and all(check["passed"] for check in results["recovery"])
        record(db, user["id"], "Synthetic recovery assessed", repository=repo_id, maintainer=name,
               passed=passed, source_identified=matched, commit=repo["git_sha"], **results)
        if passed:
            file = db.execute("SELECT digest FROM files WHERE repo_id = ? AND path = 'billing.py'",
                              (repo_id,)).fetchone()
            db.execute("INSERT OR REPLACE INTO credentials VALUES (?, 'billing.py', ?, ?, ?, ?)",
                       (repo_id, name, file["digest"], "Synthetic practical exercise", timestamp()))
        return {**results, "passed": passed, "source_identified": matched}


def user_events(db, user_id):
    return [dict(row) for row in db.execute("SELECT * FROM events WHERE user_id = ? ORDER BY id", (user_id,))]


@app.get("/api/evidence")
def evidence(user=Depends(current_user)):
    with database() as db:
        events = user_events(db, user["id"])
    return {"verified": verify(events), "events": [{**event, **json.loads(event["payload"])} for event in events]}


@app.get("/api/repositories/{repo_id}/capsule")
def capsule(repo_id: int, user=Depends(current_user)):
    with database() as db:
        repo = owned(db, repo_id, user)
        rows = files_for(db, repo_id)
        events = user_events(db, user["id"])
    if not verify(events):
        raise HTTPException(409, "The evidence chain could not be verified.")
    inventory = {row["path"]: {"digest": row["digest"], **json.loads(row["metadata"])} for row in rows}
    contents = {
        "repository.json": canonical({"name": repo["name"], "snapshot": repo["snapshot"], "commit": repo["git_sha"],
                                      "inventory": inventory, "source_included": False}),
        "evidence.json": canonical(events),
        "README.txt": b"RepoResilience AI recovery inventory. Source and secrets are excluded.\nVerify SHA256SUMS with sha256sum -c SHA256SUMS after extraction.\nThis inventory cannot restore source code by itself.\n",
    }
    buffer = io.BytesIO()
    with ZipFile(buffer, "w", ZIP_DEFLATED) as archive:
        for name, content in contents.items():
            archive.writestr(name, content)
        archive.writestr("SHA256SUMS", "".join(f"{digest(content)}  {name}\n" for name, content in contents.items()))
    return Response(buffer.getvalue(), media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="repository-{repo_id}-capsule.zip"'})


if STATIC.is_dir():
    app.mount("/", StaticFiles(directory=STATIC, html=True), name="frontend")
