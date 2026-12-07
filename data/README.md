# Behind the Tap data

The published tables use the EPA 2026 Q3 download. Download and extract the SDWA files linked below. Keep the geographic areas CSV and the EPA ANSI reference CSV together in the extracted folder. Install Python 3 and pandas, then run the following commands at the repository root, replacing the raw input path with your local directory.

```sh
python3 data/clean_sdwa.py /path/to/SDWA_latest_downloads /tmp/behind-the-tap-input
python3 data/prepare_data.py /tmp/behind-the-tap-input /path/to/SDWA_latest_downloads/SDWA_GEOGRAPHIC_AREAS.csv
```

The first step retains active community water systems in the latest inventory quarter and links violation starts in 2021–2025. Repeated enforcement rows collapse to one violation per quarter, system ID and violation ID. Start years select records. Original reported end dates, including reversed dates, remain available in the detail table. The second step verifies service geography before generating the map, state summaries, search index and individual history files. A newer EPA snapshot may produce different counts. The state-level 2026 report list is preserved in `source/`. County boundary geometry comes from [us-atlas](https://github.com/topojson/us-atlas) v3.0.1.

### Sources

- **EPA Safe Drinking Water Act data (SDWIS), via ECHO data downloads, 2026 Q3 snapshot.** Active community water systems (49,342) and every distinct violation that began 2021–2025 (348,448). https://echo.epa.gov/tools/data-downloads/sdwa-download-summary
- **Reported 2026 water-system cyberattacks.** A small table compiled by our team from news coverage (state, short note, attributed news outlet). A blank state means there is no entry in this five-state file. Coverage is incomplete. [CBS News, August 6, 2026](https://www.cbsnews.com/news/more-states-water-systems-cyberattacks-iran-backed-hackers/) names all five states. [ABC News, August 5, 2026](https://abcnews.com/US/2-new-jersey-municipal-water-systems-targeted-cyberattacks/story?id=135383816) covers New Jersey.

### Violation types

| Type | Meaning |
|---|---|
| Health-based | The water broke a maximum contaminant level, treatment-technique, or disinfectant-level rule (EPA "health-based" flag = Y) |
| Monitoring & reporting | The system did not test or report as required (categories MR, MON, RPT) |
| Other | Everything else (e.g. public-notice and other administrative violations) |

### Files

#### `states.csv` — 50 states and DC (51 rows), used by the geographic map
| Column | Description |
|---|---|
| state, state_name, state_fips | Postal code, full name, and 2-digit FIPS code (joins to the map shapes) |
| tile_col, tile_row | Position in the earlier tile sketch |
| systems | Active community water systems |
| population_served | Sum of population served |
| systems_health_based, pct_health_based | Systems with at least one health-based violation 2021–2025, and their share (%) |
| systems_any_violation, pct_any_violation | Systems with any violation 2021–2025, and their share (%) |
| attack_reported | "Yes" if a water-system cyberattack was reported in the state in 2026 |
| attack_note, attack_source | Short description and source attribution |

#### `counties.csv` — county layer shown when the map is zoomed into a state (3,085 mapped counties and county equivalents)
| Column | Description |
|---|---|
| fips | 5-digit county FIPS code (joins to `geo/counties-10m.json`) |
| state, county | State postal code and county name |
| systems | Community water systems that list this county as one they serve (a system serving several counties counts in each) |
| systems_health_based, pct_health_based | Of those, systems with a health-based violation 2021–2025, and their share (%) |
| systems_any_violation, pct_any_violation | Of those, systems with any violation 2021–2025, and their share (%) |

The 2026 Q3 map links 47,981 systems to 48,248 verified system–county pairs. A small denominator can make a county percentage sensitive to a single system.

**How service geography is verified.** County codes such as 081 repeat across states. The EPA county rows in this snapshot leave the service-state field blank. For named counties, `service_geography.py` checks the candidate postal prefix from the system ID together with the reported county name and three-digit code in `SDWA_REF_ANSI_AREAS.csv`. Each mapped pair must also agree with the state and name of a bundled boundary. County-equivalent suffixes and accents can differ between the two sources. Rows missing the county name or a matching boundary stay outside the county map. For example, utility PA4410169 belongs to Lycoming County, Pennsylvania (42081), and MN1030010 belongs to Becker County, Minnesota (27005).

The state charts use each system’s unique verified county state, or its unique EPA city-service state when county evidence is unavailable. Five systems in this snapshot report a city-service state that conflicts with their verified county state. Their county determines the state summary and the conflicting city is excluded from lookup. In this snapshot, 410 systems lack a verified state. They remain searchable and count once in the national summaries. Across the 50 states and DC, 48,403 systems have a verified state. Additional territorial systems also contribute to the national totals. A gray county means there is no verified system–county pair in this extract.

#### `state_size.csv` — size bar chart
state, size_class, systems, systems_health_based

#### `state_quarter_type.csv` — quarterly chart and violation-type chart
state, size_class, quarter (`YYYY-Qn`, quarter the violation began), violation_type, violations

#### `systems.csv` — search index (49,342 rows)
pwsid, name, state, size_class, population_served, primary_source, violations, health_based_violations, county_fips (lowest verified mapped county FIPS, used as the default map destination), city_served (the sole in-state city reported in EPA geographic-area CT records, blank otherwise)

#### `additional_counties.csv` — secondary county memberships

Each row pairs a system ID with another county FIPS it serves. The directory combines these rows with the default county in `systems.csv`. The 2026 Q3 extract includes 267 additional memberships for 146 systems. A system appears once in each county it serves and once in national system totals.

#### `violations/<ST>.csv` — one file per state, loaded only when a system is selected
pwsid, violation_id, violation_type, category, begin, end, status, rule_code, contaminant_code

Size classes (by population served): Very small (1-500), Small (501-3,300), Medium (3,301-10,000), Large (10,001-100,000), Very large (100,000+), Unknown.

### Counties and municipalities

Adam’s [nationwide boundary commit](https://github.com/christopher-chun/COSI-116A-Final-Project-Group8/commit/e47e91a) contains 51 GeoJSON files, one per state and DC. The dashboard loads one on demand and selects places by county FIPS. The [municipality index commit](https://github.com/christopher-chun/COSI-116A-Final-Project-Group8/commit/a6d04f1) provides place IDs, names, coordinates and demographic attributes. The [earlier municipality implementation](https://github.com/christopher-chun/COSI-116A-Final-Project-Group8/blob/ecd52b0/js/stateMap.js) includes the team’s Census TIGERweb queries, layer selection and county bounds. The published state packs and index are the versioned inputs to this release. The original offline converter is absent from Git history. The release includes a new converter for rebuilding state packs from Census files.

To extract those exact input versions into a separate directory from any full clone:

```sh
mkdir -p /tmp/behind-the-tap-geography
git archive e47e91a data/geo/muni_states | tar -x -C /tmp/behind-the-tap-geography
git archive a6d04f1 data/municipalities.json | tar -x -C /tmp/behind-the-tap-geography
```

The original converter for the demographic index is absent from this repository. The reproducible starting point is the versioned snapshot above. The dashboard uses the 2023 estimate when positive and falls back to the 2020 count. Growth is the percentage change from 2020 to 2023, rounded to one decimal. Density divides the displayed population by land area in square miles, rounded to the nearest person. Missing denominators yield no estimate. The [Census population tables](https://www.census.gov/programs-surveys/popest/data/tables.2023.html) explain the estimate series. These figures describe residents of the place, not customers of a utility.

Run `node scripts/build_place_routes.cjs` from the repository root after changing the index or boundary packs. It uses the bundled D3 and TopoJSON libraries. Check an existing build with `node scripts/build_place_routes.cjs --check`. The output, `data/geo/municipal-routes.json`, maps each eligible place ID to an ordered list of county IDs. The script prefers a matching Census ID, then a matching named subdivision, and checks the location point against county boundaries when necessary. For a city spanning multiple counties, its point selects the initial view and exact boundary matches preserve additional counties. For points off the simplified coastline, a more detailed local subdivision can identify the county if all containing features agree. A missing route suppresses a map shortcut. The utility records remain searchable. This release resolves 33,006 of 33,008 gazetteer entries in the 50 states and DC. The points for Woodmont, CT and Grand Marais, MI fall outside both simplified boundary layers, so their county shortcuts are omitted. Puerto Rico is outside the map extent.

A city lookup first uses an unambiguous EPA city-served entry. For systems without that field, it checks the utility label against named places in the indexed county. Where a boundary is missing, an available gazetteer coordinate can identify the place. Gray indicates a municipality with no system match. The county directory remains available separately. A utility’s service territory can cross municipal or county lines.


### Rebuild a municipal layer from source

`prepare_municipalities.py` reads Census cartographic boundary ZIPs in their native geographic coordinates, retains municipal IDs as text, links county subdivisions by FIPS and assigns places to every county whose interior they overlap. It simplifies geometry for display and writes the state pack consumed by the dashboard. Use the same year and scale for all inputs. The shipped packs remain available at their original revisions for exact reproduction.

For Massachusetts, install the optional GIS dependencies, download the [2023 national counties](https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_county_500k.zip) and [2023 Massachusetts county subdivisions](https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_25_cousub_500k.zip), then run:

```sh
python3 -m pip install 'pyshp>=2.3,<3' 'shapely>=2.1,<3'
python3 data/prepare_municipalities.py 25 cb_2023_us_county_500k.zip /tmp/25.json cb_2023_25_cousub_500k.zip
```

For a place layer, supply the corresponding state place ZIP. Rebuilding Massachusetts reproduces all 351 published municipal identities and their county assignments. Independent simplification can differ at individual vertices.
