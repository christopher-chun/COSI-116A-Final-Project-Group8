/* global d3, BTT, bindViewScope, stateMap, sizeChart, quarterChart, typeChart, systemSearch */
(() => {
  const dispatcher = d3.dispatch('selectionUpdated', 'filterChanged', 'placeDismissed');
  const emptyFilters = () => ({ states: [], sizes: [], types: [], quarters: null, pwsid: null });
  let filters = emptyFilters();

  Promise.all([
    d3.csv('data/states.csv', d3.autoType),
    d3.csv('data/counties.csv', d3.autoType),
    d3.json('data/geo/counties-10m.json'),
    d3.csv('data/state_size.csv', d3.autoType),
    d3.csv('data/state_quarter_type.csv', d3.autoType),
    d3.csv('data/systems.csv'),
    d3.json('data/municipalities.json'),
    d3.csv('data/additional_counties.csv'),
    d3.json('data/geo/municipal-routes.json'),
  ])
    .then(([states, counties, us, sizes, quarters, systems, munisData, additionalCounties, routes]) => {
      const extraBySystem = d3.rollup(
        additionalCounties,
        (rows) => rows.map((row) => row.fips),
        (row) => row.pwsid,
      );
      for (const system of systems) {
        if (extraBySystem.has(system.pwsid)) system.additionalCounties = extraBySystem.get(system.pwsid);
      }
      // The map's state-array API is adapted here to the full shared filter object.
      const mapEvents = d3.dispatch('selectionUpdated');
      const map = stateMap()
        .selectionDispatcher(mapEvents)
        .filterDispatcher(dispatcher)
        .countyData(new Map(counties.map((d) => [String(d.fips).padStart(5, '0'), d])))
        .systemsData(systems)
        .municipalitiesData({ ...munisData, routes });
      map('#state-map', states, us);

      bindViewScope(dispatcher, states, systems);
      sizeChart(dispatcher)('#size-chart', sizes);
      const summarize = BTT.createQuarterSummary(quarters);
      quarterChart(dispatcher)('#quarter-chart', summarize);
      typeChart(summarize, dispatcher);
      systemSearch(map, dispatcher, states)('#system-search');

      const sizeBySystem = new Map(systems.map((row) => [row.pwsid, row.size_class]));
      const stateCodes = new Set(states.map((row) => row.state));
      function update(patch) {
        filters = { ...filters, ...patch };
        // County and municipal directories include every size. An explicit choice
        // takes priority over an earlier size filter that excludes this utility.
        if (
          filters.pwsid &&
          filters.sizes.length &&
          !filters.sizes.includes(sizeBySystem.get(filters.pwsid))
        ) {
          filters.sizes = [];
        }
        if ('states' in patch) map.updateSelection(filters.states.filter((s) => stateCodes.has(s)));
        // Patches replace arrays instead of mutating them, keeping unchanged summaries reusable.
        dispatcher.call('selectionUpdated', null, filters);
        renderControls();
      }
      function renderControls() {
        d3.select('#selection-status').text(
          `States: ${filters.states.join(', ') || 'all available jurisdictions'} · Sizes: ${filters.sizes.join(', ') || 'all'}${filters.pwsid ? ' · System: ' + filters.pwsid : ''}`,
        );
        const chips = [];
        for (const key of ['states', 'sizes', 'types']) {
          for (const value of filters[key])
            chips.push({
              label: value,
              remove: () => {
                const remaining = filters[key].filter((x) => x !== value);
                // Category changes narrow the open history just as they do from a bar.
                update(key === 'types' ? { types: remaining } : { [key]: remaining, pwsid: null });
              },
            });
        }
        if (filters.quarters)
          chips.push({
            label: filters.quarters.join(' through '),
            remove: () => update({ quarters: null }),
          });
        if (filters.pwsid) chips.push({ label: filters.pwsid, remove: () => update({ pwsid: null }) });
        d3.select('#filter-chips')
          .selectAll('button')
          .data(chips, (d) => d.label)
          .join('button')
          .attr('type', 'button')
          .attr('aria-label', (d) => 'Remove ' + d.label)
          .text((d) => d.label)
          .on('click', (e, d) => d.remove());
        d3.selectAll('#map-reset,#clear-charts').property('disabled', !chips.length);
      }

      dispatcher.on('filterChanged.controller', update);
      mapEvents.on('selectionUpdated.controller', (states) => update({ states, pwsid: null }));
      d3.selectAll('#map-reset,#clear-charts').on('click', () => {
        d3.select('#system-query').property('value', '');
        update(emptyFilters());
      });
      // The worked example must start nationwide even after a system lookup.
      d3.select('#show-example').on('click', () => {
        d3.select('#system-query').property('value', '');
        update({ ...emptyFilters(), types: ['Health-based'], quarters: ['2021-Q1', '2021-Q4'] });
        document.querySelector('#quarter-controls').scrollIntoView({ block: 'start' });
      });
      update({});
    })
    .catch(() => {
      d3.select('#selection-status').text(
        'The dashboard could not load its data. Refresh the page or check the local server.',
      );
    });
})();
