// Upcoming rocket launches, from The Space Devs' Launch Library 2 (free, no key, 15 requests an hour).
// Writes data/launches.json: each launch with its pad, time window, status and the nearest airports
// with airline service, plus viewing notes for the launch sites people travel to watch.
// Run every six hours by .github/workflows/launches.yml. The file is only rewritten when a launch changed.
import { readFileSync, writeFileSync } from 'node:fs';

const here = p => new URL(p, import.meta.url);
const API = 'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?mode=normal&limit=100';
const DAYS_AHEAD = 120;
// The public can't travel to watch launches from these countries' sites, and sea launches have no fixed place
const SKIP_COUNTRIES = new Set(['RU', 'KZ', 'CN', 'KP', 'IR']);
// A time this exact or better counts as a launch time; a launch only known to the day still lists, as time pending
const TIMED = new Set(['SEC', 'MIN']);
const DATED = new Set(['SEC', 'MIN', 'HR', 'DAY']);

// Where people watch, by Launch Library location id. Kept to facts that hold launch after launch.
const SITES = {
  12: { area: 'Space Coast', view: 'Popular viewing spots include Space View Park in Titusville, Jetty Park at Port Canaveral and the beaches of Cocoa Beach. The Kennedy Space Center Visitor Complex sells launch viewing tickets for some launches.', at: [28.47, -80.65] },
  27: { area: 'Space Coast', view: 'Popular viewing spots include Space View Park in Titusville, Jetty Park at Port Canaveral and the beaches of Cocoa Beach. The Kennedy Space Center Visitor Complex sells launch viewing tickets for some launches.', at: [28.47, -80.65] },
  11: { area: 'Vandenberg', view: 'The base is closed to the public. Launches are seen from around Lompoc, and after dark from much of the Central and Southern California coast.', at: [34.64, -120.46] },
  143: { area: 'Starbase', view: 'The road to Boca Chica Beach closes before launches. People watch from South Padre Island and Port Isabel, across the water.', at: [26.07, -97.16] },
  21: { area: 'Wallops', view: "NASA's Wallops Visitor Center and Chincoteague Island are the usual viewing spots.", at: [37.93, -75.47] },
  10: { area: 'Mahia Peninsula', view: "Rocket Lab's Launch Complex 1 is on private land at the tip of the Mahia Peninsula, a long drive from the nearest airports.", at: null },
  13: { area: 'Kourou', view: 'The Guiana Space Centre runs public viewing sites for some launches; ask the centre ahead of time.', at: null }
};

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers: { accept: 'application/json' } });
    if (r.ok) return r.json();
    if (i >= 2 || (r.status !== 429 && r.status < 500)) throw new Error(`${r.status} from Launch Library`);
    await sleep(20000 * (i + 1));
  }
}

const rad = x => x * Math.PI / 180;
const miles = (aLat, aLon, bLat, bLon) => {
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLon - aLon) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
};
const ap = JSON.parse(readFileSync(here('../data/airports.json'), 'utf8'));
// airports with airline service: every US schedule airport, and every airport on a US airline's route abroad
const served = new Set(JSON.parse(readFileSync(here('../data/flights/index.json'), 'utf8')).airports);
try { for (const r of JSON.parse(readFileSync(here('../data/flights/intl.json'), 'utf8')).s) { served.add(r[0]); served.add(r[1]); } } catch { /* routes abroad not built yet */ }

const results = [];
let url = API;
const until = Date.now() + DAYS_AHEAD * 86400000;
while (url && results.length < 300) {
  const d = await getJSON(url);
  results.push(...d.results);
  const last = d.results.at(-1);
  url = last && new Date(last.net).getTime() < until && results.length < 300 ? d.next : null;
  if (url) await sleep(5000);
}

const airportsOut = {};
const out = [];
for (const L of results) {
  const prec = L.net_precision?.abbrev || '';
  const status = L.status?.abbrev || '';
  const loc = L.pad?.location || {};
  const country = L.pad?.country?.alpha_2_code || loc.country?.alpha_2_code || '';
  const t = new Date(L.net).getTime();
  if (!DATED.has(prec) || t > until || t < Date.now() - 3 * 3600000) continue;
  if (/success|failure|partial/i.test(status) || SKIP_COUNTRIES.has(country) || !loc.timezone_name) continue;
  const lat = +L.pad.latitude, lon = +L.pad.longitude;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
  const site = SITES[loc.id];
  const [vLat, vLon] = site?.at || [lat, lon];
  // the nearest airports with airline service, and a big one if it's not much farther
  const around = ok => ap.list.filter(a => ok(a[0]) && Math.abs(a[4] - vLat) < 4 && Math.abs(a[5] - vLon) < 5)
    .map(a => ({ a, mi: Math.round(miles(vLat, vLon, a[4], a[5])) })).filter(x => x.mi <= 200).sort((x, y) => x.mi - y.mi);
  // abroad, the nearest airport may have no US airline at all: still name it, so the card says where to fly
  let near = around(c => served.has(c)).slice(0, 3);
  if (!near.length) near = around(() => true).slice(0, 2);
  for (const { a } of near) airportsOut[a[0]] = [a[1], a[4], a[5], ap.zones[a[6]]];
  const rocket = L.rocket?.configuration?.full_name || L.rocket?.configuration?.name || '';
  const mission = L.mission?.name || L.name.split('|').slice(1).join('|').trim() || L.name;
  out.push({
    id: L.id, n: mission, r: rocket, p: L.launch_service_provider?.name || '',
    s: L.net, ws: L.window_start, we: L.window_end, prec, st: status, stn: L.status?.name || '',
    prob: L.probability ?? null, wc: L.weather_concerns || '',
    pad: L.pad.name, loc: loc.name, site: site?.area || '', view: site?.view || '',
    lat: +lat.toFixed(4), lon: +lon.toFixed(4), tz: loc.timezone_name,
    orbit: L.mission?.orbit?.name || '', desc: (L.mission?.description || '').split('\n')[0].slice(0, 400),
    map: L.pad.map_url || '', ap: near.map(x => [x.a[0], x.mi]), timed: TIMED.has(prec)
  });
}
out.sort((a, b) => a.s.localeCompare(b.s));
let before = null;
try { before = JSON.parse(readFileSync(here('../data/launches.json'), 'utf8')); } catch { /* first run */ }
if (before && JSON.stringify(before.launches) === JSON.stringify(out) && JSON.stringify(before.airports) === JSON.stringify(airportsOut)) {
  console.log(`No change: ${out.length} launches`);
  process.exit(0);
}
writeFileSync(here('../data/launches.json'), JSON.stringify({ updated: new Date().toISOString(), source: 'The Space Devs, Launch Library 2', airports: airportsOut, launches: out }));
console.log(`Wrote ${out.length} launches from ${results.length} listed; ${out.filter(x => !x.ap.length).length} with no airport nearby`);
