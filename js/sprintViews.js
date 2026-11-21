// The type chart keeps all categories visible so readers can compare and switch them.
function typeChart(rows, dispatcher) {
  const width = 730, left = 180, right = 68;
  const svg = d3.select('#type-chart').append('svg').attr('viewBox', '0 0 730 148')
    .attr('class', 'chart-svg').attr('aria-label', 'Distinct violations by type');
  const marks = svg.selectAll('g.category').data(BTT.types).join('g').attr('class', 'category')
    .attr('transform', (_, i) => 'translate(0,' + (i * 43 + 9) + ')')
    .attr('role', 'button').attr('tabindex', 0);
  marks.append('text').attr('x', left - 10).attr('y', 18).attr('text-anchor', 'end').text(t => t);
  marks.append('rect').attr('x', left).attr('height', 26).attr('fill', (_, i) => BTT.colors[i]);
  marks.append('text').attr('class', 'count').attr('y', 18);
  dispatcher.on('selectionUpdated.type', filters => {
    const totals = new Map(BTT.types.map(type => [type, 0]));
    for (const row of BTT.quarterSummary(rows, filters)) {
      if (inQuarterRange(row.quarter, filters.quarters)) {
        for (const type of BTT.types) totals.set(type, totals.get(type) + row[type]);
      }
    }
    const scale = d3.scaleLinear().domain([0, d3.max(totals.values()) || 1]).range([0, width - left - right]);
    function choose(event, type) {
      const selected = event.shiftKey ? new Set(filters.types) : new Set();
      if (filters.types.includes(type)) selected.delete(type);
      else selected.add(type);
      dispatcher.call('filterChanged', null, {types: Array.from(selected)});
    }
    marks.attr('aria-pressed', t => filters.types.includes(t))
      .attr('aria-label', t => t + ', ' + totals.get(t).toLocaleString() + ' violations')
      .attr('opacity', t => !filters.types.length || filters.types.includes(t) ? 1 : 0.45)
      .on('click', choose).on('keydown', (event, t) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(event, t); }
      });
    marks.select('rect').attr('width', t => scale(totals.get(t)));
    marks.select('.count').attr('x', t => left + scale(totals.get(t)) + 7).text(t => totals.get(t).toLocaleString());
  });
}

function inQuarterRange(quarter, range) {
  return !range || (quarter >= range[0] && quarter <= range[1]);
}

// A dedicated brush strip leaves the individual stacked bars available for inspection.
function quarterBrush(root, x, dispatcher, yOffset) {
  const controls = d3.select('#quarter-controls');
  const selects = ['From', 'Through'].map(label => {
    const select = controls.append('label').text(label + ' ').append('select');
    select.selectAll('option').data(BTT.quarters).join('option').text(d => d);
    return select;
  });
  function publish(a, b) {
    const sorted = [a, b].sort();
    const full = sorted[0] === BTT.quarters[0] && sorted[1] === BTT.quarters.at(-1);
    dispatcher.call('filterChanged', null, {quarters: full ? null : sorted});
  }
  selects.forEach((select, i) => select.on('change', () => {
    const a = selects[0].property('value'), b = selects[1].property('value');
    if (a > b) publish(i ? b : a, i ? b : a);
    else publish(a, b);
  }));
  const extent = [x.range()[0], x.range()[1]];
  function nearest(pixel) {
    return d3.least(BTT.quarters, q => Math.abs(x(q) + x.bandwidth() / 2 - pixel));
  }
  const brush = d3.brushX().extent([[extent[0], 0], [extent[1], 20]])
    .on('end', e => {
      if (!e.sourceEvent) return;
      if (e.selection) publish(nearest(e.selection[0]), nearest(e.selection[1]));
      else dispatcher.call('filterChanged', null, {quarters: null});
    });
  const strip = root.append('g').attr('class', 'quarter-brush').attr('transform', 'translate(0,' + yOffset + ')');
  strip.append('rect').attr('x', extent[0]).attr('width', extent[1] - extent[0]).attr('height', 20).attr('fill', '#e3edf3');
  strip.call(brush);
  dispatcher.on('selectionUpdated.brush', f => {
    const range = f.quarters || [BTT.quarters[0], BTT.quarters.at(-1)];
    selects.forEach((s, i) => s.property('value', range[i]));
    strip.call(brush.move, f.quarters ? [x(range[0]), x(range[1]) + x.bandwidth()] : null);
  });
}

// The Gantt rows match the current table page. Unknown or inconsistent ends have only a start mark.
function systemTimeline(host, records) {
  host.selectAll('*').remove();
  if (!records.length) return;
  const parse = d3.utcParse('%Y-%m-%d');
  const values = records.map(row => ({row, start:parse(row.begin), end:row.end ? parse(row.end) : null}));
  const times = values.flatMap(v => [v.start, v.end && v.end >= v.start ? v.end : null]).filter(Boolean);
  if (!times.length) return;
  const domain = d3.extent(times);
  if (+domain[0] === +domain[1]) domain[1] = d3.utcDay.offset(domain[1], 1);
  const x = d3.scaleUtc().domain(domain).range([110, 695]);
  const svg = host.append('svg').attr('viewBox', '0 0 720 ' + (65 + records.length * 24))
    .attr('class', 'chart-svg').attr('role', 'img').attr('aria-label', 'Violation durations for the current records page');
  svg.append('g').attr('transform', 'translate(0,35)').call(d3.axisTop(x).ticks(5).tickFormat(d3.utcFormat('%b %d, %Y')));
  const marks = svg.selectAll('g.interval').data(values).join('g').attr('class','interval')
    .attr('transform', (_, i) => 'translate(0,' + (55 + i * 24) + ')');
  marks.append('text').attr('x', 99).attr('text-anchor', 'end').attr('dy', '.32em').text(v => v.row.violation_id);
  const dated = marks.filter(v => v.start);
  dated.filter(v => v.end && v.end >= v.start).append('line')
    .attr('x1', v => x(v.start)).attr('x2', v => x(v.end)).attr('stroke-width', 8)
    .attr('stroke', v => BTT.colors[BTT.types.indexOf(v.row.violation_type)]);
  dated.append('circle').attr('cx', v => x(v.start)).attr('r', 4)
    .attr('fill', v => BTT.colors[BTT.types.indexOf(v.row.violation_type)]);
  marks.append('title').text(v => [v.row.violation_type, v.row.begin, v.row.end || 'No recorded end', v.row.status].join(' · '));
}
