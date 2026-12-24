# /// script
# requires-python = ">=3.11"
# dependencies = ["markdown-it-py>=3"]
# ///
"""Build mtonio.com: src/ -> plain HTML files at the repo root.

    uv run build.py

Essays are src/essays/<slug>.md with a small `key: value` front matter
(title, date, confidence, lang, optional subtitle and disclaimer).
Pages are src/pages/<name>.html fragments wrapped in the site shell.
"""
import datetime
import html
import math
import pathlib
import re

from markdown_it import MarkdownIt

ROOT = pathlib.Path(__file__).parent
SRC = ROOT / "src"
SITE = "https://mtonio.com"
RECENT = 3
INTRO = ("Marco Vieira, Senior MLOps Engineer in Málaga, Spain. Seven years building data platforms and ml infra. "
         "These days, I do AI agent harnesses and platforms.")
# Link preview image: Dresden Codex pp. 60 + 47, SLUB Dresden scans (public domain), colour-graded
OG_IMAGE = ("/og.jpg", "Dresden Codex pages 60 and 47: three figures on a red ground beside glyph columns "
            "and a seated blue figure")
CV = "https://docs.google.com/document/d/e/2PACX-1vT_SwY7YOLwgO5fN6P6FAJj2lhnoE2tpRY0Z_sCT3lMH1pGZ__X4Q5CkOiGWLECo-5BqHWT9CSjbN-W/pub"
SOCIAL = ('<a href="https://github.com/tonio-m">GitHub</a> &nbsp;/&nbsp; '
          '<a href="https://twitter.com/0toinpu0">X</a> &nbsp;/&nbsp; '
          '<a href="https://www.linkedin.com/in/vieira-marco/">LinkedIn</a>')
CONFIDENCE = {"study notes": "c-study", "certain": "c-certain", "fairly confident": "c-fair",
              "half joking": "c-joke", "outdated": "c-old"}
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


def page(title: str, active: str, figure: str, body: str, path: str,
         desc: str = INTRO, lang: str = "en") -> str:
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
<script src="/theme.js"></script>
</body>
</html>
"""


def parse_essay(path: pathlib.Path) -> dict:
    _, front, body = path.read_text().split("---\n", 2)
    meta = dict(line.split(": ", 1) for line in front.strip().splitlines())
    meta["slug"] = path.stem
    meta["date"] = datetime.date.fromisoformat(meta["date"])
    meta["body"] = body
    return meta


def load_essays() -> list[dict]:
    essays = sorted((parse_essay(p) for p in (SRC / "essays").glob("*.md")), key=lambda e: e["date"])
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


def home(essays: list[dict]) -> str:
    rows = "\n".join(essay_row(e) for e in essays[:RECENT])
    body = f"""<main style="margin-top:64px">
<p class="lede">{INTRO}</p>
<details class="recent">
<summary class="tab"><span style="display:inline-flex;align-items:center;gap:10px"><i></i>RECENT</span><span class="count mono">{min(RECENT, len(essays))} essays</span></summary>
<div class="recent-list">
{rows}
</div>
</details>
<p style="margin:18px 0 0;font-size:16px"><a href="/essays">All essays →</a></p>
<p style="margin:56px 0 0;font-size:15px" class="soft">{SOCIAL}</p>
</main>"""
    return page("tonio", "home", "home", body, "/")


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
    body = f"""<main><article>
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


def static_page(name: str, title: str) -> str:
    body = "<main>\n" + (SRC / "pages" / f"{name}.html").read_text() + "</main>"
    return page(title, name, name, body, f"/{name}")


def main() -> None:
    essays = load_essays()
    (ROOT / "essays").mkdir(exist_ok=True)
    out = {"index.html": home(essays), "essays.html": essays_index(essays),
           "about.html": static_page("about", "About - tonio")}
    out |= {f'essays/{e["slug"]}.html': essay_page(e) for e in essays}
    for name, text in out.items():
        (ROOT / name).write_text(text)
    print(f"built {len(out)} pages ({len(essays)} essays)")


if __name__ == "__main__":
    main()
