"""Build the small, web-ready data files used by the Behind the Tap visualization.

Inputs (cleaned in Project Assignments 3-4 from EPA's SDWA data downloads, 2026Q3 snapshot):
  Systems.csv                one row per active community water system (49,342 rows)
  Violations.csv             one row per distinct violation that began 2021-2025 (348,448 rows)
  Reported Attacks 2026.csv  states with water-system cyberattacks reported in 2026 news coverage

Outputs (written to the data/ folder, next to this script):
  states.csv                 one row per state/DC: tile position, counts, % with a health-based violation, attack flag
  state_size.csv             systems and health-based systems by state and size class
  state_quarter_type.csv     violation counts by state, size class, quarter began, and violation type
  systems.csv                search index of every system (name, state, size, population, counts)
  violations/<ST>.csv        individual violations for one state, loaded only when a system is selected
  additional_counties.csv    county memberships beyond each system’s first county
  counties.csv               (optional) systems and % with a health-based violation by county, for the zoomed map

Usage:
  python3 data/prepare_data.py "<folder with the three input CSVs>" ["<path to SDWA_GEOGRAPHIC_AREAS.csv>"]

SDWA_GEOGRAPHIC_AREAS.csv is the raw file from EPA's SDWA data download. It lists the counties each
system serves (AREA_TYPE_CODE = CN, county FIPS in ANSI_ENTITY_CODE). A full map rebuild requires this file. Without it both county tables are skipped.
"""

import os
import sys

import pandas as pd

# Square tile-grid layout (column, row) for the 50 states and DC.
TILES = {
    "AK": (0, 0),
    "ME": (10, 0),
    "WI": (5, 1),
    "VT": (9, 1),
    "NH": (10, 1),
    "WA": (0, 2),
    "ID": (1, 2),
    "MT": (2, 2),
    "ND": (3, 2),
    "MN": (4, 2),
    "IL": (5, 2),
    "MI": (6, 2),
    "NY": (8, 2),
    "MA": (9, 2),
    "OR": (0, 3),
    "NV": (1, 3),
    "WY": (2, 3),
    "SD": (3, 3),
    "IA": (4, 3),
    "IN": (5, 3),
    "OH": (6, 3),
    "PA": (7, 3),
    "NJ": (8, 3),
    "CT": (9, 3),
    "RI": (10, 3),
    "CA": (0, 4),
    "UT": (1, 4),
    "CO": (2, 4),
    "NE": (3, 4),
    "MO": (4, 4),
    "KY": (5, 4),
    "WV": (6, 4),
    "VA": (7, 4),
    "MD": (8, 4),
    "DE": (9, 4),
    "AZ": (1, 5),
    "NM": (2, 5),
    "KS": (3, 5),
    "AR": (4, 5),
    "TN": (5, 5),
    "NC": (6, 5),
    "SC": (7, 5),
    "DC": (8, 5),
    "OK": (3, 6),
    "LA": (4, 6),
    "MS": (5, 6),
    "AL": (6, 6),
    "GA": (7, 6),
    "HI": (0, 7),
    "TX": (3, 7),
    "FL": (8, 7),
}

STATE_NAMES = {
    "AL": "Alabama",
    "AK": "Alaska",
    "AZ": "Arizona",
    "AR": "Arkansas",
    "CA": "California",
    "CO": "Colorado",
    "CT": "Connecticut",
    "DE": "Delaware",
    "DC": "District of Columbia",
    "FL": "Florida",
    "GA": "Georgia",
    "HI": "Hawaii",
    "ID": "Idaho",
    "IL": "Illinois",
    "IN": "Indiana",
    "IA": "Iowa",
    "KS": "Kansas",
    "KY": "Kentucky",
    "LA": "Louisiana",
    "ME": "Maine",
    "MD": "Maryland",
    "MA": "Massachusetts",
    "MI": "Michigan",
    "MN": "Minnesota",
    "MS": "Mississippi",
    "MO": "Missouri",
    "MT": "Montana",
    "NE": "Nebraska",
    "NV": "Nevada",
    "NH": "New Hampshire",
    "NJ": "New Jersey",
    "NM": "New Mexico",
    "NY": "New York",
    "NC": "North Carolina",
    "ND": "North Dakota",
    "OH": "Ohio",
    "OK": "Oklahoma",
    "OR": "Oregon",
    "PA": "Pennsylvania",
    "RI": "Rhode Island",
    "SC": "South Carolina",
    "SD": "South Dakota",
    "TN": "Tennessee",
    "TX": "Texas",
    "UT": "Utah",
    "VT": "Vermont",
    "VA": "Virginia",
    "WA": "Washington",
    "WV": "West Virginia",
    "WI": "Wisconsin",
    "WY": "Wyoming",
}

