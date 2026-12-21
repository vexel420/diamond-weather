// Sky events and where to watch them, saved to data/sky.json. Run by .github/workflows/launches.yml every six hours.
//   npm install --no-save astronomy-engine@2.1.19 satellite.js@5.0.0 && node scripts/build-sky.mjs
// Moon phases, eclipses and planets come from astronomy-engine (computed here, nothing to download). Meteor showers
// are the yearly peaks below. Aurora chances come from NOAA's 3-day Kp forecast and Space Station passes from
// CelesTrak's orbit elements; when either can't be reached, the last saved ones are kept.
// Set SKY_KP and SKY_TLE to local files to build without the network.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const A = require('astronomy-engine');
const sat = require('satellite.js');

const OUT = new URL('../data/sky.json', import.meta.url);
const old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
const NOW = Date.now(), DAY = 86400000, YEAR_AHEAD = 400 * DAY;

// Viewing spots: dark-sky places and parks people travel to. [key, name, region, lat, lon, time zone, darkness]
// darkness: 1 certified dark-sky place or remote park, 2 rural, 3 city
const SPOTS = [
  ['cherry', 'Cherry Springs State Park', 'Pennsylvania', 41.663, -77.823, 'America/New_York', 1],
  ['pickett', 'Pickett CCC Memorial State Park', 'Tennessee', 36.551, -84.797, 'America/Chicago', 1],
  ['obed', 'Obed Wild and Scenic River', 'Tennessee', 36.08, -84.66, 'America/New_York', 1],
  ['smokies', 'Cades Cove, Great Smoky Mountains', 'Tennessee', 35.60, -83.81, 'America/New_York', 2],
  ['mammoth', 'Mammoth Cave National Park', 'Kentucky', 37.19, -86.10, 'America/Chicago', 1],
  ['staunton', 'Staunton River State Park', 'Virginia', 36.70, -78.67, 'America/New_York', 1],
  ['shenandoah', 'Big Meadows, Shenandoah National Park', 'Virginia', 38.53, -78.44, 'America/New_York', 2],
  ['spruce', 'Spruce Knob', 'West Virginia', 38.70, -79.53, 'America/New_York', 2],
  ['greenbank', 'Green Bank Observatory', 'West Virginia', 38.43, -79.84, 'America/New_York', 2],
  ['assateague', 'Assateague Island', 'Maryland', 38.21, -75.15, 'America/New_York', 2],
  ['adirondack', 'Adirondack Sky Center, Tupper Lake', 'New York', 44.22, -74.46, 'America/New_York', 2],
  ['acadia', 'Acadia National Park', 'Maine', 44.35, -68.21, 'America/New_York', 2],
  ['observatory', 'Observatory Park', 'Ohio', 41.59, -81.03, 'America/New_York', 1],
  ['headlands', 'Headlands Dark Sky Park', 'Michigan', 45.78, -84.78, 'America/New_York', 1],
  ['newport', 'Newport State Park', 'Wisconsin', 45.24, -86.99, 'America/Chicago', 1],
  ['voyageurs', 'Voyageurs National Park', 'Minnesota', 48.50, -92.88, 'America/Chicago', 1],
  ['fosterga', 'Stephen C. Foster State Park', 'Georgia', 30.83, -82.36, 'America/New_York', 1],
  ['kissimmee', 'Kissimmee Prairie Preserve State Park', 'Florida', 27.58, -81.05, 'America/New_York', 1],
  ['cypress', 'Big Cypress National Preserve', 'Florida', 25.86, -81.03, 'America/New_York', 1],
  ['bigbend', 'Big Bend National Park', 'Texas', 29.25, -103.25, 'America/Chicago', 1],
  ['enchanted', 'Enchanted Rock State Natural Area', 'Texas', 30.50, -98.82, 'America/Chicago', 1],
  ['llano', 'South Llano River State Park', 'Texas', 30.45, -99.80, 'America/Chicago', 1],
  ['copper', 'Copper Breaks State Park', 'Texas', 34.11, -99.74, 'America/Chicago', 1],
  ['cosmic', 'Cosmic Campground', 'New Mexico', 33.48, -108.92, 'America/Denver', 1],
  ['chaco', 'Chaco Culture National Historical Park', 'New Mexico', 36.06, -107.96, 'America/Denver', 1],
  ['clayton', 'Clayton Lake State Park', 'New Mexico', 36.58, -103.30, 'America/Denver', 1],
  ['dunes', 'Great Sand Dunes National Park', 'Colorado', 37.73, -105.51, 'America/Denver', 1],
  ['gunnison', 'Black Canyon of the Gunnison National Park', 'Colorado', 38.57, -107.72, 'America/Denver', 1],
  ['westcliffe', 'Westcliffe and Silver Cliff', 'Colorado', 38.13, -105.47, 'America/Denver', 1],
  ['arches', 'Arches National Park', 'Utah', 38.73, -109.59, 'America/Denver', 1],
  ['canyonlands', 'Island in the Sky, Canyonlands National Park', 'Utah', 38.46, -109.82, 'America/Denver', 1],
  ['bridges', 'Natural Bridges National Monument', 'Utah', 37.60, -110.01, 'America/Denver', 1],
  ['bryce', 'Bryce Canyon National Park', 'Utah', 37.62, -112.17, 'America/Denver', 1],
  ['capitolreef', 'Capitol Reef National Park', 'Utah', 38.29, -111.26, 'America/Denver', 1],
  ['greatbasin', 'Great Basin National Park', 'Nevada', 38.98, -114.30, 'America/Los_Angeles', 1],
  ['deathvalley', 'Death Valley National Park', 'California', 36.46, -116.87, 'America/Los_Angeles', 1],
  ['joshua', 'Joshua Tree National Park', 'California', 33.87, -115.90, 'America/Los_Angeles', 1],
  ['borrego', 'Borrego Springs', 'California', 33.26, -116.37, 'America/Los_Angeles', 1],
  ['craterlake', 'Crater Lake National Park', 'Oregon', 42.94, -122.11, 'America/Los_Angeles', 2],
  ['goldendale', 'Goldendale Observatory State Park', 'Washington', 45.84, -120.81, 'America/Los_Angeles', 1],
  ['grandcanyon', 'South Rim, Grand Canyon National Park', 'Arizona', 36.06, -112.14, 'America/Phoenix', 1],
  ['flagstaff', 'Lowell Observatory, Flagstaff', 'Arizona', 35.20, -111.66, 'America/Phoenix', 1],
  ['oracle', 'Oracle State Park', 'Arizona', 32.61, -110.73, 'America/Phoenix', 1],
  ['craters', 'Craters of the Moon National Monument', 'Idaho', 43.42, -113.52, 'America/Boise', 1],
  ['stanley', 'Central Idaho Dark Sky Reserve, Stanley', 'Idaho', 44.22, -114.94, 'America/Boise', 1],
  ['glacier', 'Glacier National Park', 'Montana', 48.53, -113.99, 'America/Denver', 1],
  ['badlands', 'Badlands National Park', 'South Dakota', 43.86, -102.34, 'America/Denver', 2],
  ['roosevelt', 'Theodore Roosevelt National Park', 'North Dakota', 46.97, -103.54, 'America/Denver', 1],
  ['maunakea', 'Maunakea Visitor Station', 'Hawaii', 19.76, -155.46, 'Pacific/Honolulu', 1],
  ['haleakala', 'Haleakalā National Park', 'Hawaii', 20.71, -156.25, 'Pacific/Honolulu', 1],
  ['fairbanks', 'Fairbanks', 'Alaska', 64.84, -147.72, 'America/Anchorage', 2],
  ['thingvellir', 'Þingvellir National Park', 'Iceland', 64.26, -21.13, 'Atlantic/Reykjavik', 2],
  ['tromso', 'Tromsø', 'Norway', 69.65, 18.96, 'Europe/Oslo', 2],
  ['tarifa', 'Tarifa', 'Spain', 36.01, -5.60, 'Europe/Madrid', 2],
  ['luxor', 'Luxor', 'Egypt', 25.69, 32.64, 'Africa/Cairo', 2],
  ['sydney', 'Sydney', 'Australia', -33.86, 151.21, 'Australia/Sydney', 3]
];
const obs = s => new A.Observer(s[3], s[4], 0);

