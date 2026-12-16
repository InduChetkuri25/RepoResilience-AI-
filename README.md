# RepoResilience AI

**By CHETKURI INDU**

Build. Understand. Verify. Recover. Continue.

RepoResilience AI is a repository intelligence and engineering continuity workspace. This release delivers a private SQLite-backed repository inspector and an evidence-backed continuity workflow using the synthetic Continuity Lab. It uses deterministic analysis and has no cloud AI or paid API requirement.

## Run on a laptop

Requires Python 3.11+ and Git. Building the frontend from source also requires Node.js 20.19+ or 22.12+ and npm. The laptop ZIP includes the built frontend, so skip the npm commands if using it.

```sh
python -m venv .venv
# Activate .venv with your shell's activation command.
python -m pip install -r requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
python -m uvicorn backend.main:app --host 127.0.0.1 --port 3000
```

Use the URL printed by Uvicorn on the same laptop. After installation, local operation needs no internet connection. SQLite lives in `data/workspace.db`. Set `RR_DB` to use another database file. Stop the server before copying the database for a local backup.

## Install on Android or laptop

Open the app from a reachable HTTPS host on Android Chrome or laptop Chrome/Edge. Choose **Install app** in the app or browser menu. The Android delivery is a Progressive Web App. The installed shell can open offline. Repository data and sign-in require a reachable workspace server. On the laptop, that server can run locally with internet disconnected.

To preview inside a Cloud task, run the server with `--host 0.0.0.0 --port 3000` and configure an HTTP preview for port 3000. A loopback URL inside Cloud cannot be opened from another device. For any wider rollout, terminate TLS, set `RR_SECURE_COOKIE=1`, configure trusted proxy headers and review operational and security gaps below.

## Try the continuity workflow

1. Choose **Open Continuity Lab**. The app creates a private demo workspace with a real deterministic synthetic Git history. People and business data are fictional.
2. In **Source search**, search for `checkout rounding`. Open an excerpt to jump to its line. In **Architecture**, inspect the declared imports.
3. Open **Continuity lab**, run a blackout for Maya Chen, and observe that billing loses its only verified maintainer.
4. Enter a replacement name and locate the billing source path. Use the appropriate rounding treatment. A successful assessment runs the trusted synthetic checkout checks and records a module-specific credential.
5. Repeat the blackout and compare uncovered-module counts. Apply the demo billing rule change. Observe that older billing credentials require review, then reverify the replacement on the revised checks.
6. Open **Evidence ledger** to inspect the recorded outcomes. Download the emergency inventory and verify its contents with `sha256sum -c SHA256SUMS` after extraction.

For your own repository, export its committed source with `git archive --format=zip -o repository.zip HEAD` and choose **Import**. Imports store a source snapshot and SHA-256 fingerprints. They do not retain the Git archive history. Source paths not supported by the indexer are omitted. The emergency inventory contains metadata and workspace evidence without source files or a Git bundle.

## Architecture and security

```mermaid
flowchart LR
    Client[React PWA] --> API[FastAPI]
    API --> SQLite[SQLite]
    API --> Index[Read-only ZIP indexer]
    API --> Lab[Trusted synthetic recovery checks]
    Lab --> SQLite
```

- **Storage.** Users own repositories and evidence. Files are keyed by repository and source path. Readiness records use repository, module, maintainer, and the module fingerprint. Ledger events store canonical JSON, its predecessor digest and a SHA-256 digest. Use `/api/docs` for Swagger UI and `/api/openapi.json` for the self-contained API schema.
- **Application boundary.** Passwords use scrypt, session tokens are random and stored hashed, and repository access is checked server-side. Mutations require a same-origin request header and the auth cookie is HTTP-only and SameSite Strict. Auth throttling is process-local.
- **Import boundary.** Archive entries are read in memory without extraction to disk. Unsafe paths and symlinks are rejected. Archives, input size and indexed files are capped. Sensitive files and common credential-shaped lines are filtered. Review source before uploading it because pattern-based filtering cannot identify every secret. Imported code is never run.
- **Evidence boundary.** The ledger can detect changed rows when the recorded chain no longer matches. A database administrator who rewrites and rehashes the entire chain can replace its history. Demo credentials show evidence for the bundled synthetic scenario only.
- **Execution model.** ZIP analysis runs on a worker thread while the client shows progress. Updates reindex the snapshot atomically. This release does not provide a durable job queue, incremental reindexing, job cancellation or arbitrary repository code execution.

