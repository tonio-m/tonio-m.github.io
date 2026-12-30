# /// script
# requires-python = ">=3.11"
# dependencies = ["markdown-it-py>=3"]
# ///
"""Build mtonio.com: src/ -> plain HTML files at the repo root.

    uv run build.py

Everything written by hand is Markdown under src/:
  src/essays/<slug>.md  essays, with a small `key: value` front matter
                        (title, date, confidence, lang, optional subtitle and disclaimer)
  src/pages/home.md     the intro line on the home page (also the link preview description)
  src/pages/about.md    the about page text
admin/server.py edits these same files and calls build() after each change.
"""
import datetime
import html
import json
import math
import pathlib
import re

from markdown_it import MarkdownIt

import atlas

ROOT = pathlib.Path(__file__).parent
SRC = ROOT / "src"
SITE = "https://mtonio.com"
RECENT = 3
CV = "https://docs.google.com/document/d/e/2PACX-1vT_SwY7YOLwgO5fN6P6FAJj2lhnoE2tpRY0Z_sCT3lMH1pGZ__X4Q5CkOiGWLECo-5BqHWT9CSjbN-W/pub"
SOCIAL = ('<a href="https://github.com/tonio-m">GitHub</a> &nbsp;/&nbsp; '
          '<a href="https://twitter.com/0toinpu0">X</a> &nbsp;/&nbsp; '
          '<a href="https://www.linkedin.com/in/vieira-marco/">LinkedIn</a>')
CONFIDENCE = {"study notes": "c-study", "certain": "c-certain", "fairly confident": "c-fair",
              "half joking": "c-joke", "outdated": "c-old"}
LANGS = ("en", "pt")
# Link preview image: Dresden Codex pp. 60 + 47, SLUB Dresden scans (public domain), colour-graded
OG_IMAGE = ("/og.jpg", "Dresden Codex pages 60 and 47: three figures on a red ground beside glyph columns "
            "and a seated blue figure")
# Background glyph per page: (file in glyphs/, inline position from the design)
FIGURES = {
    "home": ("descending-god", "right:-40px;top:40px;width:560px;height:1400px"),
    "essays": ("serpent", "right:-20px;top:110px;width:420px;height:1000px"),
    "about": ("figure-pair", "right:-140px;top:90px;width:640px;height:820px"),
    "essay": ("deity-smoke", "right:-160px;top:150px;width:580px;height:640px"),
}
TABS = [("essays", "/essays", "ESSAYS"), ("about", "/about", "ABOUT")]

md = MarkdownIt("commonmark", {"typographer": False}).enable("table")


def nav(active: str) -> str:
    tabs = [f'<a class="tab{" on" if key == active else ""}" href="{href}"><i></i>{label}</a>'
            for key, href, label in TABS]
    tabs.append(f'<a class="tab" href="{CV}" target="_blank" rel="noopener"><i></i>CV ↗</a>')
    tabs.append('<button class="sw" type="button" aria-label="Switch to light mode"><b></b></button>')
    return '<nav aria-label="Site">' + "".join(tabs) + "</nav>"


def preview_tags(title: str, path: str, desc: str) -> str:
    """Open Graph + Twitter card tags, so links to the page unfurl with the codex image."""
    title, desc = html.escape(title), html.escape(desc)
    image, alt = OG_IMAGE
    return f"""<meta name="description" content="{desc}">
<meta name="theme-color" content="#272822">
<meta property="og:type" content="website">
<meta property="og:site_name" content="mtonio.com">
<meta property="og:url" content="{SITE}{path}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:image" content="{SITE}{image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{html.escape(alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image:alt" content="{html.escape(alt)}">"""