// local wall-clock time in a zone to a UTC instant
function offset(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    .formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(ms / 60000) * 60000;
}
function zoned(date, minutes, tz) {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d) + minutes * 60000;
  return guess - offset(guess - offset(guess, tz), tz);
}
const localDate = (ms, tz) => new Date(ms + offset(ms, tz)).toISOString().slice(0, 10);
const addDays = (s, n) => new Date(Date.parse(s + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10);
const iso = ms => new Date(Math.round(ms / 60000) * 60000).toISOString().replace(':00.000Z', 'Z');
const ms = t => t.date.getTime();
const moonPct = at => Math.round(A.Illumination(A.Body.Moon, new Date(at)).phase_fraction * 100);
const altitude = (body, at, s) => { const o = obs(s), eq = A.Equator(body, new Date(at), o, true, true); return A.Horizon(new Date(at), o, eq.ra, eq.dec, 'normal').altitude; };
const riseSet = (body, s, dir, from) => { const t = A.SearchRiseSet(body, obs(s), dir, new Date(from), 2); return t ? ms(t) : null; };

const events = [];
const end = NOW + YEAR_AHEAD;

// ── Full moons, with supermoons (closer than 360,000 km)
const MOON_NAME = ['Wolf', 'Snow', 'Worm', 'Pink', 'Flower', 'Strawberry', 'Buck', 'Sturgeon', 'Harvest', 'Hunter’s', 'Beaver', 'Cold'];
for (let t = A.SearchMoonPhase(180, new Date(NOW - DAY), 40); t && ms(t) < end; t = A.SearchMoonPhase(180, new Date(ms(t) + 20 * DAY), 40)) {
  const at = ms(t), km = Math.round(A.GeoMoon(t).Length() * A.KM_PER_AU), mo = new Date(at).getUTCMonth();
  const s = [];
  SPOTS.forEach((sp, i) => {
    const day = localDate(at, sp[5]);
    const rise = riseSet(A.Body.Moon, sp, +1, zoned(day, 12 * 60, sp[5]));
    if (rise && rise - zoned(day, 12 * 60, sp[5]) < 14 * 3600000) s.push([i, iso(rise + 30 * 60000)]);
  });
  events.push({ id: `moon${iso(at).slice(0, 10)}`, k: 'moon', n: km < 360000 ? `Supermoon, the ${MOON_NAME[mo]} Moon` : `Full ${MOON_NAME[mo]} Moon`, at: iso(at), x: { km, sup: km < 360000 }, s });
}

// ── Meteor showers: the night of each peak (evening date) and the best hourly rate under a dark sky
const SHOWERS = [['Quadrantid', 1, 3, 110], ['Lyrid', 4, 21, 18], ['Eta Aquariid', 5, 5, 50], ['Perseid', 8, 12, 100],
  ['Orionid', 10, 20, 20], ['Leonid', 11, 16, 15], ['Geminid', 12, 13, 150], ['Ursid', 12, 21, 10]];
for (let y = new Date(NOW).getUTCFullYear(); y <= new Date(end).getUTCFullYear(); y++) for (const [name, m, d, zhr] of SHOWERS) {
  const day = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const peak = Date.parse(day + 'T08:00:00Z');
  if (peak < NOW - DAY || peak > end) continue;
  const s = SPOTS.map((sp, i) => [i, iso(zoned(addDays(day, 1), 3 * 60, sp[5]))]).filter(([i]) => SPOTS[i][3] > -20 || name === 'Eta Aquariid');
  events.push({ id: `met${name.slice(0, 4).toLowerCase()}${y}`, k: 'meteor', n: `${name} meteor shower`, at: iso(peak), x: { zhr, moon: moonPct(peak) }, s });
}

// ── Eclipses
for (let e = A.SearchLunarEclipse(new Date(NOW - DAY)); ms(e.peak) < end; e = A.NextLunarEclipse(e.peak)) {
  if (e.kind === 'penumbral') continue;
  const at = ms(e.peak), s = [];
  SPOTS.forEach((sp, i) => { const alt = altitude(A.Body.Moon, at, sp); if (alt > 5) s.push([i, iso(at), { alt: Math.round(alt) }]); });
  if (s.length) events.push({ id: `lun${iso(at).slice(0, 10)}`, k: 'lunar', n: `${e.kind === 'total' ? 'Total' : 'Partial'} lunar eclipse`, at: iso(at),
    x: { kind: e.kind, total: Math.round(e.sd_total * 2), partial: Math.round(e.sd_partial * 2) }, s });
}
for (let e = A.SearchGlobalSolarEclipse(new Date(NOW - DAY)); ms(e.peak) < end; e = A.NextGlobalSolarEclipse(e.peak)) {
  const at = ms(e.peak), s = [];
  SPOTS.forEach((sp, i) => {
    const L = A.SearchLocalSolarEclipse(new Date(at - 2 * DAY), obs(sp));
    if (Math.abs(ms(L.peak.time) - at) > DAY || L.peak.altitude < 2 || L.obscuration < 0.3) return;
    s.push([i, iso(ms(L.peak.time)), { kind: L.kind, o: Math.round(L.obscuration * 100) }]);
  });
  if (s.length) events.push({ id: `sol${iso(at).slice(0, 10)}`, k: 'solar', n: `${e.kind[0].toUpperCase()}${e.kind.slice(1)} solar eclipse`, at: iso(at), x: { kind: e.kind }, s });
}

// ── Bright planets: outer planets at opposition, Venus and Mercury at their farthest from the Sun
for (const [body, name] of [[A.Body.Mars, 'Mars'], [A.Body.Jupiter, 'Jupiter'], [A.Body.Saturn, 'Saturn']]) {
  for (let t = A.SearchRelativeLongitude(body, 0, new Date(NOW - DAY)); ms(t) < end; t = A.SearchRelativeLongitude(body, 0, new Date(ms(t) + 30 * DAY))) {
    const at = ms(t), mag = A.Illumination(body, t).mag;
    const s = SPOTS.map((sp, i) => [i, iso(zoned(localDate(at, sp[5]), 22 * 60 + 30, sp[5]))]);
    events.push({ id: `pl${name.toLowerCase()}${iso(at).slice(0, 10)}`, k: 'planet', n: `${name} at its brightest`, at: iso(at), x: { body: name, mag: +mag.toFixed(1), when: 'night' }, s });
  }
}
for (const [body, name] of [[A.Body.Venus, 'Venus'], [A.Body.Mercury, 'Mercury']]) {
  for (let e = A.SearchMaxElongation(body, new Date(NOW - DAY)); ms(e.time) < end; e = A.SearchMaxElongation(body, new Date(ms(e.time) + 10 * DAY))) {
    const at = ms(e.time), mag = A.Illumination(body, e.time).mag, eve = e.visibility === 'evening';
    const s = [];
    SPOTS.forEach((sp, i) => {
      const day = localDate(at, sp[5]);
      const t = eve ? riseSet(A.Body.Sun, sp, -1, zoned(day, 12 * 60, sp[5])) : riseSet(A.Body.Sun, sp, +1, zoned(day, 0, sp[5]));
      if (t) s.push([i, iso(t + (eve ? 45 : -45) * 60000)]);
    });
    events.push({ id: `pl${name.toLowerCase()}${iso(at).slice(0, 10)}`, k: 'planet', n: `${name} in the ${e.visibility} sky`, at: iso(at),
      x: { body: name, mag: +mag.toFixed(1), when: e.visibility, elong: Math.round(e.elongation) }, s });
  }
}

// ── Aurora: NOAA's 3-day Kp forecast. How far south it may show, by Kp, as a rough latitude line over North America
async function getText(url, file) {
  if (file) return readFileSync(file, 'utf8');
  const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'user-agent': 'diamond-weather sky build' } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.text();
}
const keepOld = k => (old?.events || []).filter(e => e.k === k && Date.parse(e.at) > NOW - DAY);
const AURORA_LINE = { 5: 50, 6: 47, 7: 44, 8: 40, 9: 36 };
let aurora = [];
try {
  const raw = JSON.parse(await getText('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json', process.env.SKY_KP));
  const rows = (Array.isArray(raw[0]) ? raw.slice(1).map(r => ({ time_tag: r[0], kp: r[1], observed: r[2] })) : raw)
    .map(r => ({ t: Date.parse(String(r.time_tag).replace(' ', 'T') + (/Z$/.test(r.time_tag) ? '' : 'Z')), kp: +r.kp, kind: r.observed }))
    .filter(r => r.kind !== 'observed' && r.t > NOW - 3 * 3600000 && Number.isFinite(r.kp));
  const nights = new Map();                  // evening date (UTC, 12 hours back covers the American night) → highest Kp
  for (const r of rows) { const d = new Date(r.t - 12 * 3600000).toISOString().slice(0, 10); nights.set(d, Math.max(nights.get(d) || 0, r.kp)); }
  for (const [day, kp] of nights) {
    const line = AURORA_LINE[Math.min(9, Math.floor(kp))];
    const s = SPOTS.map((sp, i) => [i, sp]).filter(([, sp]) => (line && sp[3] >= line) || (kp >= 3 && sp[3] >= 60))
      .map(([i, sp]) => [i, iso(zoned(day, 23 * 60 + 30, sp[5]))]);
    if (s.length) aurora.push({ id: `aur${day}`, k: 'aurora', n: 'Northern lights', at: iso(Date.parse(day + 'T12:00:00Z') + 18 * 3600000), x: { kp: Math.round(kp * 10) / 10 }, s });
  }
} catch (e) { console.warn('Aurora forecast unavailable, keeping the last one:', e.message); aurora = keepOld('aurora'); }
events.push(...aurora);