STATE_FIPS = {
    "AL": "01",
    "AK": "02",
    "AZ": "04",
    "AR": "05",
    "CA": "06",
    "CO": "08",
    "CT": "09",
    "DE": "10",
    "DC": "11",
    "FL": "12",
    "GA": "13",
    "HI": "15",
    "ID": "16",
    "IL": "17",
    "IN": "18",
    "IA": "19",
    "KS": "20",
    "KY": "21",
    "LA": "22",
    "ME": "23",
    "MD": "24",
    "MA": "25",
    "MI": "26",
    "MN": "27",
    "MS": "28",
    "MO": "29",
    "MT": "30",
    "NE": "31",
    "NV": "32",
    "NH": "33",
    "NJ": "34",
    "NM": "35",
    "NY": "36",
    "NC": "37",
    "ND": "38",
    "OH": "39",
    "OK": "40",
    "OR": "41",
    "PA": "42",
    "RI": "44",
    "SC": "45",
    "SD": "46",
    "TN": "47",
    "TX": "48",
    "UT": "49",
    "VT": "50",
    "VA": "51",
    "WA": "53",
    "WV": "54",
    "WI": "55",
    "WY": "56",
}

# Size-class labels from the cleaned data, mapped to short, ordered labels for the charts.
SIZE_LABELS = {
    "01 1-500": "Very small (1-500)",
    "02 501-3,300": "Small (501-3,300)",
    "03 3,301-10,000": "Medium (3,301-10,000)",
    "04 10,001-100,000": "Large (10,001-100,000)",
    "05 >100,000": "Very large (100,000+)",
    "06 Unknown/zero": "Unknown",
}


def add_violation_shares(summary):
    """Apply one denominator and rounding rule to state and county summaries."""
    for field in ("health_based", "any_violation"):
        summary[f"pct_{field}"] = (100 * summary[f"systems_{field}"] / summary["systems"]).round(1)


def write_counties(systems, geo, out):
    """Count systems per county. A system that serves several counties counts once in each."""
    geo = geo[(geo["AREA_TYPE_CODE"] == "CN") & geo["ANSI_ENTITY_CODE"].notna()]
    geo = geo.merge(systems[["PWSID", "State", "health", "any"]], on="PWSID")
    geo = geo[geo["State"].isin(STATE_FIPS)]
    geo["fips"] = geo["State"].map(STATE_FIPS) + geo["ANSI_ENTITY_CODE"].str.zfill(3)
    geo = geo.drop_duplicates(["PWSID", "fips"])
    county_summary = (
        geo.groupby(["fips", "State"])
        .agg(
            county=("COUNTY_SERVED", "first"),
            systems=("PWSID", "count"),
            systems_health_based=("health", "sum"),
            systems_any_violation=("any", "sum"),
        )
        .reset_index()
        .rename(columns={"State": "state"})
    )
    add_violation_shares(county_summary)
    county_summary.to_csv(os.path.join(out, "counties.csv"), index=False)
    memberships = geo.sort_values(["PWSID", "fips"])[["PWSID", "fips"]]
    secondary = memberships.duplicated("PWSID")
    memberships.loc[secondary].rename(columns={"PWSID": "pwsid"}).to_csv(
        os.path.join(out, "additional_counties.csv"), index=False
    )
    first = memberships.loc[~secondary].set_index("PWSID")["fips"]
    return len(county_summary), first


def write_states(systems, attacks, out):
    """Keep the state-level news overlay separate from EPA violation counts."""
    by_state = (
        systems.groupby("State")
        .agg(
            systems=("PWSID", "count"),
            population_served=("Population Served", "sum"),
            systems_health_based=("health", "sum"),
            systems_any_violation=("any", "sum"),
        )
        .reset_index()
    )
    by_state = by_state[by_state["State"].isin(TILES)]
    add_violation_shares(by_state)
    by_state["state_name"] = by_state["State"].map(STATE_NAMES)
    by_state["tile_col"] = by_state["State"].map(lambda s: TILES[s][0])
    by_state["tile_row"] = by_state["State"].map(lambda s: TILES[s][1])
    by_state["state_fips"] = by_state["State"].map(STATE_FIPS)
    by_state = by_state.merge(
        attacks.rename(
            columns={
                "Attack Reported 2026": "attack_reported",
                "Attack Note": "attack_note",
                "Attack Source": "attack_source",
            }
        ),
        on="State",
        how="left",
    )
    by_state["attack_reported"] = by_state["attack_reported"].fillna("No")
    by_state = by_state.rename(columns={"State": "state"})
    by_state[
        [
            "state",
            "state_name",
            "state_fips",
            "tile_col",
            "tile_row",
            "systems",
            "population_served",
            "systems_health_based",
            "pct_health_based",
            "systems_any_violation",
            "pct_any_violation",
            "attack_reported",
            "attack_note",
            "attack_source",
        ]
    ].sort_values("state").to_csv(os.path.join(out, "states.csv"), index=False)

    return len(by_state)


