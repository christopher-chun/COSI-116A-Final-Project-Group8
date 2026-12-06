"""Resolve service areas from EPA geographic rows, independently of the inventory address."""

import json
from pathlib import Path
import re
import unicodedata

import pandas as pd


def county_key(name):
    """Compare EPA names with shorter atlas labels such as St. James Parish / St. James."""
    plain = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    bare = re.sub(r" (city and borough|borough|parish|census area|municipality|city)$", "", plain)
    return re.sub("[^a-z0-9]", "", bare)


def unique_value(rows, field):
    """Return a lookup only for IDs that report exactly one distinct nonblank value."""
    pairs = rows[["PWSID", field]].dropna().drop_duplicates()
    return pairs[~pairs.PWSID.duplicated(keep=False)].set_index("PWSID")[field]


def verified_counties(areas, reference_path):
    # County codes repeat across states. In 2026 Q3, STATE_SERVED is blank on every CN
    # row. A PWSID prefix is only a candidate until the EPA reference confirms the
    # state, three-digit code and reported county name together.
    rows = (
        areas.loc[areas.AREA_TYPE_CODE.eq("CN")]
        .dropna(subset=["COUNTY_SERVED", "ANSI_ENTITY_CODE"])
        .copy()
    )
    rows["State"] = rows.STATE_SERVED.fillna(rows.PWSID.str[:2])
    rows["key"] = rows.COUNTY_SERVED.str.strip().str.casefold()
    reference = pd.read_csv(reference_path, dtype=str).rename(columns={"STATE_CODE": "State"})
    reference["key"] = reference.ANSI_NAME.str.strip().str.casefold()
    verified = rows.merge(
        reference, on=["State", "ANSI_ENTITY_CODE", "key"], how="left", validate="many_to_one"
    )
    if verified.ANSI_STATE_CODE.isna().any():
        raise ValueError(
            "Unverified county name, state or code. Review the EPA reference before mapping."
        )
    verified["fips"] = verified.ANSI_STATE_CODE.str.zfill(2) + verified.ANSI_ENTITY_CODE.str.zfill(
        3
    )
    return verified.drop_duplicates(["PWSID", "fips"])


def match_boundaries(counties, state_fips):
    """Keep only shapes the web map can draw and verify that their names agree."""
    atlas = json.loads((Path(__file__).parent / "geo/counties-10m.json").read_text())
    shapes = atlas["objects"]["counties"]["geometries"]
    names = {shape["id"]: shape["properties"]["name"] for shape in shapes}
    mapped = counties[counties.State.isin(state_fips) & counties.fips.isin(names)].copy()
    mapped["county"] = mapped.fips.map(names)
    labels = mapped[["fips", "State", "county", "COUNTY_SERVED"]].drop_duplicates()
    for row in labels.itertuples():
        if row.fips[:2] != state_fips[row.State] or county_key(row.county) != county_key(
            row.COUNTY_SERVED
        ):
            raise ValueError(f"Map mismatch for {row.fips}: {row.COUNTY_SERVED} vs {row.county}")
    return mapped[["PWSID", "State", "fips", "county"]]


def resolve_service_areas(systems, geo_path, state_fips):
    """Use one state per system across all charts and preserve every mapped county."""
    areas = pd.read_csv(geo_path, dtype=str)
    areas = areas[areas.PWSID.isin(systems.PWSID)]
    if areas.SUBMISSIONYEARQUARTER.nunique() != 1:
        raise ValueError("Supply the geographic areas for one inventory quarter")
    counties = verified_counties(areas, Path(geo_path).with_name("SDWA_REF_ANSI_AREAS.csv"))
    cities = areas.loc[areas.AREA_TYPE_CODE.eq("CT")].copy()
    cities["CITY_SERVED"] = cities.CITY_SERVED.str.strip().str.upper().replace("", pd.NA)
    # Unresolved systems still contribute to national denominators, including zero-record ones.
    states = unique_value(counties, "State").combine_first(unique_value(cities, "STATE_SERVED"))
    systems["State"] = systems.PWSID.map(states).fillna("Unknown")
    cities = cities[cities.STATE_SERVED.eq(cities.PWSID.map(states))]
    systems["city_served"] = systems.PWSID.map(unique_value(cities, "CITY_SERVED")).fillna("")
    return match_boundaries(counties, state_fips)
