/* global d3, topojson, BTT */
// Reusable U.S. state map with 3-tier drilldown: States -> Counties -> Municipalities (Mike Bostock's reusable chart pattern).
//
// States are drawn with d3.geoAlbersUsa (Alaska and Hawaii as insets) from the us-atlas TopoJSON.
// Color: % of the state's community water systems with a health-based violation, 2021-2025.
// Orange triangle: a water-system cyberattack was reported in the state in 2026 news coverage.
//
// Tier 1: U.S. National View (50 states)
// Tier 2: State View (Counties shaded by violation rate)
// Tier 3: County View (Municipal boundaries: Cities, Towns, Boroughs, Townships across 33,300+ municipalities)
// Interaction:
//   click a state            -> select only that state and zoom to it (reveals counties)
//   shift/cmd-click a state  -> add or remove it from the selection (zooms to fit all selected)
//   click a county           -> zoom to county bounding box and render municipal level
//   click a municipality     -> open Google Maps / Yelp style left sidebar with drinking water details
//   Ctrl+wheel / pinch       -> zoom the map; a plain wheel or one-finger swipe scrolls the page
//   zoom buttons (+ / - / ⟲) -> 1-click zoom navigation
//   breadcrumbs (US > State > County > Muni) -> 1-click navigation back up the hierarchy
//   click empty space / Esc  -> navigate back one level
// Every selection change is broadcast as dispatcher.call("selectionUpdated", this, [states]).

