"""Build a dashboard state pack from same-vintage U.S. Census cartographic boundary ZIPs."""

import argparse
import json
from pathlib import Path
import tempfile

import shapefile
from shapely import STRtree, make_valid
from shapely.geometry import mapping, shape


def rounded_coordinates(coords):
    if isinstance(coords[0], (float, int)):
        return [round(value, 4) for value in coords]
    return [rounded_coordinates(part) for part in coords]


def county_membership(attrs, geometry, state, counties, county_ids, tree):
    """Use explicit subdivision IDs, or intersect place interiors with nearby counties."""
    if "COUSUBFP" in attrs:
        return [state + attrs["COUNTYFP"]]
    if "PLACEFP" not in attrs:
        raise ValueError(f"Not a Census place or county subdivision: {attrs['GEOID']}")
    # A shared edge alone does not count. Test the original geometry before simplification.
    footprint = make_valid(geometry)
    return sorted(
        county_ids[i]
        for i in tree.query(footprint)
        if footprint.relate_pattern(counties[i], "2********")
    )


def prepare_pack(state, county_zip, boundary_zips):
    counties = []
    county_ids = []
    with shapefile.Reader(str(county_zip)) as reader:
        for row in reader.iterShapeRecords():
            if row.record["STATEFP"] == state:
                counties.append(make_valid(shape(row.shape.__geo_interface__)))
                county_ids.append(row.record["GEOID"])
    if not counties:
        raise ValueError(f"No county geometry for state {state}")
    tree = STRtree(counties)
    features = {}
    for source in boundary_zips:
        with shapefile.Reader(str(source)) as reader:
            for row in reader.iterShapeRecords():
                attrs = row.record.as_dict()
                if attrs["STATEFP"] != state:
                    continue
                geoid = attrs["GEOID"]
                geometry = shape(row.shape.__geo_interface__)
                membership = county_membership(attrs, geometry, state, counties, county_ids, tree)
                if not membership or geoid in features:
                    raise ValueError(f"Missing county membership or duplicate feature: {geoid}")
                simplified = mapping(geometry.simplify(0.00025, preserve_topology=True))
                features[geoid] = {
                    "type": "Feature",
                    "properties": {
                        "GEOID": geoid,
                        "NAME": attrs["NAMELSAD"],
                        "BASENAME": attrs["NAME"],
                        "COUNTIES": membership,
                    },
                    "geometry": {
                        "type": simplified["type"],
                        "coordinates": rounded_coordinates(simplified["coordinates"]),
                    },
                }
    if not features:
        raise ValueError(f"No municipal geometry for state {state}")
    return {"type": "FeatureCollection", "features": list(features.values())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("state_fips", help="Two-digit Census state FIPS, e.g. 25")
    parser.add_argument("counties", type=Path, help="National county boundary ZIP")
    parser.add_argument("output", type=Path, help="Destination state GeoJSON file")
    parser.add_argument("boundaries", type=Path, nargs="+", help="Place or county-subdivision ZIPs")
    args = parser.parse_args()
    pack = prepare_pack(args.state_fips, args.counties, args.boundaries)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=args.output.parent, delete=False) as staged:
        staged_path = Path(staged.name)
        try:
            json.dump(pack, staged, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
            staged.close()
            staged_path.replace(args.output)
        finally:
            staged_path.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
