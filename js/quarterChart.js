/* exported quarterChart */
/* global d3, BTT */
function quarterChart(dispatcher) {
  let summarize,
    root,
    width = 1080,
    filters = { states: [], sizes: [], types: [] };
  const height = 330,
    margin = { left: 65, right: 20, top: 45, bottom: 90 };
  const x = d3
    .scaleBand()
    .domain(BTT.quarters)
    .range([margin.left, width - margin.right])
    .padding(0.15);
  const y = d3.scaleLinear().range([height - margin.bottom, margin.top]);
  function chart(selector, data) {
    summarize = data;
    const host = d3.select(selector);
    const key = host
      .append('ul')
      .attr('class', 'quarter-legend')
      .attr('aria-label', 'Violation categories');
    const items = key.selectAll('li').data(BTT.types).join('li');
    items.append('span').attr('aria-hidden', 'true').attr('data-category', BTT.categoryKey);
    items.append('span').text((type) => type);
    root = host
      .append('svg')
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('class', 'chart-svg')
      .attr('role', 'group')
      .attr('aria-label', 'Quarterly counts of distinct violations by type from 2021 through 2025');
    root.append('g').attr('class', 'y-axis').attr('transform', `translate(${margin.left},0)`);
    const xAxis = root.append('g').attr('transform', `translate(0,${height - margin.bottom})`);
    const title = root
      .append('text')
      .attr('class', 'axis-title')
      .attr('y', 15)
      .text('Distinct violations');
    const resizeBrush = quarterBrush(root, x, dispatcher, height - 34);
    BTT.watchWidth(host.node(), (available) => {
      width = Math.min(1080, available);
      const compact = width < 650;
      margin.left = compact ? 39 : 65;
      x.range([margin.left, width - 14]);
      root.attr('viewBox', `0 0 ${width} ${height}`);
      root.select('.y-axis').attr('transform', `translate(${margin.left},0)`);
      const ticks = compact ? BTT.quarters.filter((q) => q.endsWith('Q1')) : BTT.quarters;
      xAxis.call(
        d3
          .axisBottom(x)
          .tickValues(ticks)
          .tickFormat((q) => (compact ? q.slice(0, 4) : q)),
      );
      xAxis
        .selectAll('text')
        .attr('transform', compact ? null : 'rotate(-40)')
        .attr('text-anchor', compact ? 'middle' : 'end');
      title.attr('x', margin.left);
      resizeBrush(height - 34);
      chart.update(filters);
    });
    dispatcher.on('selectionUpdated.quarter', (selection) => chart.update(selection));
    return chart;
  }
  chart.update = (selection) => {
    filters = selection;
    // Never change the cached rows shared with the category chart.
    const values = summarize(selection).map((row) => {
      const visible = { ...row };
      for (const type of BTT.types)
        if (selection.types.length && !selection.types.includes(type)) visible[type] = 0;
      visible.count = d3.sum(BTT.types, (type) => visible[type]);
      return visible;
    });
    const totals = values.filter((row) => BTT.inQuarterRange(row.quarter, selection.quarters));
    const total = d3.sum(totals, (row) => row.count);
    y.domain([0, d3.max(values, (row) => row.count) || 1]).nice();
    root.select('.y-axis').call(d3.axisLeft(y).ticks(5).tickFormat(d3.format('~s')));
    const series = d3.stack().keys(BTT.types)(values);
    const layers = root
      .selectAll('.quarter-layer')
      .data(series, (d) => d.key)
      .join('g')
      .attr('class', 'quarter-layer')
      .attr('data-category', (layer) => BTT.categoryKey(layer.key));
    layers
      .selectAll('rect')
      .data((d) => d.map((v) => Object.assign(v, { type: d.key })))
      .join('rect')
      .attr('x', (d) => x(d.data.quarter))
      .attr('opacity', (d) => (BTT.inQuarterRange(d.data.quarter, selection.quarters) ? 1 : 0.25))
      .attr('y', (d) => y(d[1]))
      .attr('width', x.bandwidth())
      .attr('height', (d) => Math.max(0, y(d[0]) - y(d[1])))
      .attr('tabindex', (d) => (d[1] > d[0] ? 0 : null))
      .attr('aria-label', (d) => `${d.data.quarter}, ${d.type}: ${d[1] - d[0]} violations`)
      .on('mouseenter focus', (e, d) =>
        BTT.tip(
          e,
          `${d.data.quarter} · ${d.type}: ${(d[1] - d[0]).toLocaleString()} distinct violations beginning this quarter.`,
        ),
      )
      .on('mouseleave blur', BTT.hideTip);
    drawPeak(totals);
    drawSummary(total, values, selection);
  };
  function drawPeak(totals) {
    const peak = d3.greatest(totals, (d) => d.count);
    const annotation = root
      .selectAll('.quarter-peak')
      .data(peak?.count ? [peak] : [])
      .join((enter) => {
        const group = enter.append('g').attr('class', 'quarter-peak').attr('pointer-events', 'none');
        group.append('line');
        group.append('circle').attr('r', 3);
        group.append('text');
        return group;
      });
    if (!annotation.empty()) {
      const center = x(peak.quarter) + x.bandwidth() / 2;
      const alignRight = center > width / 2;
      annotation
        .select('line')
        .attr('x1', center)
        .attr('x2', center)
        .attr('y1', 35)
        .attr('y2', y(peak.count));
      annotation.select('circle').attr('cx', center).attr('cy', y(peak.count));
      annotation
        .select('text')
        .attr('x', center + (alignRight ? -4 : 4))
        .attr('y', 32)
        .attr('text-anchor', alignRight ? 'end' : 'start')
        .text(`Peak ${peak.quarter} · ${peak.count.toLocaleString()}`);
    }
  }
  function drawSummary(total, values, selection) {
    root
      .selectAll('.empty-note')
      .data(values.some((row) => row.count) ? [] : [null])
      .join('text')
      .attr('class', 'empty-note')
      .attr('x', width / 2)
      .attr('y', height / 2)
      .attr('text-anchor', 'middle')
      .text('No recorded violations for this selection.');
    const summary = d3.select('#quarter-summary').text('');
    summary.append('strong').text(`${total.toLocaleString()} distinct violations`);
    const scope = [
      selection.states.join(', ') || 'all available jurisdictions',
      selection.sizes.join(', ') || 'all system sizes',
      selection.types.join(', ') || 'all categories',
      selection.quarters ? selection.quarters.join(' through ') : '2021–2025',
    ];
    summary.append('span').text(' · ' + scope.join(' · '));
  }
  return chart;
}

