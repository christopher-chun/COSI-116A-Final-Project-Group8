// Precompute map destinations so a search never needs all 51 municipal boundary packs.
const fs = require('node:fs');
const path = require('node:path');
const d3 = require('../lib/d3.v7/d3.v7.min.js');
const topojson = require('../lib/topojson-client/topojson-client.min.js');
const atlas = require('../data/geo/counties-10m.json');
const index = require('../data/municipalities.json');
const output = path.join(__dirname, '../data/geo/municipal-routes.json');
const counties = topojson.feature(atlas, atlas.objects.counties).features;
const byState = d3.group(counties, (feature) => feature.id.slice(0, 2));
const byCounty = new Map(counties.map((f) => [f.id, f]));
const normalize = (s) => s.normalize('NFC').toLowerCase().trim();

// A simplified coastline may omit a gazetteer point that the finer subdivision
// still contains. GeoJSON and D3 can use opposite ring winding conventions.
function coastalCounty(features, point) {
  const local = features.filter((f) => d3.geoContains(f, point) === d3.geoArea(f) < 2 * Math.PI);
  const codes = new Set(local.flatMap((f) => f.properties.COUNTIES).filter((id) => byCounty.has(id)));
  return codes.size === 1 ? [...codes][0] : null;
}

function routesForState(code, rows) {
  const { features } = require('../data/geo/muni_states/' + code + '.json');
  const byId = new Map(features.map(({ properties: p }) => [p.GEOID, p]));
  const byName = d3.group(features, (f) => normalize(f.properties.NAME));
  return rows.flatMap((place) => {
    const point = [place.lon, place.lat];
    const located = point.every(Number.isFinite);
    // A place may be represented by county subdivisions with different identifiers.
    const exact = byId.get(place.id);
    const namesakes = byName.get(normalize(place.fullname)) || [];
    const options = exact ? [exact] : namesakes.map((f) => f.properties);
    const candidates = [...new Set(options.flatMap((p) => p.COUNTIES))].filter(
      (id) => byCounty.has(id) && id.startsWith(code),
    );
    // For multipart cities prefer the county containing the gazetteer point. Where
    // no polygon matches, the point is only a locator, never a service-area claim.
    const containing =
      located && candidates.length !== 1
        ? (candidates.length ? candidates.map((id) => byCounty.get(id)) : byState.get(code)).find((f) =>
            d3.geoContains(f, point),
          )?.id
        : null;
    const primary =
      containing ||
      (options.length === 1 ? candidates[0] : null) ||
      (located && coastalCounty(features, point));
    if (!primary) return [];
    return [[place.id, [primary, ...candidates.filter((id) => id !== primary && exact)]]];
  });
}

const places = index.data.map((row) => Object.fromEntries(index.cols.map((key, i) => [key, row[i]])));
const routes = Object.fromEntries(
  [...d3.group(places, (p) => p.id.slice(0, 2))].flatMap(([code, rows]) => {
    const file = path.join(__dirname, '../data/geo/muni_states', code + '.json');
    return fs.existsSync(file) ? routesForState(code, rows) : [];
  }),
);
const rendered = JSON.stringify(routes) + '\n';
if (process.argv.includes('--check')) {
  if (fs.readFileSync(output, 'utf8') !== rendered) throw new Error('Municipal routes are out of date');
} else fs.writeFileSync(output, rendered);
process.stdout.write(`Verified ${Object.keys(routes).length} municipal map destinations.\n`);
