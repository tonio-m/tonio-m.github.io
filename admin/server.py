"""Admin API for mtonio.com: edit the Markdown under src/ and rebuild the static site.

Runs on 127.0.0.1 behind nginx at /admin/api/ (see admin/README.md). Every request needs
the X-Admin-Token header to match ADMIN_TOKEN. It writes files and runs build.build(),
and never touches git: committing the changes stays a manual step.

    ADMIN_TOKEN=... python3 admin/server.py [port]
"""
import hmac
import json
import logging
import os
import pathlib
import re
import secrets
import sys
import threading
import time
import unicodedata
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402

log = logging.getLogger("mtonio-admin")
TOKEN = os.environ["ADMIN_TOKEN"]
DOC = re.compile(r"^(essays/[a-z0-9-]{1,80}|pages/(home|about))$")
LEVEL = re.compile(r"^\w[\w '?!&%+./-]{0,23}$")
IMAGE_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}
MAX_TEXT = 1_000_000
MAX_IMAGE = 12_000_000
LOCK = threading.Lock()  # one write + rebuild at a time


class BadRequest(Exception):
    pass


def doc_path(doc: str) -> pathlib.Path:
    if not DOC.match(doc or ""):
        raise BadRequest("unknown document")
    return build.SRC / f"{doc}.md"


def slugify(title: str) -> str:
    ascii_ = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_.lower()).strip("-")[:60].strip("-")
    return slug or "essay"


def write_and_build(path: pathlib.Path, text: str | None) -> None:
    """Write (or delete, when text is None) one source file and rebuild; undo it if the build fails."""
    old = path.read_text() if path.exists() else None
    with LOCK:
        if text is None:
            path.unlink()
        else:
            tmp = path.with_suffix(".tmp")
            tmp.write_text(text)
            os.replace(tmp, path)
        try:
            build.build()
        except Exception:
            if old is None:
                path.unlink(missing_ok=True)
            else:
                path.write_text(old)
            build.build()
            raise


def save_doc(doc: str, text: str) -> None:
    path = doc_path(doc)
    if not path.exists():
        raise BadRequest("that document does not exist")
    if len(text) > MAX_TEXT:
        raise BadRequest("text is too long")
    if doc.startswith("essays/"):
        try:
            build.parse_essay(text, path.stem)
        except ValueError as e:
            raise BadRequest(str(e))
    write_and_build(path, text)
    log.info("saved %s (%d chars)", doc, len(text))


def create_essay(data: dict) -> str:
    title = " ".join(str(data.get("title", "")).split())
    if not title or len(title) > 120:
        raise BadRequest("the title must be 1 to 120 characters")
    text = (f"---\ntitle: {title}\ndate: {data.get('date', '')}\nconfidence: {data.get('confidence', '')}\n"
            f"lang: {data.get('lang', 'en')}\n---\n\nWrite here.\n")
    slug = base = slugify(title)
    n = 2
    while (build.SRC / "essays" / f"{slug}.md").exists():
        slug, n = f"{base}-{n}", n + 1
    try:
        build.parse_essay(text, slug)
    except ValueError as e:
        raise BadRequest(str(e))
    write_and_build(build.SRC / "essays" / f"{slug}.md", text)
    log.info("created essays/%s", slug)
    return slug


def delete_essay(doc: str) -> None:
    path = doc_path(doc)
    if not doc.startswith("essays/") or not path.exists():
        raise BadRequest("only existing essays can be deleted")
    write_and_build(path, None)
    (build.ROOT / "essays" / f"{path.stem}.html").unlink(missing_ok=True)
    log.info("deleted %s", doc)


def levels() -> dict:
    used = [e["confidence"] for e in build.load_essays()]
    return {"colours": list(build.COLOURS),
            "levels": [{"name": n, "colour": c, "class": build.COLOURS[c], "used": used.count(n)}
                       for n, c in build.load_levels().items()]}


