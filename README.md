# Behind the Tap

[Open the interactive dashboard](https://raw.githack.com/christopher-chun/COSI-116A-Final-Project-Group8/main/index.html) · [Presentation slides](https://docs.google.com/presentation/d/116qOVKztpT0jfErWBtoGb0DlU5cZTUAiktDJlYn84zE/edit) · [Narrated and captioned demo](files/behind-the-tap.mp4) · [Clean voiceover master](files/behind-the-tap-clean.mp4)

Behind the Tap explores five years of federal drinking-water compliance records. Choose a state and county, explore municipal boundaries and county system IDs, compare sizes of community water systems, filter violation counts by type or quarter, or search for a utility by name or public water system ID. The published extract contains 49,342 active community water systems and 348,448 distinct violations that began in 2021–2025. The map shows 50 states and DC. County assignments use verified EPA service geography. National counts include territorial systems and the 410 systems with unresolved service states.

## Run locally

From the repository root, run `python3 -m http.server 8000` and open [localhost:8000](http://localhost:8000). The published CSVs, boundary file, and chart libraries are included. Building the data again is optional. See the [data dictionary and reproduction steps](data/README.md).

## Project files

| Path | Purpose |
| --- | --- |
| `index.html`, `style.css` | Dashboard, report, credits and print layout |
| [JavaScript](js/README.md) | D3 charts, geographic navigation, search and shared selections |
| [Data](data/README.md) | EPA cleaning and aggregation scripts, source notes and geography versions |
| [Presentation materials](files/README.md) | Three-minute narrated demo, clean master and downloadable slide deck |
| [Images](images/README.md) | Original Tableau sketch, current dashboard screenshots and video poster |
| [Libraries](lib/README.md) and [favicons](favicons/README.md) | Vendored browser libraries, licenses and site icons |
| `scripts/` | Release integrity and browser interaction checks |

## Read the views

The map and size chart measure the share of systems with at least one health-based violation over the full five years. The category and quarter charts count individual records. Use **Jump to a state** to explore a location without targeting a small region on the map. The notes beneath the bars update with the counts behind each percentage. **Show U.S. health-based records for 2021** clears earlier selections and shows 6,738 national starts. To repeat it by hand, reset all filters, select Health-based and set Through to 2021-Q4. Reset and search for Brook Park (MN1580017) to examine seven individual records. The site includes a walkthrough, design sketches, limitations, credits and the embedded demo.

### Reading a local result

Selecting a county or municipality narrows the map and the list of possible providers. The chart headings still name the state or group of states being compared. A quarter selection changes the record counts and history while the map and size chart retain the 2021–2025 comparison.

Open **County coverage** to check how many systems have a mapped county. A utility can serve more than one county. For example, Valley Springs Waterworks (AR0000065) appears in both Boone and Marion counties but counts once statewide. To check service at a specific address, open **Does this system serve my address?** under the selected utility. The suggested question includes its name and ID. The site does not collect addresses.

## Report and evidence

The [project report](https://raw.githack.com/christopher-chun/COSI-116A-Final-Project-Group8/main/index.html#report) has six sections. Motivation and Task Analysis connect the interview to the questions a resident or reporter can answer. Visualization Explanation walks through the county and municipal views, the quarter brush and seven linked system records. Data Analysis explains the extract and aggregation. Design Process compares the original Tableau sketch with the D3 interface. Conclusion summarizes the findings and limits. The acknowledgments identify the data, libraries, visual assets and AI assistance.

COSI 116A, Fall 2026, Brandeis University. Project Team 8: Adam Gould, Chris Chun, Miles Laker and Saviah Shabazz. Source and AI assistance credits appear in the website acknowledgments.

## Verify a release

Run `node scripts/build_place_routes.cjs --check` to validate the published municipal destinations against the Census index and boundary files. See the [geography rebuild steps](data/README.md#counties-and-municipalities) for the matching rules.

Run `python3 scripts/check_release.py` from the repository root. It checks the required 200 words of prose in each of the six report sections, verifies local page links and assets, reconciles each county directory and every size group’s numerator and denominator against the system inventory, loads each state boundary pack, checks county names against the map, and reconciles all 348,448 individual rows with their state history files and state-by-size-by-quarter-by-category counts. To check the interface in Chrome or Firefox, choose **Explore Brook Park** for the seven-record example, reset the filters, then select **Health-based** and the four quarters of 2021. Both the drag brush and the quarter menus update the selection.

### Code conventions

Use camelCase for JavaScript names and snake_case for Python. Retain EPA field names at the data boundary so joins are easy to trace to the source. Put visual colors in `style.css`. D3 chooses the applicable data category or share threshold. The [module guide](js/README.md) explains which view owns each interaction.

The browser checks wait for visible chart output. They also verify that the legend and both aggregate charts use the same category colors and that selecting a category preserves comparison counts. Run the formatting checks below with Prettier 3 and Ruff installed. Files in `lib/` are upstream releases and should stay unchanged.

```sh
prettier --check --single-quote --print-width 105 index.html style.css js/*.js scripts/*.cjs
ruff format --check --line-length 100 data/*.py scripts/*.py
ruff check data/*.py scripts/*.py
```

### Browser checks

With the local server running, use Node.js 22 or newer and Playwright for the optional browser checks. These commands install the test tools in a temporary directory. They do not change the dashboard’s runtime dependencies.

```sh
qa_dir="$(mktemp -d)"
npm install --prefix "$qa_dir" playwright
"$qa_dir/node_modules/.bin/playwright" install chromium firefox
NODE_PATH="$qa_dir/node_modules" node scripts/check_dashboard.cjs chromium
NODE_PATH="$qa_dir/node_modules" node scripts/check_dashboard.cjs firefox
```

Set `DASHBOARD_URL` to test another server. To use an installed Chrome binary, set `BROWSER_EXECUTABLE` to its absolute path and use the `chromium` argument. The test exercises the actual brush and keyboard controls, preserves a selected interval across viewport widths from 320 to 1280 pixels, checks city zoom and seven Brook Park records, links a table ID to its timeline mark, and verifies reset and browser errors. It also checks that expanded search results stay above the history at five screen widths, and exercises vertical scrolling and pagination on a system with more than 50 records.

The browser check also exercises the state menu, guided national comparison and reset. With H.264 support it seeks forward and backward through all four demo chapters. On servers without byte ranges the first jump downloads a local copy of the video for the duration of the page visit.
