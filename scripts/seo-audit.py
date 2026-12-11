"""Read-only rendered SEO crawl of staging or an isolated local server."""
import argparse
import concurrent.futures
import html.parser
import json
from pathlib import Path
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET


class Page(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.metadata, self.canonicals, self.schemas = {}, [], []
        self.title, self.in_title, self.in_schema, self.buffer = "", False, False, ""
        self.h1, self.links = 0, []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "title": self.in_title = True
        if tag == "meta":
            key = attrs.get("name") or attrs.get("property")
            if key: self.metadata.setdefault(key, []).append(attrs.get("content", ""))
        if tag == "link" and attrs.get("rel") == "canonical": self.canonicals.append(attrs.get("href"))
        if tag == "h1": self.h1 += 1
        if tag == "a" and attrs.get("href", "").startswith("/"): self.links.append(attrs["href"])
        if tag == "script" and attrs.get("type") == "application/ld+json": self.in_schema, self.buffer = True, ""

    def handle_endtag(self, tag):
        if tag == "title": self.in_title = False
        if tag == "script" and self.in_schema:
            self.in_schema = False
            try: self.schemas.append(json.loads(self.buffer))
            except ValueError: self.schemas.append({"invalid_json": True})

    def handle_data(self, data):
        if self.in_title: self.title += data
        if self.in_schema: self.buffer += data


def fetch(url):
    request = urllib.request.Request(url, headers={"User-Agent": "Googlebot", "Accept": "text/html,application/xml;q=0.9,*/*;q=0.8"})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, response.read(), dict(response.headers)
    except urllib.error.HTTPError as error:
        return error.code, error.read(), dict(error.headers)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin", required=True)
    parser.add_argument("--output", default=".local/seo-audit/rendered.json")
    args = parser.parse_args()
    origin = args.origin.rstrip("/")
    host = urllib.parse.urlparse(origin).hostname
    if host not in ["localhost", "127.0.0.1", "staging.nammaoffice.com"]:
        raise SystemExit("Use staging or an isolated local application; this audit does not target production.")
    failures, checks = [], []

    def check(condition, label):
        checks.append(label)
        if not condition: failures.append(label)

    code, xml, _ = fetch(origin + "/sitemap.xml")
    check(code == 200, "Sitemap responds successfully")
    urls = [node.text for node in ET.fromstring(xml).findall("{*}url/{*}loc")]
    check(len(urls) == len(set(urls)), "Sitemap has no duplicate canonical URLs")
    check(all(urllib.parse.urlparse(url).netloc == "nammaoffice.com" for url in urls), "Every sitemap URL uses the production domain")
    paths = {urllib.parse.urlparse(url).path for url in urls}
    operational = {"/registration/user", "/registration/vendor", "/service-request", "/gate-pass", "/gate-pass/tidel-neo-salem", "/gate-pass/tidel-neo-tirupur", "/ipod-usage-booking"}
    check(not paths.intersection(operational), "Operational forms are absent from sitemap")
    check(not any(path.startswith(("/admin", "/api/")) for path in paths), "Private routes are absent from sitemap")
    status, robots, _ = fetch(origin + "/robots.txt")
    check(status == 200, "Robots responds successfully")
    check("Disallow: /\n" not in robots.decode(), "Staging pages remain crawlable so noindex can be seen")
    check("Sitemap:" not in robots.decode(), "Non-production robots does not advertise an indexing sitemap")
    pages = []

    def inspect(path):
        status, body, headers = fetch(origin + path)
        page = Page(); page.feed(body.decode("utf-8"))
        return path, status, page, headers

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        for path, status, page, headers in executor.map(inspect, sorted(paths | operational)):
            check(status == 200, f"{path}: public canonical page returns200")
            check(bool(page.title.strip()) and "NammaOffice | NammaOffice" not in page.title, f"{path}: specific, non-duplicated title")
            check(bool(page.metadata.get("description", [""])[0].strip()), f"{path}: description present")
            check(page.canonicals == ["https://nammaoffice.com" + ("" if path == "/" else path)], f"{path}: one correct production canonical")
            check(any("noindex" in value for value in page.metadata.get("robots", [])), f"{path}: non-production metadata is noindex")
            if host == "staging.nammaoffice.com": check("noindex" in next((value for key, value in headers.items() if key.lower() == "x-robots-tag"), ""), f"{path}: staging response header is noindex")
            check(page.h1 == 1, f"{path}: one main heading")
            for key in ["og:title", "og:description", "og:url", "og:image", "og:image:alt", "og:site_name", "og:type", "twitter:card"]:
                check(bool(page.metadata.get(key, [""])[0]), f"{path}: {key} present")
            for schema in page.schemas:
                check(not schema.get("invalid_json"), f"{path}: JSON-LD parses")
                check(schema.get("@context") == "https://schema.org", f"{path}: schema context valid")
            types = [schema.get("@type") for schema in page.schemas]
            if path == "/": check("Organization" in types and "WebSite" in types, "Home has organization and website identity")
            if path.startswith("/locations/") and path.count("/") == 3:
                business = next((schema for schema in page.schemas if schema.get("@type") == "LocalBusiness"), {})
                check(bool(business.get("address", {}).get("streetAddress")), f"{path}: local business address present")
                check("aggregateRating" not in business, f"{path}: no invented review rating")
                check("BreadcrumbList" in types, f"{path}: location breadcrumb schema present")
            pages.append({"path": path, "status": status, "title": page.title, "canonical": page.canonicals, "robots": page.metadata.get("robots"), "schemaTypes": types})
    result = {"passed": not failures, "origin": origin, "checks": len(checks), "pages": pages, "sitemapURLs": len(urls), "failures": failures}
    output = Path(args.output); output.parent.mkdir(parents=True, exist_ok=True); output.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({key: result[key] for key in ["passed", "checks", "sitemapURLs", "failures"]}))
    if failures: raise SystemExit(1)


if __name__ == "__main__": main()
