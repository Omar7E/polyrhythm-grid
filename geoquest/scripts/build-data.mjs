// Builds the game's data files from open datasets.
//   node scripts/build-data.mjs
// Inputs:  scripts/restcountries-v3.1.json (REST Countries v3.1 archive, MPL-2.0)
//          world-atlas countries-50m (Natural Earth, public domain)
//          flag-icons 4x3 SVGs (MIT)
// Outputs: shared/countries.json   compact country records (used by the app and the API)
//          public/world.json       TopoJSON map, one feature per country/territory code
//          shared/world.json       same map, bundled into the API functions
//          public/flags/xx.svg     flags
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as topojsonClient from 'topojson-client';
import * as topojsonServer from 'topojson-server';
import * as topojsonSimplify from 'topojson-simplify';
import { geoCentroid, geoArea } from 'd3-geo';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rc = JSON.parse(fs.readFileSync(path.join(root, 'scripts/restcountries-v3.1.json'), 'utf8'));
const atlas = require('world-atlas/countries-50m.json');

// ---------- territories: who they belong to ----------
const SOVEREIGN = {
  AW: ['NL', 'Constituent country of the Kingdom of the Netherlands'],
  CW: ['NL', 'Constituent country of the Kingdom of the Netherlands'],
  SX: ['NL', 'Constituent country of the Kingdom of the Netherlands'],
  BQ: ['NL', 'Special municipalities of the Netherlands'],
  AI: ['GB', 'British Overseas Territory'], BM: ['GB', 'British Overseas Territory'],
  KY: ['GB', 'British Overseas Territory'], FK: ['GB', 'British Overseas Territory'],
  GI: ['GB', 'British Overseas Territory'], IO: ['GB', 'British Overseas Territory'],
  MS: ['GB', 'British Overseas Territory'], PN: ['GB', 'British Overseas Territory'],
  SH: ['GB', 'British Overseas Territory'], GS: ['GB', 'British Overseas Territory'],
  TC: ['GB', 'British Overseas Territory'], VG: ['GB', 'British Overseas Territory'],
  GG: ['GB', 'British Crown Dependency'], JE: ['GB', 'British Crown Dependency'], IM: ['GB', 'British Crown Dependency'],
  AX: ['FI', 'Autonomous region of Finland'],
  FO: ['DK', 'Self-governing territory of the Kingdom of Denmark'],
  GL: ['DK', 'Self-governing territory of the Kingdom of Denmark'],
  AS: ['US', 'Unincorporated territory of the United States'], GU: ['US', 'Unincorporated territory of the United States'],
  MP: ['US', 'Commonwealth in union with the United States'], PR: ['US', 'Commonwealth of the United States'],
  VI: ['US', 'Unincorporated territory of the United States'], UM: ['US', 'Island areas of the United States'],
  GF: ['FR', 'Overseas region of France'], GP: ['FR', 'Overseas region of France'],
  MQ: ['FR', 'Overseas region of France'], RE: ['FR', 'Overseas region of France'], YT: ['FR', 'Overseas region of France'],
  BL: ['FR', 'Overseas collectivity of France'], MF: ['FR', 'Overseas collectivity of France'],
  PM: ['FR', 'Overseas collectivity of France'], WF: ['FR', 'Overseas collectivity of France'],
  PF: ['FR', 'Overseas country of France'], NC: ['FR', 'Special collectivity of France'],
  TF: ['FR', 'Overseas territory of France'],
  CC: ['AU', 'External territory of Australia'], CX: ['AU', 'External territory of Australia'],
  HM: ['AU', 'External territory of Australia'], NF: ['AU', 'External territory of Australia'],
  CK: ['NZ', 'Self-governing state in free association with New Zealand'],
  NU: ['NZ', 'Self-governing state in free association with New Zealand'],
  TK: ['NZ', 'Dependent territory of New Zealand'],
  BV: ['NO', 'Dependent territory of Norway'], SJ: ['NO', 'Unincorporated area of Norway'],
  HK: ['CN', 'Special Administrative Region of China'], MO: ['CN', 'Special Administrative Region of China'],
};
const PARTIAL = { // sovereign states outside the UN or with limited recognition
  VA: 'UN observer state', PS: 'UN observer state, partially recognised',
  XK: 'Partially recognised state', TW: 'De facto independent, limited recognition',
};

