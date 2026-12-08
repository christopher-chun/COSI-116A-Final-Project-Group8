/* exported stateMap */
/* global d3, topojson, BTT, createMunicipalIndex, createMapTooltips, createMunicipalPanel */
// The map owns navigation, while the controller owns the shared state and utility filters.
// State and county percentages use the same full-period denominator, even when charts are filtered.
// The projection includes insets for Alaska and Hawaii. All mark anchors use its local coordinates.
function stateMap() {
  // ViewBox units keep projected geometry stable at every viewport width.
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
  let selected = new Set();
  let selectedCounty = null; // county feature currently zoomed into
  let selectedMuni = null; // municipality feature currently selected
  // Five ordered steps of one hue (light -> dark) for the share of systems with a violation.
  const color = BTT.blue;
  const blues = color.range();
  const noData = 'var(--map-no-data)';
  const attackColor = 'var(--map-incident)';
  const textColor = (v) =>
    color(v) === blues[3] || color(v) === blues[4] ? 'var(--map-light)' : 'var(--map-dark)';

  // Hand-tuned label nudges for states whose centroid sits awkwardly (e.g. Florida, Michigan, Louisiana)
  const nudges = {
    FL: [12, 6],
    MI: [10, 16],
    LA: [-8, 0],
    KY: [6, 2],
    VA: [6, 2],
    CA: [-8, 0],
    ID: [0, 12],
    MN: [-6, 0],
  };

  const fmtInt = d3.format(',');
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

  function chart(selector, data, us) {
    const byFips = new Map(data.map((d) => [String(d.state_fips).padStart(2, '0'), d]));
    const byState = new Map(data.map((d) => [d.state, d]));

    const projection = d3
      .geoAlbersUsa()
      .scale(1300)
      .translate([width / 2, mapHeight / 2]);
    // Fallback point radii grow with the square root of population, so area encodes count.
    const path = d3.geoPath(projection).pointRadius((d) => {
      if (d && d.properties && d.properties.isPointFeature) {
        return Math.max(5, Math.min(16, Math.sqrt(d.properties.POPULATION || 1000) / 12));
      }
      return 5;
    });

    const states = topojson
      .feature(us, us.objects.states)
      .features.filter((f) => byFips.has(f.id))
      .map((f) => Object.assign(f, { data: byFips.get(f.id) }));
    const counties = topojson
      .feature(us, us.objects.counties)
      .features.map((f) => Object.assign(f, { state: f.id.slice(0, 2), data: countyData.get(f.id) }));

    const countiesById = new Map(counties.map((county) => [county.id, county]));
    const {
      findPlaces,
      servedPlace,
      matchPlace,
      findCensusMuni,
      loadMunicipalities,
      loadStateMuniPack,
      placePoint,
      indexMunicipalSystems,
      getSystemsForMuni,
    } = createMunicipalIndex({ counties, byFips, systemsData, systemsByCounty, munisData });
    chart.findPlaces = findPlaces;
    const svg = d3
      .select(selector)
      .append('svg')
      .attr('viewBox', [0, 0, width, height].join(' '))
      .attr('preserveAspectRatio', 'xMidYMid meet')
      .attr('role', 'group')
      .attr(
        'aria-label',
        'Map of U.S. states shaded by the share of community water systems with a health-based violation, 2021 to 2025',
      )
      .classed('state-map', true);

    drawLegend(svg);
    const picker = d3.select('#state-picker');
    picker
      .selectAll('option.state-option')
      .data(d3.sort(data, (row) => row.state_name))
      .join('option')
      .attr('class', 'state-option')
      .attr('value', (row) => row.state)
      .text((row) => row.state_name);
    picker.on('change', (event) => {
      const state = event.target.value;
      setSelection(state ? [state] : []);
    });

    const countyPicker = d3.select('#county-picker');
    const placePicker = d3.select('#place-picker');
    countyPicker.on('change', (event) => {
      const county = countiesById.get(event.target.value);
      if (county) selectCounty(county);
      else clearCounty();
    });
    placePicker.on('change', function () {
      const feature = d3.select(this.selectedOptions[0]).datum();
      if (feature) selectMunicipality(feature, selectedCounty);
      else clearMunicipality();
    });
    function fillMenu(menu, options, value, label) {
      menu.property('hidden', !options.length);
      menu
        .selectAll('option.choice')
        .data(options)
        .join('option')
        .attr('class', 'choice')
        .attr('value', value)
        .text(label);
      menu.property('value', '');
    }

    const { showTooltip, hideTooltip, moveTooltip, stateTooltip, countyTooltip, muniTooltip } =
      createMapTooltips({ systemsByCounty, byFips, isPanelOpen: () => Boolean(selectedMuni) });
    const { showMunicipalitySidebar, hideSidebar, updateSelectedSystem } = createMunicipalPanel({
      svg,
      byFips,
      findCensusMuni,
      getSystemsForMuni,
      onSelect: (system) =>
        filterDispatcher.call('filterChanged', chart, { states: [system.state], pwsid: system.pwsid }),
    });

    filterDispatcher.on('selectionUpdated.municipality', (selection) =>
      updateSelectedSystem(selection.pwsid),
    );
    // The zoom behavior lives on this group, so pointer positions are in map coordinates.
    const area = svg.append('g').attr('class', 'map-area').attr('transform', `translate(0,${top})`);
    area
      .append('rect')
      .attr('class', 'background')
      .attr('width', width)
      .attr('height', mapHeight)

      .on('click', () => {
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
    area
      .append('clipPath')
      .attr('id', clipId)
      .append('rect')
      .attr('width', width)
      .attr('height', mapHeight);
    const g = area.append('g').attr('clip-path', `url(#${clipId})`).append('g');

    // 1. County polygon layer (Tier 2)
    const countyLayer = g.append('g').attr('class', 'counties');
    const pathCache = new Map();
    const countiesByState = d3.group(counties, (county) => county.state);
    const stateBounds = states.map((feature) => ({ id: feature.id, bounds: path.bounds(feature) }));
    let countyScope;
    let countyPaths = countyLayer.selectAll('path');

    function countyPath(feature) {
      if (!pathCache.has(feature.id)) pathCache.set(feature.id, path(feature));
      return pathCache.get(feature.id);
    }

    function drawCountyScope(stateIds) {
      // Only change the DOM when crossing a zoom tier or changing states.
      const scope = stateIds.join(',');
      if (scope === countyScope) return;
      countyScope = scope;
      const visible = stateIds.flatMap((id) => countiesByState.get(id) || []);
      countyPaths = countyLayer
        .selectAll('path')
        .data(visible, (d) => d.id)
        .join((enter) =>
          enter
            .append('path')
            .attr('data-fips', (d) => d.id)
            .attr('role', 'button')
            .attr('aria-label', (d) => BTT.countyLabel(d))
            .on(
              'keydown',
              BTT.onActivate((event, county) => selectCounty(county)),
            )
            .attr('d', countyPath)
            .attr('fill', (d) => (d.data ? color(d.data.pct_health_based) : noData))
            .on('mouseenter focus', (event, d) => {
              if (!selectedCounty) showTooltip(event, countyTooltip(d));
            })
            .on('mousemove', (event) => moveTooltip(event))
            .on('mouseleave blur', hideTooltip)
            .on('click', (event, d) => {
              event.stopPropagation();
              hideTooltip();
              if (event.shiftKey || event.metaKey) {
                const st = byFips.get(d.state);
                if (st) toggle(st.state, true);
                return;
              }
              selectCounty(d);
            }),
        )
        .classed('visible', true)
        .attr('tabindex', -1);
    }

    // Municipal boundaries and the selection beacon share the county transform.
    const muniGroup = g.append('g').attr('class', 'municipalities');
    const muniBeaconGroup = g.append('g').attr('class', 'muni-beacon-group');

    // 3. State polygon layer (Tier 1)
    function chooseState(event, feature) {
      toggle(feature.data.state, event.shiftKey || event.metaKey);
    }
    const statePaths = g
      .append('g')
      .attr('class', 'states')
      .selectAll('path')
      .data(states)
      .join('path')
      .attr('class', 'state')
      .attr('data-state', (d) => d.data.state)
      .attr('data-fips', (d) => d.id)
      .attr('d', path)
      .attr('fill', (d) => color(d.data.pct_health_based))
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr(
        'aria-label',
        (d) =>
          `${d.data.state_name}: ${d.data.pct_health_based}% of systems had a health-based violation` +
          (d.data.attack_reported === 'Yes' ? '; 2026 cyberattack reported' : ''),
      )
      .on('mousedown', (event) => {
        if (event.shiftKey) event.preventDefault();
      })
      .on('click', chooseState)
      .on('keydown', BTT.onActivate(chooseState))
      .on('mouseenter focus', (event, d) => showTooltip(event, stateTooltip(d.data)))
      .on('mousemove', (event) => moveTooltip(event))
      .on('mouseleave blur', hideTooltip);

    // State borders drawn on top so they stay crisp over the county layer
    g.append('path')
      .attr('class', 'state-borders')
      .attr('d', path(topojson.mesh(us, us.objects.states, (a, b) => a !== b)));

    // Labels for states large enough to hold one
    const labels = g
      .append('g')
      .attr('class', 'state-labels')
      .selectAll('text')
      .data(states.filter((d) => path.area(d) > 1400))
      .join('text')
      .attr('transform', (d) => `translate(${labelPoint(d)})`)
      .attr('fill', (d) => textColor(d.data.pct_health_based))
      .text((d) => d.data.state);

    // Keep the anchor in map coordinates. Only the icon size is compensated for zoom.
    const triangle = d3.symbol(d3.symbolTriangle, 70);
    const markerStates = statePaths.filter((d) => d.data.attack_reported === 'Yes');
    const anchors = new Map();
    markerStates.each(function (feature) {
      anchors.set(feature, stateMarkerAnchor(this, feature));
    });
    const attacks = g
      .append('g')
      .attr('class', 'attack-markers')
      .selectAll('g')
      .data(markerStates.data())
      .join('g')
      .attr('transform', (d) => `translate(${anchors.get(d)})`)
      .append('path')
      .attr('d', triangle)
      .attr('fill', attackColor)
      .attr('aria-label', (d) => `2026 state-level report: ${d.data.state_name}`);

    // A zoom can reveal county outlines without making a state selection.
    const maxCityZoom = 1024;
    const zoom = d3
      .zoom()
      .filter((event) => {
        // Trackpads report a pinch as a wheel event with Ctrl pressed.
        if (event.type === 'wheel') return event.ctrlKey;
        if (event.type === 'touchstart') return event.touches.length >= 2;
        return !event.ctrlKey && !event.button;
      })
      .scaleExtent([1, maxCityZoom])
      .extent([
        [0, 0],
        [width, mapHeight],
      ])
      .translateExtent([
        [0, 0],
        [width, mapHeight],
      ])
      .on('zoom', ({ transform }) => {
        g.attr('transform', transform);
        const k = transform.k;
        // Keyboard users reach every county and town through the menus, without
        // tabbing through hundreds of clipped SVG paths at high zoom.
        statePaths.attr('tabindex', !selected.size && k <= 1 ? 0 : -1);
        labels.style('font-size', `${12 / k}px`);
        // Scale each symbol around its own anchor, never around the map origin.
        attacks.attr('transform', `scale(${1 / k})`);

        d3.select('.map-zoom-level-badge .zoom-val').text(`${k.toFixed(1)}x`);

        // Scale pins and radar beacon dynamically so they stay crisp at any zoom
        updatePinScale(k);
        updateBeaconScale(k);

        // Semantic zoom on scroll:
        // When zooming in without an explicit state click (k >= 2.5), reveal counties!
        g.classed('semantic-counties', selected.size === 0 && k >= 2.5);
        if (selected.size === 0) {
          const [[x0, y0], [x1, y1]] = [transform.invert([0, 0]), transform.invert([width, mapHeight])];
          const visible =
            k < 2.5
              ? []
              : stateBounds.filter(
                  ({ bounds: [min, max] }) =>
                    max[0] >= x0 && min[0] <= x1 && max[1] >= y0 && min[1] <= y1,
                );
          drawCountyScope(visible.map((state) => state.id));
          statePaths.classed('dimmed', k >= 2.5);
        }
      });

    function updatePinScale(k) {
      const pinScale = 1.6 / k;
      muniGroup.selectAll('.muni-pin-marker').attr('transform', function (d) {
        if (!d || !d.geometry || !d.geometry.coordinates) return 'translate(-999, -999)';
        const coords = projection(d.geometry.coordinates);
        if (!coords) return 'translate(-999, -999)';
        return `translate(${coords[0]}, ${coords[1]}) scale(${pinScale})`;
      });
    }

    function updateBeaconScale(k) {
      const beacon = muniBeaconGroup.select('.muni-radar-beacon');
      if (beacon.empty()) return;
      const cx = beacon.attr('data-cx');
      const cy = beacon.attr('data-cy');
      if (cx != null && cy != null) {
        beacon.attr('transform', `translate(${cx}, ${cy}) scale(${1 / k})`);
      }
    }

    area.call(zoom);

    // Double-click zooms in smoothly around the clicked point
    area.on('dblclick.zoom', (event) => {
      event.preventDefault();
      const [mx, my] = d3.pointer(event, area.node());
      area.transition().duration(400).call(zoom.scaleBy, 2, [mx, my]);
    });

    // Wire floating zoom controls (+, -, reset)
    d3.select('#map-zoom-in').on('click', () => {
      area.transition().duration(350).call(zoom.scaleBy, 1.6);
    });
    d3.select('#map-zoom-out').on('click', () => {
      area.transition().duration(350).call(zoom.scaleBy, 0.625);
    });
    d3.select('#map-zoom-reset').on('click', () => {
      chart.clearSelection();
    });

    // Use a shared projected bounding box, leaving room for the sidebar at closer scales.
    function zoomToFeature(feature, paddingFactor, limit, center = 0.5, duration = 420) {
      let transform = d3.zoomIdentity;
      if (feature) {
        const [[left, top], [right, bottom]] = path.bounds(feature);
        if (![left, top, right, bottom].every(Number.isFinite)) return;
        const fraction = Math.max((right - left) / width, (bottom - top) / mapHeight);
        const scale = Math.min(limit, Math.max(1, paddingFactor / fraction));
        transform = transform
          .translate(width * center, mapHeight / 2)
          .scale(scale)
          .translate(-(left + right) / 2, -(top + bottom) / 2);
      }
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      area
        .transition()
        .duration(reducedMotion ? 0 : duration)
        .call(zoom.transform, transform);
    }
    function zoomToSelection() {
      const features = states.filter((feature) => selected.has(feature.data.state));
      zoomToFeature(
        features.length ? { type: 'FeatureCollection', features } : null,
        0.85,
        10,
        0.5,
        380,
      );
    }
    function zoomToCounty(county) {
      zoomToFeature(county, 0.7, 50, 0.58);
    }
    function zoomToMuni(place) {
      const center = window.matchMedia('(max-width:580px)').matches ? 0.5 : 0.7;
      zoomToFeature(place, 0.45, place.geometry.type === 'Point' ? 90 : maxCityZoom, center);
    }

    // Keyboard navigation: Escape key backs up one level (Muni -> County -> State -> US)
    d3.select('body').on('keydown.statemap', (event) => {
      if (event.key === 'Escape') {
        if (selectedMuni) {
          clearMunicipality();
        } else if (selectedCounty) {
          clearCounty();
        } else {
          setSelection(new Set());
        }
      }
    });

    // Clicking a lone selected state clears it. A plain click in a comparison isolates it.
    function toggle(state, additive) {
      const next = additive ? new Set(selected) : new Set();
      if (selected.has(state) && (additive || selected.size === 1)) next.delete(state);
      else next.add(state);
      setSelection(next);
    }

    function setSelection(next, { broadcast = true } = {}) {
      const nextStates = new Set(next);
      const isSame =
        nextStates.size === selected.size && [...nextStates].every((state) => selected.has(state));
      if (isSame && selected.size > 0) {
        return; // States haven't changed; preserve active county and municipal drilldown
      }

      selected = nextStates;
      const options = states
        .filter((f) => selected.has(f.data.state))
        .flatMap((f) => countiesByState.get(f.id) || []);
      fillMenu(
        countyPicker,
        d3.sort(options, BTT.countyLabel),
        (d) => d.id,
        (d) => {
          const region = selected.size > 1 ? ', ' + byFips.get(d.state).state : '';
          const share = d.data ? d.data.pct_health_based + '%' : 'no match';
          return BTT.countyLabel(d) + region + ' · ' + share;
        },
      );
      // Prefetch state municipal boundary packs as soon as states are selected
      selected.forEach((stAbbr) => {
        const stRow = byState.get(stAbbr);
        if (stRow) loadStateMuniPack(String(stRow.state_fips).padStart(2, '0'));
      });
      clearCounty({ retainZoom: true });
      render();
      zoomToSelection();
      updateBreadcrumbs();
      if (broadcast && dispatcher) dispatcher.call('selectionUpdated', chart, Array.from(selected));
    }

    function renderCountyDirectory() {
      const directory = d3.select('#county-directory');
      directory.property('hidden', !selectedCounty);
      d3.select('#municipal-key').property('hidden', !selectedCounty);
      svg.classed('county-open', Boolean(selectedCounty));
      if (selectedCounty) {
        const rows = systemsByCounty.get(selectedCounty.id) || [];
        directory
          .select('summary')
          .text(BTT.countyLabel(selectedCounty) + ' · ' + fmtInt(rows.length) + ' indexed systems');
        directory
          .select('.county-systems')
          .selectAll('button')
          .data(rows, (row) => row.pwsid)
          .join('button')
          .attr('type', 'button')
          .text((row) => {
            if (!row.additionalCounties?.length) return row.name + ' · ' + row.pwsid;
            const otherCounties = [row.county_fips, ...row.additionalCounties]
              .filter((id) => id !== selectedCounty.id)
              .map((id) => BTT.countyLabel(countiesById.get(id)));
            return row.name + ' · ' + row.pwsid + ' · Also serves ' + otherCounties.join(', ');
          })
          .on('click', (event, row) => {
            filterDispatcher.call('filterChanged', chart, { states: [row.state], pwsid: row.pwsid });
            chart.locateResult(row, true);
            document.querySelector('#history').scrollIntoView();
          });
      } else {
        directory.property('open', false);
      }
    }
    function render() {
      renderCountyDirectory();
      picker.property('value', selected.size === 1 ? [...selected][0] : '');
      picker.select('option').text(selected.size > 1 ? 'Clear state comparison' : 'United States');
      d3.select('#mobile-key').property('hidden', Boolean(selectedCounty));
      const any = selected.size > 0;
      statePaths
        .attr('aria-pressed', (d) => selected.has(d.data.state))
        .classed('selected', (d) => selected.has(d.data.state))
        .classed('dimmed', (d) => any && !selected.has(d.data.state));
      // Counties replace the state fill for the selected states
      drawCountyScope(states.filter((d) => selected.has(d.data.state)).map((d) => d.id));
      countyPaths
        .classed('selected-county', (d) => selectedCounty && d.id === selectedCounty.id)
        .classed('dimmed', (d) => selectedCounty && d.id !== selectedCounty.id);
      labels.classed('hidden', (d) => selected.has(d.data.state));
      svg.select('.legend-county-note').classed('hidden', !any);
    }

    // A new navigation invalidates the previous asynchronous boundary request.
    let navigationVersion = 0;
    function selectCounty(countyFeature, target = null) {
      // A county can also be reached by wheel or button zoom before a state click.
      const state = byFips.get(countyFeature.state);
      if (state && (selected.size !== 1 || !selected.has(state.state))) setSelection([state.state]);
      if (!target) {
        filterDispatcher.call('placeDismissed', chart);
        filterDispatcher.call('filterChanged', chart, { pwsid: null });
      }
      countyPicker.property('value', countyFeature.id);
      placePicker.property('hidden', true);
      const version = ++navigationVersion;
      d3.select('#map-progress').text('Loading municipalities…');
      selectedCounty = countyFeature;
      selectedMuni = null;
      muniGroup.selectAll('*').remove();
      muniBeaconGroup.selectAll('*').remove();
      hideSidebar();
      render();
      zoomToCounty(countyFeature);
      updateBreadcrumbs();

      const countyFips = String(countyFeature.id).padStart(5, '0');
      return loadMunicipalities(countyFips).then((features) => {
        if (version !== navigationVersion || selectedCounty !== countyFeature) return;
        d3.select('#map-progress').text('');
        // An explicit but conflicting EPA city must not be silently replaced with
        // a name-only match from a different service area.
        let city = target && !target.city_served && matchPlace(features, target);
        if (!city && target?.coordinates && projection(target.coordinates)) {
          // Some county packs lack the municipality polygon. Use its gazetteer point.
          city = placePoint(target);
          features = [...features, city];
        }
        renderMunicipalities(features, countyFeature);
        if (!features.length)
          d3.select('#map-progress').text(
            'Municipal boundaries are unavailable here. Use the county directory to explore systems.',
          );
        if (!target) return;
        if (city) selectMunicipality(city, countyFeature, false);
        else
          d3.select('#map-progress').text(
            `Showing ${BTT.countyLabel(countyFeature)}. No unique municipal boundary matched ${target.name}.`,
          );
      });
    }

    function clearCounty({ retainZoom = false } = {}) {
      clearMunicipality();
      selectedCounty = null;
      countyPicker.property('value', '');
      placePicker.property('hidden', true);
      muniGroup.selectAll('*').remove();
      muniBeaconGroup.selectAll('*').remove();
      render();
      updateBreadcrumbs();
      if (!retainZoom && selected.size) zoomToSelection();
    }

    function clearMunicipality() {
      filterDispatcher.call('placeDismissed', chart);
      d3.select('#map-progress').text('');
      navigationVersion++;
      hideTooltip();
      selectedMuni = null;
      placePicker.property('value', '');
      hideSidebar();
      muniBeaconGroup.selectAll('*').remove();
      markSelectedMunicipality(null);
      updateBreadcrumbs();
      if (selectedCounty) {
        zoomToCounty(selectedCounty);
      }
    }

    function municipalClass(feature) {
      const rows = getSystemsForMuni(feature);
      if (!rows.length) return 'muni-unmatched';
      if (rows.some((row) => +row.health_based_violations > 0)) return 'muni-health';
      if (rows.some((row) => +row.violations > 0)) return 'muni-other';
      return 'muni-zero';
    }

    function markSelectedMunicipality(feature) {
      muniGroup
        .classed('has-selection', !!feature)
        .selectAll('.muni-poly,.muni-pin-marker')
        .classed('selected-muni', (place) => place === feature);
    }
    function bindMunicipality(marks, countyFeature) {
      function choose(event, place) {
        event.stopPropagation();
        selectMunicipality(place, countyFeature);
      }
      marks
        .attr('tabindex', -1)
        .attr('role', 'button')
        .attr('aria-label', (place) => place.properties.NAME)
        .on('mouseenter focus', (event, place) => showTooltip(event, muniTooltip(place, countyFeature)))
        .on('mousemove', moveTooltip)
        .on('mouseleave blur', hideTooltip)
        .on('click', choose)
        .on('keydown', BTT.onActivate(choose));
    }
    function renderMunicipalities(features, countyFeature) {
      muniGroup.classed('has-selection', false);
      muniGroup.selectAll('*').remove();
      if (!features || !features.length) return;

      const fips = String(countyFeature.id).padStart(5, '0');

      indexMunicipalSystems(features, fips);
      fillMenu(
        placePicker,
        d3.sort(features, (f) => f.properties.NAME),
        (f) => f.properties.GEOID || f.id,
        (f) => f.properties.NAME,
      );
      const polyFeatures = features.filter((f) => !f.properties || !f.properties.isPointFeature);
      const pointFeatures = features.filter((f) => f.properties && f.properties.isPointFeature);

      // One county can contain both true boundaries and fallback points.
      if (polyFeatures.length > 0) {
        const polyGroup = muniGroup.append('g').attr('class', 'muni-polygons');
        polyGroup
          .selectAll('path')
          .data(polyFeatures, (d) => d.properties.GEOID || d.properties.NAME)
          .join('path')
          .attr('class', (d) => 'muni-path muni-poly ' + municipalClass(d))
          .attr('d', path)
          .call(bindMunicipality, countyFeature);
      }

      // Gazetteer points can supplement a partially available county boundary pack.
      if (pointFeatures.length > 0) {
        const pinGroup = muniGroup.append('g').attr('class', 'muni-pins');
        const currentK = d3.zoomTransform(area.node()).k;
        const pinScale = 1.6 / currentK;

        const pinMarkers = pinGroup
          .selectAll('g.muni-pin-marker')
          .data(pointFeatures, (d) => d.id || d.properties.NAME)
          .join('g')
          .attr('class', 'muni-pin-marker')
          .attr('transform', (d) => {
            const coords = projection(d.geometry.coordinates);
            if (!coords) return 'translate(-999, -999)';
            return `translate(${coords[0]}, ${coords[1]}) scale(${pinScale})`;
          })
          .call(bindMunicipality, countyFeature);

        // Drop shadow on ground
        pinMarkers
          .append('ellipse')
          .attr('cx', 0)
          .attr('cy', 1)
          .attr('rx', 3.5)
          .attr('ry', 1.5)
          .attr('class', 'pin-shadow');

        // Teardrop map pin icon pointing down at (0, 0)
        pinMarkers
          .append('path')
          .attr('class', (d) => 'pin-body ' + municipalClass(d))
          .attr('d', 'M 0 0 C -3 -3 -5 -6 -5 -9 A 5 5 0 1 1 5 -9 C 5 -6 3 -3 0 0 Z')
          .attr('stroke', 'var(--map-light)')
          .attr('stroke-width', 1.2);

        pinMarkers
          .append('circle')
          .attr('cx', 0)
          .attr('cy', -9)
          .attr('r', 1.8)
          .attr('fill', 'var(--map-light)');
      }
    }

    function renderBeaconForMuni(muniFeature) {
      muniBeaconGroup.selectAll('*').remove();
      let cx, cy;
      if (muniFeature.geometry && muniFeature.geometry.type === 'Point') {
        const coords = projection(muniFeature.geometry.coordinates);
        if (!coords) return;
        [cx, cy] = coords;
      } else {
        const centroid = path.centroid(muniFeature);
        if (!centroid || isNaN(centroid[0]) || isNaN(centroid[1])) return;
        [cx, cy] = centroid;
      }
      const k = d3.zoomTransform(area.node()).k || 1;
      const beacon = muniBeaconGroup
        .append('g')
        .attr('class', 'muni-radar-beacon')
        .attr('data-cx', cx)
        .attr('data-cy', cy)
        .attr('transform', `translate(${cx}, ${cy}) scale(${1 / k})`);
      beacon.append('circle').attr('class', 'beacon-pulse').attr('r', 8);
      beacon.append('circle').attr('class', 'beacon-core').attr('r', 3.5);
    }

    function selectMunicipality(muniFeature, countyFeature, broadcast = true) {
      navigationVersion++;
      hideTooltip();
      selectedMuni = muniFeature;
      placePicker.property('value', muniFeature.properties.GEOID || muniFeature.id);

      markSelectedMunicipality(muniFeature);
      zoomToMuni(muniFeature);
      renderBeaconForMuni(muniFeature);
      updateBreadcrumbs();
      showMunicipalitySidebar(muniFeature, countyFeature);

      // A search already dispatched the system ID. Do not echo that selection back.
      if (broadcast && filterDispatcher) {
        filterDispatcher.call('placeDismissed', chart);
        filterDispatcher.call('filterChanged', chart, { states: Array.from(selected), pwsid: null });
      }
    }

    // Closing the panel returns to its county without resetting the state filters.
    d3.select('.muni-sidebar-close').on('click', clearMunicipality);
    d3.select('.val-zoom-county').on('click', clearMunicipality);
    d3.select('.val-zoom-state').on('click', clearCounty);
    // Breadcrumbs follow the same selection as keyboard and pointer navigation.
    function updateBreadcrumbs() {
      const breadcrumbs = d3.select('#map-breadcrumbs');
      if (breadcrumbs.empty()) return;

      // One label per visible tier. Multiple states share the national breadcrumb.
      const state = selected.size === 1 ? [...selected][0] : null;
      const labels = [
        state && (byState.get(state)?.state_name || state),
        state && selectedCounty && BTT.countyLabel(selectedCounty),
        state && selectedMuni && (selectedMuni.properties.NAME || selectedMuni.properties.BASENAME),
      ];
      const depth = labels.filter(Boolean).length;
      breadcrumbs.select('.crumb-us').classed('active', depth === 0);
      breadcrumbs.selectAll('.crumb-sep').property('hidden', (_, i) => i >= depth);
      ['state', 'county', 'muni'].forEach((tier, i) => {
        breadcrumbs
          .select('.crumb-' + tier)
          .property('hidden', i >= depth)
          .classed('active', depth === i + 1)
          .text(labels[i] || '');
      });
    }

    // Breadcrumb clicks
    d3.selectAll('#map-breadcrumbs [role=button]').on(
      'keydown',
      BTT.onActivate((event) => event.currentTarget.click()),
    );
    d3.select('#map-breadcrumbs .crumb-us').on('click', () => chart.clearSelection());
    d3.select('#map-breadcrumbs .crumb-state').on('click', () => clearCounty());
    d3.select('#map-breadcrumbs .crumb-county').on('click', () => clearMunicipality());

    chart.hasLocation = (system) =>
      Boolean(system.county_fips || (system.city_served && servedPlace(system)));
    chart.locateResult = (target, keepServiceCounty = false) => {
      const place = target.pwsid && target.city_served ? servedPlace(target) : null;
      // Keep the current directory when a utility has several verified service counties.
      const local =
        keepServiceCounty &&
        selectedCounty &&
        (target.county_fips === selectedCounty.id ||
          target.additionalCounties?.includes(selectedCounty.id));
      const county = local ? selectedCounty : countiesById.get(place?.county_fips || target.county_fips);
      if (county && byFips.get(county.state)?.state === target.state) {
        selectCounty(county, place?.destinations.includes(county.id) ? place : target);
      } else {
        clearCounty();
        d3.select('#map-progress').text(
          `No county or municipal boundary is available for ${target.name}.`,
        );
      }
    };

    // Lets other views select states on the map without echoing
    chart.updateSelection = (states) => setSelection(states, { broadcast: false });
    // Used by the "Back to U.S. view" button
    chart.clearSelection = () => setSelection(new Set());

    // Geographic centroids sometimes leave a label over water or the neighboring state.
    function labelPoint(d) {
      const [x, y] = path.centroid(d);
      const [dx, dy] = nudges[d.data.state] || [0, 0];
      return [x + dx, y + dy];
    }
    function stateMarkerAnchor(shape, feature) {
      const [labelX, labelY] = labelPoint(feature);
      const preferred = [labelX + 18, labelY - 4];
      // Avoid the state label and keep the symbol on land, including in narrow states.
      const fits = (x, y) =>
        [
          [0, 0],
          [0, -8],
          [-7, 5],
          [7, 5],
        ].every(([dx, dy]) => shape.isPointInFill(new DOMPoint(x + dx, y + dy)));
      if (fits(...preferred)) return preferred;
      const box = shape.getBBox();
      let best = null;
      let distance = Infinity;
      for (let y = box.y; y <= box.y + box.height; y += 2) {
        for (let x = box.x; x <= box.x + box.width; x += 2) {
          const d = (x - preferred[0]) ** 2 + (y - preferred[1]) ** 2;
          if (d < distance && fits(x, y)) {
            best = [x, y];
            distance = d;
          }
        }
      }
      return best || path.centroid(feature);
    }

    render();
    updateBreadcrumbs();
    return chart;
  }

  function drawLegend(svg) {
    const g = svg.append('g').attr('class', 'legend').attr('transform', 'translate(0,6)');
    g.append('text')
      .attr('class', 'legend-title')
      .attr('y', 12)
      .text('Share of community water systems with a health-based violation, 2021–2025');
    const labels = ['under 10%', '10–<20%', '20–<30%', '30–<40%', '40% or more'];
    // SVG text scales with the map. A separate HTML key keeps the thresholds legible on phones.
    d3.select('.map-bands')
      .selectAll('span')
      .data(labels)
      .join('span')
      .text((label) => label);
    const step = g
      .selectAll('g.step')
      .data(blues)
      .join('g')
      .attr('class', 'step')
      .attr('transform', (d, i) => `translate(${i * 92},22)`);
    step
      .append('rect')
      .attr('width', 88)
      .attr('height', 12)
      .attr('rx', 2)
      .attr('fill', (d) => d);
    step
      .append('text')
      .attr('class', 'legend-label')
      .attr('y', 28)
      .text((d, i) => labels[i]);

    const a = g.append('g').attr('transform', 'translate(492,22)');
    a.append('path')
      .attr('d', d3.symbol(d3.symbolTriangle, 90))
      .attr('transform', 'translate(7,7)')
      .attr('fill', attackColor);
    a.append('text')
      .attr('class', 'legend-label')
      .attr('x', 20)
      .attr('y', 11)
      .text('2026 cyberattack report (state level)');

    g.append('text')
      .attr('class', 'legend-label legend-county-note hidden')
      .attr('x', 492)
      .attr('y', 50)
      .text('Zoomed in: counties use the same colors. Gray = no verified match.');
  }

  // Getter-setters
  chart.selectionDispatcher = function (_) {
    if (!arguments.length) return dispatcher;
    dispatcher = _;
    return chart;
  };
  chart.filterDispatcher = function (_) {
    if (!arguments.length) return filterDispatcher;
    filterDispatcher = _;
    return chart;
  };
  chart.countyData = function (_) {
    if (!arguments.length) return countyData;
    countyData = _;
    return chart;
  };
  chart.systemsData = function (_) {
    if (!arguments.length) return systemsData;
    systemsData = _;
    indexSystems();
    return chart;
  };
  chart.municipalitiesData = function (_) {
    if (!arguments.length) return munisData;
    munisData = _;
    return chart;
  };
  return chart;
}
