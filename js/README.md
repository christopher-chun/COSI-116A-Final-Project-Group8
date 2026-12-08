# Dashboard implementation

The entry point is `visualization.js`. It loads the EPA summaries, system index and map inputs, then mounts the D3 views into the elements in `index.html`. Libraries are vendored. The page needs an HTTP server so the browser can fetch data files.

| Module | Responsibility |
| --- | --- |
| `visualization.js` | Owns the shared filters, reset control and removable filter chips. Adapts state selections from the map. |
| `dashboardCore.js` | Defines categories and color scales, aggregates size and quarter totals, measures chart containers, and positions chart tooltips. |
| `viewScope.js` | Labels the geography and time period of each chart. Counts county coverage by distinct system ID before any size or time filters. |
| `stateMap.js` | Draws the map layers and synchronizes the state menu, geographic selections, zoom, breadcrumbs and the county directory. |
| `municipalIndex.js` | Matches EPA and Census place names, loads boundary packs and indexes features by county. |
| `mapDetails.js` | Builds map tooltips and the municipal panel. The copy action uses the displayed totals. |
| `sizeChart.js` | Calculates the share of systems in each population band with a health-based record. Size choices filter the linked record counts. |
| `quarterChart.js` | Draws the stacked time series, synchronizes the brush and quarter menus, and marks the earliest peak in the selected interval. |
| `typeChart.js` | Compares categories without hiding unselected alternatives. |
| `systemSearch.js` | Ranks municipalities and systems, handles keyboard navigation and sends the chosen result to the map. |
| `systemHistory.js` | Loads state records on demand, paginates results and links timeline marks to individual table rows. |
| `reportImages.js` | Connects the four chapter buttons to the video and identifies the playing chapter. Retries report images and the video poster from the repository if the preview host fails to serve them. |

## Selection and data flow

Views emit a partial `filterChanged` event. The controller merges it and broadcasts a `selectionUpdated` snapshot. The fields are `states`, `sizes`, `types`, `quarters` and `pwsid`. Empty arrays mean all values, the inclusive quarter range uses two `YYYY-Qn` strings, and a null system ID means no selected utility. The map adapter prevents a selection received from the controller from being broadcast back to it.

State and size selections narrow the category and quarterly counts. The state map and size chart retain their full-period denominators. Category bars remain visible for comparison. The time chart retains every quarter and dims periods outside the selection. Selecting a system opens its detail view while the aggregate charts retain geographic context. Timeline and table highlights use the violation ID within the selected system and reset on pagination or filtering.

The county and municipality menus provide a keyboard path through the same features as the map. A `placeDismissed` event clears the last completed place lookup when someone changes towns within a state. Unfinished search text stays in place. Directory selections use the currently viewed county, and the sidebar reads the selected ID from the same filter snapshot as the history.

## Rendering and latency

The category and time charts share one aggregation per state and size selection. The controller replaces changed filter arrays, so a quarter or category change can reuse those counts. The time chart masks categories in a copy to preserve the comparison chart’s totals. CSS custom properties in `style.css` define the palettes used by the D3 scales.

The national view draws state geometry first. County paths are created when a selected state or a zoomed viewport needs them. Projected path strings are reused on return visits. State municipal layers load on demand. Each request is shared with the state prefetch, and its results are indexed by county. A failed request can be retried on the next visit. The search index is shared with the map, and detailed records are grouped by system when their state file first loads. A request version prevents a late response from replacing a more recent selection.

Chart scales and ticks adapt to measured panel width. Resizing repositions the existing brush and retains its selected quarter range. On phones, the time axis labels years while the quarter menus and individual marks retain exact quarters. A timeline disconnects its resize observer when the selected system or records page changes. Search suggestions and the paginated history follow the page’s vertical scroll. Wide tables can scroll horizontally within their labelled region. Selecting a utility zooms its geography and offers links to the history and map without moving the page. A municipality result opens the map directly. Plain wheel and one-finger gestures scroll over the map. Ctrl+wheel, pinch and the zoom buttons change its scale.

The repeatable interaction checks are in [check_dashboard.cjs](../scripts/check_dashboard.cjs). Installation and run instructions are in the [project README](../README.md#verify-a-release).
