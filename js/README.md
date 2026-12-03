# Dashboard JavaScript

## Dashboard selections

`dashboardCore.js` defines size ordering, violation categories and shared colors. `visualization.js` owns one dashboard dispatcher with `filterChanged` (partial updates from views) and `selectionUpdated` (complete snapshots to views). The shape is `{states: [], sizes: [], types: [], quarters: null, pwsid: null}`. Empty arrays mean all. A quarter range is an inclusive pair of YYYY-Qn labels. Type and quarter selections filter the system timeline and records table. The type chart retains all three categories for comparison and the time chart retains all twenty quarters for context. The existing map's state-array dispatcher is an adapter only; map updates do not rebroadcast.

Map selection updates the size chart, quarterly chart and search. Size selection updates quarterly counts and search; the map and size denominators remain full-period state context. Choosing a system selects its state, retains the active size selection, and loads that system's records without replacing state-level chart totals. Reset clears all implemented filters. National charts include all jurisdictions in the supplied CSVs; map geometry covers 50 states plus DC.

Reusable chart files: `sizeChart.js`, `quarterChart.js`, `systemSearch.js`, and `stateMap.js`. Each exposes `selectionDispatcher`; the charts subscribe to namespaced events. Search reuses the loaded system index, caches detailed records by state, and discards late responses after a new selection. The map loads the selected state’s municipal boundaries on demand.
