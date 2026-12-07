/* exported BTT */
/* global d3 */
// Shared definitions and pure aggregations. Percentages use sums, never averages of percentages.
const BTT = (() => {
  const sizes = [
    'Very small (1-500)',
    'Small (501-3,300)',
    'Medium (3,301-10,000)',
    'Large (10,001-100,000)',
    'Very large (100,000+)',
    'Unknown',
  ];
  // Use the EPA label as the join key. Chart order can change without changing a category's color.
  const categoryKeys = new Map([
    ['Health-based', 'health'],
    ['Monitoring & reporting', 'monitoring'],
    ['Other (public notice, etc.)', 'other'],
  ]);
  const types = [...categoryKeys.keys()];
  const categoryKey = (type) => categoryKeys.get(type);
  const quarters = Array.from({ length: 20 }, (_, i) => `${2021 + Math.floor(i / 4)}-Q${(i % 4) + 1}`);
  const blue = d3
    .scaleThreshold()
    .domain([10, 20, 30, 40])
    .range(['var(--share-1)', 'var(--share-2)', 'var(--share-3)', 'var(--share-4)', 'var(--share-5)']);
  function countyLabel(feature) {
    const name = feature.properties.name;
    if (feature.state === '11' || feature.state === '02') return name;
    if (feature.state === '22') return name + ' Parish';
    if (Number(feature.id.slice(2)) >= 500 && ['24', '29', '32', '51'].includes(feature.state)) {
      return / city$/i.test(name) ? name : name + ' city';
    }
    return name + ' County';
  }
  // A Shift-click changes one choice without dropping the other selected categories.
  function toggleChoice(current, value, additive) {
    const next = new Set(additive ? current : []);
    if (current.includes(value)) next.delete(value);
    else next.add(value);
    return [...next];
  }
  // SVG marks lack the native keyboard behavior of a button. Pass the original
  // event through so Shift+Enter preserves the same multiselect rules as a click.
  function onActivate(handler) {
    return (event, datum) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      handler(event, datum);
    };
  }
  function sizeSummary(rows, filters) {
    const totals = new Map(sizes.map((size) => [size, { size, systems: 0, health: 0 }]));
    for (const row of rows) {
      if (filters.states.length && !filters.states.includes(row.state)) continue;
      const group = totals.get(row.size_class);
      if (!group) continue;
      group.systems += Number(row.systems);
      group.health += Number(row.systems_health_based);
    }
    return [...totals.values()].map((group) => ({
      ...group,
      percent: group.systems ? (100 * group.health) / group.systems : null,
    }));
  }

  // Both charts use these counts. Type and time selections are applied after aggregation
  // so the brush retains its full context and the category chart keeps all choices visible.
  function createQuarterSummary(rows) {
    let lastStates, lastSizes, cached;
    return function summarize({ states, sizes }) {
      if (states === lastStates && sizes === lastSizes) return cached;
      const groups = new Map(
        quarters.map((quarter) => [
          quarter,
          { quarter, ...Object.fromEntries(types.map((type) => [type, 0])) },
        ]),
      );
      for (const row of rows) {
        if (states.length && !states.includes(row.state)) continue;
        if (sizes.length && !sizes.includes(row.size_class)) continue;
        const group = groups.get(row.quarter);
        if (group && types.includes(row.violation_type))
          group[row.violation_type] += Number(row.violations);
      }
      lastStates = states;
      lastSizes = sizes;
      cached = [...groups.values()];
      return cached;
    };
  }
  function inQuarterRange(quarter, range) {
    return !range || (quarter >= range[0] && quarter <= range[1]);
  }
  function watchWidth(node, layout) {
    let lastWidth = 0;
    function measure() {
      const width = Math.floor(node.getBoundingClientRect().width);
      if (width > 0 && width !== lastWidth) {
        lastWidth = width;
        layout(width);
      }
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }
  function tip(event, text) {
    const box = event.currentTarget.getBoundingClientRect();
    d3.select('body')
      .selectAll('.chart-tooltip')
      .data([null])
      .join('div')
      .attr('class', 'vis-tooltip chart-tooltip')
      .attr('role', 'tooltip')
      .property('hidden', false)
      .text(text)
      .style('opacity', 1)
      .style('left', `${Math.min(event.pageX || box.left + scrollX, scrollX + innerWidth - 300)}px`)
      .style('top', `${(event.pageY || box.top + scrollY) + 18}px`);
  }
  function hideTip() {
    d3.selectAll('.chart-tooltip').property('hidden', true).style('opacity', 0);
  }
  return {
    sizes,
    types,
    categoryKey,
    quarters,
    blue,
    countyLabel,
    toggleChoice,
    onActivate,
    inQuarterRange,
    sizeSummary,
    createQuarterSummary,
    watchWidth,
    tip,
    hideTip,
  };
})();
