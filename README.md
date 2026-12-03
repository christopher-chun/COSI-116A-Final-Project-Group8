# Behind the Tap

[Open the interactive dashboard](https://raw.githack.com/christopher-chun/COSI-116A-Final-Project-Group8/main/index.html) · [Presentation slides](https://docs.google.com/presentation/d/116qOVKztpT0jfErWBtoGb0DlU5cZTUAiktDJlYn84zE/edit) · [Narrated and captioned demo](files/behind-the-tap.mp4) · [Clean voiceover master](files/behind-the-tap-clean.mp4)

Behind the Tap explores five years of federal drinking-water compliance records. Choose a state and county, explore municipal boundaries and county system IDs, compare sizes of community water systems, filter violation counts by type or quarter, or search for a utility by name or public water system ID. The published extract contains 49,342 active community water systems and 348,448 distinct violations that began in 2021–2025. The map shows 50 states and DC. National counts include all jurisdictions in the extract.

## Run locally

From the repository root, run `python3 -m http.server 8000` and open [localhost:8000](http://localhost:8000). The published CSVs, boundary file, and chart libraries are included. Building the data again is optional. See the [data dictionary and reproduction steps](data/README.md).

## Project files

| Path | Purpose |
| --- | --- |
| `index.html`, `style.css` | Dashboard, report, credits and print layout |
| [JavaScript](js/README.md) | D3 charts, geographic navigation, search and shared selections |
| [Data](data/README.md) | EPA cleaning and aggregation scripts, source notes and geography versions |
| [Presentation materials](files/README.md) | Three-minute narrated demo, clean master and downloadable slide deck |

## Read the views

The map and size chart measure the share of systems with at least one health-based violation over the full five years. The category and quarter charts count individual records. Select Health-based and set Through to 2021-Q4 to see 6,738 national starts in 2021. Reset and search for Brook Park (MN1580017) to examine seven individual records. The site includes a walkthrough, design sketches, limitations, credits and the embedded demo.

COSI 116A, Fall 2026, Brandeis University. Project Team 8: Adam Gould, Chris Chun, Miles Laker and Saviah Shabazz. Source and AI assistance credits appear in the website acknowledgments.

## Verify a release

Run `python3 scripts/check_release.py` from the repository root. It checks local page links and assets, loads each state boundary pack, and reconciles individual violation records with the system and quarterly totals. To check the interface in Chrome or Firefox, choose **Explore Brook Park** for the seven-record example, reset the filters, then select **Health-based** and the four quarters of 2021. Both the drag brush and the quarter menus update the selection.
