import ast
import hashlib
import io
import re
from pathlib import PurePosixPath
from zipfile import BadZipFile, ZipFile

MAX_ARCHIVE = 8 * 1024 * 1024
MAX_SOURCE = 4 * 1024 * 1024
SKIP = {".git", ".github", "node_modules", ".venv", "vendor", "dist", "build", "__pycache__"}
LANGUAGES = {".py": "Python", ".js": "JavaScript", ".jsx": "JavaScript", ".ts": "TypeScript",
             ".tsx": "TypeScript", ".java": "Java", ".kt": "Kotlin", ".go": "Go", ".rs": "Rust",
             ".rb": "Ruby", ".cs": "C#", ".php": "PHP", ".sql": "SQL", ".md": "Markdown"}
TEXT = set(LANGUAGES) | {".json", ".toml", ".yaml", ".yml", ".txt", ".html", ".css", ".sh"}
REDACT = re.compile(
    r"(?i)(?:[\w-]*(?:password|passwd|secret|token|api[_-]?key|private[_-]?key)[\w-]*[\"']?\s*[:=]"
    r"|\b(?:gh[pousr]_|sk-|AKIA)[0-9a-zA-Z_-]{10,}|://[^\s/@]+:[^\s/@]+@)"
)


def digest(value):
    return hashlib.sha256(value).hexdigest()


def sanitize(content):
    if re.search(r"-----BEGIN [A-Z ]*PRIVATE KEY-----", content):
        return None
    return "\n".join("[redacted sensitive assignment]" if REDACT.search(line) else line
                     for line in content.splitlines())


def read_zip(payload):
    if len(payload) > MAX_ARCHIVE:
        raise ValueError("ZIP exceeds the 8 MiB upload limit.")
    result = {}
    total = 0
    try:
        with ZipFile(io.BytesIO(payload)) as archive:
            if len(archive.infolist()) > 3000:
                raise ValueError("ZIP contains too many entries (limit 3,000).")
            for entry in archive.infolist():
                path = PurePosixPath(entry.filename)
                if (path.is_absolute() or ".." in path.parts or "\\" in entry.filename
                        or any(":" in part for part in path.parts)):
                    raise ValueError("ZIP contains an unsafe path.")
                if (entry.external_attr >> 16) & 0o170000 == 0o120000:
                    raise ValueError("ZIP contains a symbolic link.")
                if (entry.is_dir() or not path.parts or any(part in SKIP or part.startswith(".") for part in path.parts)
                        or re.search(r"credential|secret|keyring", path.name, re.I)):
                    continue
                if path.suffix.lower() not in TEXT and path.name not in {"Dockerfile", "Makefile"}:
                    continue
                if entry.file_size > 256 * 1024:
                    continue
                total += entry.file_size
                if total > MAX_SOURCE:
                    raise ValueError("ZIP exceeds the 4 MiB indexed source limit.")
                raw = archive.read(entry)
                try:
                    source = raw.decode("utf-8")
                except UnicodeDecodeError:
                    continue
                if "\x00" in source:
                    continue
                safe = sanitize(source)
                if safe is not None:
                    if str(path) in result:
                        raise ValueError("ZIP contains duplicate source paths.")
                    result[str(path)] = (safe, digest(raw))
    except (BadZipFile, RuntimeError, NotImplementedError, OSError) as exc:
        raise ValueError("Upload a readable, unencrypted ZIP archive.") from exc
    if not result:
        raise ValueError("The ZIP does not contain supported source or documentation files.")
    if len(result) > 500:
        raise ValueError("ZIP exceeds the 500 indexed file limit.")
    return result


def describe(path, source):
    suffix = PurePosixPath(path).suffix.lower()
    symbols = []
    imports = []
    if suffix == ".py":
        try:
            tree = ast.parse(source)
        except (ValueError, SyntaxError, RecursionError):
            tree = None
        if tree is not None:
            for node in ast.walk(tree):
                if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                    symbols.append({"name": node.name, "line": node.lineno})
                elif isinstance(node, ast.Import):
                    imports.extend(alias.name for alias in node.names)
                elif isinstance(node, ast.ImportFrom):
                    imports.append("." * node.level + (node.module or ""))
    elif suffix in {".js", ".jsx", ".ts", ".tsx"}:
        imports = re.findall(r"(?:from\s*|import\s*)[\"']([^\"']+)[\"']", source)
        symbols = [{"name": match[1], "line": source.count("\n", 0, match.start()) + 1}
                   for match in re.finditer(r"\b(?:function|class|interface)\s+(\w+)", source)]
    return {"language": LANGUAGES.get(suffix, "Configuration"), "symbols": symbols,
            "imports": sorted(set(imports))}


def query(files, question):
    terms = set(re.findall(r"[\w-]{3,}", question.lower())) - {
        "the", "what", "where", "how", "does", "which", "and", "are", "for", "this", "with", "from", "find", "show"
    }
    ranked = []
    for row in files:
        path = row["path"]
        path_score = len(terms.intersection(re.findall(r"[\w]+", path.lower().replace("_", " "))))
        for number, line in enumerate(row["source"].splitlines(), 1):
            if not line.strip() or line.startswith("[redacted"):
                continue
            score = 3 * len(terms.intersection(re.findall(r"[\w-]+", line.lower().replace("_", " "))))
            if score or path_score:
                ranked.append((-(score + path_score), path, number, line.strip()[:240]))
    return [{"path": path, "line": number, "text": line}
            for _, path, number, line in sorted(ranked)[:10]]