def write_chart_summaries(systems, violations, out):
    """Aggregate once by start quarter. Later enforcement actions are not new violations."""
    size = (
        systems.groupby(["State", "size"])
        .agg(systems=("PWSID", "count"), systems_health_based=("health", "sum"))
        .reset_index()
        .rename(columns={"State": "state", "size": "size_class"})
    )
    size.to_csv(os.path.join(out, "state_size.csv"), index=False)

    records = violations.merge(systems[["PWSID", "size"]], on="PWSID", how="left")
    begin = pd.to_datetime(records["Begin Date"], errors="coerce")
    records["quarter"] = (
        begin.dt.year.astype("Int64").astype(str)
        + "-Q"
        + begin.dt.quarter.astype("Int64").astype(str)
    )

    quarter_counts = (
        records.groupby(["State", "size", "quarter", "Violation Type"])
        .size()
        .reset_index(name="violations")
    )
    quarter_counts.columns = ["state", "size_class", "quarter", "violation_type", "violations"]
    quarter_counts.to_csv(os.path.join(out, "state_quarter_type.csv"), index=False)

    return len(quarter_counts), records


def write_systems(systems, geo_path, out):
    """Attach a reported city only when EPA gives a single unambiguous match."""
    n_counties, county_of = 0, pd.Series(dtype=str)
    systems["city_served"] = ""
    if geo_path:
        geo = pd.read_csv(geo_path, dtype=str)
        n_counties, county_of = write_counties(systems, geo, out)
        cities = (
            geo.loc[geo["AREA_TYPE_CODE"] == "CT", ["PWSID", "STATE_SERVED", "CITY_SERVED"]]
            .dropna()
            .copy()
        )
        cities["CITY_SERVED"] = cities["CITY_SERVED"].str.strip().str.upper()
        cities = cities[cities["CITY_SERVED"] != ""].drop_duplicates()
        single = cities[~cities["PWSID"].duplicated(keep=False)]
        systems = systems.merge(
            single, left_on=["PWSID", "State"], right_on=["PWSID", "STATE_SERVED"], how="left"
        )
        systems["city_served"] = systems["CITY_SERVED"].fillna("")
    systems["county_fips"] = systems["PWSID"].map(county_of)

    systems.rename(
        columns={
            "PWSID": "pwsid",
            "System Name": "name",
            "State": "state",
            "size": "size_class",
            "Population Served": "population_served",
            "Primary Source": "primary_source",
            "Violations 2021 to 2025": "violations",
            "Health Based Violations 2021 to 2025": "health_based_violations",
        }
    )[
        [
            "pwsid",
            "name",
            "state",
            "size_class",
            "population_served",
            "primary_source",
            "violations",
            "health_based_violations",
            "county_fips",
            "city_served",
        ]
    ].to_csv(os.path.join(out, "systems.csv"), index=False)

    return n_counties


def write_violations(records, out):
    """Split history by state so a lookup never downloads the entire national table."""
    detail_rows = records.rename(
        columns={
            "PWSID": "pwsid",
            "Violation ID": "violation_id",
            "Violation Type": "violation_type",
            "Violation Category": "category",
            "Begin Date": "begin",
            "End Date": "end",
            "Violation Status": "status",
            "Rule Code": "rule_code",
            "Contaminant Code": "contaminant_code",
        }
    )
    cols = [
        "pwsid",
        "violation_id",
        "violation_type",
        "category",
        "begin",
        "end",
        "status",
        "rule_code",
        "contaminant_code",
    ]
    for state, rows in detail_rows.groupby("State"):
        rows[cols].sort_values(["pwsid", "begin"]).to_csv(
            os.path.join(out, "violations", f"{state}.csv"), index=False
        )

    return detail_rows["State"].nunique()


def main(src, out, geo_path=None):
    os.makedirs(os.path.join(out, "violations"), exist_ok=True)

    systems = pd.read_csv(os.path.join(src, "Systems.csv"), dtype={"PWSID": str})
    violations = pd.read_csv(os.path.join(src, "Violations.csv"), dtype=str)
    attacks = pd.read_csv(os.path.join(src, "Reported Attacks 2026.csv"))

    systems["size"] = systems["Size Class"].map(SIZE_LABELS).fillna("Unknown")
    systems["health"] = (systems["Health Based Violations 2021 to 2025"] > 0).astype(int)
    systems["any"] = (systems["Violations 2021 to 2025"] > 0).astype(int)

    state_count = write_states(systems, attacks, out)
    quarter_rows, records = write_chart_summaries(systems, violations, out)
    county_count = write_systems(systems, geo_path, out)
    state_files = write_violations(records, out)
    print(
        f"states: {state_count}  systems: {len(systems)}  violations: {len(records)}  "
        f"quarter rows: {quarter_rows}  state files: {state_files}  counties: {county_count}"
    )


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    here = os.path.dirname(os.path.abspath(__file__))
    main(sys.argv[1], here, sys.argv[2] if len(sys.argv) == 3 else None)
