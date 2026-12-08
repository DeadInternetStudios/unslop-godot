#!/usr/bin/env python3
"""Fetch every Steamworks Documentation page and save it as JSON under ./steam/.

Output is one JSON file per page in docs/, plus index.json. No HTML is kept:
the parsed structure is all that survives, so the whole archive stays a few MB.
Stdlib only (no bs4/lxml needed). Polite: small thread pool, a few retries.

    python3 scrape_steamworks.py                 # fetch every page, write docs/*.json
    python3 scrape_steamworks.py --retry-errors  # refetch only pages flagged "error"
    python3 scrape_steamworks.py --reindex       # rebuild index.json from docs/
    python3 scrape_steamworks.py --list          # print the page list, fetch nothing
"""
import datetime
import html
import json
import os
import re
import sys
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.abspath(__file__))
DOCS_DIR = os.path.join(ROOT, "docs")
BASE = "https://partner.steamgames.com"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) steamworks-docs-archiver/1.0"
SEED = "https://partner.steamgames.com/doc/store/review_process"

# Some themed-sale pages intermittently serve an error body with HTTP 200.
ERROR_BODY = "Sorry, an error occurred"

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link",
        "meta", "param", "source", "track", "wbr"}

lock = threading.Lock()
results = []


def fetch(url, tries=3):
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=45) as r:
                return r.read().decode("utf-8", "replace")
        except Exception as e:  # noqa: BLE001 - report and retry
            last = e
            time.sleep(1.5 * (attempt + 1))
    raise last


def fetch_doc(url, attempts=4):
    """Fetch a page, retrying when Valve hands back its empty error body."""
    page = fetch(url)
    for attempt in range(attempts - 1):
        if ERROR_BODY not in page:
            return page
        time.sleep(1.0 + 2.0 * attempt)
        page = fetch(url)
    return page


def slug_for(url):
    path = urllib.parse.urlparse(url).path.replace("/doc/", "").strip("/")
    if not path:
        return "index"
    return re.sub(r"[^A-Za-z0-9._-]+", "_", path.replace("/", "__"))


# ---------- HTML -> small tree ----------

