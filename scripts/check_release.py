"""Check dashboard links, packaged geography and consistency between EPA tables."""

import csv
import json
import re
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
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
        if tag == "details" and self.section == "motivation":
            self.section = None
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


def check_county_directory(systems):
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
    atlas = json.loads((DATA / "geo/counties-10m.json").read_text())
    names = {g["id"]: g["properties"]["name"] for g in atlas["objects"]["counties"]["geometries"]}
    with (DATA / "states.csv").open() as source:
        states = {r["state_fips"].zfill(2): r["state"] for r in csv.DictReader(source)}
    for row in county_rows:
        code = row["fips"]
        if names.get(code) != row["county"] or states.get(code[:2]) != row["state"]:
            raise ValueError(f"County label or state disagrees with map geometry: {code}")
    for system, code in memberships:
        if states.get(code[:2]) != systems[system]["state"]:
            raise ValueError(f"System in the wrong state directory: {system}, {code}")
    per_system = Counter(system for system, _ in memberships)
    shared = sum(count > 1 for count in per_system.values())
    missing = len(systems) - len(per_system)
    print(
        f"Verified {len(memberships):,} county listings for {len(per_system):,} distinct systems. "
        f"{shared:,} span multiple counties and {missing:,} have no county match."
    )


def check_size_groups(systems):
    """Count each system once in its size band, including utilities with no records."""
    totals, affected = Counter(), Counter()
    for system in systems.values():
        group = system["state"], system["size_class"]
        totals[group] += 1
        if int(system["health_based_violations"]):
            affected[group] += 1
    with (DATA / "state_size.csv").open() as source:
        remaining = set(totals)
        for row in csv.DictReader(source):
            group = row["state"], row["size_class"]
            reported = int(row["systems"]), int(row["systems_health_based"])
            if group not in remaining or reported != (totals[group], affected[group]):
                raise ValueError(f"Incorrect or repeated size band: {group}")
            remaining.remove(group)
    if remaining:
        raise ValueError(f"Missing size bands: {sorted(remaining)}")
    print(f"Reconciled numerators and denominators for {len(totals)} size groups.")


def check_histories(systems):
    """Rebuild every quarterly cell from individual records, including unmapped jurisdictions."""
    counts, health, quarterly = Counter(), Counter(), Counter()
    for file in sorted((DATA / "violations").glob("*.csv")):
        keys = set()
        with file.open() as source:
            for row in csv.DictReader(source):
                key = row["pwsid"], row["violation_id"]
                if key in keys or key[0] not in systems:
                    raise ValueError(f"Duplicate or unlinked record in {file.name}: {key}")
                keys.add(key)
                system = systems[key[0]]
                if file.stem != system["state"]:
                    raise ValueError(f"Wrong history file for {key}: {file.name}")
                counts[key[0]] += 1
                if row["violation_type"] == "Health-based":
                    health[key[0]] += 1
                quarter = row["begin"][:4] + "-Q" + str((int(row["begin"][5:7]) - 1) // 3 + 1)
                quarterly[file.stem, system["size_class"], quarter, row["violation_type"]] += 1
    if any(counts[key] != int(row["violations"]) for key, row in systems.items()):
        raise ValueError("System totals disagree with individual records")
    if any(health[key] != int(row["health_based_violations"]) for key, row in systems.items()):
        raise ValueError("Health-based totals disagree with individual records")
    with (DATA / "state_quarter_type.csv").open() as source:
        published = {
            (r["state"], r["size_class"], r["quarter"], r["violation_type"]): int(r["violations"])
            for r in csv.DictReader(source)
        }
    if quarterly != published:
        raise ValueError("Quarterly cells disagree with individual records")
    return sum(counts.values())


def check_data():
    with (DATA / "systems.csv").open() as source:
        systems = {}
        for row in csv.DictReader(source):
            if not row["pwsid"] or row["pwsid"] in systems:
                raise ValueError(f"Missing or repeated system ID: {row['pwsid']}")
            systems[row["pwsid"]] = row
    records = check_histories(systems)
    check_county_directory(systems)
    check_size_groups(systems)
    totals = Counter(r["state"] for r in systems.values())
    health = Counter(r["state"] for r in systems.values() if int(r["health_based_violations"]) > 0)
    with (DATA / "states.csv").open() as source:
        states = []
        for row in csv.DictReader(source):
            code = row["state"]
            if totals[code] != int(row["systems"]) or health[code] != int(
                row["systems_health_based"]
            ):
                raise ValueError(f"State totals disagree with directory: {code}")
            states.append(row["state_fips"].zfill(2))
    for state in states:
        pack = json.loads((DATA / "geo" / "muni_states" / f"{state}.json").read_text())
        if not pack["features"]:
            raise ValueError(f"Empty municipal layer: {state}")
        for feature in pack["features"]:
            info = feature["properties"]
            if not info["GEOID"].startswith(state) or not info["COUNTIES"]:
                raise ValueError(f"Invalid municipal index: {info['GEOID']}")
    print(
        f"Verified page links, {len(states)} boundary packs, {len(systems):,} systems and {records:,} records."
    )


if __name__ == "__main__":
    check_page()
    check_data()
