"""Export only the built-in synthetic lab for the public GitHub Pages build."""
import json
from pathlib import Path

from backend.analysis import describe, digest, read_zip
from backend.demo import demo_archive, run_recovery
from backend.store import canonical

ROOT = Path(__file__).resolve().parents[1]


def make_snapshot(revised):
    sha, payload = demo_archive(revised=revised)
    sources = read_zip(payload)
    files = [{"path": path, "digest": checksum, **describe(path, source)}
             for path, (source, checksum) in sorted(sources.items())]
    languages = {}
    for entry in files:
        language = entry["language"]
        languages[language] = languages.get(language, 0) + 1
    return {
        "git_sha": sha,
        "snapshot": digest(canonical({path: checksum for path, (_, checksum) in sources.items()})),
        "files": files,
        "sources": {path: source for path, (source, _) in sources.items()},
        "languages": languages,
        "checks": {
            "truncate": run_recovery("truncate", revised=revised),
            "half-up": run_recovery("half-up", revised=revised),
        },
    }


if __name__ == "__main__":
    output = ROOT / "frontend" / "dist-pages" / "continuity.json"
    output.write_text(json.dumps({
        "original": make_snapshot(False),
        "revised": make_snapshot(True),
    }, ensure_ascii=False), encoding="utf-8")
