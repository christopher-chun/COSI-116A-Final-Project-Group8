// The type chart keeps all categories visible so readers can compare and switch them.
function typeChart(rows, dispatcher) {
  let width = 730, left = 180, compact = false;
  let filters = {states:[], sizes:[], types:[], quarters:null};
  const svg = d3.select('#type-chart').append('svg').attr('viewBox', '0 0 730 148')
    .attr('class', 'chart-svg').attr('aria-label', 'Distinct violations by type');
  const marks = svg.selectAll('g.category').data(BTT.types).join('g').attr('class', 'category')
    .attr('transform', (_, i) => 'translate(0,' + (i * 43 + 9) + ')')
    .attr('role', 'button').attr('tabindex', 0);
  marks.append('text').attr('x', left - 10).attr('y', 18).attr('text-anchor', 'end').text(t => t);
  marks.append('rect').attr('x', left).attr('height', 26).attr('fill', (_, i) => BTT.colors[i]);
  marks.append('text').attr('class', 'count').attr('y', 18);
  function draw() {
    const totals = new Map(BTT.types.map(type => [type, 0]));
    for (const row of BTT.quarterSummary(rows, filters)) {
      if (inQuarterRange(row.quarter, filters.quarters)) {
        for (const type of BTT.types) totals.set(type, totals.get(type) + row[type]);
      }
    }
    const scale = d3.scaleLinear().domain([0, d3.max(totals.values()) || 1]).range([0, width - left - (compact ? 4 : 68)]);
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
    marks.select('.count').attr('x', t => compact ? width - 4 : left + scale(totals.get(t)) + 7)
      .attr('text-anchor', compact ? 'end' : 'start').text(t => totals.get(t).toLocaleString());
  }
  BTT.watchWidth(svg.node().parentNode, available => {
    width = Math.min(730, available);
    compact = width < 500;
    left = compact ? 2 : 180;
    svg.attr('viewBox', `0 0 ${width} ${compact ? 156 : 148}`);
    marks.attr('transform', (_,i) => `translate(0,${i * (compact ? 51 : 43) + 5})`);
    marks.select('text').attr('x',compact ? 2 : left - 10).attr('text-anchor',compact ? 'start' : 'end');
    marks.select('rect').attr('x',left).attr('y',compact ? 24 : 0).attr('height',compact ? 12 : 26);
    draw();
  });
  dispatcher.on('selectionUpdated.type', next => { filters = next; draw(); });
}

function inQuarterRange(quarter, range) {
  return !range || (quarter >= range[0] && quarter <= range[1]);
}

// A dedicated brush strip leaves the individual stacked bars available for inspection.
function quarterBrush(root, x, dispatcher, yOffset) {
  const controls = d3.select('#quarter-controls');
  const selects = ['From', 'Through'].map(label => {
    const select = controls.append('label').text(label + ' ').append('select').attr('aria-label', label);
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
  let selectedRange = null;
  function nearest(pixel) {
    return d3.least(BTT.quarters, q => Math.abs(x(q) + x.bandwidth() / 2 - pixel));
  }
  const brush = d3.brushX()
    .on('end', e => {
      if (!e.sourceEvent) return;
      if (e.selection) publish(nearest(e.selection[0]), nearest(e.selection[1]));
      else dispatcher.call('filterChanged', null, {quarters: null});
    });
  const strip = root.append('g').attr('class', 'quarter-brush').attr('transform', 'translate(0,' + yOffset + ')');
  const track = strip.append('rect').attr('class','brush-track').attr('height',24);
  function syncSelection() {
    const range = selectedRange;
    strip.call(brush.move, range ? [x(range[0]), x(range[1]) + x.bandwidth()] : null);
  }
  dispatcher.on('selectionUpdated.brush', f => {
    selectedRange = f.quarters;
    const range = selectedRange || [BTT.quarters[0], BTT.quarters.at(-1)];
    selects.forEach((s, i) => s.property('value', range[i]));
    syncSelection();
  });
  return function resizeBrush(y) {
    const [left,right] = x.range();
    track.attr('x', left).attr('width', right - left);
    strip.attr('transform', `translate(0,${y})`);
    brush.extent([[left,0],[right,24]]);
    strip.call(brush);
    syncSelection();
  };

}

// The Gantt rows match the current table page. Unknown or inconsistent ends have only a start mark.
function systemTimeline(host, records, selectRecord) {
  host.selectAll('*').remove();
  if (!records.length) return;
  const parse = d3.utcParse('%Y-%m-%d');
  const values = records.map(row => ({row, start:parse(row.begin), end:row.end ? parse(row.end) : null}));
  const times = values.flatMap(v => [v.start, v.end && v.end >= v.start ? v.end : null]).filter(Boolean);
  if (!times.length) return;
  const domain = d3.extent(times);
  if (+domain[0] === +domain[1]) domain[1] = d3.utcDay.offset(domain[1], 1);
  const height = 65 + records.length * 24;
  const svg = host.append('svg').attr('class','chart-svg').attr('role','group')
    .attr('aria-label','Violation durations for the current records page');
  const axis = svg.append('g').attr('transform','translate(0,35)');
  const marks = svg.selectAll('g.interval').data(values).join('g').attr('class','interval')
    .attr('transform', (_,i) => `translate(0,${55+i*24})`)
    .attr('role','button').attr('tabindex',0).attr('aria-pressed','false')
    .attr('aria-label',v=>`Highlight violation ${v.row.violation_id}, ${v.row.violation_type}, began ${v.row.begin}`)
    .on('click',(_,v)=>selectRecord(v.row.violation_id))
    .on('keydown',(event,v)=>{
      if (event.key==='Enter' || event.key===' ') {
        event.preventDefault();
        selectRecord(v.row.violation_id);
      }
    });
  marks.append('rect').attr('class','interval-hit').attr('y',-11).attr('height',22);
  marks.append('text').attr('text-anchor','end').attr('dy','.32em').text(v=>v.row.violation_id);
  const hue = v => BTT.colors[BTT.types.indexOf(v.row.violation_type)];
  const dated = marks.filter(v=>v.start);
  const lines = dated.filter(v=>v.end && v.end>=v.start).append('line').attr('stroke-width',8).attr('stroke',hue);
  const starts = dated.append('circle').attr('r',4).attr('fill',hue);
  marks.append('title').text(v => [v.row.violation_type, v.row.begin, v.row.end || 'No recorded end', v.row.status].join(' · '));
  return BTT.watchWidth(host.node(), available => {
    const width = Math.min(780,available);
    const left = width < 500 ? 64 : 105;
    const x = d3.scaleUtc().domain(domain).range([left,width-30]);
    svg.attr('viewBox',`0 0 ${width} ${height}`);
    const compact = width < 500;
    const dateAxis = d3.axisTop(x).ticks(Math.max(2, Math.floor((width - left) / 120)));
    if (compact) dateAxis.tickValues(domain);
    const format = compact && d3.utcMonth.count(...domain) > 1 ? '%b %Y' : '%b %d, %Y';
    axis.call(dateAxis.tickFormat(d3.utcFormat(format)));
    if (compact) {
      axis.selectAll('.tick text').attr('text-anchor', (_, i) => i === 0 ? 'start' : 'end');
    } else {
      axis.selectAll('.tick text').attr('text-anchor', 'middle');
    }
    marks.select('.interval-hit').attr('width',width);
    marks.select('text').attr('x',left-10);
    lines.attr('x1',v=>x(v.start)).attr('x2',v=>x(v.end));
    starts.attr('cx',v=>x(v.start));
  });
}