// ── Space Station: bright passes (at least 30° up, in sunlight, while it's dark where you stand) for the next 10 days
let iss = [];
try {
  const tle = (await getText('https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE', process.env.SKY_TLE)).trim().split(/\r?\n/).map(l => l.trim());
  const rec = sat.twoline2satrec(tle[tle.length - 2], tle[tle.length - 1]);
  const gds = SPOTS.map(sp => ({ latitude: sat.degreesToRadians(sp[3]), longitude: sat.degreesToRadians(sp[4]), height: 0 }));
  const cur = SPOTS.map(() => null), best = new Map();        // spot|evening date → brightest pass
  const STEP = 30000, toDeg = r => r * 180 / Math.PI, COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const dir = az => COMPASS[Math.round(toDeg(az) / 45) % 8];
  for (let t = NOW; t < NOW + 10 * DAY; t += STEP) {
    const d = new Date(t), pv = sat.propagate(rec, d);
    if (!pv.position) continue;
    const ecf = sat.eciToEcf(pv.position, sat.gstime(d));
    gds.forEach((gd, i) => {
      const la = sat.ecfToLookAngles(gd, ecf), el = toDeg(la.elevation);
      if (el >= 10) {
        const p = cur[i] ||= { start: t, from: dir(la.azimuth), max: -1 };
        p.to = dir(la.azimuth); p.end = t;
        if (el > p.max) { p.max = el; p.at = t; p.pos = pv.position; }
      } else if (cur[i]) {
        const p = cur[i]; cur[i] = null;
        if (p.max < 30) return;
        // sunlit: outside Earth's shadow cylinder; dark: the Sun at least 6° below the horizon where you stand
        const sv = A.GeoVector(A.Body.Sun, new Date(p.at), true), sl = Math.hypot(sv.x, sv.y, sv.z);
        const s = [sv.x / sl, sv.y / sl, sv.z / sl], r = [p.pos.x, p.pos.y, p.pos.z];
        const along = r[0] * s[0] + r[1] * s[1] + r[2] * s[2];
        const perp = Math.hypot(r[0] - along * s[0], r[1] - along * s[1], r[2] - along * s[2]);
        if (along < 0 && perp < 6371) return;
        if (altitude(A.Body.Sun, p.at, SPOTS[i]) > -6) return;
        const k = `${i}|${localDate(p.at - 12 * 3600000, SPOTS[i][5])}`;
        if (!best.has(k) || best.get(k).max < p.max) best.set(k, p);
      }
    });
  }
  const byNight = new Map();
  for (const [k, p] of best) {
    const [i, day] = k.split('|');
    if (!byNight.has(day)) byNight.set(day, []);
    byNight.get(day).push([+i, iso(p.at), { el: Math.round(p.max), from: p.from, to: p.to, min: Math.max(1, Math.round((p.end - p.start) / 60000)) }]);
  }
  for (const [day, s] of [...byNight].sort()) iss.push({ id: `iss${day}`, k: 'iss', n: 'Space Station pass', at: iso(Date.parse(day + 'T12:00:00Z') + 12 * 3600000), x: {}, s });
} catch (e) { console.warn('Space Station orbit unavailable, keeping the last passes:', e.message); iss = keepOld('iss'); }
events.push(...iss);