def write_levels(data: dict) -> None:
    write_and_build(build.LEVELS, json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def add_level(data: dict) -> None:
    name, colour, old = " ".join(str(data.get("name", "")).split()), data.get("colour"), build.load_levels()
    if not LEVEL.match(name):
        raise BadRequest("a level is 1 to 24 letters, numbers, spaces or simple punctuation")
    if name.lower() in (n.lower() for n in old):
        raise BadRequest("that level already exists")
    if colour not in build.COLOURS:
        raise BadRequest(f"the colour must be one of: {', '.join(build.COLOURS)}")
    write_levels({**old, name: colour})
    log.info("added confidence level %s", name)


def delete_level(name: str) -> None:
    old = build.load_levels()
    if name not in old:
        raise BadRequest("that level does not exist")
    if any(e["confidence"] == name for e in build.load_essays()):
        raise BadRequest("an essay still uses that level")
    if len(old) == 1:
        raise BadRequest("keep at least one level")
    write_levels({n: c for n, c in old.items() if n != name})
    log.info("deleted confidence level %s", name)


def save_image(kind: str, data: bytes) -> str:
    ext = IMAGE_TYPES.get(kind)
    if not ext:
        raise BadRequest("images must be jpeg, png, webp or gif")
    if not data or len(data) > MAX_IMAGE:
        raise BadRequest("images must be under 12 MB")
    name = f"{time.strftime('%Y%m%d-%H%M%S')}-{secrets.token_hex(3)}.{ext}"
    folder = build.ROOT / "essays" / "img"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_bytes(data)
    log.info("uploaded essays/img/%s (%d bytes)", name, len(data))
    return f"/essays/img/{name}"


class Handler(BaseHTTPRequestHandler):
    server_version = "mtonio-admin"

    def send(self, code: int, body: str | dict = "", kind: str = "text/plain; charset=utf-8") -> None:
        if isinstance(body, dict):
            body, kind = json.dumps(body), "application/json"
        raw = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def authorized(self) -> bool:
        if hmac.compare_digest(self.headers.get("X-Admin-Token", "").encode(), TOKEN.encode()):
            return True
        time.sleep(1)  # slow down guessing
        log.warning("rejected token from %s", self.headers.get("X-Real-IP", self.client_address[0]))
        self.send(401, "token rejected")
        return False

    def body(self, limit: int) -> bytes:
        size = int(self.headers.get("Content-Length") or 0)
        if size > limit:
            raise BadRequest("request is too large")
        return self.rfile.read(size)

    def json(self) -> dict:
        try:
            return json.loads(self.body(MAX_TEXT * 2) or b"{}")
        except json.JSONDecodeError:
            raise BadRequest("expected JSON")

    def route(self, method: str) -> None:
        url = urllib.parse.urlsplit(self.path)
        action = url.path.removeprefix("/admin/api/")
        if method == "GET" and action == "doc":
            doc = urllib.parse.parse_qs(url.query).get("path", [""])[0]
            return self.send(200, doc_path(doc).read_text())
        if method == "GET" and action == "levels":
            return self.send(200, levels())
        if method == "POST" and action == "level":
            add_level(self.json())
            return self.send(204)
        if method == "POST" and action == "level-delete":
            delete_level(self.json().get("name", ""))
            return self.send(204)
        if method == "POST" and action == "check":
            return self.send(204)
        if method == "POST" and action == "doc":
            data = self.json()
            save_doc(data.get("path", ""), str(data.get("text", "")))
            return self.send(204)
        if method == "POST" and action == "essay":
            return self.send(200, {"slug": create_essay(self.json())})
        if method == "POST" and action == "delete":
            delete_essay(self.json().get("path", ""))
            return self.send(204)
        if method == "POST" and action == "image":
            return self.send(200, {"url": save_image(self.headers.get("Content-Type", ""), self.body(MAX_IMAGE))})
        self.send(404, "not found")

    def handle_method(self, method: str) -> None:
        if not self.authorized():
            return
        try:
            self.route(method)
        except BadRequest as e:
            self.send(400, str(e))
        except FileNotFoundError:
            self.send(404, "that document does not exist")
        except Exception:
            log.exception("request failed: %s %s", method, self.path)
            self.send(500, "something broke on the server; the change was not kept")

    def do_GET(self) -> None:
        self.handle_method("GET")

    def do_POST(self) -> None:
        self.handle_method("POST")

    def log_message(self, fmt: str, *args) -> None:  # quiet default access log; we log decisions instead
        pass


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8790
    log.info("listening on 127.0.0.1:%d, site at %s", port, ROOT)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