// Extra names players commonly type.
const ALIASES = {
  US: ['USA', 'America', 'United States of America', 'US'], GB: ['UK', 'Britain', 'Great Britain', 'England'],
  CZ: ['Czech Republic'], CI: ['Ivory Coast', "Cote d'Ivoire"], CD: ['DRC', 'DR Congo', 'Congo-Kinshasa', 'Democratic Republic of the Congo', 'Zaire'],
  CG: ['Congo-Brazzaville', 'Republic of the Congo', 'Congo'], KP: ['North Korea'], KR: ['South Korea', 'Korea'],
  MK: ['Macedonia'], SZ: ['Swaziland'], MM: ['Burma'], TL: ['East Timor'], CV: ['Cape Verde'],
  VA: ['Vatican', 'Holy See'], RU: ['Russia'], TR: ['Turkey', 'Turkiye'], FM: ['Micronesia'],
  PS: ['Palestine'], LA: ['Laos'], SY: ['Syria'], IR: ['Iran'], VN: ['Vietnam'], BN: ['Brunei'],
  BO: ['Bolivia'], VE: ['Venezuela'], TZ: ['Tanzania'], MD: ['Moldova'], TW: ['Taiwan'],
  AE: ['UAE', 'Emirates'], NL: ['Holland'], ST: ['Sao Tome', 'Sao Tome and Principe'], KN: ['St Kitts', 'Saint Kitts'],
  LC: ['St Lucia'], VC: ['St Vincent', 'Saint Vincent'], MF: ['St Martin'], BL: ['St Barts', 'St Barthelemy'],
  SH: ['St Helena', 'Saint Helena'], PM: ['St Pierre and Miquelon'], VI: ['US Virgin Islands', 'USVI'],
  VG: ['BVI', 'British Virgin Islands'], FK: ['Falklands', 'Malvinas'], GS: ['South Georgia and the South Sandwich Islands'],
  HM: ['Heard Island'], UM: ['US Minor Outlying Islands'], BA: ['Bosnia'], TT: ['Trinidad', 'Tobago'],
  AG: ['Antigua', 'Barbuda'], GW: ['Guinea Bissau'], GQ: ['Eq Guinea'], CF: ['CAR'], DO: ['Dominican Rep'],
  PG: ['PNG'], SB: ['Solomons'], VU: ['New Hebrides'], LK: ['Ceylon'], TH: ['Siam'], IE: ['Eire'],
  CN: ['PRC'], EH: ['Sahrawi Republic'], PN: ['Pitcairn'], CC: ['Cocos Islands', 'Keeling Islands'],
  TC: ['Turks and Caicos'], WF: ['Wallis'], SJ: ['Svalbard'], HK: ['Hongkong'], MO: ['Macao'],
  BQ: ['Bonaire', 'Bonaire Sint Eustatius and Saba'], SX: ['Sint Maarten'], KM: ['Comoro Islands'],
};

// ---------- countries ----------
const byCca3 = Object.fromEntries(rc.map((c) => [c.cca3, c.cca2]));
const countries = rc.map((c) => {
  const code = c.cca2;
  const sov = SOVEREIGN[code];
  let kind;
  if (code === 'AQ') kind = 'continent';
  else if (code === 'EH') kind = 'disputed';
  else if (PARTIAL[code]) kind = 'partial';
  else if (sov) kind = 'territory';
  else kind = 'un';
  const status = code === 'AQ' ? 'Governed by the Antarctic Treaty System'
    : code === 'EH' ? 'Disputed territory, mostly administered by Morocco'
    : PARTIAL[code] ?? sov?.[1] ?? 'UN member state';
  const nativeNames = Object.values(c.name.nativeName ?? {}).map((n) => n.common);
  const alt = new Set([
    c.name.official,
    ...(ALIASES[code] ?? []),
    ...(c.altSpellings ?? []).filter((s) => s.length > 3 && !/^[A-Z]{2,4}$/.test(s)),
  ]);
  alt.delete(c.name.common);
  const idd = c.idd?.root ? (c.idd.suffixes?.length === 1 ? c.idd.root + c.idd.suffixes[0] : c.idd.root) : null;
  return {
    code,
    cca3: c.cca3,
    name: c.name.common,
    official: c.name.official,
    native: nativeNames.find((n) => n !== c.name.common) ?? null,
    alt: [...alt],
    capital: c.capital ?? [],
    capLatLng: c.capitalInfo?.latlng ?? c.latlng,
    latlng: c.latlng,
    region: c.region,
    subregion: c.subregion ?? c.region,
    continents: c.continents,
    languages: Object.values(c.languages ?? {}),
    currencies: Object.entries(c.currencies ?? {}).map(([k, v]) => ({ code: k, name: v.name, symbol: v.symbol ?? '' })),
    borders: (c.borders ?? []).map((b) => byCca3[b]).filter(Boolean),
    area: c.area,
    population: c.population,
    landlocked: !!c.landlocked,
    kind,
    sovereign: sov?.[0] ?? null,
    status,
    tld: c.tld?.[0] ?? null,
    calling: idd,
    drive: c.car?.side ?? 'right',
    timezones: c.timezones ?? [],
    weekStart: c.startOfWeek ?? 'monday',
    demonym: c.demonyms?.eng?.m ?? null,
    gini: c.gini ? Object.values(c.gini)[0] : null,
    emoji: c.flag,
  };
}).sort((a, b) => a.name.localeCompare(b.name));