def page(title: str, active: str, figure: str, body: str, path: str, desc: str, lang: str = "en") -> str:
    glyph, pos = FIGURES[figure]
    return f"""<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)}</title>
{preview_tags(title, path, desc)}
<link rel="canonical" href="{SITE}{path}">
<script>try{{if(localStorage.getItem('theme')==='lt')document.documentElement.className='lt'}}catch(e){{}}</script>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@400;500;700&amp;family=JetBrains+Mono:wght@400;500&amp;display=swap">
<link rel="stylesheet" href="/style.css">
</head>
<body>
<div class="page">
<span class="mk" aria-hidden="true" style="--glyph:url(/glyphs/{glyph}.svg);{pos}"></span>
<div class="wrap">
<header><a class="home" href="/">tonio</a>{nav(active)}</header>
<div class="dots" style="margin-top:14px"></div>
{body}
<footer><div class="dots"></div><p class="mono">mtonio.com</p></footer>
</div>
</div>
<script src="/site.js"></script>
</body>
</html>
"""


def parse_essay(text: str, slug: str) -> dict:
    """Split an essay file into its front matter fields and Markdown body. Raises ValueError if malformed."""
    try:
        _, front, body = text.split("---\n", 2)
        meta = dict(line.split(": ", 1) for line in front.strip().splitlines())
        meta["date"] = datetime.date.fromisoformat(meta["date"])
    except (ValueError, KeyError) as e:
        raise ValueError("front matter needs ---, then `key: value` lines with title, date (YYYY-MM-DD), "
                         "confidence and lang, then ---") from e
    if not meta.get("title"):
        raise ValueError("front matter is missing a title")
    if meta.get("confidence") not in CONFIDENCE:
        raise ValueError(f"confidence must be one of: {', '.join(CONFIDENCE)}")
    if meta.get("lang", "en") not in LANGS:
        raise ValueError(f"lang must be one of: {', '.join(LANGS)}")
    meta["slug"], meta["body"] = slug, body
    return meta


def load_essays() -> list[dict]:
    paths = (SRC / "essays").glob("*.md")
    essays = sorted((parse_essay(p.read_text(), p.stem) for p in paths), key=lambda e: e["date"])
    for n, e in enumerate(essays, 1):
        e["id"] = f"E-{n:03d}"
    return essays[::-1]


def essay_row(e: dict) -> str:
    return (f'<a class="row" href="/essays/{e["slug"]}">'
            f'<span class="rid mono">{e["id"]}</span>'
            f'<span class="title">{html.escape(e["title"])}</span>'
            f'<span class="tag mono {CONFIDENCE[e["confidence"]]}">[{e["confidence"]}]</span></a>')


def render_markdown(text: str) -> str:
    """Markdown to HTML, headings shifted down one level: the page title is the only h1."""
    out = md.render(text)
    return re.sub(r"<(/?)h([1-5])>", lambda m: f"<{m[1]}h{int(m[2]) + 1}>", out)


def plain(text: str) -> str:
    """Markdown to one line of plain text, for meta descriptions."""
    return " ".join(re.sub(r"<[^>]+>", "", md.render(text)).split())


def home(essays: list[dict], intro: str) -> str:
    rows = "\n".join(essay_row(e) for e in essays[:RECENT])
    body = f"""<main style="margin-top:64px">
<div class="lede" data-doc="pages/home">{md.render(intro)}</div>
<details class="recent">
<summary class="tab"><span style="display:inline-flex;align-items:center;gap:10px"><i></i>RECENT</span><span class="count mono">{min(RECENT, len(essays))} essays</span></summary>
<div class="recent-list">
{rows}
</div>
</details>
<p style="margin:18px 0 0;font-size:16px"><a href="/essays">All essays →</a></p>
<p style="margin:56px 0 0;font-size:15px" class="soft">{SOCIAL}</p>
</main>"""
    return page("tonio", "home", "home", body, "/", plain(intro))


def essays_index(essays: list[dict]) -> str:
    parts = ['<main><h1>Essays</h1>',
             '<div class="row head mono"><span>id</span><span>title</span><span class="tag">confidence</span></div>']
    years = sorted({e["date"].year for e in essays}, reverse=True)
    for year in years:
        parts.append(f'<h2 class="year">{year}</h2>')
        parts += [essay_row(e) for e in essays if e["date"].year == year]
    parts.append("</main>")
    return page("Essays - tonio", "essays", "essays", "\n".join(parts), "/essays",
                "Essays and study notes by tonio, in English and Portuguese.")