// A dedicated brush strip leaves the individual stacked bars available for inspection.
function quarterBrush(root, x, dispatcher, yOffset) {
  const controls = d3.select('#quarter-controls');
  const selects = ['From', 'Through'].map((label) => {
    const select = controls
      .append('label')
      .text(label + ' ')
      .append('select')
      .attr('aria-label', label);
    select
      .selectAll('option')
      .data(BTT.quarters)
      .join('option')
      .text((d) => d);
    return select;
  });
  function publish(a, b) {
    const sorted = [a, b].sort();
    const full = sorted[0] === BTT.quarters[0] && sorted[1] === BTT.quarters.at(-1);
    dispatcher.call('filterChanged', null, { quarters: full ? null : sorted });
  }
  selects.forEach((select, i) =>
    select.on('change', () => {
      const a = selects[0].property('value'),
        b = selects[1].property('value');
      if (a > b) publish(i ? b : a, i ? b : a);
      else publish(a, b);
    }),
  );
  let selectedRange = null;
  function nearest(pixel) {
    return d3.least(BTT.quarters, (q) => Math.abs(x(q) + x.bandwidth() / 2 - pixel));
  }
  const brush = d3.brushX().on('end', (e) => {
    if (!e.sourceEvent) return;
    if (e.selection) publish(nearest(e.selection[0]), nearest(e.selection[1]));
    else dispatcher.call('filterChanged', null, { quarters: null });
  });
  const strip = root
    .append('g')
    .attr('class', 'quarter-brush')
    .attr('transform', 'translate(0,' + yOffset + ')');
  const track = strip.append('rect').attr('class', 'brush-track').attr('height', 24);
  function syncSelection() {
    const range = selectedRange;
    strip.call(brush.move, range ? [x(range[0]), x(range[1]) + x.bandwidth()] : null);
  }
  dispatcher.on('selectionUpdated.brush', (selection) => {
    selectedRange = selection.quarters;
    const range = selectedRange || [BTT.quarters[0], BTT.quarters.at(-1)];
    selects.forEach((s, i) => s.property('value', range[i]));
    syncSelection();
  });
  return function resizeBrush(y) {
    const [left, right] = x.range();
    track.attr('x', left).attr('width', right - left);
    strip.attr('transform', `translate(0,${y})`);
    brush.extent([
      [left, 0],
      [right, 24],
    ]);
    strip.call(brush);
    syncSelection();
  };
}
