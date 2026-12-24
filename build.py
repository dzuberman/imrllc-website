#!/usr/bin/env python3
"""IRM website build: renders the Markdown + YAML files in src/ into a static site in dist/.

    pip install -r requirements.txt
    python build.py

Cloudflare Pages runs exactly these two commands and publishes dist/.
See README.md for where to edit what.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import html
import json
import re
import shutil
import sys
from pathlib import Path

import markdown
import yaml
from jinja2 import Environment, FileSystemLoader, StrictUndefined, select_autoescape
from markupsafe import Markup

ROOT = Path(__file__).resolve().parent
SRC, DIST = ROOT / "src", ROOT / "dist"
CONTENT, TEMPLATES, STATIC, DATA = SRC / "content", SRC / "templates", SRC / "static", SRC / "data"
FRONT_MATTER = re.compile(r"\A---\s*\n(.*?)\n---\s*\n?(.*)\Z", re.S)


def load_yaml(path: Path):
    return yaml.safe_load(path.read_text(encoding="utf-8")) or {}


class Page:
    """One content file. Front matter is available as attributes: page.title, page.lead …"""

    def __init__(self, lang: str, rel: Path, meta: dict, body_md: str):
        self.lang, self.rel, self.meta, self.body_md = lang, rel, meta, body_md
        self.body_html, self.toc = Markup(""), []
        parts = list(rel.with_suffix("").parts)
        if parts[-1] == "index":
            parts = parts[:-1]
        self.key = "/" + "/".join(parts) + ("/" if parts else "")
        self.url = self.key if lang == "en" else f"/{lang}{self.key}"

    def get(self, name, default=None):
        value = self.meta.get(name)
        return default if value is None else value


def render_markdown(text: str):
    md = markdown.Markdown(
        extensions=["tables", "attr_list", "md_in_html", "toc", "sane_lists", "smarty"],
        extension_configs={"toc": {"permalink": False, "toc_depth": "2"}, "smarty": {"smart_angled_quotes": False}},
        output_format="html",
    )
    out = md.convert(text)
    out = re.sub(r"<table>.*?</table>",
                 lambda m: f'<div class="table-wrap" role="region" tabindex="0" aria-label="Table">{m.group(0)}</div>',
                 out, flags=re.S)
    # External links open in the same tab but do not pass referrer details.
    out = re.sub(r'<a href="(https?://[^"]+)"', r'<a href="\1" rel="noopener"', out)
    return Markup(out), [(t["id"], t["name"]) for t in getattr(md, "toc_tokens", [])]


def md_inline(text: str) -> Markup:
    out = str(render_markdown(text or "")[0]).strip()
    if out.startswith("<p>") and out.endswith("</p>") and out.count("<p>") == 1:
        out = out[3:-4]
    return Markup(out)


def jsonld(obj) -> Markup:
    return Markup(json.dumps(obj, ensure_ascii=False, separators=(",", ":"), default=str).replace("</", "<\\/"))


def plain(text) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", str(text)))).strip()


def mid(v):
    return sum(v) / 2 if isinstance(v, list) else v


def thermal_rows(materials):
    """Rows for the thermal map: every polymer with a Tg or Tm, ordered by its highest temperature."""
    rows = []
    for fam in materials["families"]:
        for r in fam["rows"]:
            n = r.get("n") or {}
            if not (n.get("tg") or n.get("tm")):
                continue
            rows.append({"id": r["id"], "name": r["polymer"].split(",")[0].split(" (")[0] if r["id"] not in ("pekk-7000", "pekk-8000", "pekk-6000") else r["polymer"].replace(", ", " "),
                         "grade": r["grade"], "url": r["page"], "tg": mid(n.get("tg")), "tm": mid(n.get("tm")),
                         "tg_txt": r["tg"], "tm_txt": r["tm"], "cat": fam["cat"]})
    rows.sort(key=lambda r: -(r["tm"] or r["tg"]))
    return rows


def main() -> int:
    site = load_yaml(DATA / "site.yaml")
    today = dt.date.today()
    site["build_date"], site["year"] = today.isoformat(), today.year
    materials, polymers, faq, network = (load_yaml(DATA / f"{n}.yaml") for n in ("materials", "polymers", "faq", "network"))
    i18n = {p.stem: load_yaml(p) for p in sorted((DATA / "i18n").glob("*.yaml"))}
    lang_meta = {l["code"]: l for l in site["languages"]}
    langs = [c for c in lang_meta if c in i18n and (CONTENT / c / "index.md").exists()]
    site["languages"] = [l for l in site["languages"] if l["code"] in langs]

    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir(parents=True)

    # ── static files ────────────────────────────────────────────────
    for sub in ("fonts", "img"):
        shutil.copytree(STATIC / sub, DIST / "assets" / sub)
    for f in (STATIC / "root").iterdir():       # favicon.ico, og-image.png … at their long-standing addresses
        shutil.copy2(f, DIST / f.name)
    assets = {}
    for rel in ("css/site.css", "js/site.js", "js/tools.js"):
        src = STATIC / rel
        data = src.read_bytes()
        name = f"{src.stem}.{hashlib.sha256(data).hexdigest()[:10]}{src.suffix}"
        (DIST / "assets" / src.parent.name).mkdir(parents=True, exist_ok=True)
        (DIST / "assets" / src.parent.name / name).write_bytes(data)
        assets[rel] = f"/assets/{src.parent.name}/{name}"

    # ── content ─────────────────────────────────────────────────────
    pages: list[Page] = []
    for lang in langs:
        base = CONTENT / lang
        for path in sorted(base.rglob("*.md")) if base.exists() else []:
            raw = path.read_text(encoding="utf-8")
            m = FRONT_MATTER.match(raw)
            if not m:
                raise SystemExit(f"{path}: front matter missing")
            pages.append(Page(lang, path.relative_to(base), yaml.safe_load(m.group(1)) or {}, m.group(2)))
    by_key: dict[str, dict[str, Page]] = {}
    for p in pages:
        by_key.setdefault(p.key, {})[p.lang] = p

    def page_for(key: str, lang: str = "en") -> Page:
        key = key.split("#")[0]
        variants = by_key.get(key)
        if not variants:
            raise SystemExit(f"No page {key!r}")
        return variants.get(lang) or variants["en"]

    def link(key: str, lang: str = "en") -> str:
        """Address of a page in this language, or the English page when there is no translation."""
        path, _, frag = key.partition("#")
        return page_for(path, lang).url + (f"#{frag}" if frag else "")

    def is_en(key: str, lang: str) -> bool:
        return lang != "en" and page_for(key, lang).lang == "en"

    def alternates(page):
        variants = by_key.get(page.key, {})
        return [(lang_meta[l]["hreflang"], variants[l].url) for l in langs if l in variants]

    def children(prefix: str):
        kids = [p for p in pages if p.lang == "en" and p.key.startswith(prefix) and p.key != prefix]
        return sorted(kids, key=lambda p: (p.get("order", 99), p.get("title")))

    # ── applications: one index per language, and "used in" links for every material page ──
    app_data = load_yaml(DATA / "applications.yaml")
    apps = children("/applications/")

    def app_links(p) -> set:
        """Pages an application refers to in its materials table and in "what we supply"."""
        return {r[1] for r in p.get("fit", [])} | set(re.findall(r"\]\((/[^)#]+)", " ".join(p.get("make", {}).get("items", []))))

    def applications(lang: str) -> list[dict]:
        hub, out = page_for("/applications/", lang), []
        for g in hub.get("groups"):
            rows = []
            for p in (a for a in apps if a.get("group") == g["id"]):
                slug = p.key.strip("/").split("/")[-1]
                own = hub.get("rows", {}).get(slug)
                if lang != "en" and hub.lang == lang and not own:
                    raise SystemExit(f"{lang}/applications/index.md: row {slug!r} missing")
                name, offer, take = own or (p.get("short"), p.get("offer"), p.get("take"))
                rows.append({"key": p.key, "slug": slug, "name": name, "offer": offer, "take": take,
                             "mats": [f["id"] for f in app_data["filters"] if app_links(p) & set(f["pages"])]})
            out.append({**g, "rows": rows})
        return out

    def used_in(key: str) -> list:
        return [p for p in apps if key in app_links(p)]

    fam_rows = {r["id"]: r for f in materials["families"] for r in f["rows"]}
    fib_rows = {r["id"]: r for r in materials["fibers"]}
    photos = load_yaml(DATA / "photos.yaml")

    env = Environment(loader=FileSystemLoader(str(TEMPLATES)), autoescape=select_autoescape(["html"]),
                      undefined=StrictUndefined, trim_blocks=True, lstrip_blocks=True)
    now = {"lang": "en"}  # language of the page being rendered

    def localize(html) -> Markup:
        """In translated text, point links at the translated page, or mark them as English."""
        lang = now["lang"]
        if lang == "en":
            return Markup(html)

        def swap(m):
            key = m[1].split("#")[0]
            if key not in by_key:
                return m[0]
            return f'href="{link(m[1], lang)}"' + (' hreflang="en"' if is_en(key, lang) else "")
        return Markup(re.sub(r'href="(/[^"]*)"', swap, str(html)))

    def term(text) -> str:
        """Short polymer words ("Density", "to 260 °C", "VICTREX 150G · easy flow") in the page's language."""
        words = i18n[now["lang"]]["terms"]
        if not words:
            return text
        if text in words:
            return words[text]
        if text.startswith("to "):
            return f"{words['to']} {text[3:]}"
        return " · ".join(words.get(part, part) for part in text.split(" · "))

    def photo_text(pid: str) -> dict:
        own = i18n[now["lang"]]["photos"].get(pid)
        return {"alt": own or photos[pid]["alt"], "cap": own or photos[pid]["cap"]}

    env.filters.update(term=term)
    env.globals.update(photo_text=photo_text)
    env.filters.update(md=lambda t: localize(md_inline(t)), mdblock=lambda t: localize(render_markdown(t or "")[0]),
                       jsonld=jsonld, plain=plain)
    env.globals.update(site=site, materials=materials, polymers=polymers, faq=faq, network=network, i18n=i18n,
                       langs=langs, lang_meta=lang_meta, asset=lambda p: assets.get(p, "/assets/" + p), link=link,
                       is_en=is_en, page_for=page_for, by_key=by_key, children=children, fam_rows=fam_rows,
                       fib_rows=fib_rows, photos=photos, applications=applications, used_in=used_in, app_data=app_data, thermal=thermal_rows(materials))

    for p in pages:
        now["lang"] = p.lang
        body, p.toc = render_markdown(p.body_md)
        p.body_html = localize(body)

    for p in pages:
        now["lang"] = p.lang
        out = env.get_template(p.get("template", "page") + ".html").render(
            page=p, t=i18n[p.lang], lang=p.lang, alternates=alternates(p))
        dest = DIST / p.url.lstrip("/") / "index.html"
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(out, encoding="utf-8")

    now["lang"] = "en"
    fake = Page("en", Path("404.md"), {"title": "Page not found", "description": "", "noindex": True}, "")
    (DIST / "404.html").write_text(env.get_template("404.html").render(page=fake, t=i18n["en"], lang="en", alternates=[]), encoding="utf-8")

    # ── sitemap ─────────────────────────────────────────────────────
    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" '
           'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">']
    for p in sorted(pages, key=lambda x: x.url):
        if p.get("noindex"):
            continue
        out.append(f"  <url><loc>{site['base_url']}{p.url}</loc><lastmod>{p.get('updated') or site['build_date']}</lastmod>")
        alts = alternates(p)
        if len(alts) > 1:
            out += [f'    <xhtml:link rel="alternate" hreflang="{h}" href="{site["base_url"]}{u}"/>' for h, u in alts]
            out.append(f'    <xhtml:link rel="alternate" hreflang="x-default" href="{site["base_url"]}{link(p.key)}"/>')
        if p.get("photo"):
            out.append(f'    <image:image><image:loc>{site["base_url"]}/assets/img/photos/{photos[p.get("photo")]["jpg"]}</image:loc></image:image>')
        out.append("  </url>")
    (DIST / "sitemap.xml").write_text("\n".join(out + ["</urlset>"]) + "\n", encoding="utf-8")

    (DIST / "robots.txt").write_text(
        "# IRM LLC\nUser-agent: *\nAllow: /\nDisallow: /api/\n\n"
        f"Sitemap: {site['base_url']}/sitemap.xml\n", encoding="utf-8")

    # A plain-text summary for AI assistants, which more buyers now use to find suppliers.
    llms = [f"# {site['name']} (IRM)", "",
            "> US buyer, recycler and compounder of high-performance polymers and technical fibers: PEEK, PEKK, PEI, PAI, polyimide, PBI, "
            "sulfones, PPS, LCP, fluoropolymers, carbon fiber, para-aramid, PBO and preox. Part of the GCMG group.", "",
            f"Contact: {site['email']} · photo inquiries: {site['base_url']}/contact/", ""]
    for title, prefix in (("Polymers", "/polymers/"), ("Fibers", "/fibers/"), ("Products", "/products/"),
                          ("Applications: material supplied and scrap bought", "/applications/"), ("Guides", "/library/")):
        llms.append(f"## {title}")
        llms += [f"- [{p.get('title')}]({site['base_url']}{p.url}): {p.get('description', '')}" for p in children(prefix)] + [""]
    (DIST / "llms.txt").write_text("\n".join(llms), encoding="utf-8")

    # ── Cloudflare Pages: headers and redirects ─────────────────────
    (DIST / "_headers").write_text(
        "/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n"
        "  Permissions-Policy: microphone=(), geolocation=()\n  X-Frame-Options: SAMEORIGIN\n"
        "  Content-Security-Policy: default-src 'self'; img-src 'self' data: blob:; style-src 'self'; "
        "script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; "
        "connect-src 'self'; font-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'self'\n"
        "/assets/css/*\n  Cache-Control: public, max-age=31536000, immutable\n"
        "/assets/js/*\n  Cache-Control: public, max-age=31536000, immutable\n"
        "/assets/fonts/*\n  Cache-Control: public, max-age=31536000, immutable\n"
        "/assets/img/*\n  Cache-Control: public, max-age=2592000\n", encoding="utf-8")
    lines = []
    for r in load_yaml(DATA / "redirects.yaml")["redirects"]:
        path = r["to"].split("#")[0]
        if path not in by_key:
            raise SystemExit(f"redirects.yaml: {r['from']} points to missing page {r['to']}")
        lines += [f"{s} {r['to']} 301\n" for s in (r["from"], r["from"] + "/")]
    (DIST / "_redirects").write_text("".join(lines), encoding="utf-8")

    (DIST / "site.webmanifest").write_text(json.dumps({
        "name": site["name"], "short_name": site["brand"], "start_url": "/", "display": "browser",
        "background_color": "#080808", "theme_color": "#080808",
        "icons": [{"src": f"/assets/img/icon-{s}.png", "sizes": f"{s}x{s}", "type": "image/png"} for s in (192, 512)]}), encoding="utf-8")

    print(f"Built {len(pages)} pages into {DIST}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
