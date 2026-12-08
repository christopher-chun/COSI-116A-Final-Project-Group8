/* exported createMapTooltips, createMunicipalPanel */
/* global d3, BTT */
// Tooltips are transient. The persistent panel takes over once a municipality is selected.
function createMapTooltips({ systemsByCounty, byFips, isPanelOpen }) {
  const fmtInt = d3.format(',');
  const fmtPeople = d3.format('.2~s');
  const esc = (s) =>
    String(s ?? '').replace(
      /[&<>"]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
    );

  const countyPreviews = new Map();
  function countyPreview(countyFips) {
    const maxShown = 8;
    const fips = String(countyFips || '').padStart(5, '0');
    const systems = systemsByCounty.get(fips);
    if (!systems || !systems.length) return '';
    if (countyPreviews.has(fips)) return countyPreviews.get(fips);
    // Rank only the short tooltip preview. Keep the county directory in source order.
    const healthCount = (system) => Number(system.health_based_violations);

    const sorted = systems
      .slice()
      .sort(
        (a, b) =>
          (healthCount(b) > 0) - (healthCount(a) > 0) || b.population_served - a.population_served,
      );
    const shown = sorted.slice(0, maxShown);
    const rest = sorted.length - shown.length;
    const preview =
      `<div class="tt-pwsids">` +
      `<div class="tt-subhead">Water systems (PWSID) · ${fmtInt(sorted.length)}</div>` +
      `<div>` +
      shown
        .map((s) => {
          const hb = healthCount(s);
          return (
            `<div class="tt-pws${hb ? ' hb' : ''}">` +
            `<code>${esc(s.pwsid)}</code><span>${esc(s.name)}</span>` +
            `<b>${hb ? hb + ' health-based' : ''}</b></div>`
          );
        })
        .join('') +
      `</div>` +
      (rest > 0
        ? `<div class="tt-note">+ ${fmtInt(rest)} more. Click the county to explore municipalities.</div>`
        : '') +
      `</div>`;
    countyPreviews.set(fips, preview);
    return preview;
  }

  const tooltip = d3
    .select('body')
    .selectAll('div.map-tooltip')
    .data([null])
    .join('div')
    .attr('class', 'vis-tooltip map-tooltip')
    .attr('role', 'tooltip')
    .property('hidden', true);

  d3.select(window).on('resize.mapTooltip', hideTooltip);

  // ---- Tooltips ---------------------------------------------------------------------------
  function violationShares(d) {
    return (
      `<div class="tt-row"><span>With a health-based violation</span><b>${fmtInt(d.systems_health_based)} (${d.pct_health_based}%)</b></div>` +
      `<div class="tt-row"><span>With any violation</span><b>${fmtInt(d.systems_any_violation)} (${d.pct_any_violation}%)</b></div>`
    );
  }
  function stateTooltip(d) {
    return (
      `<div class="tt-title">${esc(d.state_name)}</div>` +
      `<div class="tt-row"><span>Community water systems</span><b>${fmtInt(d.systems)}</b></div>` +
      violationShares(d) +
      `<div class="tt-row"><span>People served</span><b>${fmtPeople(d.population_served).replace('G', 'B')}</b></div>` +
      (d.attack_reported === 'Yes'
        ? `<div class="tt-attack"><span class="tt-swatch"></span>2026 attack reported: ${esc(d.attack_note)}</div>`
        : `<div class="tt-note">No 2026 attack in the news reports we compiled</div>`) +
      `<div class="tt-hint">Click to zoom in and view counties. Shift-click to compare states.</div>`
    );
  }

  function countyTooltip(f) {
    const st = byFips.get(f.state);
    const name = `${BTT.countyLabel(f)}${st ? ', ' + st.state : ''}`;
    if (!f.data) {
      return `<div class="tt-title">${esc(name)}</div><div class="tt-note">No verified county match in this extract. The local utility may still have records.</div>`;
    }
    const d = f.data;
    return (
      `<div class="tt-title">${esc(name)}</div>` +
      `<div class="tt-row"><span>Systems serving this county</span><b>${fmtInt(d.systems)}</b></div>` +
      violationShares(d) +
      countyPreview(f.id) +
      (d.systems < 5
        ? `<div class="tt-note">Few systems here, so one violation changes the percent a lot.</div>`
        : '') +
      `<div class="tt-hint">Click to zoom into municipal boundaries (cities, towns, townships).</div>`
    );
  }

  function muniTooltip(d, countyFeature) {
    const muniName = d.properties.NAME || d.properties.BASENAME || 'Municipality';
    const st = byFips.get(countyFeature.state);
    return (
      `<div class="tt-title">${esc(muniName)}</div>` +
      `<div class="tt-note">${esc(BTT.countyLabel(countyFeature))}${st ? ', ' + st.state : ''}</div>` +
      `<div class="tt-hint">Click to zoom in and view drinking water details on the side</div>`
    );
  }

  function showTooltip(event, html) {
    if (isPanelOpen()) return;
    tooltip
      .interrupt()
      .property('hidden', false)
      .html(html)
      .transition()
      .duration(100)
      .style('opacity', 1);
    moveTooltip(event);
  }
  function hideTooltip() {
    tooltip.interrupt().property('hidden', true).style('opacity', 0);
  }
  function moveTooltip(event) {
    let x = event.pageX,
      y = event.pageY;
    if (x === undefined) {
      const box = event.target.getBoundingClientRect();
      x = box.right + window.scrollX;
      y = box.top + window.scrollY;
    }
    const bounds = tooltip.node().getBoundingClientRect();
    const left = Math.max(scrollX + 4, Math.min(x + 14, scrollX + innerWidth - bounds.width - 6));
    const top =
      y + bounds.height + 14 > scrollY + innerHeight
        ? Math.max(scrollY + 4, y - bounds.height - 10)
        : y + 14;
    tooltip.style('left', `${left}px`).style('top', `${top}px`);
  }

  return { showTooltip, hideTooltip, moveTooltip, stateTooltip, countyTooltip, muniTooltip };
}

function createMunicipalPanel({ svg, byFips, findCensusMuni, getSystemsForMuni, onSelect }) {
  const fmtInt = d3.format(',');
  const sidebar = d3.select('#municipality-sidebar');
  let copyText = '';
  let selectedId = null;
  function updateSelectedSystem(id) {
    selectedId = id;
    sidebar.selectAll('.muni-system-item').attr('aria-pressed', (system) => system.pwsid === id);
  }
  // The service population and Census population cover different geographies.
  function showMunicipalitySidebar(muniFeature, countyFeature) {
    if (sidebar.empty()) return;

    const stData = byFips.get(countyFeature.state);
    const muniName = muniFeature.properties.NAME || muniFeature.properties.BASENAME || 'Municipality';
    const systems = getSystemsForMuni(muniFeature);
    const census = findCensusMuni(muniFeature, countyFeature);

    const healthViolations = d3.sum(systems, (s) => +s.health_based_violations);
    const totalViolations = d3.sum(systems, (s) => +s.violations);
    const totalPop = d3.sum(systems, (s) => +s.population_served);

    sidebar.select('.muni-name').text(muniName);
    const typeLabel =
      muniFeature.properties.TYPE ||
      (census && census.type) ||
      /\b(township|city|town|borough|village|cdp)\b/i.exec(muniName)?.[1] ||
      'Municipality';
    sidebar.select('.muni-type-tag').text(typeLabel);
    sidebar
      .select('.muni-geo')
      .text(`${BTT.countyLabel(countyFeature)}, ${stData ? stData.state_name : countyFeature.state}`);

    sidebar.select('.val-systems').text(fmtInt(systems.length));
    sidebar
      .select('.val-pop')
      .text(systems.length ? `${fmtInt(totalPop)} reported served` : 'See county directory');
    sidebar.select('.val-health-violations').text(systems.length ? fmtInt(healthViolations) : '—');
    sidebar
      .select('.val-total-violations')
      .text(systems.length ? `${fmtInt(totalViolations)} total records` : 'No municipal match');

    renderPopulation(sidebar, census, muniFeature);
    const reported = systems.filter((s) => s.city_served).length;
    const evidence = [
      reported && `${reported} by EPA city served`,
      reported < systems.length && `${systems.length - reported} by utility name in this county`,
    ]
      .filter(Boolean)
      .join(', ');
    sidebar
      .select('.lookup-note')
      .text(
        systems.length
          ? `Matched ${evidence}. Check the ID with the utility on your bill. The charts cover ${stData?.state_name || 'the selected state'}.`
          : 'No system could be linked to this municipality. The county directory below the map lists other possible utilities.',
      );
    renderSystemChoices(sidebar, systems);
    // Copy the exact totals on screen, including the distinction between zero and no match.
    const location = `${muniName} (${BTT.countyLabel(countyFeature)}, ${stData?.state || ''})`;
    copyText = systems.length
      ? [
          location,
          `Matched systems: ${systems.length}`,
          `Lookup evidence: ${evidence}. Confirm address coverage with your utility.`,
          ...systems.map((system) => system.name + ' · ' + system.pwsid),
          `Health-based records: ${healthViolations}`,
          `Total records: ${totalViolations} (2021–2025)`,
          `Population reported served by matched systems: ${fmtInt(totalPop)}`,
        ].join('\n')
      : location + '\nNo municipal system match.';
    sidebar.property('inert', false).classed('visible', true).attr('aria-hidden', 'false');
    svg.classed('sidebar-open', true);
  }

  function renderPopulation(sidebar, census, muniFeature) {
    // Census demographic cards
    if (census) {
      const population = census.p23 > 0 ? census.p23 : census.p20;
      sidebar.select('.val-census-pop').text(population > 0 ? fmtInt(population) : '—');
      const growth = sidebar.select('.val-census-growth');
      if (census.p23 > 0 && census.p20 > 0) {
        const rate = Math.round(1000 * (census.p23 / census.p20 - 1)) / 10;
        const trend = rate > 0 ? 'trend-up' : rate < 0 ? 'trend-down' : 'trend-flat';
        growth.text('');
        growth
          .append('span')
          .attr('class', trend)
          .text((rate > 0 ? '+' : '') + rate + '%');
        growth.append('span').text(' · 2023 vs 2020');
      } else {
        growth.text(
          population > 0
            ? census.p23 > 0
              ? '2023 estimate'
              : '2020 population'
            : 'No population estimate available',
        );
      }
      sidebar
        .select('.val-census-density')
        .text(
          population > 0 && census.aland > 0
            ? fmtInt(Math.round(population / census.aland)) + '/mi²'
            : '—',
        );
      sidebar.select('.val-census-area').text(census.aland != null ? census.aland + ' sq mi land' : '—');
    } else {
      const fallbackPop = muniFeature.properties.POPULATION;
      sidebar.select('.val-census-pop').text(fallbackPop ? fmtInt(fallbackPop) : '—');
      sidebar
        .select('.val-census-growth')
        .text(fallbackPop ? 'Boundary estimate' : 'No population estimate available');
      sidebar.select('.val-census-density').text('—');
      sidebar.select('.val-census-area').text('—');
    }
  }
  function renderSystemChoices(sidebar, systems) {
    // Systems list items
    const container = sidebar.select('.muni-systems-container');
    container.selectAll('*').remove();

    if (systems.length === 0) {
      container
        .append('p')
        .attr('class', 'status')
        .text('Check the utility name or system ID on your water bill.');
    } else {
      const items = container
        .selectAll('.muni-system-item')
        .data(systems)
        .join('div')
        .attr('class', 'muni-system-item')
        .attr('aria-pressed', (system) => system.pwsid === selectedId)
        .attr('tabindex', 0)
        .attr('role', 'button')
        .on(
          'keydown',
          BTT.onActivate((event) => event.currentTarget.click()),
        )
        .on('click', (event, s) => {
          onSelect(s);
        });

      items.each(function (s) {
        const item = d3.select(this);
        const topRow = item.append('div').attr('class', 'muni-system-name');
        topRow.append('span').text(s.name);
        item
          .append('div')
          .attr('class', 'muni-system-meta')
          .text(
            s.city_served
              ? 'EPA city served · ' + s.city_served
              : 'Utility name match within this county',
          );
        const hv = +s.health_based_violations;
        topRow
          .append('span')
          .attr('class', hv > 0 ? 'health-count has-records' : 'health-count')
          .text(fmtInt(hv) + ' health-based');
        item
          .append('div')
          .attr('class', 'muni-system-meta')
          .text(`${s.pwsid} · ${fmtInt(s.population_served)} people · ${s.primary_source}`);
      });
    }
  }
  function hideSidebar() {
    copyText = '';
    sidebar.property('inert', true).classed('visible', false).attr('aria-hidden', 'true');
    svg.classed('sidebar-open', false);
  }

  d3.select('.val-copy')
    .property('disabled', !navigator.clipboard?.writeText)
    .on('click', async function () {
      if (!copyText) return;
      const label = d3.select('.val-copy .copy-label');
      try {
        await navigator.clipboard.writeText(copyText);
        label.text('Copied');
      } catch {
        label.text('Copy unavailable');
      }
      setTimeout(() => label.text('Copy Info'), 2000);
    });

  return { showMunicipalitySidebar, hideSidebar, updateSelectedSystem };
}