## Feature status and roadmap

| Area | Status | Scope |
| --- | --- | --- |
| Responsive workspace, accounts and local demo | Implemented and tested | Desktop and Android viewport, browser installation, local sessions, private repository access and light/dark themes |
| Local repository import and analysis | Implemented and tested | ZIP snapshots, source browser, Python symbol inventory, Python/JS/TS imports and line citations |
| Continuity evidence workflow | Implemented and tested | Synthetic blackout, recovery checks, before/after comparisons, fingerprint-based invalidation, focused reverification |
| Evidence and emergency export | Implemented and tested | Hash verification, JSON evidence, inventory ZIP and content checksums |
| Offline operation | Partial | Laptop-local server works offline after setup. Android offline access is limited to the app shell |
| Architecture and intelligence | Partial | Import map and deterministic keyword retrieval. Semantic search, graphical layout, impact assessment and local model integration remain future work |
| Git hosting and collaboration | Planned | Remote import, Git transport, branches, editing, organizations, issues and reviews |
| Operational readiness | Planned | Role delegation, password reset and email verification, production-wide quotas, cross-workspace features, secure isolation, scheduled backups and restore drills |
| Wider continuity coverage | Planned | User-supplied contracts and journeys, policy enforcement, independent assessments for imported code, multi-repository metrics and Git bundle recovery |

The next milestone is authenticated Git import and incremental indexing. Follow it with configurable handover contracts, policy enforcement and verified recovery from repository bundles. Broader collaboration and production hardening require separate implementation and validation.

## Validation

```sh
python -m pip install -r requirements-test.txt
python -m unittest discover -s tests -v
# With the production build running on port 3000 and Chromium installed:
python tests/browser_smoke.py
```

The API suite checks persistence, authorization, archive safety, citations, synthetic recovery, invalidation and ledger integrity. The browser checks cover the full laptop workflow and an emulated Android Pixel 7 with a service worker and offline-shell fallback.

## Build the public GitHub Pages demo

The GitHub Pages build includes the synthetic Continuity Lab and a separate browser-only workspace. The Lab stores its synthetic session in memory-backed browser session storage and displays the bundled Python checks generated at build time.

Choose **Create a local workspace** in Chrome and set a passphrase. Import a repository ZIP to browse source, inspect declared imports, search cited lines, update snapshots and read the local evidence ledger. The site reads ZIPs in the browser and stores the workspace in IndexedDB using AES-GCM encryption with a key derived from the passphrase. One workspace is supported per browser profile. Lock the workspace before leaving a shared profile. The site does not recover forgotten passphrases, synchronize devices, or retain data if Chrome clears the site's storage.

The browser build supports ZIPs up to 8 MiB, at most 4 MiB of indexed text per import and 24 MiB of total workspace data. Imported code is never executed. The full server's account administration and server-side functions are available through a separate hosted deployment.

```sh
npm --prefix frontend ci
npm --prefix frontend run build -- --mode pages
python -m scripts.build_pages_data
touch frontend/dist-pages/.nojekyll
```

Publish `index.html`, `icon-192.png`, `assets/`, `continuity.json`, and `.nojekyll` from `frontend/dist-pages` to the root of the `gh-pages` branch. Only the built-in Continuity Lab data is exported. GitHub Pages serves the project at its repository subpath.

To test locally, serve the build at a matching project subpath and run `python tests/pages_smoke.py` and `python tests/local_workspace_smoke.py`. Override the test URL with `RR_PAGES_URL` if needed.

## Host private workspaces over HTTPS

Deploy the root `Dockerfile` as one service. Set `PORT` to the port provided by the host, mount a writable persistent volume at `/app/data` for user ID 10001, and put the service behind the host's HTTPS endpoint. The container uses secure cookies and stores its SQLite database on that volume. The image excludes local data and credentials. Use one replica per database and back up the volume.

Use `/api/health` for the readiness check. Verify registration, ZIP import, unauthenticated access denial, and persistence after a restart at the deployed origin before using it for real data.

To point the existing public GitHub Pages URL to the verified server, set `VITE_RR_WORKSPACE_URL` to its HTTPS URL when building in Pages mode, then publish the updated Pages assets. The Pages site adds an **Open private workspace** button. The browser navigates to the server's HTTPS origin, where authentication and uploads are handled by the same application.
