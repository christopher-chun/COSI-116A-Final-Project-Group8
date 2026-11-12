/* global d3, stateMap */
// Entry point: load data, build each view, and wire up brushing and linking.
// Immediately Invoked Function Expression to limit access to our variables.
((() => {
  // One dispatcher shared by every view. Each view calls "selectionUpdated" with the
  // states it has selected; the other views listen and filter themselves.
  const dispatchString = "selectionUpdated";

  Promise.all([
    d3.csv("data/states.csv", d3.autoType),
    d3.csv("data/counties.csv", d3.autoType),
    d3.json("data/geo/counties-10m.json"),
  ]).then(([states, counties, us]) => {
    const mapDispatcher = d3.dispatch(dispatchString);

    // FIPS codes must stay text ("01001"), so pad any that autoType turned into numbers
    const countyData = new Map(counties.map(d => [String(d.fips).padStart(5, "0"), d]));

    const map = stateMap()
      .selectionDispatcher(mapDispatcher)
      .countyData(countyData)
      ("#state-map", states, us);

    d3.select("#map-reset").on("click", () => map.clearSelection());

    // Placeholder listener until the size, violation-type, quarterly, and system
    // timeline charts are added in later sprints: show what is selected.
    const status = d3.select("#selection-status");
    mapDispatcher.on(`${dispatchString}.status`, selectedStates => {
      d3.select("#map-reset").property("disabled", !selectedStates.length);
      if (!selectedStates.length) {
        status.text("Showing all states. Click a state to zoom in and filter.");
        return;
      }
      const rows = states.filter(d => selectedStates.includes(d.state));
      const systems = d3.sum(rows, d => d.systems);
      const health = d3.sum(rows, d => d.systems_health_based);
      status.text(`Selected: ${rows.map(d => d.state_name).join(", ")} — ` +
        `${d3.format(",")(systems)} systems, ${d3.format(".1%")(health / systems)} with a health-based violation.`);
    });

    window.behindTheTap = { map, states }; // handy for debugging in the browser console
  });
})());
