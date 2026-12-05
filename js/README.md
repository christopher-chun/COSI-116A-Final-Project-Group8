# Dashboard implementation

The entry point is `visualization.js`. It loads the EPA summaries, system index and map inputs, then mounts the D3 views into the elements in `index.html`. Libraries are vendored. The page needs an HTTP server so the browser can fetch data files.

| Module | Responsibility |
| --- | --- |
| `visualization.js` | Owns the shared filters, reset control and removable filter chips. Adapts state selections from the map. |
| `dashboardCore.js` | Defines categories and color scales, aggregates size and quarter totals, measures chart containers, and positions chart tooltips. |
| `stateMap.js` | Draws the state and county maps, the municipal boundaries and lookup panel. Resolves city and utility searches, zoom, breadcrumbs and the county directory. |
| `sizeChart.js` | Calculates the share of systems in each population band with a health-based record. Size choices filter the linked record counts. |
| `quarterChart.js` | Draws the stacked time series, marks the earliest peak in the selected interval and reports the total. |
| `sprintViews.js` | Implements category bars, the quarter brush and menus, and the system timeline. |
| `systemSearch.js` | Ranks municipality and system matches. Loads state record files, displays paged results, and links timeline marks to individual table rows. |
| `reportImages.js` | Retries report images and the video poster from the repository if the preview host fails to serve them. |

## Selection and data flow

Views emit a partial `filterChanged` event. The controller merges it and broadcasts a `selectionUpdated` snapshot. The fields are `states`, `sizes`, `types`, `quarters` and `pwsid`. Empty arrays mean all values, the inclusive quarter range uses two `YYYY-Qn` strings, and a null system ID means no selected utility. The map adapter prevents a selection received from the controller from being broadcast back to it.

State and size selections narrow the category and quarterly counts. The state map and size chart retain their full-period denominators. Category bars remain visible for comparison. The time chart retains every quarter and dims periods outside the selection. Selecting a system opens its detail view while the aggregate charts retain geographic context. Timeline and table highlights use the violation ID within the selected system and reset on pagination or filtering.

## Rendering and latency

The national view draws state geometry first. County paths are created when a selected state or a zoomed viewport needs them. Projected path strings are reused on return visits. State municipal layers load on demand. The search index is shared with the map, and detailed records are grouped by system when their state file first loads. A request version prevents a late response from replacing a more recent selection.

Chart scales and ticks adapt to measured panel width. Resizing repositions the existing brush and retains its selected quarter range. On phones, the time axis labels years while the quarter menus and individual marks retain exact quarters. A timeline disconnects its resize observer when the selected system or records page changes. Search suggestions and the paginated history follow the page’s vertical scroll. Wide tables can scroll horizontally within their labelled region. Selecting a utility zooms its geography and offers links to the history and map without moving the page. A municipality result opens the map directly. Plain wheel and one-finger gestures scroll over the map. Ctrl+wheel, pinch and the zoom buttons change its scale.

The repeatable interaction checks are in [check_dashboard.cjs](../scripts/check_dashboard.cjs). Installation and run instructions are in the [project README](../README.md#verify-a-release).
