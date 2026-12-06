"""Check dashboard links, packaged geography and consistency between EPA tables."""

import csv
from collections import Counter
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"


REPORT_SECTIONS = (
    "motivation",
    "walkthrough",
    "data-analysis",
    "task-analysis",
    "design",
    "conclusion",
)


class PageLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.references = []
        self.prose = {section: [] for section in REPORT_SECTIONS}
        self.section = None
        self.in_paragraph = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "h1":
            self.section = attrs.get("id")
        if tag == "p":
            self.in_paragraph = True
        if attrs.get("id"):
            if attrs["id"] in self.ids:
                raise ValueError(f"Duplicate HTML id: {attrs['id']}")
            self.ids.add(attrs["id"])
        self.references.extend(attrs[key] for key in ("href", "src", "poster") if attrs.get(key))

    def handle_data(self, data):
        if self.in_paragraph and self.section in self.prose:
            self.prose[self.section].append(data)

    def handle_endtag(self, tag):
        if tag == "p":
            self.in_paragraph = False
            if self.section in self.prose:
                self.prose[self.section].append(" ")


def check_page():
    page = PageLinks()
    page.feed((ROOT / "index.html").read_text())
    check_dashboard_assets(page.references)
    for section, paragraphs in page.prose.items():
        words = len(re.findall(r"\b[\w]+(?:[’'-][\w]+)*\b", "".join(paragraphs)))
        if words < 200:
            raise ValueError(
                f"Report section {section} has {words} prose words; expected at least 200"
            )
        print(f"{section}: {words} prose words")
    for reference in page.references:
        link = urlsplit(reference)
        if link.scheme or link.netloc:
            continue
        if link.path and not (ROOT / unquote(link.path)).is_file():
            raise ValueError(f"Missing local asset: {link.path}")
        if not link.path and link.fragment and unquote(link.fragment) not in page.ids:
            raise ValueError(f"Missing section: {link.fragment}")


def check_dashboard_assets(references):
    """Catch missing script tags, stale module listings and undefined palette references."""
    modules = {path.name for path in (ROOT / "js").glob("*.js")}
    guide = (ROOT / "js" / "README.md").read_text()
    listed = set(re.findall(r"^\| `([\w-]+\.js)`", guide, re.MULTILINE))
    if modules != listed:
        raise ValueError(f"Module guide differs from source files: {sorted(modules ^ listed)}")

    linked = {ref[3:] for ref in references if ref.startswith("js/")}
    if linked != modules:
        raise ValueError(f"Check script references in index.html: {sorted(modules ^ linked)}")

    stylesheet = (ROOT / "style.css").read_text()
    defined = set(re.findall(r"(--[\w-]+)\s*:", stylesheet))
    for module in sorted(modules):
        source = (ROOT / "js" / module).read_text()
        required = set(re.findall(r"var\((--[\w-]+)", source))
        if missing := required - defined:
            raise ValueError(f"{module} references missing CSS properties: {sorted(missing)}")
    print(f"Verified {len(modules)} dashboard modules and their stylesheet references.")


def check_county_directory():
    with (DATA / "systems.csv").open() as source:
        systems = {r["pwsid"]: r for r in csv.DictReader(source)}
    memberships = {(s["pwsid"], s["county_fips"]) for s in systems.values() if s["county_fips"]}
    with (DATA / "additional_counties.csv").open() as source:
        for row in csv.DictReader(source):
            pair = row["pwsid"], row["fips"]
            if pair[0] not in systems or pair in memberships:
                raise ValueError(f"Invalid secondary membership: {pair}")
            memberships.add(pair)
    totals = Counter(fips for _, fips in memberships)
    affected = Counter(
        fips for pwsid, fips in memberships if int(systems[pwsid]["health_based_violations"]) > 0
    )
    with (DATA / "counties.csv").open() as source:
        county_rows = list(csv.DictReader(source))
    if totals != {r["fips"]: int(r["systems"]) for r in county_rows}:
        raise ValueError("County directory counts disagree with the map")
    if any(affected[r["fips"]] != int(r["systems_health_based"]) for r in county_rows):
        raise ValueError("Health-based county counts disagree with the directory")
    print(f"Reconciled {len(memberships):,} unique county memberships.")


def check_data():
    with (DATA / "systems.csv").open() as source:
        systems = {row["pwsid"]: int(row["violations"]) for row in csv.DictReader(source)}
    counts = Counter()
    for file in sorted((DATA / "violations").glob("*.csv")):
        keys = set()
        with file.open() as source:
            for row in csv.DictReader(source):
                key = row["pwsid"], row["violation_id"]
                if key in keys or key[0] not in systems:
                    raise ValueError(f"Duplicate or unlinked record in {file.name}: {key}")
                keys.add(key)
                counts[key[0]] += 1
    if any(counts[key] != expected for key, expected in systems.items()):
        raise ValueError("System totals disagree with individual records")
    with (DATA / "state_quarter_type.csv").open() as source:
        if sum(int(row["violations"]) for row in csv.DictReader(source)) != sum(counts.values()):
            raise ValueError("Quarter totals disagree with individual records")
    with (DATA / "states.csv").open() as source:
        states = [row["state_fips"].zfill(2) for row in csv.DictReader(source)]
    for state in states:
        pack = json.loads((DATA / "geo" / "muni_states" / f"{state}.json").read_text())
        if not pack["features"]:
            raise ValueError(f"Empty municipal layer: {state}")
        for feature in pack["features"]:
            info = feature["properties"]
            if not info["GEOID"].startswith(state) or not info["COUNTIES"]:
                raise ValueError(f"Invalid municipal index: {info['GEOID']}")
    print(
        f"Verified page links, {len(states)} boundary packs, {len(systems):,} systems and {sum(counts.values()):,} records."
    )


if __name__ == "__main__":
    check_page()
    check_county_directory()
    check_data()
