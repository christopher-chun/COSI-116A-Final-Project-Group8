# Put the JavaScript code you write in this folder

We recommend you separate the implementation details for individual visualizations using the [Reusable Charts](https://bost.ocks.org/mike/chart/) framework Mike Bostock advocates.
Broadly this means implementing visualizations as closures with getter-setter methods.
This can be further extended to [making updatable charts](https://www.toptal.com/d3-js/towards-reusable-d3-js-charts).

## Dashboard selections

`dashboardCore.js` defines size ordering, violation categories and shared colors. `visualization.js` owns one dashboard dispatcher with `filterChanged` (partial updates from views) and `selectionUpdated` (complete snapshots to views). The shape is `{states: [], sizes: [], types: [], quarters: null, pwsid: null}`. Empty arrays mean all. A quarter range is an inclusive pair of YYYY-Qn labels. Type and quarter selections filter the system timeline and records table. The type chart retains all three categories for comparison and the time chart retains all twenty quarters for context. The existing map's state-array dispatcher is an adapter only; map updates do not rebroadcast.

Map selection updates the size chart, quarterly chart and search. Size selection updates quarterly counts and search; the map and size denominators remain full-period state context. Choosing a system selects its state, retains the active size selection, and loads that system's records without replacing state-level chart totals. Reset clears all implemented filters. National charts include all jurisdictions in the supplied CSVs; map geometry covers 50 states plus DC.

Reusable chart files: `sizeChart.js`, `quarterChart.js`, `systemSearch.js`, and `stateMap.js`. Each exposes `selectionDispatcher`; the charts subscribe to namespaced events. Search loads `systems.csv` on focus, caches violation files per state, and guards against stale requests overwriting a newer selection.
