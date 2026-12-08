/* exported systemSearch */
/* global d3, createSystemHistory */
function systemSearch(map, dispatcher, stateRows) {
  const rows = map.systemsData();
  let input,
    results,
    message,
    filters = { states: [], sizes: [] };
  let activePlace = false;
  const systemHistory = createSystemHistory();
  const systemsById = new Map(rows.map((row) => [row.pwsid, row]));
  // Normalize once, leaving the raw EPA fields untouched for display and download.
  const index = rows.map((system) => ({
    system,
    name: system.name.toLowerCase(),
    id: system.pwsid.toLowerCase(),
  }));
  const states = new Set(rows.map((row) => row.state));
  const fullNames = new Map(stateRows.map((row) => [row.state_name.toLowerCase(), row.state]));
  const stateSuffix = new RegExp(
    '^(.+?)(?:,\\s*|\\s+)(' + [...fullNames.keys(), '[a-z]{2}'].join('|') + ')$',
    'i',
  );
  const cityHint = 'Type at least two characters. Add a state to narrow the results.';

  function showSystem(system) {
    activePlace = false;
    input.property('value', system.name);
    results.selectAll('*').remove();
    message.text(`Selected ${system.name} (${system.pwsid}). See its history below.`);
  }

  function choose(target) {
    dispatcher.call('filterChanged', chart, { states: [target.state], pwsid: target.pwsid || null });
    if (!target.pwsid) {
      results.selectAll('*').remove();
      input.property('value', target.fullname);
      message.text(`Map lookup for ${target.fullname}, ${target.state}.`);
    }
    activePlace = !target.pwsid;
    map.locateResult(target);
    // A utility has two destinations. Keep the lookup in place until the reader chooses one.
    if (target.pwsid) input.node().focus({ preventScroll: true });
    else document.querySelector('#explore').scrollIntoView({ block: 'start' });
  }

  function render() {
    results.selectAll('*').remove();
    const raw = input.property('value').trim();
    // A comma always qualifies the state. Without one, an exact place such as
    // West New York takes precedence over partial matches for "West" in NY.
    const candidate = raw.match(stateSuffix);
    const exactPlace =
      candidate &&
      !raw.includes(',') &&
      map.findPlaces(raw, []).some((place) => rank(place, raw.toLowerCase()) === 3);
    const qualified = exactPlace ? null : candidate;
    const suffix = qualified?.[2].toLowerCase();
    const state =
      fullNames.get(suffix) || (states.has(suffix?.toUpperCase()) ? suffix.toUpperCase() : null);
    const query = (state ? qualified[1].trim() : raw).toLowerCase();
    if (query.length < 2) {
      message.text(cityHint);
      return [];
    }
    let { choices, expand } = findMatches(query, state);
    // A final two-letter token can also be part of a utility name.
    if (state && !choices.length && !raw.includes(',')) {
      ({ choices, expand } = findMatches(raw.toLowerCase(), null));
    }
    showMatches(choices, expand);
    // A plain Enter must not jump to one of several equally plausible systems.
    const best = choices.filter(
      (choice) => rank(choice, query) >= 2 && rank(choice, query) === rank(choices[0], query),
    );
    return best.length ? best : choices;
  }
  function findMatches(query, state) {
    const exact = systemsById.get(query.toUpperCase());
    if (exact && (!state || exact.state === state)) return { choices: [exact], expand: false };
    const scope = state ? [state] : filters.states;
    const matchingSystems = [];
    for (const { system, name, id } of index) {
      if (filters.sizes.length && !filters.sizes.includes(system.size_class)) continue;
      if (name.includes(query) || id.includes(query)) matchingSystems.push(system);
    }
    let systems = scope.length
      ? matchingSystems.filter((d) => scope.includes(d.state))
      : matchingSystems;
    let places = map.findPlaces(query, scope);
    const expand = !state && scope.length && !systems.length && !places.length;
    if (expand) {
      systems = matchingSystems;
      places = map.findPlaces(query, []);
    }
    const compare = (a, b) =>
      rank(b, query) - rank(a, query) || a.name.localeCompare(b.name) || a.state.localeCompare(b.state);
    const choices = [...places, ...systems.sort(compare).slice(0, 10)].sort(compare);
    return { choices, expand };
  }
  function rank(d, query) {
    if (d.pwsid?.toLowerCase() === query) return 4;
    if (d.fullname && [d.name, d.fullname].some((n) => n.toLowerCase() === query)) return 3;
    if (d.name.toLowerCase() === query) return 2;
    return d.name.toLowerCase().startsWith(query) ? 1 : 0;
  }

  function showMatches(choices, expand) {
    results
      .selectAll('li')
      .data(choices)
      .join('li')
      .append('button')
      .attr('type', 'button')
      .text((d) =>
        d.pwsid
          ? `${d.name} — ${d.state} · ${d.pwsid}`
          : `${d.fullname} — ${d.county}, ${d.state} · Municipality`,
      )
      .on('click', (event, d) => choose(d));
    if (!choices.length) message.text('No matching places or systems. Try another name or state.');
    else
      message.text(
        expand
          ? 'Showing matches in other states. Choose a result to zoom there.'
          : 'Choose a result to zoom the map.',
      );
  }
  function chart(selector) {
    const root = d3.select(selector);
    root.append('label').attr('for', 'system-query').text('Municipality, system name or PWSID');
    input = root
      .append('input')
      .attr('id', 'system-query')
      .attr('type', 'search')
      .attr('autocomplete', 'off')
      .attr('placeholder', 'Example: Brook Park or MN1580017')
      .attr('aria-describedby', 'search-message');
    message = root
      .append('p')
      .attr('id', 'search-message')
      .attr('role', 'status')
      .attr('class', 'status')
      .text(cityHint);
    results = root
      .append('ul')
      .attr('class', 'search-results')
      .attr('aria-label', 'Matching municipalities and water systems');
    function dismiss(event) {
      event.preventDefault();
      event.stopPropagation();
      results.selectAll('*').remove();
      message.text(cityHint);
      input.node().focus();
    }
    results.on('keydown', (event) => {
      if (event.key === 'Escape') return dismiss(event);
      const items = results.selectAll('button').nodes();
      const index = items.indexOf(event.target);
      if (index < 0 || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'ArrowUp' && index === 0) return input.node().focus();
      const next = {
        ArrowDown: Math.min(index + 1, items.length - 1),
        ArrowUp: index - 1,
        Home: 0,
        End: items.length - 1,
      };
      items[next[event.key]].focus();
    });
    dispatcher.on('placeDismissed.search', () => {
      // A map action may change the town without changing the state filter.
      if (!activePlace) return;
      activePlace = false;
      input.property('value', '');
      render();
    });
    input
      .on('input', () => {
        activePlace = false;
        render();
      })
      .on('keydown', (event) => {
        if (event.key === 'Escape') return dismiss(event);
        if (event.key !== 'Enter' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        const matches = render();
        if (event.key === 'Enter' && matches.length === 1) choose(matches[0]);
        else if (matches.length) {
          message.text(
            'Choose the intended place or system. The state and county distinguish similar results.',
          );
          results.select('button').node().focus();
        }
      });
    d3.select('#system-map-link').on('click', () => {
      const system = systemsById.get(filters.pwsid);
      if (system) map.locateResult(system, true);
    });
    d3.select('#brook-park-example').on('click', () => {
      dispatcher.call('filterChanged', chart, { sizes: [], types: [], quarters: null });
      choose(systemsById.get('MN1580017'));
      document.getElementById('history').focus({ preventScroll: true });
      document.getElementById('history').scrollIntoView({ block: 'start' });
    });
    dispatcher.on('selectionUpdated.search', (selection) => {
      const previous = filters;
      filters = selection;
      d3.select('.search-tip').property('hidden', !selection.pwsid);
      const system = systemsById.get(selection.pwsid);
      if (system) {
        const mapped = map.hasLocation(system);
        d3.select('#system-map-action').property('hidden', !mapped);
        d3.select('#unmapped-system').property('hidden', mapped);
        if (previous.pwsid !== selection.pwsid || previous.states !== selection.states)
          showSystem(system);
        systemHistory.showDetails(system, selection);
      } else {
        systemHistory.clear();
        // A filter change can remove a utility without another keystroke. Keep unfinished
        // queries, but never describe a dismissed result as the current selection.
        const stateChanged = previous.states.join() !== selection.states.join();
        if ((previous.pwsid || stateChanged) && !results.node().childElementCount) {
          input.property('value', '');
        }
      }
      if (!input.property('value') || results.node().childElementCount) render();
    });
    return chart;
  }
  return chart;
}