// ── The nearest airports with airline service to each spot, as for launches
const ap = JSON.parse(readFileSync(new URL('../data/airports.json', import.meta.url), 'utf8'));
const served = new Set(JSON.parse(readFileSync(new URL('../data/flights/index.json', import.meta.url), 'utf8')).airports);
try { for (const r of JSON.parse(readFileSync(new URL('../data/flights/intl.json', import.meta.url), 'utf8')).s) { served.add(r[0]); served.add(r[1]); } } catch { /* routes abroad not built yet */ }
const miles = (a, b, c, d) => { const r = x => x * Math.PI / 180, h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return 2 * 3958.8 * Math.asin(Math.sqrt(h)); };
const airports = {};
const spots = SPOTS.map(sp => {
  const around = ok => ap.list.filter(a => ok(a[0]) && Math.abs(a[4] - sp[3]) < 5 && Math.abs(a[5] - sp[4]) < 6)
    .map(a => ({ a, mi: Math.round(miles(sp[3], sp[4], a[4], a[5])) })).filter(x => x.mi <= 250).sort((x, y) => x.mi - y.mi);
  let near = around(c => served.has(c)).slice(0, 3);
  if (!near.length) near = around(() => true).slice(0, 2);
  for (const { a } of near) airports[a[0]] = [a[1], a[4], a[5], ap.zones[a[6]]];
  return [...sp, near.map(x => [x.a[0], x.mi])];
});

events.sort((a, b) => a.at.localeCompare(b.at));
const body = { airports, spots, events };
if (old && JSON.stringify({ airports: old.airports, spots: old.spots, events: old.events }) === JSON.stringify(body)) console.log('Sky events unchanged');
else { writeFileSync(OUT, JSON.stringify({ updated: new Date(NOW).toISOString(), ...body })); console.log(`Saved ${events.length} sky events`); }
const count = {}; for (const e of events) count[e.k] = (count[e.k] || 0) + 1;
console.log(count);
