"""Check dashboard links, packaged geography and consistency between EPA tables."""

import csv
from collections import Counter
from html.parser import HTMLParser
import json
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"


class PageLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.references = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id"):
            if attrs["id"] in self.ids:
                raise ValueError(f"Duplicate HTML id: {attrs['id']}")
            self.ids.add(attrs["id"])
        self.references.extend(attrs[key] for key in ("href", "src", "poster") if attrs.get(key))


def check_page():
    page = PageLinks()
    page.feed((ROOT / "index.html").read_text())
    for reference in page.references:
        link = urlsplit(reference)
        if link.scheme or link.netloc:
            continue
        if link.path and not (ROOT / unquote(link.path)).is_file():
            raise ValueError(f"Missing local asset: {link.path}")
        if not link.path and link.fragment and unquote(link.fragment) not in page.ids:
            raise ValueError(f"Missing section: {link.fragment}")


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
    print(f"Verified page links, {len(states)} boundary packs, {len(systems):,} systems and {sum(counts.values()):,} records.")


if __name__ == "__main__":
    check_page()
    check_data()
