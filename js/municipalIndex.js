/* exported createMunicipalIndex */
/* global d3, BTT */
// Census names and EPA service areas are different datasets. Keep matching rules independent
// of SVG state so the search menu, map and sidebar agree about ambiguous town names.
function createMunicipalIndex({ counties, byFips, systemsData, systemsByCounty, munisData }) {
  const countyKey = (name) => normalize(name).replace(/ (county|parish|borough|census area)$/, '');
  const cols = munisData.cols || [];
  // Repair only valid UTF-8 byte pairs that were read as Latin-1 in the
  // historical gazetteer. Keep already accented and other Unicode names intact.
  const repairName = (value) =>
    value?.replace(/[\u00c2-\u00df][\u0080-\u00bf]/g, (pair) =>
      String.fromCharCode(((pair.charCodeAt(0) & 31) << 6) | (pair.charCodeAt(1) & 63)),
    );
  const allMunicipalities = munisData.data.map((row) => {
    const obj = {};
    for (let i = 0; i < cols.length; i++) obj[cols[i]] = row[i];
    obj.name = repairName(obj.name);
    obj.fullname = repairName(obj.fullname);
    return obj;
  });

  const countyById = new Map(counties.map((c) => [c.id, c]));
  const munisByCounty = new Map();
  const munisById = new Map();
  const munisByStateName = new Map();

  for (const m of allMunicipalities) {
    if (m.id) munisById.set(String(m.id), m);
    const baseKey = `${m.state}:${getMuniBaseName(m.fullname || m.name)}`;
    if (!munisByStateName.has(baseKey)) munisByStateName.set(baseKey, []);
    munisByStateName.get(baseKey).push(m);

    const destinations = munisData.routes[m.id] || [];
    for (const code of destinations) {
      if (!munisByCounty.has(code)) munisByCounty.set(code, []);
      munisByCounty.get(code).push(m);
    }
  }

  function getMuniBaseName(name) {
    return (name || '')
      .replace(
        /\b(charter township|township|town|city|borough|village|cdp|plantation|reservation)\b/gi,
        '',
      )
      .trim()
      .toLowerCase();
  }

  // Resolve within the selected county. A water system's county-index point
  // can be a synthetic centroid; it is never a city location.
  function normalize(value) {
    return String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }
  function matchPlace(features, target) {
    const places = features.filter((f) => f.properties.TYPE !== 'Water System');
    if (target.fullname && target.id) {
      const exactId = places.find((f) => (f.properties.GEOID || f.id) === target.id);
      if (exactId) return exactId;
    }
    const query = normalize(target.fullname || target.name);
    const full = places.filter((f) => normalize(f.properties.NAME) === query);
    if (full.length === 1) return full[0];
    // When a Census place differs from the local subdivision (city vs. town),
    // locate its gazetteer point instead of relabeling the other polygon.
    if (target.fullname && target.coordinates) return null;
    const base = normalize(target.name)
      .replace(/^(?:city|town|village|borough) of /, '')
      .replace(
        / (?:municipal )?(?:water(?: and sewer)? (?:dept|department|system|district|works|utility|utilities|authority|supply)|waterworks|water|pws)$/,
        '',
      )
      .replace(/ (?:city|town|village|borough) of$/, '');
    let candidates = places.filter((f) => normalize(f.properties.BASENAME) === base);
    if (!candidates.length && !target.fullname) {
      // Match common forms such as "Springfield Municipal Water Dept."
      // A place name embedded in an unrelated utility name is insufficient.
      const name = query.replace(/^(?:city|town|village|borough) of /, '');
      candidates = places.filter((f) => {
        const place = normalize(f.properties.BASENAME);
        return (
          place &&
          name.startsWith(place + ' ') &&
          /^(water|wtr|municipal|city|town|dept|department|pws|ws|pwd|public works)\b/.test(
            name.slice(place.length + 1),
          )
        );
      });
      const longest = Math.max(0, ...candidates.map((f) => normalize(f.properties.BASENAME).length));
      candidates = candidates.filter((f) => normalize(f.properties.BASENAME).length === longest);
    }
    if (candidates.length === 1) return candidates[0];
    const cities = candidates.filter((f) => / city$/i.test(f.properties.NAME));
    return cities.length === 1 ? cities[0] : null;
  }

  // Routing follows the same Census boundaries that are drawn on the map.
  // The gazetteer's first county can be a different part of a multi-county city.
  const searchablePlaces = allMunicipalities.flatMap((m) => {
    const destinations = munisData.routes[m.id];
    if (!destinations) return [];
    const county = countyById.get(destinations[0]);
    if (!county || byFips.get(county.state)?.state !== m.state) return [];
    return [
      {
        ...m,
        fullname: m.fullname || m.name,
        county: BTT.countyLabel(county),
        county_fips: county.id,
        destinations,
        coordinates: Number.isFinite(m.lon) && Number.isFinite(m.lat) ? [m.lon, m.lat] : null,
        searchName: normalize(m.fullname || m.name),
        baseName: normalize(m.name),
      },
    ];
  });
  const placesByName = d3.group(
    searchablePlaces,
    (m) => m.state,
    (m) => normalize(m.name),
  );
  function servedPlace(system) {
    const candidates = placesByName.get(system.state)?.get(normalize(system.city_served)) || [];
    const countiesServed = [system.county_fips, ...(system.additionalCounties || [])].filter(Boolean);
    if (!countiesServed.length) return candidates.length === 1 ? candidates[0] : null;
    const local = candidates.filter((place) =>
      place.destinations.some((code) => countiesServed.includes(code)),
    );
    if (local.length !== 1) return null;
    const place = local[0];
    return { ...place, county_fips: place.destinations.find((code) => countiesServed.includes(code)) };
  }
  const systemsByReportedPlace = new Map();
  for (const system of systemsData) {
    if (!system.city_served) continue;
    const place = servedPlace(system);
    if (!place) continue;
    for (const code of place.destinations) {
      if (
        system.county_fips &&
        code !== system.county_fips &&
        !system.additionalCounties?.includes(code)
      )
        continue;
      const key = code + ':' + normalize(place.fullname);
      if (!systemsByReportedPlace.has(key)) systemsByReportedPlace.set(key, []);
      systemsByReportedPlace.get(key).push(system);
    }
  }

  function findPlaces(query, states) {
    const term = normalize(query);
    if (term.length < 2) return [];
    return searchablePlaces
      .filter((m) => (!states.length || states.includes(m.state)) && m.searchName.startsWith(term))
      .sort(
        (a, b) =>
          Number(b.baseName === term) - Number(a.baseName === term) ||
          a.fullname.localeCompare(b.fullname) ||
          a.state.localeCompare(b.state),
      )
      .slice(0, 6);
  }
  function findCensusMuni(muniFeature, countyFeature) {
    const geoid = muniFeature.properties.GEOID || muniFeature.id;
    if (geoid && munisById.has(String(geoid))) return munisById.get(String(geoid));
    const st = byFips.get(countyFeature.state);
    const stAbbr = muniFeature.properties.STATE || (st ? st.state : '');
    const muniName = muniFeature.properties.NAME || muniFeature.properties.BASENAME || '';
    const base = getMuniBaseName(muniName);
    if (stAbbr && base) {
      const byName = munisByStateName.get(`${stAbbr}:${base}`);
      if (byName?.length === 1) return byName[0];
      const local = byName?.filter(
        (m) => countyKey(m.county) === countyKey(countyFeature.properties.name),
      );
      if (local?.length === 1) return local[0];
    }
    return null;
  }

  const municipalSystems = new WeakMap();
  function indexMunicipalSystems(features, fips) {
    const byFirstWord = d3.group(
      features,
      (feature) => normalize(feature.properties.BASENAME || feature.properties.NAME).split(' ')[0],
    );
    for (const feature of features) {
      const key = fips + ':' + normalize(feature.properties.NAME);
      municipalSystems.set(feature, [...(systemsByReportedPlace.get(key) || [])]);
    }
    for (const system of systemsByCounty.get(fips) || []) {
      // Name-only municipal matching uses the primary county. A secondary county alone
      // identifies neither a particular town nor an address served by the utility.
      if (system.city_served || system.county_fips !== fips) continue;
      const words = new Set(normalize(system.name).split(' '));
      const candidates = [...words].flatMap((word) => byFirstWord.get(word) || []);
      const place = matchPlace(candidates, system);
      if (place) municipalSystems.get(place).push(system);
    }
  }

  function getSystemsForMuni(feature) {
    return municipalSystems.get(feature) || [];
  }

  const statePacks = new Map();
  // Cache an in-flight request so state prefetch and a quick county click share one download.
  // Failed requests are evicted. A temporary network failure must not make points permanent.
  function loadStateMuniPack(stateFips) {
    if (!statePacks.has(stateFips)) {
      const request = d3
        .json(`data/geo/muni_states/${stateFips}.json`)
        .then((pack) => {
          const byCounty = new Map();
          for (const feature of pack.features) {
            for (const fips of feature.properties.COUNTIES) {
              if (!byCounty.has(fips)) byCounty.set(fips, []);
              byCounty.get(fips).push(feature);
            }
          }
          return byCounty;
        })
        .catch(() => {
          statePacks.delete(stateFips);
          return new Map();
        });
      statePacks.set(stateFips, request);
    }
    return statePacks.get(stateFips);
  }
  function placePoint(place) {
    return {
      type: 'Feature',
      id: place.id,
      properties: {
        NAME: place.fullname || place.name,
        BASENAME: place.name,
        TYPE: place.type,
        POPULATION: place.p23 || place.p20,
        DENSITY: place.density,
        COUNTY: place.county,
        STATE: place.state,
        isPointFeature: true,
      },
      geometry: { type: 'Point', coordinates: place.coordinates || [place.lon, place.lat] },
    };
  }
  async function loadMunicipalities(fips) {
    const pack = await loadStateMuniPack(fips.slice(0, 2));
    if (pack.has(fips)) return pack.get(fips);
    const places = munisByCounty.get(fips) || [];
    return places
      .filter((place) => Number.isFinite(place.lon) && Number.isFinite(place.lat))
      .map(placePoint);
  }
  return {
    findPlaces,
    servedPlace,
    matchPlace,
    findCensusMuni,
    loadMunicipalities,
    loadStateMuniPack,
    placePoint,
    indexMunicipalSystems,
    getSystemsForMuni,
  };
}
