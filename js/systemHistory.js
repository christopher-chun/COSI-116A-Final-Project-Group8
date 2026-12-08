/* exported createSystemHistory */
/* global BTT, d3 */
function createSystemHistory() {
  const pageSize = 25;
  let detailVersion = 0;
  const stateFiles = new Map();
  let detachTimeline;
  function clearTimeline() {
    if (detachTimeline) detachTimeline();
    detachTimeline = null;
  }
  function stateRecords(state) {
    if (!stateFiles.has(state)) {
      // Group and sort once per state. A rejected request is evicted so readers can retry.
      const request = d3
        .csv(`data/violations/${encodeURIComponent(state)}.csv`)
        .then((records) => {
          const groups = d3.group(records, (row) => row.pwsid);
          for (const group of groups.values()) {
            group.sort(
              (a, b) => b.begin.localeCompare(a.begin) || a.violation_id.localeCompare(b.violation_id),
            );
          }
          return groups;
        })
        .catch((error) => {
          stateFiles.delete(state);
          throw error;
        });
      stateFiles.set(state, request);
    }
    return stateFiles.get(state);
  }
  function addServiceQuestion(host, system) {
    const details = host.append('details').attr('class', 'context-note service-question');
    details.append('summary').text('Does this system serve my address?');
    details
      .append('p')
      .text(
        'A town can have several providers. Call the number on your water bill and ask the utility this question.',
      );
    details
      .append('blockquote')
      .text(
        `“Does ${system.name} (public water system ID ${system.pwsid}) supply my address? Are there any current advisories for my street?”`,
      );
  }

  async function showDetails(system, filters) {
    clearTimeline();
    const version = ++detailVersion,
      host = d3.select('#system-records');
    host.text('');
    host.append('h3').text(`${system.name} · ${system.state} · ${system.pwsid}`);
    host
      .append('p')
      .text(
        `${Number(system.population_served).toLocaleString()} people reported served · ${system.primary_source} · ${Number(system.violations).toLocaleString()} violations beginning 2021–2025`,
      );
    addServiceQuestion(host, system);
    const status = host.append('p').attr('role', 'status').text('Loading recorded violations…');
    // Zero-count systems need no download. A jurisdiction can have no detail file at all.
    if (system.violations === '0') {
      status.text(
        'No violations beginning in 2021–2025 are recorded for this system in the supplied extract. This does not establish current water safety.',
      );
      return;
    }
    try {
      const allRecords = (await stateRecords(system.state)).get(system.pwsid) || [];
      if (version !== detailVersion) return;
      const records = allRecords.filter((row) => {
        const month = Number(row.begin.slice(5, 7));
        const quarter = row.begin.slice(0, 4) + '-Q' + Math.ceil(month / 3);
        return (
          (!filters.types.length || filters.types.includes(row.violation_type)) &&
          BTT.inQuarterRange(quarter, filters.quarters)
        );
      });
      if (allRecords.length !== Number(system.violations)) {
        status.text('The detail file and inventory disagree. Refresh before interpreting this history.');
        return;
      }
      if (!records.length) {
        status.text('No records match the selected types and quarters. Remove a filter to see more.');
        return;
      }
      const reversed = records.filter((d) => d.end && d.begin && d.end < d.begin).length;
      if (reversed)
        host
          .append('p')
          .text(
            `${reversed === 1 ? 'One record has' : reversed + ' records have'} an end date before the start date. The table preserves both dates.`,
          );
      displayRecords(host, status, records);
    } catch {
      if (version === detailVersion)
        status.text('The violation records could not load. Choose the system again to retry.');
    }
  }
  function displayRecords(host, status, records) {
    let page = 0;
    host
      .append('p')
      .text(
        'Each row shows a violation ID. A line connects its recorded dates. A dot alone marks a single day or a start with no usable end. Select a timeline row or a violation ID to highlight the same record in both views.',
      );
    const timeline = host.append('div').attr('class', 'timeline');
    const { body, caption } = createRecordTable(host);
    function createRecordTable(host) {
      const table = host
        .append('div')
        .attr('class', 'record-scroll')
        .attr('role', 'region')
        .attr('aria-label', 'Recorded violations table')
        .attr('tabindex', 0)
        .append('table')
        .attr('class', 'records-table');
      const caption = table
        .append('caption')
        .attr('tabindex', -1)
        .text(
          'Recorded violations — missing end dates mean no end date is recorded, not a confirmed current hazard.',
        );
      table
        .append('thead')
        .append('tr')
        .selectAll('th')
        .data(['Began', 'Ended', 'Type', 'Status', 'Violation ID'])
        .join('th')
        .attr('scope', 'col')
        .text((d) => d);
      const body = table.append('tbody');
      return { body, caption };
    }
    const controls = host.append('div').attr('class', 'record-controls');
    const prev = controls
      .append('button')
      .attr('type', 'button')
      .text('Previous ' + pageSize)
      .on('click', () => changePage(-1));
    const next = controls
      .append('button')
      .attr('type', 'button')
      .text('Next ' + pageSize)
      .on('click', () => changePage(1));
    function changePage(delta) {
      page += delta;
      renderPage();
      caption.node().focus({ preventScroll: true });
      caption.node().scrollIntoView({ block: 'start' });
    }
    let activeId = null;
    function selectRecord(id) {
      activeId = id === activeId ? null : id;
      timeline.selectAll('.interval').attr('aria-pressed', (d) => d.row.violation_id === activeId);
      body.selectAll('tr').classed('record-active', (d) => d.violation_id === activeId);
      body.selectAll('.record-id').attr('aria-pressed', (d) => d.violation_id === activeId);
    }
    function renderPage() {
      const start = page * pageSize;
      const visible = records.slice(start, start + pageSize);
      activeId = null;
      status.text(
        `Showing ${start + 1}–${start + visible.length} of ${records.length} recorded violations.`,
      );
      clearTimeline();
      detachTimeline = systemTimeline(timeline, visible, selectRecord);
      const rows = body
        .selectAll('tr')
        .data(visible, (d) => d.violation_id)
        .join('tr')
        .classed('record-active', false);
      rows.each(function (row) {
        const cells = d3
          .select(this)
          .selectAll('td')
          .data([
            row.begin || 'Not recorded',
            row.end || 'Not recorded',
            row.violation_type,
            row.status || 'Not recorded',
            row.violation_id,
          ])
          .join('td');
        cells.filter((_, i) => i < 4).text((value) => value);
        cells
          .filter((_, i) => i === 4)
          .selectAll('button')
          .data([row])
          .join('button')
          .attr('type', 'button')
          .attr('class', 'record-id')
          .attr('aria-pressed', 'false')
          .attr('aria-label', (d) => `Highlight violation ${d.violation_id}`)
          .text((d) => d.violation_id)
          .on('click', (_, d) => selectRecord(d.violation_id));
      });
      prev.property('disabled', page === 0);
      next.property('disabled', start + visible.length >= records.length);
    }
    renderPage();
  }
  function clear() {
    // A slow state download must never reopen a dismissed system.
    detailVersion++;
    clearTimeline();
    d3.select('#system-records').text('Choose a system to view its recorded violations.');
  }
  return { showDetails, clear };
}