class Tree(HTMLParser):
    """Enough of a DOM to walk the documentation body in order."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = {"tag": "#root", "attrs": {}, "children": []}
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        node = {"tag": tag, "attrs": dict(attrs), "children": []}
        self.stack[-1]["children"].append(node)
        if tag not in VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.stack[-1]["children"].append({"tag": tag, "attrs": dict(attrs), "children": []})

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i]["tag"] == tag:
                del self.stack[i:]
                return

    def handle_data(self, data):
        self.stack[-1]["children"].append({"tag": "#text", "attrs": {}, "text": data})


def walk(node):
    for child in node["children"]:
        yield child
        if child["tag"] != "#text":
            yield from walk(child)


def classes(node):
    return set((node["attrs"].get("class") or "").split())


def text_of(node):
    """Visible text, with <br> as a newline and whitespace squared away."""
    out = []

    def visit(n):
        for c in n["children"]:
            tag = c["tag"]
            if tag == "#text":
                out.append(c["text"])
            elif tag == "br":
                out.append("\n")
            elif tag in ("script", "style"):
                continue
            elif tag in ("p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6"):
                out.append("\n")
                visit(c)
                out.append("\n")
            else:
                visit(c)

    visit(node)
    s = "".join(out)
    s = s.replace("\xa0", " ")
    s = re.sub(r"[ \t\r\f\v]+", " ", s)
    s = re.sub(r" *\n *", "\n", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


# ---------- the documentation body ----------

class Doc:
    def __init__(self, page, url=""):
        self.page = page
        self.url = url
        self.tree = Tree()
        self.tree.feed(page)
        self.body = self.find_body()
        self.links = []
        self._collect_links()

    # -- raw area ---------------------------------------------------------
    def content(self):
        s = self.page
        start = s.find('id="docMainContentArea"')
        if start < 0:
            return ""
        ends = [
            s.find('<div class="responsive_footer', start),
            s.find("<!-- Footer -->", start),
            s.find("</body>", start),
        ]
        ends = [e for e in ends if e > start]
        return s[start:min(ends) if ends else len(s)]

    def find_body(self):
        for node in walk(self.tree.root):
            if node["attrs"].get("id") == "docMainContentArea":
                return node
        return None

    def title(self):
        if self.body:
            for node in walk(self.body):
                if "docPageTitle" in classes(node):
                    return text_of(node)
        m = re.search(r"<title>(.*?)</title>", self.page, re.S)
        return html.unescape(re.sub(r"<[^>]+>", "", m.group(1))).strip() if m else ""

    def breadcrumb(self):
        if not self.body:
            return []
        for node in walk(self.body):
            if "landingBreadcrumbs" in classes(node):
                return [
                    t for t in (text_of(a) for a in walk(node) if a["tag"] == "a") if t
                ]
        return []

    def _collect_links(self):
        seen = set()
        if not self.body:
            return
        for node in walk(self.body):
            if node["tag"] != "a":
                continue
            href = (node["attrs"].get("href") or "").strip()
            if not href or href.startswith("#"):
                continue
            if href.startswith("/"):
                href = BASE + href
            text = text_of(node)
            key = (href, text)
            if key in seen:
                continue
            seen.add(key)
            self.links.append({"text": text, "href": href})

    # -- blocks -----------------------------------------------------------
    def blocks(self):
        out = []
        self._emit(self.body, out)
        return [b for b in out if b]

    def _emit(self, node, out):
        if node is None:
            return
        buf = []

        def flush():
            text = re.sub(r"\n{2,}", "\n", "".join(buf)).strip()
            buf.clear()
            if text:
                out.append({"type": "p", "text": text})

        for child in node["children"]:
            tag = child["tag"]
            if tag == "#text":
                buf.append(child["text"])
            elif tag == "br":
                buf.append("\n")
            elif tag in ("script", "style"):
                continue
            elif tag == "div" and ({"docPageTitle", "landingBreadcrumbs"} & classes(child)):
                continue
            elif tag == "div" and "grayRule" in classes(child):
                continue
            elif tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
                flush()
                text = text_of(child)
                if text:
                    out.append({"type": "heading", "level": int(tag[1]), "text": text})
            elif tag == "img":
                flush()
                src = child["attrs"].get("src") or ""
                if src.startswith("/"):
                    src = BASE + src
                if src:
                    out.append({"type": "image", "src": src,
                                "alt": child["attrs"].get("alt") or ""})
            elif tag in ("ul", "ol"):
                flush()
                items = [text_of(li) for li in child["children"] if li["tag"] == "li"]
                items = [i for i in items if i]
                if items:
                    out.append({"type": "list", "ordered": tag == "ol", "items": items})
            elif tag == "table":
                flush()
                rows = []
                for tr in (n for n in walk(child) if n["tag"] == "tr"):
                    cells = [text_of(c) for c in tr["children"] if c["tag"] in ("td", "th")]
                    if any(cells):
                        rows.append([" ".join(c.split()) for c in cells])
                if rows:
                    out.append({"type": "table", "rows": rows})
            elif tag == "pre" or (tag == "div" and "bb_code" in classes(child)):
                flush()
                code = text_of(child)
                if code:
                    out.append({"type": "code", "text": code})
            elif tag in ("p", "blockquote"):
                flush()
                text = text_of(child)
                if text:
                    out.append({"type": "p", "text": text})
            elif tag == "div":
                if any(c["tag"] in ("p", "div", "ul", "ol", "table", "pre", "h1", "h2",
                                    "h3", "h4", "h5", "h6", "img")
                       for c in child["children"]):
                    flush()
                    self._emit(child, out)
                else:
                    text = text_of(child)
                    if text:
                        buf.append(text + "\n")
            else:
                text = text_of(child)
                if text:
                    buf.append(text)

        flush()

    # -- final document ---------------------------------------------------
    def to_json(self):
        blocks = self.blocks()
        sections = []
        current = {"heading": None, "level": 0, "blocks": []}
        for block in blocks:
            if block["type"] == "heading" and block["level"] <= 3:
                if current["blocks"] or current["heading"]:
                    sections.append(current)
                current = {"heading": block["text"], "level": block["level"], "blocks": []}
            else:
                current["blocks"].append(block)
        if current["blocks"] or current["heading"]:
            sections.append(current)

        return {
            "slug": slug_for(self.url),
            "url": self.url,
            "title": self.title(),
            "breadcrumb": self.breadcrumb(),
            "sections": sections,
            "links": self.links,
        }


# ---------- crawl ----------

def collect_urls(seed_html):
    """The left nav of the seed page is the authoritative list of doc pages."""
    urls = set()
    start = seed_html.find('id="docNavigation"')
    end = seed_html.find('id="docMainContentArea"')
    scope = seed_html[start:end] if start >= 0 and end > start else seed_html
    for m in re.findall(r'href="(https://partner\.steamgames\.com/doc/[^"]*)"', scope):
        u = m.split("#")[0].split("?")[0]
        if u.startswith("https://partner.steamgames.com/doc/"):
            urls.add(u)
    return urls


def save(url):
    slug = slug_for(url)
    try:
        doc = Doc(fetch_doc(url), url)
        if not doc.content().strip():
            raise RuntimeError("no docMainContentArea")
        data = doc.to_json()
        broken = ERROR_BODY in json.dumps(data)
        if broken:
            # Valve returned an error page with HTTP 200; record that, keep going.
            data["error"] = "server returned an empty error page on 2026-12-08"
        path = os.path.join(DOCS_DIR, slug + ".json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        chars = len(json.dumps(data))
        with lock:
            results.append({"url": url, "slug": slug, "title": data["title"],
                            "breadcrumb": data["breadcrumb"], "chars": chars,
                            "sections": len(data["sections"]),
                            "error": data.get("error")})
        print(f"ok   {chars:>7}d  {slug}", flush=True)
    except Exception as e:  # noqa: BLE001
        with lock:
            results.append({"url": url, "slug": slug, "title": "", "breadcrumb": [],
                            "chars": 0, "sections": 0, "error": str(e)})
        print(f"FAIL {url} -> {e}", file=sys.stderr, flush=True)


def today():
    return datetime.date.today().isoformat()


def existing_scraped_date():
    """The date the archive was fetched, kept across a reindex."""
    path = os.path.join(ROOT, "index.json")
    try:
        return json.load(open(path, encoding="utf-8")).get("scraped")
    except Exception:  # noqa: BLE001 - a missing or broken index just means "today"
        return None


def sort_rows(rows):
    return sorted(rows, key=lambda r: (r["breadcrumb"][0] if r["breadcrumb"] else "",
                                       r["breadcrumb"], r["title"]))


def write_index_file(rows, scraped):
    order = sort_rows(rows)
    doc = {
        "scraped": scraped,
        "source": BASE + "/doc/",
        "requested": SEED,
        "count": len(order),
        "pages": order,
    }
    with open(os.path.join(ROOT, "index.json"), "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    return doc


def reindex():
    """Rebuild index.json from the JSON files already in docs/."""
    rows = []
    for name in sorted(os.listdir(DOCS_DIR)):
        if not name.endswith(".json"):
            continue
        path = os.path.join(DOCS_DIR, name)
        data = json.load(open(path, encoding="utf-8"))
        rows.append({"url": data.get("url", ""), "slug": data.get("slug", name[:-5]),
                     "title": data.get("title", ""),
                     "breadcrumb": data.get("breadcrumb", []),
                     "chars": os.path.getsize(path),
                     "sections": len(data.get("sections", [])),
                     "error": data.get("error")})
    doc = write_index_file(rows, existing_scraped_date() or today())
    print(f"indexed {doc['count']} pages, scraped {doc['scraped']}")


def write_index():
    write_index_file(results, today())


def retry_errors():
    """Refetch only the pages whose JSON carries an error, then fix the index."""
    # Only refetch pages whose JSON carries an error, leaving the rest alone.
    idx = json.load(open(os.path.join(ROOT, "index.json"), encoding="utf-8"))
    jobs = [p["url"] for p in idx["pages"] if p.get("error")]
    print(f"{len(jobs)} pages to retry", flush=True)
    if jobs:
        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(save, jobs))
        fresh = {r["slug"]: r for r in results}
        for page in idx["pages"]:
            got = fresh.get(page["slug"])
            if got:
                page.update({"title": got["title"], "breadcrumb": got["breadcrumb"],
                             "chars": got["chars"], "sections": got["sections"],
                             "error": got["error"]})
    with open(os.path.join(ROOT, "index.json"), "w", encoding="utf-8") as f:
        json.dump(idx, f, ensure_ascii=False, indent=1)
    left = [p["slug"] for p in idx["pages"] if p.get("error")]
    print(f"still failing: {len(left)}")
    for slug in left:
        print(" ", slug)
    return

def main():
    args = sys.argv[1:]
    os.makedirs(DOCS_DIR, exist_ok=True)

    if "--reindex" in args:
        reindex()
        return

    if "--retry-errors" in args:
        retry_errors()
        return

    seed_page = fetch(SEED)
    urls = collect_urls(seed_page)
    urls.add(SEED)
    urls.add(BASE + "/doc/")
    urls = sorted(urls)
    print(f"{len(urls)} pages found", flush=True)
    if "--list" in args:
        for url in urls:
            print(url)
        return

    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(save, urls))

    write_index()
    bad = [r for r in results if r["chars"] == 0]
    print(f"\nDone: {len(results) - len(bad)} ok, {len(bad)} failed")
    for r in bad:
        print(" ", r["url"], r["error"])


if __name__ == "__main__":
    main()