// ---------- map ----------
const fc = topojsonClient.feature(atlas, atlas.objects.countries);
const byNum = Object.fromEntries(rc.filter((c) => c.ccn3).map((c) => [c.ccn3, c.cca2]));
const parts = {}; // code -> list of polygons (each = array of rings)
const add = (code, poly) => (parts[code] ??= []).push(poly);
const near = (pt, table) => {
  let best = null, bd = Infinity;
  for (const [code, [lon, lat]] of Object.entries(table)) {
    const d = (pt[0] - lon) ** 2 + (pt[1] - lat) ** 2;
    if (d < bd) { bd = d; best = code; }
  }
  return best;
};
for (const f of fc.features) {
  const g = f.geometry;
  if (!g) continue;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  const nm = f.properties.name;
  let code = f.id ? byNum[f.id] : null;
  if (nm === 'Kosovo') code = 'XK';
  if (nm === 'Somaliland') code = 'SO';
  if (nm === 'N. Cyprus') code = 'CY';
  if (nm === 'Siachen Glacier') code = null;
  for (const poly of polys) {
    const c = geoCentroid({ type: 'Polygon', coordinates: poly });
    let k = code;
    if (nm === 'Indian Ocean Ter.') k = near(c, { CX: [105.7, -10.5], CC: [96.8, -12.2] });
    else if (code === 'FR' && !(c[0] > -6 && c[0] < 10 && c[1] > 41 && c[1] < 52))
      k = near(c, { GF: [-53, 4], GP: [-61.5, 16.2], MQ: [-61, 14.6], RE: [55.5, -21.1], YT: [45.1, -12.8] });
    else if (code === 'NO' && (c[1] > 74 || c[0] < -5)) k = 'SJ';
    else if (code === 'NL' && c[1] < 25) k = 'BQ';
    if (k) add(k, poly);
  }
}
const features = Object.entries(parts).map(([code, polys]) => ({
  type: 'Feature', id: code, properties: {},
  geometry: polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys },
}));
let topo = topojsonServer.topology({ countries: { type: 'FeatureCollection', features } }, 1e5);
topo = topojsonSimplify.presimplify(topo);
topo = topojsonSimplify.simplify(topo, 1e-4); // steradians: keeps small islands, drops dense coastline detail
topo = topojsonClient.quantize(topo, 1e5);
const mapped = new Set(features.map((f) => f.id));

// Tiny or missing shapes get a clickable dot in the app.
for (const c of countries) {
  const f = features.find((x) => x.id === c.code);
  const sr = f ? geoArea(f) : 0;
  const km2 = sr * 6371 * 6371;
  c.dot = !f || km2 < 3000;
  c.hasShape = !!f;
}

fs.mkdirSync(path.join(root, 'shared'), { recursive: true });
fs.mkdirSync(path.join(root, 'public/flags'), { recursive: true });
fs.writeFileSync(path.join(root, 'shared/countries.json'), JSON.stringify(countries));
const topoStr = JSON.stringify(topo);
fs.writeFileSync(path.join(root, 'public/world.json'), topoStr);
fs.writeFileSync(path.join(root, 'shared/world.json'), topoStr);
const flagDir = path.dirname(require.resolve('flag-icons/package.json')) + '/flags/4x3';
for (const c of countries) {
  fs.copyFileSync(path.join(flagDir, c.code.toLowerCase() + '.svg'), path.join(root, 'public/flags', c.code + '.svg'));
}
console.log(`countries: ${countries.length}, shapes: ${mapped.size}, dots: ${countries.filter((c) => c.dot).length}, topo: ${(topoStr.length / 1024).toFixed(0)} KB`);
console.log('no shape:', countries.filter((c) => !c.hasShape).map((c) => c.code).join(' '));