// The Gantt rows match the current table page. Unknown or inconsistent ends have only a start mark.
function systemTimeline(host, records, selectRecord) {
  host.selectAll('*').remove();
  if (!records.length) return;
  const parse = d3.utcParse('%Y-%m-%d');
  const values = records.map((row) => ({
    row,
    start: parse(row.begin),
    end: row.end ? parse(row.end) : null,
  }));
  const times = values
    .flatMap((v) => [v.start, v.end && v.end >= v.start ? v.end : null])
    .filter(Boolean);
  if (!times.length) return;
  const domain = d3.extent(times);
  if (+domain[0] === +domain[1]) domain[1] = d3.utcDay.offset(domain[1], 1);
  const height = 65 + records.length * 24;
  const svg = host
    .append('svg')
    .attr('class', 'chart-svg')
    .attr('role', 'group')
    .attr('aria-label', 'Violation durations for the current records page');
  const axis = svg.append('g').attr('transform', 'translate(0,35)');
  const marks = svg
    .selectAll('g.interval')
    .data(values)
    .join('g')
    .attr('class', 'interval')
    .attr('data-category', (entry) => BTT.categoryKey(entry.row.violation_type))
    .attr('transform', (_, i) => `translate(0,${55 + i * 24})`)
    .attr('role', 'button')
    .attr('tabindex', 0)
    .attr('aria-pressed', 'false')
    .attr(
      'aria-label',
      (v) => `Highlight violation ${v.row.violation_id}, ${v.row.violation_type}, began ${v.row.begin}`,
    )
    .on('click', activate)
    .on('keydown', BTT.onActivate(activate));
  function activate(event, value) {
    selectRecord(value.row.violation_id);
  }
  marks.append('rect').attr('class', 'interval-hit').attr('y', -11).attr('height', 22);
  marks
    .append('text')
    .attr('text-anchor', 'end')
    .attr('dy', '.32em')
    .text((v) => v.row.violation_id);
  const dated = marks.filter((v) => v.start);
  const lines = dated
    .filter((v) => v.end && v.end >= v.start)
    .append('line')
    .attr('stroke-width', 8);
  const starts = dated.append('circle').attr('r', 4);
  marks
    .append('title')
    .text((v) =>
      [v.row.violation_type, v.row.begin, v.row.end || 'No recorded end', v.row.status].join(' · '),
    );
  return BTT.watchWidth(host.node(), (available) => {
    const width = Math.min(780, available);
    const left = width < 500 ? 64 : 105;
    const x = d3
      .scaleUtc()
      .domain(domain)
      .range([left, width - 30]);
    svg.attr('viewBox', `0 0 ${width} ${height}`);
    const compact = width < 500;
    const dateAxis = d3.axisTop(x).ticks(Math.max(2, Math.floor((width - left) / 120)));
    if (compact) dateAxis.tickValues(domain);
    const format = compact && d3.utcMonth.count(...domain) > 1 ? '%b %Y' : '%b %d, %Y';
    axis.call(dateAxis.tickFormat(d3.utcFormat(format)));
    if (compact) {
      axis.selectAll('.tick text').attr('text-anchor', (_, i) => (i === 0 ? 'start' : 'end'));
    } else {
      axis.selectAll('.tick text').attr('text-anchor', 'middle');
    }
    marks.select('.interval-hit').attr('width', width);
    marks.select('text').attr('x', left - 10);
    lines.attr('x1', (v) => x(v.start)).attr('x2', (v) => x(v.end));
    starts.attr('cx', (v) => x(v.start));
  });
}
