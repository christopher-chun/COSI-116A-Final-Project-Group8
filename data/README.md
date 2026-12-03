# Behind the Tap data

The published tables use the EPA 2026 Q3 download. Download and extract the SDWA files linked below. Install Python 3 and pandas, then run the following commands at the repository root, replacing the raw input path with your local directory.

```sh
python3 data/clean_sdwa.py /path/to/SDWA_latest_downloads /tmp/behind-the-tap-input
python3 data/prepare_data.py /tmp/behind-the-tap-input /path/to/SDWA_latest_downloads/SDWA_GEOGRAPHIC_AREAS.csv
```

The first step retains active community water systems in the latest inventory quarter and links violation starts in 2021–2025. Repeated enforcement rows collapse to one violation per quarter, system ID and violation ID. Start years select records. Original reported end dates, including reversed dates, remain available in the detail table. The second step builds the tables described below. A newer EPA snapshot may produce different counts. The state-level 2026 report list is preserved in `source/`. County boundary geometry comes from [us-atlas](https://github.com/topojson/us-atlas) v3.0.1.

### Sources

- **EPA Safe Drinking Water Act data (SDWIS), via ECHO data downloads, 2026 Q3 snapshot.** Active community water systems (49,342) and every distinct violation that began 2021–2025 (348,448). https://echo.epa.gov/tools/data-downloads/sdwa-download-summary
- **Reported 2026 water-system cyberattacks.** A small table compiled by our team from news coverage (state, short note, source link). A state without a reported attack is *not* a safe state; it means we found no public report.

### Violation types

| Type | Meaning |
|---|---|
| Health-based | The water broke a maximum contaminant level, treatment-technique, or disinfectant-level rule (EPA "health-based" flag = Y) |
| Monitoring & reporting | The system did not test or report as required (categories MR, MON, RPT) |
| Other | Everything else (e.g. public-notice and other administrative violations) |

### Files

#### `states.csv` — one row per state and DC (51 rows), used by the tile map
| Column | Description |
|---|---|
| state, state_name, state_fips | Postal code, full name, and 2-digit FIPS code (joins to the map shapes) |
| tile_col, tile_row | Position on the tile-grid map (11 columns × 8 rows) |
| systems | Active community water systems |
| population_served | Sum of population served |
| systems_health_based, pct_health_based | Systems with at least one health-based violation 2021–2025, and their share (%) |
| systems_any_violation, pct_any_violation | Systems with any violation 2021–2025, and their share (%) |
| attack_reported | "Yes" if a water-system cyberattack was reported in the state in 2026 |
| attack_note, attack_source | Short description and news link |

#### `counties.csv` — county layer shown when the map is zoomed into a state (3,376 rows)
| Column | Description |
|---|---|
| fips | 5-digit county FIPS code (joins to `geo/counties-10m.json`) |
| state, county | State postal code and county name |
| systems | Community water systems that list this county as one they serve (a system serving several counties counts in each) |
| systems_health_based, pct_health_based | Of those, systems with a health-based violation 2021–2025, and their share (%) |
| systems_any_violation, pct_any_violation | Of those, systems with any violation 2021–2025, and their share (%) |

Built from the raw `SDWA_GEOGRAPHIC_AREAS.csv` rows with `AREA_TYPE_CODE = CN`. 48,971 of the 49,342 systems list at least one county. About 1% of system–county rows (551 systems) have county codes that do not match a real county; they are kept in the file but do not appear on the map. Many counties have only a few systems, so their percentages swing a lot.

#### `state_size.csv` — size bar chart
state, size_class, systems, systems_health_based

#### `state_quarter_type.csv` — quarterly chart and violation-type chart
state, size_class, quarter (`YYYY-Qn`, quarter the violation began), violation_type, violations

#### `systems.csv` — search index (49,342 rows)
pwsid, name, state, size_class, population_served, primary_source, violations, health_based_violations, county_fips (first county the system lists), city_served (the sole in-state city reported in EPA geographic-area CT records, blank otherwise)

#### `violations/<ST>.csv` — one file per state, loaded only when a system is selected
pwsid, violation_id, violation_type, category, begin, end, status, rule_code, contaminant_code

Size classes (by population served): Very small (1-500), Small (501-3,300), Medium (3,301-10,000), Large (10,001-100,000), Very large (100,000+), Unknown.

### Counties and municipalities

Each state’s municipal boundary pack lives in `geo/muni_states/`. The map loads a state pack on demand and selects features with the chosen county FIPS code. The municipal lookup table is `municipalities.json`. Gazetteer points can appear where a boundary is unavailable. Utilities are indexed to their first listed county. The sidebar looks for the place name in those utility names and otherwise labels results at county scope. A municipal boundary does not establish a utility’s service territory.
