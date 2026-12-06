/* exported sizeChart */
/* global d3, BTT */
function sizeChart(dispatcher) {
  let rows,
    root,
    filters = { states: [], sizes: [] };
  const width = 660,
    height = 320,
    margin = { left: 200, right: 80, top: 16, bottom: 45 };
  const x = d3
    .scaleLinear()
    .domain([0, 100])
    .range([margin.left, width - margin.right]);
  const y = d3
    .scaleBand()
    .domain(BTT.sizes)
    .range([margin.top, height - margin.bottom])
    .padding(0.25);
  function chart(selector, data) {
    rows = data;
    root = d3
      .select(selector)
      .append('svg')
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('class', 'chart-svg')
      .attr(
        'aria-label',
        'Share of systems with a health-based violation by population size, 2021 through 2025',
      );
    const xAxis = root.append('g').attr('transform', `translate(0,${height - margin.bottom})`);
    const yAxis = root.append('g');
    const axisTitle = root
      .append('text')
      .attr('y', height - 5)
      .attr('class', 'axis-title');
    BTT.watchWidth(d3.select(selector).node(), (available) => {
      const w = Math.min(width, available);
      const compact = w < 500;
      margin.left = compact ? 89 : 190;
      x.range([margin.left, w - (compact ? 55 : 72)]);
      root.attr('viewBox', `0 0 ${w} ${height}`);
      xAxis.call(
        d3
          .axisBottom(x)
          .ticks(compact ? 3 : 5)
          .tickFormat((d) => d + '%'),
      );
      const bands = ['≤500', '501–3,300', '3,301–10,000', '10,001–100,000', '>100,000', 'Unknown'];
      yAxis.attr('transform', `translate(${margin.left},0)`).call(
        d3
          .axisLeft(y)
          .tickSize(0)
          .tickFormat((d, i) => (compact ? bands[i] : i === 4 ? 'Very large (>100,000)' : d)),
      );
      axisTitle
        .attr('x', w / 2)
        .attr('text-anchor', 'middle')
        .text(compact ? 'Share of systems (%)' : 'Systems with a health-based violation (%)');
      chart.update(filters);
    });
    dispatcher.on('selectionUpdated.size', (selection) => chart.update(selection));
    return chart;
  }
  chart.update = (selection) => {
    filters = selection;
    const values = BTT.sizeSummary(rows, selection);
    describeSizeComparison(values);
    const bars = root
      .selectAll('.size-mark')
      .data(values, (d) => d.size)
      .join('g')
      .attr('class', 'size-mark')
      .attr('role', 'button')
      .attr('tabindex', 0)
      .attr('aria-pressed', (d) => selection.sizes.includes(d.size))
      .attr(
        'aria-label',
        (d) =>
          `${d.size}: ${d.percent === null ? 'no systems' : d.percent.toFixed(1) + ' percent'}, ${d.systems} systems. Activate to filter quarterly counts.`,
      )
      .style('opacity', (d) => (selection.sizes.length && !selection.sizes.includes(d.size) ? 0.35 : 1));
    bars
      .selectAll('.row-hit')
      .data((d) => [d])
      .join('rect')
      .attr('class', 'row-hit')
      .attr('x', 0)
      .attr('width', x.range()[1] + 45)
      .attr('y', (d) => y(d.size) - 4)
      .attr('height', y.step());
    bars
      .selectAll('.size-bar')
      .data((d) => [d])
      .join('rect')
      .attr('class', 'size-bar')
      .attr('x', margin.left)
      .attr('y', (d) => y(d.size))
      .attr('width', (d) => (d.percent === null ? 0 : x(d.percent) - margin.left))
      .attr('height', y.bandwidth())
      .attr('fill', (d) => BTT.blue(d.percent));
    bars
      .selectAll('text')
      .data((d) => [d])
      .join('text')
      .attr('x', (d) => x(d.percent || 0) + 6)
      .attr('y', (d) => y(d.size) + y.bandwidth() / 2)
      .attr('dy', '.35em')
      .text((d) => (d.percent === null ? 'No systems' : d.percent.toFixed(1) + '%'));
    function choose(event, datum) {
      const sizes = BTT.toggleChoice(selection.sizes, datum.size, event.shiftKey);
      dispatcher.call('filterChanged', chart, { sizes, pwsid: null });
    }
    bars
      .on('click', choose)
      .on('keydown', BTT.onActivate(choose))
      .on('mouseenter focus', (e, d) =>
        BTT.tip(
          e,
          `${d.size}: ${d.health.toLocaleString()} of ${d.systems.toLocaleString()} systems had a health-based violation beginning in 2021–2025. Click to filter; Shift-click to select multiple sizes.`,
        ),
      )
      .on('mouseleave blur', BTT.hideTip);
  };
  // Use fixed endpoints so the comparison stays meaningful as the state filter changes.
  function describeSizeComparison(values) {
    const smallest = values[0],
      largest = values[4];
    const finding = d3.select('#size-finding');
    if (!smallest.systems || !largest.systems) {
      finding.text(
        'One end of the size range has no systems here. A missing bar carries no percentage.',
      );
      return;
    }
    const result = (group) =>
      group.health.toLocaleString() +
      ' of ' +
      group.systems.toLocaleString() +
      ' (' +
      group.percent.toFixed(1) +
      '%)';
    finding.text(
      'Up to 500 people served · ' +
        result(smallest) +
        '. Over 100,000 people served · ' +
        result(largest) +
        '.',
    );
  }
  return chart;
}
