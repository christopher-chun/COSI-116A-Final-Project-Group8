/* global d3, topojson */
// Reusable U.S. state map with zoom into counties (Mike Bostock's reusable chart pattern).
//
// States are drawn with d3.geoAlbersUsa (Alaska and Hawaii as insets) from the us-atlas TopoJSON.
// Color: % of the state's community water systems with a health-based violation, 2021-2025.
// Orange triangle: a water-system cyberattack was reported in the state in 2026 news coverage.
// Selecting a state zooms to it and shows its counties, colored with the same scale.
//
// Interaction:
//   click a state            -> select only that state and zoom to it
//   shift/cmd-click a state  -> add or remove it from the selection (zooms to fit all selected)
//   click empty space / Esc  -> clear the selection and zoom back out
//   scroll / drag            -> zoom and pan
//   hover / keyboard focus   -> tooltip with details on demand
// Every selection change is broadcast as dispatcher.call("selectionUpdated", this, [states]).

function stateMap() {
  // Defaults (overridable with the getter-setters below)
  const width = 975;
  const mapHeight = 610;
  const top = 64; // space reserved for the legend
  const height = mapHeight + top;
  let dispatcher;
  let countyData = new Map(); // county FIPS -> row of data/counties.csv
  let systemsByCounty = new Map(); 
  let selected = new Set();

  // Five ordered steps of one hue (light -> dark) for the share of systems with a violation.
  const thresholds = [10, 20, 30, 40];
  const blues = ["#cde2fb", "#86b6ef", "#3987e5", "#1c5cab", "#0d366b"];
  const noData = "#e8e8e8";
  const attackColor = "#eb6834";
  const color = d3.scaleThreshold().domain(thresholds).range(blues);
  const textColor = v => (color(v) === blues[3] || color(v) === blues[4]) ? "#ffffff" : "#0b0b0b";

  // Hand-tuned label nudges for states whose centroid sits awkwardly (e.g. Florida, Michigan, Louisiana)
  const nudges = { FL: [12, 6], MI: [10, 16], LA: [-8, 0], KY: [6, 2], VA: [6, 2], CA: [-8, 0], ID: [0, 12], MN: [-6, 0] };

  const fmtInt = d3.format(",");
  const fmtPeople = d3.format(".2~s");
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function pwsidList(countyFips, full = false, maxShown = 8) {
    const systems = systemsByCounty.get(countyFips);
    if (!systems || !systems.length) return "";
    // Health-based violators first, then by population served
    const sorted = systems.slice().sort((a, b) =>
      (b.healthBased > 0) - (a.healthBased > 0) || b.pop - a.pop);
    const shown = full ? sorted : sorted.slice(0, maxShown);
    const rest = sorted.length - shown.length;
    return `<div class="tt-pwsids">` +
      `<div class="tt-subhead">Water systems (PWSID) · ${fmtInt(sorted.length)}</div>` +
      `<div class="${full ? "tt-scroll" : ""}">` +
      shown.map(s =>
        `<div class="tt-pws${s.healthBased ? " hb" : ""}">` +
        `<code>${esc(s.pwsid)}</code><span>${esc(s.name)}</span>` +
        `<b>${s.healthBased ? s.healthBased + " health-based" : ""}</b></div>`
      ).join("") +
      `</div>` +
      (rest > 0 ? `<div class="tt-note">+ ${fmtInt(rest)} more. Click the county to see all.</div>` : "") +
      `</div>`;
}

  function chart(selector, data, us) {
    const byFips = new Map(data.map(d => [String(d.state_fips).padStart(2, "0"), d]));
    const byState = new Map(data.map(d => [d.state, d]));

    const projection = d3.geoAlbersUsa().scale(1300).translate([width / 2, mapHeight / 2]);
    const path = d3.geoPath(projection);

    const states = topojson.feature(us, us.objects.states).features
      .filter(f => byFips.has(f.id))
      .map(f => Object.assign(f, { data: byFips.get(f.id) }));
    const counties = topojson.feature(us, us.objects.counties).features
      .map(f => Object.assign(f, { state: f.id.slice(0, 2), data: countyData.get(f.id) }));

    const svg = d3.select(selector)
      .append("svg")
      .attr("viewBox", [0, 0, width, height].join(" "))
      .attr("preserveAspectRatio", "xMidYMid meet")
      .attr("role", "img")
      .attr("aria-label", "Map of U.S. states shaded by the share of community water systems with a health-based violation, 2021 to 2025")
      .classed("state-map", true);

    drawLegend(svg);

    const tooltip = d3.select("body").selectAll("div.vis-tooltip").data([null])
      .join("div").attr("class", "vis-tooltip").style("opacity", 0);

    let pinned = null; // FIPS of the county whose tooltip is pinned open

    function pinCounty(event, d) {
      pinned = d.id;
      tooltip.classed("pinned", true).html(countyTooltip(d, true))
        .transition().duration(0).style("opacity", 1);
      moveTooltip(event);
    }
    function unpin() {
      if (!pinned) return;
      pinned = null;
      tooltip.classed("pinned", false);
      hideTooltip();
    }

    // The zoom behavior lives on this group, so pointer positions are in map coordinates.
    const area = svg.append("g").attr("class", "map-area").attr("transform", `translate(0,${top})`);
    area.append("rect")
      .attr("class", "background")
      .attr("width", width)
      .attr("height", mapHeight)
      .attr("fill", "transparent")
      .on("click", () => setSelection(new Set()));

    // Keep zoomed shapes inside the map area (off the legend)
    const clipId = `map-clip-${Math.random().toString(36).slice(2, 8)}`;
    area.append("clipPath").attr("id", clipId)
      .append("rect").attr("width", width).attr("height", mapHeight);
    const g = area.append("g").attr("clip-path", `url(#${clipId})`).append("g");

    const countyPaths = g.append("g").attr("class", "counties")
      .selectAll("path")
      .data(counties)
      .join("path")
      .attr("d", path)
      .attr("fill", d => d.data ? color(d.data.pct_health_based) : noData)
      .on("mouseenter", (event, d) => { if (!pinned) showTooltip(event, countyTooltip(d)); })
      .on("mousemove", event => { if (!pinned) moveTooltip(event); })
      .on("mouseleave", () => { if (!pinned) hideTooltip(); })
      .on("click", (event, d) => {
        if (event.shiftKey || event.metaKey) { toggle(byFips.get(d.state).state, true); return; }
        pinCounty(event, d);
      });

    const statePaths = g.append("g").attr("class", "states")
      .selectAll("path")
      .data(states)
      .join("path")
      .attr("class", "state")
      .attr("d", path)
      .attr("fill", d => color(d.data.pct_health_based))
      .attr("tabindex", 0)
      .attr("role", "button")
      .attr("aria-label", d => `${d.data.state_name}: ${d.data.pct_health_based}% of systems had a health-based violation` +
        (d.data.attack_reported === "Yes" ? "; 2026 cyberattack reported" : ""))
      .on("mousedown", event => { if (event.shiftKey) event.preventDefault(); }) // no text selection on shift-click
      .on("click", (event, d) => toggle(d.data.state, event.shiftKey || event.metaKey))
      .on("keydown", (event, d) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(d.data.state, event.shiftKey); }
      })
      .on("mouseenter focus", (event, d) => showTooltip(event, stateTooltip(d.data)))
      .on("mousemove", event => moveTooltip(event))
      .on("mouseleave blur", hideTooltip);

    // State borders drawn on top so they stay crisp over the county layer
    g.append("path")
      .attr("class", "state-borders")
      .attr("d", path(topojson.mesh(us, us.objects.states, (a, b) => a !== b)));

    // Labels for states large enough to hold one
    const labels = g.append("g").attr("class", "state-labels")
      .selectAll("text")
      .data(states.filter(d => path.area(d) > 1400))
      .join("text")
      .attr("transform", d => `translate(${labelPoint(d)})`)
      .attr("fill", d => textColor(d.data.pct_health_based))
      .text(d => d.data.state);

    // Orange triangle for states with a reported 2026 attack, next to the label
    const triangle = d3.symbol(d3.symbolTriangle, 70);
    const attacks = g.append("g").attr("class", "attack-markers")
      .selectAll("path")
      .data(states.filter(d => d.data.attack_reported === "Yes"))
      .join("path")
      .attr("d", triangle)
      .attr("fill", attackColor)
      .attr("transform", d => `translate(${attackPoint(d, 1)})`);

    // ---- Zoom -------------------------------------------------------------------------------
    const zoom = d3.zoom()
      .scaleExtent([1, 12])
      .extent([[0, 0], [width, mapHeight]])
      .translateExtent([[0, 0], [width, mapHeight]])
      .on("zoom", ({ transform }) => {
        g.attr("transform", transform);
        const k = transform.k;
        labels.style("font-size", `${12 / k}px`).attr("transform", d => `translate(${labelPoint(d)})`);
        attacks.attr("transform", d => `translate(${attackPoint(d, k)}) scale(${1 / k})`);
      });
    area.call(zoom).on("dblclick.zoom", null);

    function zoomToSelection() {
      let transform = d3.zoomIdentity;
      if (selected.size) {
        const feats = states.filter(d => selected.has(d.data.state));
        const [[x0, y0], [x1, y1]] = path.bounds({ type: "FeatureCollection", features: feats });
        const k = Math.min(10, 0.85 / Math.max((x1 - x0) / width, (y1 - y0) / mapHeight));
        transform = d3.zoomIdentity
          .translate(width / 2, mapHeight / 2)
          .scale(k)
          .translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
      }
      area.transition().duration(750).call(zoom.transform, transform);
    }

    d3.select("body").on("keydown.statemap", event => {
      if (event.key === "Escape") { if (pinned) unpin(); else setSelection(new Set()); }
    });
    d3.select("body").on("click.unpin", event => {
      if (!event.target.closest(".vis-tooltip, .counties")) unpin();
    });

    // ---- Selection --------------------------------------------------------------------------
    function toggle(state, additive) {
      const next = additive ? new Set(selected) : new Set();
      if (selected.has(state) && (additive || selected.size === 1)) next.delete(state);
      else next.add(state);
      setSelection(next);
    }

    function setSelection(next, { broadcast = true } = {}) {
      unpin();
      selected = new Set(next);
      render();
      zoomToSelection();
      if (broadcast && dispatcher) dispatcher.call("selectionUpdated", chart, Array.from(selected));
    }

    function render() {
      const any = selected.size > 0;
      statePaths
        .classed("selected", d => selected.has(d.data.state))
        .classed("dimmed", d => any && !selected.has(d.data.state));
      // Counties replace the state fill for the selected states
      countyPaths.classed("visible", d => selected.has(byFips.get(d.state)?.state));
      labels.classed("hidden", d => selected.has(d.data.state));
      svg.select(".legend-county-note").classed("hidden", !any);
    }

    // Lets other views (e.g. the system search box) select states on the map without echoing
    chart.updateSelection = states => setSelection(states, { broadcast: false });
    // Used by the "Back to U.S. view" button
    chart.clearSelection = () => setSelection(new Set());

    // ---- Tooltips ---------------------------------------------------------------------------
    function stateTooltip(d) {
      return `<div class="tt-title">${d.state_name}</div>` +
        `<div class="tt-row"><span>Community water systems</span><b>${fmtInt(d.systems)}</b></div>` +
        `<div class="tt-row"><span>With a health-based violation</span><b>${d.pct_health_based}%</b></div>` +
        `<div class="tt-row"><span>With any violation</span><b>${d.pct_any_violation}%</b></div>` +
        `<div class="tt-row"><span>People served</span><b>${fmtPeople(d.population_served).replace("G", "B")}</b></div>` +
        (d.attack_reported === "Yes"
          ? `<div class="tt-attack"><span class="tt-swatch"></span>2026 attack reported: ${d.attack_note}</div>`
          : `<div class="tt-note">No 2026 attack in the news reports we compiled</div>`) +
        `<div class="tt-hint">Click to zoom in and filter the charts and search. Shift-click to compare states.</div>`;
    }

    function countyTooltip(f, full = false) {
      const st = byFips.get(f.state);
      const name = `${f.properties.name}${st ? ", " + st.state : ""}`;
      if (!f.data) {
        return `<div class="tt-title">${name}</div><div class="tt-note">No community water systems listed for this county</div>`;
      }
      const d = f.data;
      return `<div class="tt-title">${name}</div>` +
        `<div class="tt-row"><span>Systems serving this county</span><b>${fmtInt(d.systems)}</b></div>` +
        `<div class="tt-row"><span>With a health-based violation</span><b>${d.pct_health_based}%</b></div>` +
        `<div class="tt-row"><span>With any violation</span><b>${d.pct_any_violation}%</b></div>` +
        pwsidList(f.id, full) + 
        (d.systems < 5 ? `<div class="tt-note">Few systems here, so one violation changes the percent a lot.</div>` : "");
    }

    function showTooltip(event, html) {
      tooltip.html(html).transition().duration(100).style("opacity", 1);
      moveTooltip(event);
    }
    function hideTooltip() { tooltip.transition().duration(150).style("opacity", 0); }
    function moveTooltip(event) {
      // Keyboard focus has no pointer position: place the tooltip next to the shape instead
      let x = event.pageX, y = event.pageY;
      if (x === undefined) {
        const box = event.target.getBoundingClientRect();
        x = box.right + window.scrollX; y = box.top + window.scrollY;
      }
      tooltip.style("left", `${x + 14}px`).style("top", `${y + 14}px`);
    }

    // ---- Label positions --------------------------------------------------------------------
    function labelPoint(d) {
      const [x, y] = path.centroid(d);
      const [dx, dy] = nudges[d.data.state] || [0, 0];
      return [x + dx, y + dy];
    }
    function attackPoint(d, k) {
      const [x, y] = labelPoint(d);
      return [x + 18 / k, y - 4 / k];
    }

    render();
    return chart;
  }

  function drawLegend(svg) {
    const g = svg.append("g").attr("class", "legend").attr("transform", "translate(0,6)");
    g.append("text").attr("class", "legend-title").attr("y", 12)
      .text("Share of community water systems with a health-based violation, 2021–2025");
    const labels = ["under 10%", "10–20%", "20–30%", "30–40%", "40% or more"];
    const step = g.selectAll("g.step").data(blues).join("g")
      .attr("class", "step").attr("transform", (d, i) => `translate(${i * 92},22)`);
    step.append("rect").attr("width", 88).attr("height", 12).attr("rx", 2).attr("fill", d => d);
    step.append("text").attr("class", "legend-label").attr("y", 28).text((d, i) => labels[i]);

    const a = g.append("g").attr("transform", "translate(492,22)");
    a.append("path").attr("d", d3.symbol(d3.symbolTriangle, 90)).attr("transform", "translate(7,7)").attr("fill", attackColor);
    a.append("text").attr("class", "legend-label").attr("x", 20).attr("y", 11)
      .text("Cyberattack reported in 2026");

    g.append("text").attr("class", "legend-label legend-county-note hidden").attr("x", 492).attr("y", 50)
      .text("Zoomed in: counties use the same colors. Gray = no systems listed.");
  }

  // Getter-setters
  chart.selectionDispatcher = function (_) { if (!arguments.length) return dispatcher; dispatcher = _; return chart; };
  chart.countyData = function (_) { if (!arguments.length) return countyData; countyData = _; return chart; };
  chart.colorScale = function () { return color; };
  chart.systemsByCounty = function (_) { if (!arguments.length) return systemsByCounty; systemsByCounty = _; return chart; };

  return chart;
}