def essay_page(e: dict) -> str:
    minutes = max(1, math.ceil(len(e["body"].split()) / 200))
    sub = f'<p class="subtitle">{html.escape(e["subtitle"])}</p>' if "subtitle" in e else ""
    disc = (f'<p class="disclaimer"><span class="mono">disclaimer:</span> {html.escape(e["disclaimer"])}</p>'
            if "disclaimer" in e else "")
    body = f"""<main><article data-doc="essays/{e["slug"]}">
<p class="meta mono"><a href="/essays">← Essays</a> &#160; <span style="color:var(--id)">{e["id"]}</span> · {e["date"]:%b %Y} · {minutes} min · <span class="{CONFIDENCE[e["confidence"]]}">[{e["confidence"]}]</span></p>
<h1>{html.escape(e["title"])}</h1>
{sub}
{disc}
<div class="prose">
{render_markdown(e["body"])}
</div>
<div class="dots" style="margin-top:40px"></div>
<p class="end" style="margin-top:18px"><a href="/essays">← All essays</a><span class="soft">github@mtonio.com</span></p>
</article></main>"""
    desc = e.get("subtitle", f'{e["id"]} · {e["date"]:%b %Y} · {e["confidence"]}')
    return page(f'{e["title"]} - tonio', "essays", "essay", body, f'/essays/{e["slug"]}', desc, e.get("lang", "en"))


def about(text: str, intro: str) -> str:
    body = f"""<main><h1>About</h1>
<div class="prose about" data-doc="pages/about">
{md.render(text)}</div>
<dl>
<dt class="mono">contact</dt><dd><a href="mailto:contact@mtonio.com">contact@mtonio.com</a></dd>
<dt class="mono">elsewhere</dt><dd>{SOCIAL}</dd>
</dl>
</main>"""
    return page("About - tonio", "about", "about", body, "/about", plain(intro))


def map_page(essays: list[dict]) -> str:
    """The /map page: not linked from the site yet, a first look at navigating by map."""
    data = atlas.layout(essays)
    items = "".join(f'<li><button type="button" class="adm-btn" data-place="{i}">{html.escape(p["title"])}</button></li>'
                    for i, p in enumerate(data["places"]))
    payload = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>Map - tonio</title>
<script>try{{if(localStorage.getItem('theme')==='lt')document.documentElement.className='lt'}}catch(e){{}}</script>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@400;500;700&amp;family=JetBrains+Mono:wght@400;500&amp;display=swap">
<link rel="stylesheet" href="/style.css">
</head>
<body class="map-body">
<canvas id="map" aria-label="Map of the site: click a place to walk there, drag to pan, scroll or pinch to zoom"></canvas>
<a class="home map-home" href="/">tonio</a>
<div class="map-zoom"><button type="button" class="adm-btn" id="zoom-in" aria-label="Zoom in">+</button><button type="button" class="adm-btn" id="zoom-out" aria-label="Zoom out">−</button></div>
<details class="map-list"><summary class="tab"><i></i>PLACES</summary><ul>{items}</ul></details>
<div class="map-card" id="map-card" role="status" hidden><p class="mc-meta mono"></p><p class="mc-title"></p><a class="tab on" href="/">OPEN →</a></div>
<script type="application/json" id="map-data">{payload}</script>
<script src="/map.js"></script>
</body>
</html>
"""


def build() -> int:
    """Rebuild every page from src/. Returns the number of pages written."""
    essays = load_essays()
    intro = (SRC / "pages" / "home.md").read_text()
    (ROOT / "essays").mkdir(exist_ok=True)
    out = {"index.html": home(essays, intro), "essays.html": essays_index(essays),
           "about.html": about((SRC / "pages" / "about.md").read_text(), intro)}
    out |= {f'essays/{e["slug"]}.html': essay_page(e) for e in essays}
    out["map.html"] = map_page(essays)
    for name, text in out.items():
        (ROOT / name).write_text(text)
    return len(out)


if __name__ == "__main__":
    print(f"built {build()} pages")
