/* exported bindViewScope */
/* global d3 */
// Count each utility once, even when it appears in several county directories.
// These denominators stay fixed when a reader brushes time or selects a size.
function bindViewScope(dispatcher, states, systems) {
  const names = new Map(states.map((row) => [row.state, row.state_name]));
  const coverage = d3.rollup(
    systems,
    (rows) => ({
      total: rows.length,
      located: d3.sum(rows, (row) => Boolean(row.county_fips)),
      shared: d3.sum(rows, (row) => Boolean(row.additionalCounties?.length)),
    }),
    (row) => row.state,
  );
  const number = d3.format(',');
  let previousStates;

  function describeArea(codes) {
    if (!codes.length) return 'National';
    if (codes.length > 1)
      return codes.length > 4
        ? codes.length + ' jurisdictions combined'
        : codes.join(' + ') + ' combined';
    const [code] = codes;
    if (code === 'Unknown') return 'Systems with unverified state';
    if (code === 'DC') return names.get(code);
    return names.has(code) ? names.get(code) + ' statewide' : code;
  }

  function showCoverage(codes, area) {
    const rows = codes.length
      ? codes.map((code) => coverage.get(code)).filter(Boolean)
      : [...coverage.values()];
    const total = d3.sum(rows, (d) => d.total);
    const located = d3.sum(rows, (d) => d.located);
    const shared = d3.sum(rows, (d) => d.shared);
    d3.select('#coverage-summary').text(
      'County coverage · ' + area + ' · ' + number(located) + ' of ' + number(total) + ' systems mapped',
    );
    const overlap = shared
      ? number(shared) +
        (shared === 1 ? ' system appears' : ' systems appear') +
        ' in more than one county here.'
      : 'Each mapped system here appears in one county.';
    const missing = total - located;
    const unmatched = missing
      ? ' ' +
        number(missing) +
        (missing === 1 ? ' system has' : ' systems have') +
        ' no verified county on this map. The charts include these systems.'
      : '';
    const method = ' A utility counts once in each county it serves and once in the overall inventory.';
    d3.select('#coverage-detail').text((located ? overlap + method : '') + unmatched);
  }

  dispatcher.on('selectionUpdated.scope', (selection) => {
    const area = describeArea(selection.states);
    if (selection.states !== previousStates) {
      showCoverage(selection.states, area);
      d3.select('#size-scope').text(area + ' · 2021–2025');
      d3.select('#time-scope').text(area + ' · Violation starts');
      previousStates = selection.states;
    }
    const range = selection.quarters;
    const period = !range ? '2021–2025' : range[0] === range[1] ? range[0] : range.join(' to ');
    d3.select('#type-scope').text(area + ' · ' + period);
  });
}
