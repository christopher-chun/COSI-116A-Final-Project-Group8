"""Recreate the intermediate tables used by prepare_data.py from an EPA SDWA snapshot."""

import argparse
from pathlib import Path
from shutil import copyfile

import pandas as pd

from prepare_data import SIZE_LABELS

QUARTER = "SUBMISSIONYEARQUARTER"
KEY = [QUARTER, "PWSID", "VIOLATION_ID"]
SOURCE_NAMES = {
    "GW": "Groundwater",
    "GWU": "Groundwater",
    "GWP": "Purchased groundwater",
    "SW": "Surface water",
    "SWU": "Surface water",
    "SWP": "Purchased surface water",
    "GU": "Groundwater under surface influence",
    "GUP": "Purchased groundwater under surface influence",
}
RECORD_FIELDS = {
    "VIOLATION_ID": "Violation ID",
    "VIOLATION_CATEGORY_CODE": "Violation Category",
    "NON_COMPL_PER_BEGIN_DATE": "Begin Date",
    "NON_COMPL_PER_END_DATE": "End Date",
    "VIOLATION_STATUS": "Violation Status",
    "RULE_CODE": "Rule Code",
    "CONTAMINANT_CODE": "Contaminant Code",
}


def active_inventory(raw):
    """Choose one inventory snapshot to avoid counting a utility once per reporting quarter."""
    fields = [
        QUARTER,
        "PWSID",
        "PWS_ACTIVITY_CODE",
        "PWS_TYPE_CODE",
        "PWS_NAME",
        "STATE_CODE",
        "PRIMARY_SOURCE_CODE",
        "POPULATION_SERVED_COUNT",
    ]
    inventory = pd.read_csv(
        raw / "SDWA_PUB_WATER_SYSTEMS.csv", usecols=fields, dtype=str, keep_default_na=False
    )
    inventory = inventory.apply(lambda column: column.str.strip())
    quarter = inventory[QUARTER].max()
    active = inventory.loc[
        (inventory[QUARTER] == quarter)
        & (inventory.PWS_ACTIVITY_CODE == "A")
        & (inventory.PWS_TYPE_CODE == "CWS")
    ].copy()
    if not active.PWSID.is_unique:
        raise ValueError("Duplicate system IDs in the selected inventory")
    systems = active.rename(columns={"PWS_NAME": "System Name", "STATE_CODE": "State"}).copy()
    systems["State"] = systems["State"].replace("", "Unknown")
    systems["Primary Source"] = systems.PRIMARY_SOURCE_CODE.map(SOURCE_NAMES).fillna("Unknown")
    population = pd.to_numeric(systems.POPULATION_SERVED_COUNT, errors="coerce")
    systems["Population Served"] = population
    sizes = list(SIZE_LABELS)
    systems["Size Class"] = (
        pd.cut(population, [0, 500, 3300, 10000, 100000, float("inf")], labels=sizes[:5])
        .astype("string")
        .fillna(sizes[5])
    )

    return quarter, systems


def violation_records(raw, quarter, systems):
    """Read in chunks and deduplicate again across chunk boundaries."""
    fields = [QUARTER, "PWSID", "IS_HEALTH_BASED_IND", *RECORD_FIELDS]
    retained = []
    for chunk in pd.read_csv(
        raw / "SDWA_VIOLATIONS_ENFORCEMENT.csv",
        usecols=fields,
        dtype=str,
        keep_default_na=False,
        chunksize=250000,
    ):
        chunk = chunk.apply(lambda column: column.str.strip())
        started = pd.to_datetime(chunk.NON_COMPL_PER_BEGIN_DATE, format="%m/%d/%Y", errors="coerce")
        rows = chunk[
            (chunk[QUARTER] == quarter)
            & chunk.PWSID.isin(systems.PWSID)
            & started.dt.year.between(2021, 2025)
        ]
        retained.append(rows.drop_duplicates())
    # The same violation appears once for each associated enforcement action.
    distinct = pd.concat(retained, ignore_index=True).drop_duplicates()
    if distinct.VIOLATION_ID.eq("").any() or distinct.duplicated(KEY).any():
        raise ValueError("A violation key is missing or has conflicting attributes")
    records = distinct.rename(columns=RECORD_FIELDS).copy()
    records["State"] = records.PWSID.map(systems.set_index("PWSID")["State"])
    health = records.IS_HEALTH_BASED_IND.eq("Y")
    records["Violation Type"] = "Other (public notice, etc.)"
    records.loc[records["Violation Category"].isin(["MR", "MON", "RPT"]), "Violation Type"] = (
        "Monitoring & reporting"
    )
    records.loc[health, "Violation Type"] = "Health-based"
    for name in ("Begin Date", "End Date"):
        records[name] = pd.to_datetime(
            records[name], format="%m/%d/%Y", errors="coerce"
        ).dt.strftime("%Y-%m-%d")
    return records


def clean(raw, output):
    quarter, systems = active_inventory(raw)
    records = violation_records(raw, quarter, systems)
    health = records["Violation Type"].eq("Health-based")
    for name, selected in [
        ("Violations 2021 to 2025", records),
        ("Health Based Violations 2021 to 2025", records[health]),
    ]:
        systems[name] = systems.PWSID.map(selected.PWSID.value_counts()).fillna(0).astype(int)

    output.mkdir(parents=True, exist_ok=True)
    columns = [
        "PWSID",
        "System Name",
        "State",
        "Population Served",
        "Primary Source",
        "Size Class",
        "Violations 2021 to 2025",
        "Health Based Violations 2021 to 2025",
    ]
    systems[columns].to_csv(output / "Systems.csv", index=False)
    records[["PWSID", "State", "Violation Type", *RECORD_FIELDS.values()]].to_csv(
        output / "Violations.csv", index=False
    )
    copyfile(
        Path(__file__).parent / "source" / "Reported Attacks 2026.csv",
        output / "Reported Attacks 2026.csv",
    )
    print(f"{quarter}: {len(systems):,} active systems and {len(records):,} distinct violations")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("raw", type=Path, help="Directory containing the extracted EPA download")
    parser.add_argument("output", type=Path, help="Directory for intermediate CSVs")
    args = parser.parse_args()
    clean(args.raw, args.output)