function stateMap() {
  // Defaults (overridable with the getter-setters below)
  const width = 975;
  const mapHeight = 610;
  const top = 64; // space reserved for the legend
  const height = mapHeight + top;
  let dispatcher;
  let filterDispatcher;
  let countyData = new Map(); // county FIPS -> row of data/counties.csv
  let systemsData = []; // array of all systems from data/systems.csv
  let systemsByCounty = new Map(); // county FIPS -> array of systems
  let munisData = null; // raw 33,300 municipalities dataset
  let allMunicipalities = []; // parsed array of municipality objects
  let munisByCounty = new Map(); // "STATE:county_clean" -> array of muni objects
  let munisById = new Map(); // GEOID -> muni object
  let munisByStateName = new Map(); // "STATE:basename" -> muni object
  let selected = new Set();
  let selectedCounty = null; // county feature currently zoomed into
  let selectedMuni = null; // municipality feature currently selected
  const muniCache = new Map(); // county FIPS -> GeoJSON Feature array
  const stateMuniPackCache = new Map(); // state FIPS -> Promise<GeoJSON Feature array>

  // Five ordered steps of one hue (light -> dark) for the share of systems with a violation.
  const color = BTT.blue;
  const blues = color.range();
  const noData = "var(--map-no-data)";
  const attackColor = "var(--map-incident)";
  const textColor = v => (color(v) === blues[3] || color(v) === blues[4]) ? "var(--map-light)" : "var(--map-dark)";

  // Hand-tuned label nudges for states whose centroid sits awkwardly (e.g. Florida, Michigan, Louisiana)
  const nudges = { FL: [12, 6], MI: [10, 16], LA: [-8, 0], KY: [6, 2], VA: [6, 2], CA: [-8, 0], ID: [0, 12], MN: [-6, 0] };

  const fmtInt = d3.format(",");
  const fmtPeople = d3.format(".2~s");
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function pwsidList(countyFips, full = false, maxShown = 8) {
    const fips = String(countyFips || "").padStart(5, "0");
    const systems = systemsByCounty.get(fips);
    if (!systems || !systems.length) return "";
    // Health-based violators first, then by population served
    const getHb = s => +(s.healthBased ?? s.health_based_violations) || 0;
    const getPop = s => +(s.pop ?? s.population_served) || 0;
    const sorted = systems.slice().sort((a, b) =>
      (getHb(b) > 0) - (getHb(a) > 0) || getPop(b) - getPop(a));
    const shown = full ? sorted : sorted.slice(0, maxShown);
    const rest = sorted.length - shown.length;
    return `<div class="tt-pwsids">` +
      `<div class="tt-subhead">Water systems (PWSID) · ${fmtInt(sorted.length)}</div>` +
      `<div class="${full ? "tt-scroll" : ""}">` +
      shown.map(s => {
        const hb = getHb(s);
        return `<div class="tt-pws${hb ? " hb" : ""}">` +
          `<code>${esc(s.pwsid)}</code><span>${esc(s.name)}</span>` +
          `<b>${hb ? hb + " health-based" : ""}</b></div>`;
      }).join("") +
      `</div>` +
      (rest > 0 ? `<div class="tt-note">+ ${fmtInt(rest)} more. Click the county to explore municipalities.</div>` : "") +
      `</div>`;
  }

  function indexSystems() {
    systemsByCounty = new Map();
    if (!systemsData || !systemsData.length) return;
    for (const system of systemsData) {
      if (!system.county_fips) continue;
      for (const fips of [system.county_fips, ...(system.additionalCounties || [])]) {
        if (!systemsByCounty.has(fips)) systemsByCounty.set(fips, []);
        systemsByCounty.get(fips).push(system);
      }
    }
  }

  function indexMunicipalities() {
    if (!munisData || !munisData.data) return;
    const cols = munisData.cols || [];
    allMunicipalities = munisData.data.map(row => {
      const obj = {};
      for (let i = 0; i < cols.length; i++) obj[cols[i]] = row[i];
      return obj;
    });

    munisByCounty = new Map();
    munisById = new Map();
    munisByStateName = new Map();

    for (const m of allMunicipalities) {

      if (m.id) munisById.set(String(m.id), m);
      const baseKey = `${m.state}:${getMuniBaseName(m.fullname || m.name)}`;
      if (!munisByStateName.has(baseKey)) munisByStateName.set(baseKey, []);
      munisByStateName.get(baseKey).push(m);

      const cClean = (m.county || "").replace(/\bcounty\b/i, "").trim().toLowerCase();
      const key = `${m.state}:${cClean}`;
      if (!munisByCounty.has(key)) munisByCounty.set(key, []);
      munisByCounty.get(key).push(m);
    }
  }

  function getMuniBaseName(name) {
    return (name || "").replace(/\b(charter township|township|town|city|borough|village|cdp|plantation|reservation)\b/gi, "").trim().toLowerCase();
  }

  function chart(selector, data, us) {
    const byFips = new Map(data.map(d => [String(d.state_fips).padStart(2, "0"), d]));
    const byState = new Map(data.map(d => [d.state, d]));

    const projection = d3.geoAlbersUsa().scale(1300).translate([width / 2, mapHeight / 2]);
    // Configure pointRadius so both Polygon boundaries and Point features render seamlessly
    const path = d3.geoPath(projection).pointRadius(d => {
      if (d && d.properties && d.properties.isPointFeature) {
        return Math.max(5, Math.min(16, Math.sqrt(d.properties.POPULATION || 1000) / 12));
      }
      return 5;
    });

    const states = topojson.feature(us, us.objects.states).features
      .filter(f => byFips.has(f.id))
      .map(f => Object.assign(f, { data: byFips.get(f.id) }));
    const counties = topojson.feature(us, us.objects.counties).features
      .map(f => Object.assign(f, { state: f.id.slice(0, 2), data: countyData.get(f.id) }));

    const svg = d3.select(selector)
      .append("svg")
      .attr("viewBox", [0, 0, width, height].join(" "))
      .attr("preserveAspectRatio", "xMidYMid meet")
      .attr("role", "group")
      .attr("aria-label", "Map of U.S. states shaded by the share of community water systems with a health-based violation, 2021 to 2025")
      .classed("state-map", true);

    drawLegend(svg);

    const tooltip = d3.select("body").selectAll("div.vis-tooltip").data([null])
      .join("div").attr("class", "vis-tooltip").attr("role", "tooltip").property("hidden", true);

    d3.select(window).on("resize.mapTooltip", hideTooltip);

    // The zoom behavior lives on this group, so pointer positions are in map coordinates.
    const area = svg.append("g").attr("class", "map-area").attr("transform", `translate(0,${top})`);
    area.append("rect")
      .attr("class", "background")
      .attr("width", width)
      .attr("height", mapHeight)
      .attr("fill", "transparent")
      .on("click", () => {
        if (selectedMuni) {
          clearMunicipality();
        } else if (selectedCounty) {
          clearCounty();
        } else {
          setSelection(new Set());
        }
      });

    // Keep zoomed shapes inside the map area (off the legend)
    const clipId = `map-clip-${Math.random().toString(36).slice(2, 8)}`;
    area.append("clipPath").attr("id", clipId)
      .append("rect").attr("width", width).attr("height", mapHeight);
    const g = area.append("g").attr("clip-path", `url(#${clipId})`).append("g");

    // 1. County polygon layer (Tier 2)
    const countyLayer = g.append("g").attr("class", "counties");
    const pathCache = new Map();
    const countiesByState = d3.group(counties, county => county.state);
    const stateBounds = states.map(feature => ({id:feature.id, bounds:path.bounds(feature)}));
    let countyScope;
    let countyPaths = countyLayer.selectAll("path");

    function countyPath(feature) {
      if (!pathCache.has(feature.id)) pathCache.set(feature.id, path(feature));
      return pathCache.get(feature.id);
    }

    function drawCountyScope(stateIds) {
      // Only change the DOM when crossing a zoom tier or changing states.
      const scope = stateIds.join(",");
      if (scope === countyScope) return;
      countyScope = scope;
      const visible = stateIds.flatMap(id => countiesByState.get(id) || []);
      countyPaths = countyLayer.selectAll("path").data(visible, d => d.id).join(
        enter => enter.append("path")
          .attr("data-fips", d => d.id)
          .attr("role", "button")
          .attr("aria-label", d => d.properties.name + " County")
          .on("keydown", (event, d) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectCounty(d); } })
          .attr("d", countyPath)
          .attr("fill", d => d.data ? color(d.data.pct_health_based) : noData)
          .on("mouseenter focus", (event, d) => {
            if (!selectedCounty) showTooltip(event, countyTooltip(d));
          })
          .on("mousemove", event => moveTooltip(event))
          .on("mouseleave blur", hideTooltip)
          .on("click", (event, d) => {
            event.stopPropagation();
            hideTooltip();
            if (event.shiftKey || event.metaKey) {
              const st = byFips.get(d.state);
              if (st) toggle(st.state, true);
              return;
            }
            // Drill down into this county!
            selectCounty(d);
          })
      ).classed("visible", true).attr("tabindex", 0);
    }

    // 2. Municipal boundary layer (Tier 3)
    const muniGroup = g.append("g").attr("class", "municipalities");
    const muniBeaconGroup = g.append("g").attr("class", "muni-beacon-group");

    // 3. State polygon layer (Tier 1)
    const statePaths = g.append("g").attr("class", "states")
      .selectAll("path")
      .data(states)
      .join("path")
      .attr("class", "state")
      .attr("data-state", d => d.data.state)
      .attr("data-fips", d => d.id)
      .attr("role", "button")
      .attr("d", path)
      .attr("fill", d => color(d.data.pct_health_based))
      .attr("tabindex", 0)
      .attr("role", "button")
      .attr("aria-label", d => `${d.data.state_name}: ${d.data.pct_health_based}% of systems had a health-based violation` +
        (d.data.attack_reported === "Yes" ? "; 2026 cyberattack reported" : ""))
      .on("mousedown", event => { if (event.shiftKey) event.preventDefault(); })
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

    // Keep the anchor in map coordinates. Only the icon size is compensated for zoom.
    const triangle = d3.symbol(d3.symbolTriangle, 70);
    const markerStates = statePaths.filter(d => d.data.attack_reported === "Yes");
    const anchors = new Map();
    markerStates.each(function(feature) {
      anchors.set(feature, stateMarkerAnchor(this, feature));
    });
    const attacks = g.append("g").attr("class", "attack-markers")
      .selectAll("g").data(markerStates.data()).join("g")
      .attr("transform", d => `translate(${anchors.get(d)})`)
      .append("path").attr("d", triangle).attr("fill", attackColor)
      .attr("aria-label", d => `2026 state-level report: ${d.data.state_name}`);

    // ---- Zoom with Semantic Levels (States -> Counties -> Municipalities) -------------------
    const maxCityZoom = 1024;
    const zoom = d3.zoom()
      .filter(event => {
        // Trackpads report a pinch as a wheel event with Ctrl pressed.
        if (event.type === "wheel") return event.ctrlKey;
        if (event.type === "touchstart") return event.touches.length >= 2;
        return !event.ctrlKey && !event.button;
      })
      .scaleExtent([1, maxCityZoom])
      .extent([[0, 0], [width, mapHeight]])
      .translateExtent([[0, 0], [width, mapHeight]])
      .on("zoom", ({ transform }) => {
        g.attr("transform", transform);
        const k = transform.k;
        labels.style("font-size", `${12 / k}px`);
        attacks.attr("transform", `scale(${1 / k})`);

        // Update zoom badge
        d3.select(".map-zoom-level-badge .zoom-val").text(`${k.toFixed(1)}x`);

        // Scale pins and radar beacon dynamically so they stay crisp at any zoom
        updatePinScale(k);
        updateBeaconScale(k);

        // Semantic zoom on scroll:
        // When zooming in without an explicit state click (k >= 2.5), reveal counties!
        g.classed("semantic-counties", selected.size === 0 && k >= 2.5);
        if (selected.size === 0) {
          const [[x0,y0],[x1,y1]] = [transform.invert([0,0]), transform.invert([width,mapHeight])];
          const visible = k < 2.5 ? [] : stateBounds.filter(({bounds:[min,max]}) =>
            max[0] >= x0 && min[0] <= x1 && max[1] >= y0 && min[1] <= y1);
          drawCountyScope(visible.map(state => state.id));
          statePaths.classed("dimmed", k >= 2.5);
        }
      });

    function updatePinScale(k) {
      const pinScale = 1.6 / k;
      muniGroup.selectAll(".muni-pin-marker")
        .attr("transform", function(d) {
          if (!d || !d.geometry || !d.geometry.coordinates) return "translate(-999, -999)";
          const coords = projection(d.geometry.coordinates);
          if (!coords) return "translate(-999, -999)";
          return `translate(${coords[0]}, ${coords[1]}) scale(${pinScale})`;
        });
    }

    function updateBeaconScale(k) {
      const beacon = muniBeaconGroup.select(".muni-radar-beacon");
      if (beacon.empty()) return;
      const cx = beacon.attr("data-cx");
      const cy = beacon.attr("data-cy");
      if (cx != null && cy != null) {
        beacon.attr("transform", `translate(${cx}, ${cy}) scale(${1 / k})`);
      }
    }

    area.call(zoom);

    // Double-click zooms in smoothly around the clicked point
    area.on("dblclick.zoom", event => {
      event.preventDefault();
      const [mx, my] = d3.pointer(event, area.node());
      area.transition().duration(400).call(zoom.scaleBy, 2, [mx, my]);
    });

    // Wire floating zoom controls (+, -, reset)
    d3.select("#map-zoom-in").on("click", () => {
      area.transition().duration(350).call(zoom.scaleBy, 1.6);
    });
    d3.select("#map-zoom-out").on("click", () => {
      area.transition().duration(350).call(zoom.scaleBy, 0.625);
    });
    d3.select("#map-zoom-reset").on("click", () => {
      chart.clearSelection();
    });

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
      area.transition().duration(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 380).call(zoom.transform, transform);
    }

    function zoomToCounty(countyFeature) {
      const [[x0, y0], [x1, y1]] = path.bounds(countyFeature);
      const dx = x1 - x0, dy = y1 - y0;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const k = Math.min(50, Math.max(1, 0.70 / Math.max(dx / width, dy / mapHeight)));
      // Translate slightly to the right (width * 0.58) so the county isn't obscured by the left sidebar
      const targetX = width * 0.58;
      const targetY = mapHeight * 0.5;
      const transform = d3.zoomIdentity.translate(targetX, targetY).scale(k).translate(-cx, -cy);
      area.transition().duration(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 420).call(zoom.transform, transform);
    }

    function zoomToMuni(muniFeature) {
      let cx, cy, k;
      if (muniFeature.geometry && muniFeature.geometry.type === "Point") {
        const coords = projection(muniFeature.geometry.coordinates);
        if (!coords) return;
        cx = coords[0];
        cy = coords[1];
        k = 90;
      } else {
        const bounds = path.bounds(muniFeature);
        if (!bounds || isNaN(bounds[0][0])) return;
        const [[x0, y0], [x1, y1]] = bounds;
        const dx = x1 - x0;
        const dy = y1 - y0;
        cx = (x0 + x1) / 2;
        cy = (y0 + y1) / 2;
        k = Math.min(maxCityZoom, Math.max(1, 0.45 / Math.max(dx / width, dy / mapHeight)));
      }
      // Center municipality in visible area to the right of the 330px left sidebar
      const targetX = width * (window.matchMedia("(max-width:580px)").matches ? 0.5 : 0.70);
      const targetY = mapHeight * 0.50;
      const transform = d3.zoomIdentity.translate(targetX, targetY).scale(k).translate(-cx, -cy);
      area.transition().duration(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 420).ease(d3.easeCubicInOut).call(zoom.transform, transform);
    }

    // Keyboard navigation: Escape key backs up one level (Muni -> County -> State -> US)
    d3.select("body").on("keydown.statemap", event => {
      if (event.key === "Escape") {
        if (selectedMuni) {
          clearMunicipality();
        } else if (selectedCounty) {
          clearCounty();
        } else {
          setSelection(new Set());
        }
      }
    });

    // ---- Selection & Navigation -------------------------------------------------------------
    function toggle(state, additive) {
      const next = additive ? new Set(selected) : new Set();
      if (selected.has(state) && (additive || selected.size === 1)) next.delete(state);
      else next.add(state);
      setSelection(next);
    }

    function setSelection(next, { broadcast = true } = {}) {
      const nextArr = Array.from(next).sort();
      const currArr = Array.from(selected).sort();
      const isSame = nextArr.length === currArr.length && nextArr.every((v, i) => v === currArr[i]);
      if (isSame && selected.size > 0) {
        return; // States haven't changed; preserve active county and municipal drilldown
      }

      selected = new Set(next);
      // Prefetch state municipal boundary packs as soon as states are selected
      selected.forEach(stAbbr => {
        const stRow = byState.get(stAbbr);
        if (stRow) loadStateMuniPack(String(stRow.state_fips).padStart(2, "0"));
      });
      clearCounty({ retainZoom: true });
      render();
      zoomToSelection();
      updateBreadcrumbs();
      if (broadcast && dispatcher) dispatcher.call("selectionUpdated", chart, Array.from(selected));
    }

    function render() {
      const directory = d3.select("#county-directory");
      directory.property("hidden", !selectedCounty);
      d3.select("#municipal-key").property("hidden", !selectedCounty);
      svg.classed("county-open", Boolean(selectedCounty));
      if (selectedCounty) {
        const rows = systemsByCounty.get(String(selectedCounty.id).padStart(5, "0")) || [];
        directory.select("summary").text(selectedCounty.properties.name + " County · " + fmtInt(rows.length) + " indexed systems");
        directory.select(".county-systems").selectAll("button").data(rows, row => row.pwsid).join("button")
          .attr("type", "button").text(row => row.name + " · " + row.pwsid)
          .on("click", (event, row) => {
            filterDispatcher.call("filterChanged", chart, { states: [row.state], pwsid: row.pwsid });
            document.querySelector("#history").scrollIntoView();
          });
      } else {
        directory.property("open", false);
      }
      const any = selected.size > 0;
      statePaths
        .classed("selected", d => selected.has(d.data.state))
        .classed("dimmed", d => any && !selected.has(d.data.state));
      // Counties replace the state fill for the selected states
      drawCountyScope(states.filter(d => selected.has(d.data.state)).map(d => d.id));
      countyPaths
        .classed("selected-county", d => selectedCounty && d.id === selectedCounty.id)
        .classed("dimmed", d => selectedCounty && d.id !== selectedCounty.id);
      labels.classed("hidden", d => selected.has(d.data.state));
      svg.select(".legend-county-note").classed("hidden", !any);
    }

    // ---- 3-Tier Drilldown Logic: County & Municipality --------------------------------------
    let navigationVersion = 0;
    function selectCounty(countyFeature, target = null) {
      // A county can also be reached by wheel or button zoom before a state click.
      const state = byFips.get(countyFeature.state);
      if (state && !selected.has(state.state)) setSelection(new Set([state.state]));
      const version = ++navigationVersion;
      d3.select("#map-progress").text("Loading municipalities…");
      selectedCounty = countyFeature;
      selectedMuni = null;
      muniGroup.selectAll("*").remove();
      muniBeaconGroup.selectAll("*").remove();
      hideSidebar();
      render();
      zoomToCounty(countyFeature);
      updateBreadcrumbs();

      const countyFips = String(countyFeature.id).padStart(5, "0");
      return loadMunicipalities(countyFips, countyFeature).then(features => {
        if (version !== navigationVersion || selectedCounty !== countyFeature) return;
        d3.select("#map-progress").text("");
        let city = target && matchPlace(features, target);
        if (!city && target?.coordinates && projection(target.coordinates)) {
          // Some county packs lack the municipality polygon. Use its gazetteer point.
          city = {type:"Feature", id:target.id, properties:{
            NAME:target.fullname, BASENAME:target.name, TYPE:target.type,
            STATE:target.state, COUNTY:target.county, isPointFeature:true
          }, geometry:{type:"Point", coordinates:target.coordinates}};
          features = [...features, city];
        }
        renderMunicipalities(features, countyFeature);
        if (!features.length) d3.select("#map-progress").text("Municipal boundaries are unavailable here. Use the county directory to explore systems.");
        if (!target) return;
        if (city) selectMunicipality(city, countyFeature, false);
        else d3.select("#selection-status").text(`Showing ${countyFeature.properties.name} County. No unique municipal boundary matched ${target.name}.`);
      });
    }

    function clearCounty({ retainZoom = false } = {}) {
      clearMunicipality();
      selectedCounty = null;
      muniGroup.selectAll("*").remove();
      muniBeaconGroup.selectAll("*").remove();
      render();
      updateBreadcrumbs();
      if (!retainZoom && selected.size) zoomToSelection();
    }

    function clearMunicipality() {
      d3.select("#map-progress").text("");
      navigationVersion++;
      hideTooltip();
      selectedMuni = null;
      hideSidebar();
      muniBeaconGroup.selectAll("*").remove();
      muniGroup.selectAll(".muni-poly")
        .classed("selected-muni", false)
        .attr("fill-opacity", 0.55)
        .attr("stroke", "var(--boundary-line)")
        .attr("stroke-width", 1.2);
      muniGroup.selectAll(".muni-pin-marker").classed("selected-muni", false);
      updateBreadcrumbs();
      if (selectedCounty) {
        zoomToCounty(selectedCounty);
      }
    }

    function loadStateMuniPack(stateFips) {
      if (stateMuniPackCache.has(stateFips)) return stateMuniPackCache.get(stateFips);
      const promise = fetch(`data/geo/muni_states/${stateFips}.json`)
        .then(res => (res.ok ? res.json() : null))
        .then(data => (data && Array.isArray(data.features) ? data.features : []))
        .catch(() => []);
      stateMuniPackCache.set(stateFips, promise);
      return promise;
    }

    async function loadMunicipalities(fips, countyFeature) {
      if (muniCache.has(fips)) return muniCache.get(fips);

      // 1. Load nationwide pre-generated state municipal boundary pack
      const stateFips = fips.slice(0, 2);
      const stateFeatures = await loadStateMuniPack(stateFips);
      const polyFeats = filterFeaturesForCounty(stateFeatures, fips);
      if (polyFeats.length > 0) {
        muniCache.set(fips, polyFeats);
        return polyFeats;
      }

      // 2. Fallback: 33,300 municipalities point dataset for all 50 states
      const st = byFips.get(countyFeature.state);
      const cNameClean = (countyFeature.properties.name || "").replace(/\bcounty\b/i, "").trim().toLowerCase();
      const key = `${st ? st.state : ""}:${cNameClean}`;
      const munis = munisByCounty.get(key) || [];

      if (munis.length > 0) {
        const feats = munis.map(m => ({
          type: "Feature",
          id: m.id,
          properties: {
            NAME: m.fullname || m.name,
            BASENAME: m.name,
            TYPE: m.type,
            POPULATION: m.p23 || m.p20,
            DENSITY: m.density,
            COUNTY: m.county,
            STATE: m.state,
            lat: m.lat,
            lon: m.lon,
            isPointFeature: true
          },
          geometry: {
            type: "Point",
            coordinates: [m.lon, m.lat]
          }
        }));
        muniCache.set(fips, feats);
        return feats;
      }

      // The county directory remains available when no place geometry exists.
      return [];
    }

    function filterFeaturesForCounty(features, fips) {
      return features.filter(f => {
        if (!f || !f.properties) return false;
        const counties = f.properties.COUNTIES;
        if (Array.isArray(counties)) return counties.includes(fips);
        const geoid = f.properties.GEOID || f.properties.GEOID_VINTAGE || "";
        if (geoid.length === 10) return geoid.startsWith(fips);
        return true;
      });
    }

    const municipalSystems = new WeakMap();
    function indexMunicipalSystems(features, fips) {
      const byFirstWord = d3.group(features, feature =>
        normalize(feature.properties.BASENAME || feature.properties.NAME).split(" ")[0]);
      for (const feature of features) {
        const key = fips + ":" + normalize(feature.properties.NAME);
        municipalSystems.set(feature, [...(systemsByReportedPlace.get(key) || [])]);
      }
      for (const system of systemsByCounty.get(fips) || []) {
        // Name-only municipal matching uses the primary county. A secondary county alone
        // identifies neither a particular town nor an address served by the utility.
        if (system.city_served || system.county_fips !== fips) continue;
        const words = new Set(normalize(system.name).split(" "));
        const candidates = [...words].flatMap(word => byFirstWord.get(word) || []);
        const place = matchPlace(candidates, system);
        if (place) municipalSystems.get(place).push(system);
      }
    }

    function getSystemsForMuni(feature) {
      return municipalSystems.get(feature) || [];
    }

    function municipalClass(feature) {
      const rows = getSystemsForMuni(feature);
      if (!rows.length) return "muni-unmatched";
      if (rows.some(row => +row.health_based_violations > 0)) return "muni-health";
      if (rows.some(row => +row.violations > 0)) return "muni-other";
      return "muni-zero";
    }

    function renderMunicipalities(features, countyFeature) {
      muniGroup.selectAll("*").remove();
      if (!features || !features.length) return;

      const fips = String(countyFeature.id).padStart(5, "0");

      indexMunicipalSystems(features, fips);
      const polyFeatures = features.filter(f => !f.properties || !f.properties.isPointFeature);
      const pointFeatures = features.filter(f => f.properties && f.properties.isPointFeature);

      // 1. Render true geographic boundary OUTLINES (like state and county layers!)
      if (polyFeatures.length > 0) {
        const polyGroup = muniGroup.append("g").attr("class", "muni-polygons");
        polyGroup.selectAll("path")
          .data(polyFeatures, d => d.properties.GEOID || d.properties.NAME)
          .join("path")
          .attr("class", d => "muni-path muni-poly " + municipalClass(d))
          .attr("d", path)
          .attr("fill-opacity", 0.52)
          .attr("stroke", "var(--boundary-outline)")
          .attr("stroke-width", 1.1)
          .attr("vector-effect", "non-scaling-stroke")
          .attr("tabindex", 0)
          .attr("role", "button")
          .attr("aria-label", d => d.properties.NAME)
          .on("mouseenter focus", (event, d) => {
            d3.select(event.currentTarget)
              .attr("fill-opacity", 0.85)
              .attr("stroke", "var(--boundary-selected)")
              .attr("stroke-width", 2.5);
            showTooltip(event, muniTooltip(d, countyFeature));
          })
          .on("mousemove", event => moveTooltip(event))
          .on("mouseleave blur", (event, d) => {
            if (selectedMuni !== d) {
              d3.select(event.currentTarget)
                .attr("fill-opacity", 0.55)
                .attr("stroke", "var(--boundary-line)")
                .attr("stroke-width", 1.2);
            }
            hideTooltip();
          })
          .on("click", (event, d) => {
            event.stopPropagation();
            hideTooltip();
            selectMunicipality(d, countyFeature);
          })
          .on("keydown", (event, d) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              hideTooltip();
              selectMunicipality(d, countyFeature);
            }
          });
      }

      // Gazetteer points can supplement a partially available county boundary pack.
      if (pointFeatures.length > 0) {
        const pinGroup = muniGroup.append("g").attr("class", "muni-pins");
        const currentK = d3.zoomTransform(area.node()).k;
        const pinScale = 1.6 / currentK;

        const pinMarkers = pinGroup.selectAll("g.muni-pin-marker")
          .data(pointFeatures, d => d.id || d.properties.NAME)
          .join("g")
          .attr("class", "muni-pin-marker")
          .attr("transform", d => {
            const coords = projection(d.geometry.coordinates);
            if (!coords) return "translate(-999, -999)";
            return `translate(${coords[0]}, ${coords[1]}) scale(${pinScale})`;
          })
          .attr("tabindex", 0)
          .attr("role", "button")
          .attr("aria-label", d => d.properties.NAME)
          .on("mouseenter focus", (event, d) => {
            d3.select(event.currentTarget).select(".pin-body").attr("stroke", "var(--pin-highlight)").attr("stroke-width", 2.2);
            showTooltip(event, muniTooltip(d, countyFeature));
          })
          .on("mousemove", event => moveTooltip(event))
          .on("mouseleave blur", (event, d) => {
            if (selectedMuni !== d) {
              d3.select(event.currentTarget).select(".pin-body").attr("stroke", "var(--map-light)").attr("stroke-width", 1.2);
            }
            hideTooltip();
          })
          .on("click", (event, d) => {
            event.stopPropagation();
            hideTooltip();
            selectMunicipality(d, countyFeature);
          })
          .on("keydown", (event, d) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              hideTooltip();
              selectMunicipality(d, countyFeature);
            }
          });

        // Drop shadow on ground
        pinMarkers.append("ellipse")
          .attr("cx", 0).attr("cy", 1)
          .attr("rx", 3.5).attr("ry", 1.5)
          .attr("fill", "rgba(0, 0, 0, 0.4)");

        // Teardrop map pin icon pointing down at (0, 0)
        pinMarkers.append("path")
          .attr("class", d => "pin-body " + municipalClass(d))
          .attr("d", "M 0 0 C -3 -3 -5 -6 -5 -9 A 5 5 0 1 1 5 -9 C 5 -6 3 -3 0 0 Z")
          .attr("stroke", "var(--map-light)")
          .attr("stroke-width", 1.2);

        // White inner circle dot
        pinMarkers.append("circle")
          .attr("cx", 0).attr("cy", -9)
          .attr("r", 1.8)
          .attr("fill", "var(--map-light)");
      }
    }

    function findCensusMuni(muniFeature, countyFeature) {
      const geoid = muniFeature.properties.GEOID || muniFeature.id;
      if (geoid && munisById.has(String(geoid))) return munisById.get(String(geoid));
      const st = byFips.get(countyFeature.state);
      const stAbbr = muniFeature.properties.STATE || (st ? st.state : "");
      const muniName = muniFeature.properties.NAME || muniFeature.properties.BASENAME || "";
      const base = getMuniBaseName(muniName);
      if (stAbbr && base) {
        const byName = munisByStateName.get(`${stAbbr}:${base}`);
        if (byName?.length === 1) return byName[0];
        const local = byName?.filter(m => countyKey(m.county) === countyKey(countyFeature.properties.name));
        if (local?.length === 1) return local[0];
      }
      return null;
    }

    function renderBeaconForMuni(muniFeature) {
      muniBeaconGroup.selectAll("*").remove();
      let cx, cy;
      if (muniFeature.geometry && muniFeature.geometry.type === "Point") {
        const coords = projection(muniFeature.geometry.coordinates);
        if (!coords) return;
        [cx, cy] = coords;
      } else {
        const centroid = path.centroid(muniFeature);
        if (!centroid || isNaN(centroid[0]) || isNaN(centroid[1])) return;
        [cx, cy] = centroid;
      }
      const k = d3.zoomTransform(area.node()).k || 1;
      const beacon = muniBeaconGroup.append("g")
        .attr("class", "muni-radar-beacon")
        .attr("data-cx", cx)
        .attr("data-cy", cy)
        .attr("transform", `translate(${cx}, ${cy}) scale(${1 / k})`);
      beacon.append("circle").attr("class", "beacon-pulse").attr("r", 8);
      beacon.append("circle").attr("class", "beacon-core").attr("r", 3.5);
    }

    function selectMunicipality(muniFeature, countyFeature, broadcast = true) {
      navigationVersion++;
      hideTooltip();
      selectedMuni = muniFeature;

      muniGroup.selectAll(".muni-poly")
        .classed("selected-muni", d => d === muniFeature)
        .attr("fill-opacity", d => d === muniFeature ? 0.95 : 0.45)
        .attr("stroke", d => d === muniFeature ? "var(--boundary-selected)" : "var(--boundary-line)")
        .attr("stroke-width", d => d === muniFeature ? 2.5 : 1.2);

      muniGroup.selectAll(".muni-pin-marker")
        .classed("selected-muni", d => d === muniFeature);

      zoomToMuni(muniFeature);
      renderBeaconForMuni(muniFeature);
      updateBreadcrumbs();
      showMunicipalitySidebar(muniFeature, countyFeature);

      // Dispatch filter event to link with other dashboard components
      if (broadcast && filterDispatcher) {
        filterDispatcher.call("filterChanged", chart, { states: Array.from(selected) });
      }
    }

    // ---- Google Maps / Yelp Style Municipality Details Sidebar -----------------------------
    function showMunicipalitySidebar(muniFeature, countyFeature) {
      const sidebar = d3.select("#municipality-sidebar");
      if (sidebar.empty()) return;

      const stData = byFips.get(countyFeature.state);
      const muniName = muniFeature.properties.NAME || muniFeature.properties.BASENAME || "Municipality";
      const systems = getSystemsForMuni(muniFeature);
      const census = findCensusMuni(muniFeature, countyFeature);

      const healthViolations = d3.sum(systems, s => +s.health_based_violations);
      const totalViolations = d3.sum(systems, s => +s.violations);
      const totalPop = d3.sum(systems, s => +s.population_served);

      sidebar.select(".muni-name").text(muniName);
      const typeLabel = muniFeature.properties.TYPE || (census && census.type) ||
        (/\b(township|city|town|borough|village|cdp)\b/i.exec(muniName)?.[1] || "Municipality");
      sidebar.select(".muni-type-tag").text(typeLabel);
      sidebar.select(".muni-geo").text(`${countyFeature.properties.name} County, ${stData ? stData.state_name : countyFeature.state}`);

      sidebar.select(".val-systems").text(fmtInt(systems.length));
      sidebar.select(".val-pop").text(systems.length ? `${fmtInt(totalPop)} reported served` : "See county directory");
      sidebar.select(".val-health-violations").text(systems.length ? fmtInt(healthViolations) : "—");
      sidebar.select(".val-total-violations").text(systems.length ? `${fmtInt(totalViolations)} total records` : "No municipal match");

      // Census demographic cards
      if (census) {
        const population = census.p23 > 0 ? census.p23 : census.p20;
        sidebar.select(".val-census-pop").text(population > 0 ? fmtInt(population) : "—");
        const growth = sidebar.select(".val-census-growth");
        if (census.p23 > 0 && census.p20 > 0 && Number.isFinite(census.growth)) {
          const rate = census.growth;
          const trend = rate > 0 ? "trend-up" : rate < 0 ? "trend-down" : "trend-flat";
          growth.text("");
          growth.append("span").attr("class", trend).text((rate > 0 ? "+" : "") + rate + "%");
          growth.append("span").text(" vs 2020");
        } else {
          growth.text(population > 0 ? (census.p23 > 0 ? "2023 estimate" : "2020 population") : "No population estimate available");
        }
        sidebar.select(".val-census-density").text(census.density > 0 ? fmtInt(Math.round(census.density)) + "/mi²" : "—");
        sidebar.select(".val-census-area").text(census.aland != null ? census.aland + " sq mi land" : "—");
      } else {
        const fallbackPop = muniFeature.properties.POPULATION;
        sidebar.select(".val-census-pop").text(fallbackPop ? fmtInt(fallbackPop) : "—");
        sidebar.select(".val-census-growth").text("Census 2023 boundary");
        sidebar.select(".val-census-density").text("—");
        sidebar.select(".val-census-area").text("—");
      }

      sidebar.select(".lookup-note").text(systems.length
        ? "Matches use the EPA city served or a place name in the utility label. Confirm service at an address with your utility."
        : "No system could be linked to this municipality. The county directory below the map lists other possible utilities.");
      // Systems list items
      const container = sidebar.select(".muni-systems-container");
      container.selectAll("*").remove();

      if (systems.length === 0) {
        container.append("p").attr("class", "status")
          .text("Check the utility name or system ID on your water bill.");
      } else {
        const items = container.selectAll(".muni-system-item")
          .data(systems)
          .join("div")
          .attr("class", "muni-system-item")
          .attr("aria-pressed", "false")
          .attr("tabindex", 0)
          .attr("role", "button")
          .on("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.currentTarget.click(); } })
          .on("click", (event, s) => {
            container.selectAll(".muni-system-item").attr("aria-pressed", "false");
            d3.select(event.currentTarget).attr("aria-pressed", "true");
            if (filterDispatcher) {
              filterDispatcher.call("filterChanged", chart, { states: [s.state], pwsid: s.pwsid });
            }
          });

        items.each(function(s) {
          const item = d3.select(this);
          const topRow = item.append("div").attr("class", "muni-system-name");
          topRow.append("span").text(s.name);
          const hv = +s.health_based_violations;
          topRow.append("span").attr("class", hv > 0 ? "health-count has-records" : "health-count")
            .text(fmtInt(hv) + " health-based");
          item.append("div").attr("class", "muni-system-meta")
            .text(`${s.pwsid} · ${fmtInt(s.population_served)} people · ${s.primary_source}`);
        });
      }

      sidebar.property("inert", false).classed("visible", true).attr("aria-hidden", "false");
      svg.classed("sidebar-open", true);
    }

    function hideSidebar() {
      const sidebar = d3.select("#municipality-sidebar");
      sidebar.property("inert", true).classed("visible", false).attr("aria-hidden", "true");
      svg.classed("sidebar-open", false);
    }

    // Wire sidebar action buttons
    d3.select(".muni-sidebar-close").on("click", clearMunicipality);
    d3.select(".val-zoom-county").on("click", clearMunicipality);
    d3.select(".val-zoom-state").on("click", clearCounty);
    d3.select(".val-copy").property("disabled", !navigator.clipboard?.writeText).on("click", async function() {
      if (!selectedMuni || !selectedCounty) return;
      const stData = byFips.get(selectedCounty.state);
      const muniName = selectedMuni.properties.NAME || selectedMuni.properties.BASENAME || "Municipality";
      const systems = getSystemsForMuni(selectedMuni);
      const location = `${muniName} (${selectedCounty.properties.name}, ${stData?.state || ""})`;
      const text = systems.length ? [
        location, `Matched systems: ${systems.length}`,
        `Health-based records: ${d3.sum(systems, s => +s.health_based_violations)}`,
        `Total records: ${d3.sum(systems, s => +s.violations)} (2021–2025)`,
        `Population reported served by matched systems: ${fmtInt(d3.sum(systems, s => +s.population_served))}`
      ].join("\n") : location + "\nNo municipal system match.";
      const label = d3.select(".val-copy .copy-label");
      try {
        await navigator.clipboard.writeText(text);
        label.text("Copied");
      } catch {
        label.text("Copy unavailable");
      }
      setTimeout(() => label.text("Copy Info"), 2000);
    });

    // ---- Breadcrumb Hierarchy Controller ----------------------------------------------------
    function updateBreadcrumbs() {
      const breadcrumbs = d3.select("#map-breadcrumbs");
      if (breadcrumbs.empty()) return;

      const crumbUS = breadcrumbs.select(".crumb-us");
      const crumbState = breadcrumbs.select(".crumb-state");
      const crumbCounty = breadcrumbs.select(".crumb-county");
      const crumbMuni = breadcrumbs.select(".crumb-muni");
      const seps = breadcrumbs.selectAll(".crumb-sep");

      const stateName = selected.size === 1 ? Array.from(selected)[0] : null;
      const stData = stateName ? byState.get(stateName) : null;

      if (!stateName) {
        // Tier 1: National
        crumbUS.classed("active", true);
        crumbState.style("display", "none").classed("active", false);
        crumbCounty.style("display", "none").classed("active", false);
        crumbMuni.style("display", "none").classed("active", false);
        seps.style("display", "none");
      } else if (!selectedCounty) {
        // Tier 2: State
        crumbUS.classed("active", false);
        seps.nodes()[0] && (seps.nodes()[0].style.display = "inline");
        crumbState.style("display", "inline").classed("active", true).text(stData ? stData.state_name : stateName);
        seps.nodes()[1] && (seps.nodes()[1].style.display = "none");
        crumbCounty.style("display", "none").classed("active", false);
        seps.nodes()[2] && (seps.nodes()[2].style.display = "none");
        crumbMuni.style("display", "none").classed("active", false);
      } else if (!selectedMuni) {
        // Tier 3: County
        crumbUS.classed("active", false);
        seps.nodes()[0] && (seps.nodes()[0].style.display = "inline");
        crumbState.style("display", "inline").classed("active", false).text(stData ? stData.state_name : stateName);
        seps.nodes()[1] && (seps.nodes()[1].style.display = "inline");
        crumbCounty.style("display", "inline").classed("active", true).text(`${selectedCounty.properties.name} County`);
        seps.nodes()[2] && (seps.nodes()[2].style.display = "none");
        crumbMuni.style("display", "none").classed("active", false);
      } else {
        // Tier 4: Municipality
        crumbUS.classed("active", false);
        seps.nodes()[0] && (seps.nodes()[0].style.display = "inline");
        crumbState.style("display", "inline").classed("active", false).text(stData ? stData.state_name : stateName);
        seps.nodes()[1] && (seps.nodes()[1].style.display = "inline");
        crumbCounty.style("display", "inline").classed("active", false).text(`${selectedCounty.properties.name} County`);
        seps.nodes()[2] && (seps.nodes()[2].style.display = "inline");
        crumbMuni.style("display", "inline").classed("active", true).text(selectedMuni.properties.NAME || selectedMuni.properties.BASENAME || "Municipality");
      }
    }

    // Breadcrumb clicks
    d3.selectAll("#map-breadcrumbs [role=button]").on("keydown", function(event) {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); this.click(); }
    });
    d3.select("#map-breadcrumbs .crumb-us").on("click", () => chart.clearSelection());
    d3.select("#map-breadcrumbs .crumb-state").on("click", () => clearCounty());
    d3.select("#map-breadcrumbs .crumb-county").on("click", () => clearMunicipality());

    // Resolve within the selected county. A water system's county-index point
    // can be a synthetic centroid; it is never a city location.
    function normalize(value) {
      return String(value || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    }
    function matchPlace(features, target) {
      const places = features.filter(f => f.properties.TYPE !== "Water System");
      if (target.fullname && target.id) {
        const exactId = places.find(f => (f.properties.GEOID || f.id) === target.id);
        if (exactId) return exactId;
      }
      const query = normalize(target.fullname || target.name);
      const full = places.filter(f => normalize(f.properties.NAME) === query);
      if (full.length === 1) return full[0];
      const base = normalize(target.name)
        .replace(/^(?:city|town|village|borough) of /, "")
        .replace(/ (?:municipal )?(?:water(?: and sewer)? (?:dept|department|system|district|works|utility|utilities|authority|supply)|waterworks|water|pws)$/, "")
        .replace(/ (?:city|town|village|borough) of$/, "");
      let candidates = places.filter(f => normalize(f.properties.BASENAME) === base);
      if (!candidates.length && !target.fullname) {
        // Match common forms such as "Springfield Municipal Water Dept."
        // A place name embedded in an unrelated utility name is insufficient.
        const name = query.replace(/^(?:city|town|village|borough) of /, "");
        candidates = places.filter(f => {
          const place = normalize(f.properties.BASENAME);
          return place && name.startsWith(place + " ")
            && /^(water|wtr|municipal|city|town|dept|department|pws|ws|pwd|public works)\b/.test(name.slice(place.length + 1));
        });
        const longest = Math.max(0, ...candidates.map(f => normalize(f.properties.BASENAME).length));
        candidates = candidates.filter(f => normalize(f.properties.BASENAME).length === longest);
      }
      if (candidates.length === 1) return candidates[0];
      const cities = candidates.filter(f => / city$/i.test(f.properties.NAME));
      return cities.length === 1 ? cities[0] : null;
    }

    const countiesById = new Map(counties.map(c => [c.id, c]));
    const countyKey = name => normalize(name).replace(/ (county|parish|borough|census area)$/, "");
    const countyIdsByName = new Map(counties.map(c => {
      // Independent cities have their own county-equivalent FIPS, even when
      // a neighboring county has the same name (e.g. Fairfax or St. Louis).
      const independent = Number(c.id.slice(2)) >= 500 && ["24","29","32","51"].includes(c.state);
      const key = countyKey(c.properties.name) + (independent ? " city" : "");
      return [byFips.get(c.state)?.state + ":" + key, c.id];
    }));
    const searchablePlaces = allMunicipalities.map(m => ({
      id: m.id, name: m.name, fullname: m.fullname || m.name, state: m.state, county: m.county,
      type: m.type, coordinates: Number.isFinite(m.lon) && Number.isFinite(m.lat) ? [m.lon, m.lat] : null,
      county_fips: countyIdsByName.get(m.state + ":" + countyKey(m.county)),
      searchName: normalize(m.fullname || m.name)
    })).filter(m => m.county_fips);
    const placesByName = d3.group(searchablePlaces, m => m.state, m => normalize(m.name));
    function servedPlace(system) {
      const candidates = placesByName.get(system.state)?.get(normalize(system.city_served)) || [];
      if (candidates.length === 1) return candidates[0];
      const local = candidates.filter(place => place.county_fips === system.county_fips || system.additionalCounties?.includes(place.county_fips));
      return local.length === 1 ? local[0] : null;
    }
    const systemsByReportedPlace = new Map();
    for (const system of systemsData) {
      if (!system.city_served) continue;
      const place = servedPlace(system);
      if (!place) continue;
      const key = place.county_fips + ":" + normalize(place.fullname);
      if (!systemsByReportedPlace.has(key)) systemsByReportedPlace.set(key, []);
      systemsByReportedPlace.get(key).push(system);
    }

    chart.findPlaces = (query, states) => {
      const term = normalize(query);
      if (term.length < 2) return [];
      return searchablePlaces.filter(m => (!states.length || states.includes(m.state)) && m.searchName.startsWith(term))
        .sort((a, b) => Number(normalize(b.name) === term) - Number(normalize(a.name) === term)
          || a.fullname.localeCompare(b.fullname) || a.state.localeCompare(b.state)).slice(0, 6);
    };
    chart.locateResult = target => {
      const place = target.pwsid && target.city_served ? servedPlace(target) : null;
      const county = countiesById.get(place?.county_fips || target.county_fips);
      if (county && byFips.get(county.state)?.state === target.state) {
        selectCounty(county, place || target);
      } else {
        clearCounty();
        d3.select("#selection-status").text(`No county or municipal boundary is available for ${target.name}.`);
      }
    };

    // Lets other views select states on the map without echoing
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
        `<div class="tt-hint">Click to zoom in and view counties. Shift-click to compare states.</div>`;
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
        (d.systems < 5 ? `<div class="tt-note">Few systems here, so one violation changes the percent a lot.</div>` : "") +
        `<div class="tt-hint">Click to zoom into municipal boundaries (cities, towns, townships).</div>`;
    }

    function muniTooltip(d, countyFeature) {
      const muniName = d.properties.NAME || d.properties.BASENAME || "Municipality";
      const st = byFips.get(countyFeature.state);
      return `<div class="tt-title" style="margin-bottom:2px;">${muniName}</div>` +
        `<div class="tt-note" style="margin-top:0;">${countyFeature.properties.name} County${st ? ", " + st.state : ""}</div>` +
        `<div class="tt-hint" style="margin-top:4px;">Click to zoom in and view drinking water details on the side</div>`;
    }

    function showTooltip(event, html) {
      if (selectedMuni) return;
      tooltip.interrupt().property("hidden", false).html(html).transition().duration(100).style("opacity", 1);
      moveTooltip(event);
    }
    function hideTooltip() {
      tooltip.interrupt().property("hidden", true).style("opacity", 0);
    }
    function moveTooltip(event) {
      let x = event.pageX, y = event.pageY;
      if (x === undefined) {
        const box = event.target.getBoundingClientRect();
        x = box.right + window.scrollX; y = box.top + window.scrollY;
      }
      const bounds = tooltip.node().getBoundingClientRect();
      const left = Math.max(scrollX + 4, Math.min(x + 14, scrollX + innerWidth - bounds.width - 6));
      const top = y + bounds.height + 14 > scrollY + innerHeight ? Math.max(scrollY + 4, y - bounds.height - 10) : y + 14;
      tooltip.style("left", `${left}px`).style("top", `${top}px`);
    }

    // ---- Label positions --------------------------------------------------------------------
    function labelPoint(d) {
      const [x, y] = path.centroid(d);
      const [dx, dy] = nudges[d.data.state] || [0, 0];
      return [x + dx, y + dy];
    }
    function stateMarkerAnchor(shape, feature) {
      const [labelX, labelY] = labelPoint(feature);
      const preferred = [labelX + 18, labelY - 4];
      // Avoid the state label and keep the symbol on land, including in narrow states.
      const fits = (x, y) => [[0, 0], [0, -8], [-7, 5], [7, 5]].every(
        ([dx, dy]) => shape.isPointInFill(new DOMPoint(x + dx, y + dy)));
      if (fits(...preferred)) return preferred;
      const box = shape.getBBox();
      let best = null;
      let distance = Infinity;
      for (let y = box.y; y <= box.y + box.height; y += 2) {
        for (let x = box.x; x <= box.x + box.width; x += 2) {
          const d = (x - preferred[0]) ** 2 + (y - preferred[1]) ** 2;
          if (d < distance && fits(x, y)) { best = [x, y]; distance = d; }
        }
      }
      return best || path.centroid(feature);
    }

    render();
    updateBreadcrumbs();
    return chart;
  }

  function drawLegend(svg) {
    const g = svg.append("g").attr("class", "legend").attr("transform", "translate(0,6)");
    g.append("text").attr("class", "legend-title").attr("y", 12)
      .text("Share of community water systems with a health-based violation, 2021–2025");
    const labels = ["under 10%", "10–<20%", "20–<30%", "30–<40%", "40% or more"];
    const step = g.selectAll("g.step").data(blues).join("g")
      .attr("class", "step").attr("transform", (d, i) => `translate(${i * 92},22)`);
    step.append("rect").attr("width", 88).attr("height", 12).attr("rx", 2).attr("fill", d => d);
    step.append("text").attr("class", "legend-label").attr("y", 28).text((d, i) => labels[i]);

    const a = g.append("g").attr("transform", "translate(492,22)");
    a.append("path").attr("d", d3.symbol(d3.symbolTriangle, 90)).attr("transform", "translate(7,7)").attr("fill", attackColor);
    a.append("text").attr("class", "legend-label").attr("x", 20).attr("y", 11)
      .text("2026 report (state level)");

    g.append("text").attr("class", "legend-label legend-county-note hidden").attr("x", 492).attr("y", 50)
      .text("Zoomed in: counties use the same colors. Gray = no systems listed.");
  }

  // Getter-setters
  chart.selectionDispatcher = function (_) { if (!arguments.length) return dispatcher; dispatcher = _; return chart; };
  chart.filterDispatcher = function (_) { if (!arguments.length) return filterDispatcher; filterDispatcher = _; return chart; };
  chart.countyData = function (_) { if (!arguments.length) return countyData; countyData = _; return chart; };
  chart.systemsData = function (_) { if (!arguments.length) return systemsData; systemsData = _; indexSystems(); return chart; };
  chart.systemsByCounty = function (_) { if (!arguments.length) return systemsByCounty; systemsByCounty = _; return chart; };
  chart.municipalitiesData = function (_) { if (!arguments.length) return munisData; munisData = _; indexMunicipalities(); return chart; };
  chart.colorScale = function () { return color; };

  return chart;
}
