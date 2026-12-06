/* exported typeChart */
/* global d3, BTT */
// The type chart keeps all categories visible so readers can compare and switch them.
function typeChart(summarize, dispatcher) {
  let width = 730,
    left = 180,
    compact = false;
  let filters = { states: [], sizes: [], types: [], quarters: null };
  const svg = d3
    .select('#type-chart')
    .append('svg')
    .attr('viewBox', '0 0 730 148')
    .attr('class', 'chart-svg')
    .attr('aria-label', 'Distinct violations by type');
  const marks = svg
    .selectAll('g.category')
    .data(BTT.types)
    .join('g')
    .attr('class', 'category')
    .attr('transform', (_, i) => 'translate(0,' + (i * 43 + 9) + ')')
    .attr('role', 'button')
    .attr('tabindex', 0);
  marks
    .append('text')
    .attr('x', left - 10)
    .attr('y', 18)
    .attr('text-anchor', 'end')
    .text((t) => t);
  marks.append('rect').attr('x', left).attr('height', 26).attr('data-category', BTT.categoryKey);
  marks.append('text').attr('class', 'count').attr('y', 18);
  function draw() {
    const totals = new Map(BTT.types.map((type) => [type, 0]));
    for (const row of summarize(filters)) {
      if (BTT.inQuarterRange(row.quarter, filters.quarters)) {
        for (const type of BTT.types) totals.set(type, totals.get(type) + row[type]);
      }
    }
    // Category selection only highlights bars. Compare against all categories in this period.
    const total = d3.sum(totals.values());
    const health = totals.get('Health-based');
    d3.select('#type-finding').text(
      total
        ? `Health-based records account for ${health.toLocaleString()} of ${total.toLocaleString()} violations (${((100 * health) / total).toFixed(1)}%) across all categories in this period.`
        : 'No violations began in this period for the selected systems.',
    );
    const scale = d3
      .scaleLinear()
      .domain([0, d3.max(totals.values()) || 1])
      .range([0, width - left - (compact ? 4 : 68)]);
    function choose(event, type) {
      dispatcher.call('filterChanged', null, {
        types: BTT.toggleChoice(filters.types, type, event.shiftKey),
      });
    }
    marks
      .attr('aria-pressed', (t) => filters.types.includes(t))
      .attr('aria-label', (t) => t + ', ' + totals.get(t).toLocaleString() + ' violations')
      .attr('opacity', (t) => (!filters.types.length || filters.types.includes(t) ? 1 : 0.45))
      .on('click', choose)
      .on('keydown', BTT.onActivate(choose));
    marks.select('rect').attr('width', (t) => scale(totals.get(t)));
    marks
      .select('.count')
      .attr('x', (t) => (compact ? width - 4 : left + scale(totals.get(t)) + 7))
      .attr('text-anchor', compact ? 'end' : 'start')
      .text((t) => totals.get(t).toLocaleString());
  }
  BTT.watchWidth(svg.node().parentNode, (available) => {
    width = Math.min(730, available);
    compact = width < 500;
    left = compact ? 2 : 180;
    svg.attr('viewBox', `0 0 ${width} ${compact ? 156 : 148}`);
    marks.attr('transform', (_, i) => `translate(0,${i * (compact ? 51 : 43) + 5})`);
    marks
      .select('text')
      .attr('x', compact ? 2 : left - 10)
      .attr('text-anchor', compact ? 'start' : 'end');
    marks
      .select('rect')
      .attr('x', left)
      .attr('y', compact ? 24 : 0)
      .attr('height', compact ? 12 : 26);
    draw();
  });
  dispatcher.on('selectionUpdated.type', (next) => {
    filters = next;
    draw();
  });
}
