/* global d3, stateMap, sizeChart, quarterChart, systemSearch */
(() => {
  const dispatcher = d3.dispatch('selectionUpdated', 'filterChanged');
  let filters = { states: [], sizes: [], types: [], quarters: null, pwsid: null };

  Promise.all([
    d3.csv('data/states.csv', d3.autoType),
    d3.csv('data/counties.csv', d3.autoType),
    d3.json('data/geo/counties-10m.json'),
    d3.csv('data/state_size.csv', d3.autoType),
    d3.csv('data/state_quarter_type.csv', d3.autoType),
    d3.csv('data/systems.csv'),
    d3.json('data/municipalities.json'),
    d3.csv('data/additional_counties.csv')
  ])
  .then(([states, counties, us, sizes, quarters, systems, munisData, additionalCounties]) => {
    const extraBySystem = d3.rollup(additionalCounties, rows => rows.map(row => row.fips), row => row.pwsid);
    for (const system of systems) {
      if (extraBySystem.has(system.pwsid)) system.additionalCounties = extraBySystem.get(system.pwsid);
    }
    // The map's state-array API is adapted here to the full shared filter object.
    const mapEvents = d3.dispatch('selectionUpdated');
    const map = stateMap()
      .selectionDispatcher(mapEvents)
      .filterDispatcher(dispatcher)
      .countyData(new Map(counties.map(d => [String(d.fips).padStart(5, '0'), d])))
      .systemsData(systems)
      .municipalitiesData(munisData)
      ('#state-map', states, us);

    const size = sizeChart().selectionDispatcher(dispatcher)('#size-chart', sizes);
    const quarter = quarterChart().selectionDispatcher(dispatcher)('#quarter-chart', quarters);
    typeChart(quarters, dispatcher);
    const search = systemSearch(map).selectionDispatcher(dispatcher)('#system-search');

    function update(patch) {
      filters = { ...filters, ...patch };
      if ('states' in patch) map.updateSelection(filters.states.filter(s => states.some(d => d.state === s)));
      dispatcher.call('selectionUpdated', null, { ...filters, states: [...filters.states], sizes: [...filters.sizes] });
      d3.select('#selection-status').text(`States: ${filters.states.join(', ') || 'all available jurisdictions'} · Sizes: ${filters.sizes.join(', ') || 'all'}${filters.pwsid ? ' · System: ' + filters.pwsid : ''}`);
      const chips = [];
      for (const key of ['states', 'sizes', 'types']) {
        for (const value of filters[key]) chips.push({ label: value, remove: () => update({ [key]: filters[key].filter(x => x !== value), pwsid: null }) });
      }
      if (filters.quarters) chips.push({ label: filters.quarters.join(' through '), remove: () => update({ quarters: null }) });
      if (filters.pwsid) chips.push({ label: filters.pwsid, remove: () => update({ pwsid: null }) });
      d3.select('#filter-chips').selectAll('button').data(chips, d => d.label).join('button')
        .attr('type', 'button').attr('aria-label', d => 'Remove ' + d.label).text(d => d.label).on('click', (e, d) => d.remove());
      d3.select('#map-reset').property('disabled', !chips.length);
    }

    dispatcher.on('filterChanged.controller', update);
    mapEvents.on('selectionUpdated.controller', states => update({ states, pwsid: null }));
    d3.select('#map-reset').on('click', () => {
      d3.select('#system-query').property('value', '');
      map.clearSelection();
      update({ states: [], sizes: [], types: [], quarters: null, pwsid: null });
    });
    update({});
    window.behindTheTap = { map, size, quarter, search, dispatcher, getFilters: () => ({ ...filters }) };
  }).catch(error => {
    console.error(error);
    d3.select('#selection-status').text('The dashboard could not load its data. Refresh the page or check the local server.');
  });
})();
