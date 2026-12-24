"""Checks the finished site: links, anchors, titles, descriptions, structured data and wording.

    python build.py && python tools/check_site.py
"""
import html, json, pathlib, re, sys
from html.parser import HTMLParser
from urllib.parse import unquote

DIST = pathlib.Path(__file__).resolve().parent.parent / "dist"
# Wording that must not return to the site.
BANNED = [r"AS9100", r"\bITAR\b", r"EU Taxonomy", r"\bCSRD\b", r"85.95 ?%", r"YOUR_FORM_ID", r"Andorra", r"AD500",
          r"Group S\.L\.", r"07 02 13", r"Annex III", r"B3011", r"EU3011", r"\bEWC\b", r"\bWSR\b", r"opora", r"heather@",
          r"[Nn]ine (facilities|countries)", r"lorem ipsum", r"\bTODO\b", r"\[(value|name|placeholder)"]
UK = ["fibre", "moulding", "moulded", "characteris", "programme", "authorised", "armour", "colour", "homogenis", "stabilis",
      "specialis(?!t)", "organis", "imidis", "optimis", r"\bcentre\b", "labelled", "aluminium", "polymeris", "micronis", "litre", "metre\\b", "grey\\b"]


class P(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids, self.links, self.text, self.h1, self.skip, self.noalt = [], [], [], 0, 0, 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.skip += tag in ("script", "style")
        self.h1 += tag == "h1"
        if "id" in a: self.ids.append(a["id"])
        if tag == "a" and a.get("href"): self.links.append(a["href"])
        if tag == "img" and "alt" not in a: self.noalt += 1
        if tag in ("link", "img", "script", "source"):
            for u in [a.get("href"), a.get("src")] + [x.split()[0] for x in (a.get("srcset") or "").split(",") if x.strip()]:
                if u and u.startswith("/") and not u.startswith("//"): self.links.append(u)

    def handle_endtag(self, tag):
        self.skip -= tag in ("script", "style")

    def handle_data(self, d):
        if not self.skip: self.text.append(d)


pages = {}
for f in DIST.rglob("*.html"):
    p = P(); p.raw = f.read_text(encoding="utf-8"); p.feed(p.raw)
    pages["/" + str(f.relative_to(DIST)).replace("index.html", "")] = p

errors, titles = [], {}
redirects = {l.split()[0] for l in (DIST / "_redirects").read_text().splitlines() if l}
for url, p in pages.items():
    say = lambda msg: errors.append(f"{url}: {msg}")
    dup = {i for i in p.ids if p.ids.count(i) > 1}
    if dup: say(f"duplicate ids {sorted(dup)}")
    if p.h1 != 1: say(f"{p.h1} h1 headings")
    if p.noalt: say(f"{p.noalt} images without alt")
    if "style=" in re.sub(r"<script.*?</script>", "", p.raw, flags=re.S): say("inline style (blocked by the security policy)")
    for href in p.links:
        if href.startswith(("http", "mailto:", "tel:")): continue
        path, _, frag = unquote(href).partition("#")
        path = path.split("?")[0]
        target = path or url
        if "." in target.rsplit("/", 1)[-1]:
            if path and not (DIST / target.lstrip("/")).exists(): say(f"missing file {href}")
            continue
        if target not in pages:
            say(f"broken link {href}"); continue
        if frag and frag not in pages[target].ids: say(f"missing anchor {href}")
    for b in BANNED:
        if re.search(b, p.raw): say(f"banned wording '{b}'")
    for m in re.finditer(r'<script type="application/ld\+json">(.*?)</script>', p.raw, re.S):
        try: json.loads(m.group(1))
        except ValueError as e: say(f"structured data: {e}")
    lang = re.search(r'<html lang="([^"]+)"', p.raw).group(1)
    noindex = 'content="noindex' in p.raw
    title = html.unescape(re.search(r"<title>(.*?)</title>", p.raw, re.S).group(1))
    desc = html.unescape((re.search(r'<meta name="description" content="([^"]*)"', p.raw) or [0, ""])[1])
    wide = lang[:2] in ("zh", "ja", "ko")
    if not noindex:
        if title in titles: say(f"same title as {titles[title]}")
        titles[title] = url
        if len(title) > (45 if wide else 75): say(f"title {len(title)} characters: {title}")
        if not (30 if wide else 70) <= len(desc) <= (130 if wide else 215): say(f"description {len(desc)} characters")
    text = " ".join(p.text)
    if lang == "en":
        for w in UK:
            for m in re.finditer(w, text, re.I):
                say(f"UK spelling '{w}': …{text[max(0, m.start() - 30):m.end() + 20]!r}…")
    if re.search(r"\{\{|\{%|\*\*|\]\(/", text): say("unrendered markup")
print(f"Checked {len(pages)} pages and {len(redirects)} redirects")
print("\n".join(errors) if errors else "No problems found")
sys.exit(1 if errors else 0)
