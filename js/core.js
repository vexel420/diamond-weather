// Loading games, weather, ticket prices, and working out scores and trips. No DOM in this file.
import { STADIUMS } from './abroad.js?v=41';
import { AIRPORTS, MLB_VENUES, AAA_VENUES, NHL_ARENAS, NBA_VENUES, NFL_VENUES, VENUE_NOTES } from './data.js?v=41';

// ───────── Dates and time zones ─────────
export const pad = n => String(n).padStart(2, '0');
export function todayStr() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
const addMemo = new Map();
export function addDays(s, n) {
  if (!n) return s;
  const k = s + n;
  let v = addMemo.get(k);
  if (v === undefined) {
    const [y, m, d] = s.split('-').map(Number);
    if (addMemo.size > 50000) addMemo.clear();
    addMemo.set(k, v = new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10));
  }
  return v;
}
// Building a time-zone formatter is slow, and trip planning converts times many thousands of times,
// so each formatter is made once and each answer is remembered.
const formatters = new Map();
const formatter = (kind, tz) => {
  const k = kind + tz;
  let f = formatters.get(k);
  if (!f) formatters.set(k, f = kind === 'd'
    ? new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    : new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  return f;
};
const memo = (map, k, make) => { let v = map.get(k); if (v === undefined) { if (map.size > 200000) map.clear(); map.set(k, v = make()); } return v; };
const dayMemo = new Map(), zonedMemo = new Map();
export function dateInZone(ms, tz) {
  return memo(dayMemo, Math.floor(ms / 60000) + tz, () => formatter('d', tz).format(new Date(ms)).slice(0, 10));
}
function zoneOffsetMs(ms, tz) {
  const p = {};
  for (const x of formatter('t', tz).formatToParts(new Date(ms))) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
// The instant at which a wall clock in `tz` reads dateStr hh:mm.
// On days without a clock change (all but two a year) that is midnight plus the minutes, which is quick.
const dayStarts = new Map();
export function zonedTime(dateStr, minutes, tz) {
  let ds = dayStarts.get(dateStr + tz);
  if (ds === undefined) {
    const a = slowZoned(dateStr, 0, tz), b = slowZoned(dateStr, 1439, tz);
    if (dayStarts.size > 50000) dayStarts.clear();
    dayStarts.set(dateStr + tz, ds = b - a === 1439 * 60000 ? a : null);
  }
  return ds === null ? slowZoned(dateStr, minutes, tz) : ds + minutes * 60000;
}
function slowZoned(dateStr, minutes, tz) {
  return memo(zonedMemo, `${dateStr}|${minutes}|${tz}`, () => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const guess = Date.UTC(y, m - 1, d, 0, minutes);
    return guess - zoneOffsetMs(guess - zoneOffsetMs(guess, tz), tz);
  });
}
export function clock(ms, tz, withZone) {
  return new Date(ms).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', ...(withZone ? { timeZoneName: 'short' } : {}) });
}
const hourKey = ms => new Date(ms).toISOString().slice(0, 13) + ':00';

// Replies are kept for 10 minutes, so going back to a tab or dates you just looked at is instant.
// Identical requests made at the same time share one download.
const CACHE_MS = 10 * 60 * 1000;
const replies = new Map();
function getJSON(url, ms = 12000, tries = 2) {
  const hit = replies.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.reply;
  const reply = fetchJSON(url, ms, tries);
  replies.set(url, { at: Date.now(), reply });
  reply.catch(() => replies.delete(url));   // never keep a failure
  return reply;
}
async function fetchJSON(url, ms, tries) {
  for (let n = 1; ; n++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(ms) });
      if (!res.ok) {
        // keep the service's own words (SeatGeek says "Invalid client credentials"), to show the person
        const detail = await res.json().then(d => d?.message || d?.errors?.[0]?.message || '').catch(() => '');
        throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, detail: String(detail).slice(0, 160), final: res.status >= 400 && res.status < 500 && res.status !== 429 });
      }
      return await res.json();
    } catch (e) {
      if (e.final || n >= tries) throw e;
      await new Promise(r => setTimeout(r, 1500 * n)); // busy services usually answer on the second try
    }
  }
}

// ───────── Schedules ─────────
const BASEBALL_TYPES = { S: 'Spring training', E: 'Exhibition', A: 'All-Star Game', F: 'Wild Card', D: 'Division Series', L: 'League Championship', W: 'World Series' };

// ESPN's logo for each NHL and MLB team, saved by scripts/build-logos.mjs
let logoCache = null;
const logoTable = () => (logoCache ||= getJSON('data/logos.json').then(d => d.logos || {}).catch(() => ({})));
const espnLogo = (logos, name, fallback) => logos[plain(name)] || fallback;

export async function loadBaseball(start, end, sports) {
  const ids = [sports.includes('mlb') && 1, sports.includes('aaa') && 11].filter(Boolean);
  if (!ids.length) return [];
  const [data, logos] = await Promise.all([
    getJSON(`https://statsapi.mlb.com/api/v1/schedule?sportId=${ids.join(',')}&startDate=${start}&endDate=${end}&hydrate=team,venue(location,timezone),probablePitcher`),
    logoTable()
  ]);
  const out = [];
  for (const day of data.dates || []) for (const g of day.games || []) {
    const home = g.teams.home.team, away = g.teams.away.team;
    const sport = home.sport?.id === 11 ? 'aaa' : 'mlb';
    const v = g.venue || {}, loc = v.location || {}, c = loc.defaultCoordinates || {};
    const info = (sport === 'aaa' ? AAA_VENUES : MLB_VENUES)[v.id] || MLB_VENUES[v.id] || null;
    const pitchers = [g.teams.away.probablePitcher?.fullName, g.teams.home.probablePitcher?.fullName];
    out.push({
      id: `b${g.gamePk}`, sport, date: g.officialDate || day.date, tbd: !!g.status?.startTimeTBD,
      // No start time yet: assume a 7 PM local start so the weather and trip estimates have something to work from
      start: g.status?.startTimeTBD ? zonedTime(g.officialDate || day.date, 19 * 60, v.timeZone?.id || 'America/New_York') : new Date(g.gameDate).getTime(), status: g.status?.detailedState || '', label: BASEBALL_TYPES[g.gameType] || '',
      away: { name: away.name, short: away.teamName || away.name, logo: sport === 'mlb' ? espnLogo(logos, away.name, `https://www.mlbstatic.com/team-logos/${away.id}.svg`) : `https://www.mlbstatic.com/team-logos/${away.id}.svg` },
      home: { name: home.name, short: home.teamName || home.name, logo: sport === 'mlb' ? espnLogo(logos, home.name, `https://www.mlbstatic.com/team-logos/${home.id}.svg`) : `https://www.mlbstatic.com/team-logos/${home.id}.svg` },
      venue: v.name || 'Venue to be announced', venueKey: `v${v.id}`,
      city: info?.city || loc.city || '', tz: v.timeZone?.id || 'America/New_York',
      lat: c.latitude, lon: c.longitude,
      info, indoor: false, roof: info?.roof || '', hours: 3,
      note: pitchers[0] && pitchers[1] ? `Probable starters: ${pitchers[0]} and ${pitchers[1]}` : '',
      affiliate: sport === 'aaa' ? (home.parentOrgName || '') : ''
    });
  }
  return out;
}

let nhlCache = null;
export async function loadHockey(start, end) {
  nhlCache ||= await getJSON('data/nhl.json');
  const logos = await logoTable();
  const out = [];
  for (const g of nhlCache.games) {
    const ms = new Date(g.start).getTime();
    const arena = NHL_ARENAS[g.home];
    const atHome = arena && !g.neutral;
    const tz = atHome ? arena.tz : (g.tz || 'America/New_York');
    const date = dateInZone(ms, tz);
    if (date < start || date > end) continue;
    const t = c => ({ name: nhlCache.teams[c]?.name || c, short: nhlCache.teams[c]?.short || c, logo: espnLogo(logos, nhlCache.teams[c]?.name, nhlCache.teams[c]?.logo || '') });
    out.push({
      id: `h${g.id}`, sport: 'nhl', start: ms, date, tbd: false,
      status: g.state === 'OK' ? '' : ({ PPD: 'Postponed', CNCL: 'Cancelled', SUSP: 'Suspended', TBD: 'Time to be announced' }[g.state] || g.state),
      label: g.type === 3 ? 'Playoffs' : (g.neutral ? 'Neutral site' : ''),
      away: t(g.away), home: t(g.home),
      venue: g.venue || arena?.name || '', venueKey: atHome ? `n${g.home}` : `nx${g.venue}`,
      city: atHome ? arena.city : '', tz, lat: atHome ? arena.lat : undefined, lon: atHome ? arena.lon : undefined,
      info: atHome ? arena : null, indoor: true, roof: '', hours: 2.6, note: '', affiliate: '', teamLink: g.tickets
    });
  }
  return out;
}
export const nhlUpdated = () => nhlCache?.updated || null;

export async function nextBaseballDate(after, sports) {
  const ids = [sports.includes('mlb') && 1, sports.includes('aaa') && 11].filter(Boolean);
  // One sport per request: the service caps multi-sport requests at 45 days
  const found = await Promise.all(ids.map(async id => {
    const data = await getJSON(`https://statsapi.mlb.com/api/v1/schedule?sportId=${id}&startDate=${addDays(after, 1)}&endDate=${addDays(after, 240)}`);
    return (data.dates || []).find(x => x.games?.length)?.date || null;
  }));
  return found.filter(Boolean).sort()[0] || null;
}
export function nextHockeyDate(after) {
  if (!nhlCache) return null;
  const g = nhlCache.games.find(x => x.start.slice(0, 10) > after);
  return g ? dateInZone(new Date(g.start).getTime(), NHL_ARENAS[g.home]?.tz || 'America/New_York') : null;
}

// ───────── Team sports from ESPN: NBA, NFL, WNBA, MLS, NWSL and college ─────────
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports';
const ESPN_PATH = {
  nba: 'basketball/nba', nfl: 'football/nfl', wnba: 'basketball/wnba', mls: 'soccer/usa.1', nwsl: 'soccer/usa.nwsl',
  cfb: 'football/college-football', fcs: 'football/college-football', mbb: 'basketball/mens-college-basketball',
  wbb: 'basketball/womens-college-basketball', mhk: 'hockey/mens-college-hockey', cbase: 'baseball/college-baseball',
  epl: 'soccer/eng.1', liga: 'soccer/esp.1', seriea: 'soccer/ita.1', bund: 'soccer/ger.1', ucl: 'soccer/uefa.champions', ligamx: 'soccer/mex.1',
  six: 'rugby/180659', rwc: 'rugby/164205', wwc: 'soccer/fifa.wwc', cwc: 'cricket/8039'
};
// Leagues outside the US, with the letter their stadiums have in abroad.js
const ABROAD_KEY = { epl: 's', liga: 's', seriea: 's', bund: 's', ucl: 's', ligamx: 's', six: 'r', rwc: 'r', wwc: 's', cwc: 'c' };
// World Cup matches are on neutral ground: "France vs Japan", not "Japan at France"
const CUP_NAME = { ucl: 'Champions League', six: 'Six Nations', rwc: 'Rugby World Cup', wwc: "Women's World Cup", cwc: 'Cricket World Cup' };
const NEUTRAL = new Set(['rwc', 'wwc', 'cwc']);
// When each cup is played, so nothing is asked for outside it. The Six Nations is every February and March.
const CUP_DATES = { rwc: ['2027-10-01', '2027-11-13'], wwc: ['2027-06-24', '2027-07-25'], cwc: ['2027-10-02', '2027-11-22'] };
const cupOff = (sport, start, end) => CUP_DATES[sport] ? end < CUP_DATES[sport][0] || start > CUP_DATES[sport][1]
  : sport === 'six' && start.slice(0, 4) === end.slice(0, 4) && (end.slice(5) < '01-31' || start.slice(5) > '03-31');
// What a card, calendar entry or link calls the event. A round whose teams aren't known goes by its name.
export const matchName = (g, part = 'name') => g.title || (g.round ? (part === 'short' ? g.round : `${CUP_NAME[g.sport]} ${/^Super/.test(g.round) ? g.round : g.round.toLowerCase()}`)
  : g.vs ? `${g.home?.[part]} vs ${g.away?.[part]}` : `${g.away?.[part]} at ${g.home?.[part]}`);
// groups=80 is the top football division (FBS), 81 the second (FCS), 50 Division I basketball
const ESPN_EXTRA = { cfb: '&groups=80&limit=300', fcs: '&groups=81&limit=300', mbb: '&groups=50&limit=500', wbb: '&groups=50&limit=500', mhk: '&limit=200', cbase: '&limit=500' };
const GAME_HOURS = { nba: 2.5, nfl: 3.25, wnba: 2.25, mls: 2, nwsl: 2, cfb: 3.5, fcs: 3.25, mbb: 2.25, wbb: 2.25, mhk: 2.6, cbase: 3.25,
  epl: 2, liga: 2, seriea: 2, bund: 2, ucl: 2, ligamx: 2, six: 2, rwc: 2, wwc: 2, cwc: 8 };
// When the start time is unknown, plan around an early start: arriving early beats missing kickoff
const ASSUMED_START = { nba: 19 * 60, nfl: 12 * 60, wnba: 18 * 60, mls: 18 * 60, nwsl: 18 * 60, cfb: 12 * 60, fcs: 12 * 60, mbb: 17 * 60, wbb: 17 * 60, mhk: 18 * 60, cbase: 13 * 60,
  epl: 12.5 * 60, liga: 14 * 60, seriea: 12.5 * 60, bund: 15.5 * 60, ucl: 18.75 * 60, ligamx: 17 * 60, six: 14 * 60, rwc: 12 * 60, wwc: 13 * 60, cwc: 10 * 60 };
const INDOOR = new Set(['nba', 'wnba', 'mbb', 'wbb', 'mhk']);
export const COLLEGE = new Set(['cfb', 'fcs', 'mbb', 'wbb', 'mhk', 'cbase']);

// Each college team's conference, per sport, saved by scripts/build-venues.mjs
let confCache = null;
const conferenceTable = () => (confCache ||= getJSON('data/conferences.json').then(d => d.conferences || {}).catch(() => ({})));
const ET = 'America/New_York';
// ESPN sometimes sends a placeholder date (seen: January 1993). It still files each game under the right
// day, so a date more than a day away from the day we asked for is treated as unknown.
function espnStart(e, asked) {
  const at = new Date(e.date).getTime();
  const day = Number.isFinite(at) ? dateInZone(at, ET) : '';
  const ok = day >= addDays(asked, -1) && day <= addDays(asked, 1);
  return ok ? { at, lost: false } : { at: zonedTime(asked, 12 * 60, ET), lost: true };
}
export const ESPN_SPORTS = Object.keys(ESPN_PATH);
// "apertura---quarterfinals" or "round-of-16": the round, when it's a knockout one
function roundName(slug) {
  const m = (slug || '').match(/(round-of-\d+|knockout-round-playoffs?|quarterfinals?|semifinals?|bronze-final|finals?|third-place[a-z-]*|play-in[a-z-]*)$/);
  return m ? (s => s[0].toUpperCase() + s.slice(1))(m[1].replace(/-/g, ' ')) : '';
}
// Cricket files the round under the match: "1st Semi-Final", "Super Sevens", or "Group A" (shown on the card too)
const cricketRound = s => /semi/i.test(s || '') ? 'Semifinal' : s || '';
// A knockout match whose teams aren't known yet: "TBD Home", "TBA", "Semifinal 1 Winner"
const undecided = t => /^(tbd|tba|tbc)\b|\bwinner\b/i.test(t.name || '');
const singular = s => s.replace(/finals$/, 'final').replace(/^Finals?$/, 'Final');
// Matches announced but not in ESPN's feed yet, kept by hand in data/fixtures.json
let fixtureFile = null;
const fixtureTable = () => (fixtureFile ||= getJSON('data/fixtures.json').catch(() => ({})));
// European leagues list a round on one placeholder day until TV picks the days. ESPN marks the time as unknown for most;
// for the Premier League every match of the round simply has the same start. The last round really is played all at once.
const SET_LATER = new Set(['liga', 'seriea', 'bund']);
function daysNotSet(sport, page) {
  if (sport !== 'epl') return false;
  const at = (page.events || []).map(e => e.date), most = Math.max(0, ...at.map(x => at.filter(y => y === x).length));
  return most >= 8 && at[0].slice(5, 10) < '05-23';
}

// ESPN's "Tickets as low as $13" line, with the Vivid Seats link it points to
function espnPrice(tk) {
  const m = tk?.summary?.match(/\$\s?([\d,]+(?:\.\d+)?)/);
  const url = tk?.links?.[0]?.href || null;
  const vivid = /vividseats/i.test(url || '') ? url : null;
  const listings = Number.isFinite(tk?.numberAvailable) ? tk.numberAvailable : null;   // tickets Vivid Seats has listed
  return m ? { price: Math.round(parseFloat(m[1].replace(/,/g, ''))), priceSrc: vivid ? 'Vivid Seats' : 'ESPN', vividUrl: vivid, listings } : { price: null, priceSrc: null, vividUrl: vivid, listings };
}

// Where each venue is and its nearest airports, saved by scripts/build-venues.mjs
let venueDb = null;
async function venueTable() {
  if (!venueDb) {
    venueDb = await getJSON('data/venues.json');
    for (const [code, a] of Object.entries(venueDb.airports || {})) AIRPORTS[code] ||= a;
  }
  return venueDb;
}

// Venues without hand-written notes: the nearest airports and a drive estimate
const driveMin = mi => Math.max(15, Math.round((15 + mi * 1.4) / 5) * 5);
function driveInfo(near, city) {
  const routes = near.filter(([c]) => AIRPORTS[c]).map(([c, mi]) => ({
    a: c, mins: driveMin(mi),
    how: `No transit notes for this venue yet. It is about ${mi} miles from ${AIRPORTS[c][0]}, so plan on a rideshare or a rental car${mi > 25 ? ' and allow extra time for game-day traffic' : ''}.`
  }));
  if (!routes.length) return null;
  return { city, drive: true, level: near[0][1] <= 12 ? 2 : 1, routes };
}

// A venue missing from the saved table (a new stadium, a neutral-site or overseas game) is looked up by city
let airportRows = null;
const geoCache = new Map();
const US_STATES = { AL:'Alabama', AK:'Alaska', AZ:'Arizona', AR:'Arkansas', CA:'California', CO:'Colorado', CT:'Connecticut', DE:'Delaware', DC:'District of Columbia', FL:'Florida', GA:'Georgia', HI:'Hawaii', ID:'Idaho', IL:'Illinois', IN:'Indiana', IA:'Iowa', KS:'Kansas', KY:'Kentucky', LA:'Louisiana', ME:'Maine', MD:'Maryland', MA:'Massachusetts', MI:'Michigan', MN:'Minnesota', MS:'Mississippi', MO:'Missouri', MT:'Montana', NE:'Nebraska', NV:'Nevada', NH:'New Hampshire', NJ:'New Jersey', NM:'New Mexico', NY:'New York', NC:'North Carolina', ND:'North Dakota', OH:'Ohio', OK:'Oklahoma', OR:'Oregon', PA:'Pennsylvania', RI:'Rhode Island', SC:'South Carolina', SD:'South Dakota', TN:'Tennessee', TX:'Texas', UT:'Utah', VT:'Vermont', VA:'Virginia', WA:'Washington', WV:'West Virginia', WI:'Wisconsin', WY:'Wyoming' };
async function geocode(place) {
  const state = US_STATES[place.state] || (Object.values(US_STATES).includes(place.state) ? place.state : '');
  const us = !!state && (!place.country || place.country === 'USA');
  const d = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place.city)}&count=10&language=en${us ? '&countryCode=US' : ''}`, 10000);
  const hits = d.results || [];
  const country = /^(England|Scotland|Wales|Northern Ireland)$/.test(place.country) ? 'United Kingdom' : place.country;
  const hit = (us && hits.find(h => h.admin1 === state)) || (!us && (hits.find(h => h.country === country) || hits[0])) || null;
  return hit ? { lat: hit.latitude, lon: hit.longitude, tz: hit.timezone } : null;
}
async function locateUnknown(list) {
  const todo = list.filter(g => g.lat == null && g.place?.city);
  if (!todo.length) return;
  for (const g of todo) {
    const key = `${g.place.city}|${g.place.state}|${g.place.country}`;
    if (!geoCache.has(key)) geoCache.set(key, geocode(g.place).catch(() => null));
  }
  await Promise.all(todo.map(g => geoCache.get(`${g.place.city}|${g.place.state}|${g.place.country}`)));
  for (const g of todo) {
    const loc = await geoCache.get(`${g.place.city}|${g.place.state}|${g.place.country}`);
    if (!loc) continue;
    g.lat = loc.lat; g.lon = loc.lon; g.tz = loc.tz || g.tz;
    if (!g.info) {
      airportRows ||= await getJSON('data/airports.json?v=41').then(d => d.list.map(a => [a[0], a[1], a[4], a[5], d.zones[a[6]]])).catch(() => []);
      const near = airportRows.map(a => [a, miles(loc.lat, loc.lon, a[2], a[3])]).sort((x, y) => x[1] - y[1]).slice(0, 2);
      for (const [a] of near) AIRPORTS[a[0]] ||= [a[1], a[2], a[3], a[4]];
      g.info = driveInfo(near.map(([a, mi]) => [a[0], Math.round(mi)]), g.city);
    }
  }
}

const RUGBY_LOGO = { England: 1, Scotland: 2, Ireland: 3, Wales: 4, France: 9, Italy: 20 };
const HOME_NAME = { r16102: 'Aviva Stadium', r16701: 'Stade de France', r16727: 'Principality Stadium' };
export async function loadEspn(sport, start, end) {
  if (cupOff(sport, start, end)) return [];
  const [db, confs, fixtures] = await Promise.all([venueTable(), conferenceTable(), ['six', 'rwc', 'cwc'].includes(sport) ? fixtureTable() : {}]);
  const conf = confs[sport] || {};
  const college = COLLEGE.has(sport);
  const days = [];
  for (let d = addDays(start, -1); d <= end; d = addDays(d, 1)) days.push(d); // the day before catches late games west of Eastern time
  // a day that fails is kept as a failure, so matches kept by hand still show while ESPN is down
  let failed = null;
  const pages = await Promise.all(days.map(d =>
    getJSON(`${ESPN}/${ESPN_PATH[sport]}/scoreboard?dates=${d.replaceAll('-', '')}${ESPN_EXTRA[sport] || ''}`, 15000).catch(e => { failed = e; return {}; })));
  if (failed && !fixtures[sport]) throw failed;
  const notesFor = sport === 'nba' ? NBA_VENUES : sport === 'nfl' ? NFL_VENUES : {};
  const out = [], seen = new Set();
  const letter = ABROAD_KEY[sport], usSoccer = sport === 'mls' || sport === 'nwsl';
  for (const [pi, page] of pages.entries()) for (const e of page.events || []) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    const c = e.competitions?.[0];
    const home = c?.competitors?.find(t => t.homeAway === 'home'), away = c?.competitors?.find(t => t.homeAway === 'away');
    if (!home || !away) continue;
    let v = c.venue || {}, addr = v.address || {};
    if (letter === 'r' && !addr.country) addr = { city: addr.city, country: addr.state };   // rugby files the country as the state
    // ESPN numbers soccer stadiums separately, so they are saved with an s in front
    let known = letter || usSoccer ? db.venues?.[(letter || 's') + v.id] : db.venues?.[String(v.id)];
    const abroad = letter && STADIUMS[letter + v.id];
    // MLS seasons are published before ESPN lists the stadiums: use the team's usual one until then
    const usual = !v.id && usSoccer ? db.homes?.[`${sport}:${home.team.id}`] : null;
    if (usual) { known = db.venues[usual]; v = { id: usual.slice(1), fullName: known[5] }; addr = { city: known[4].split('|')[0] }; }
    let campus = false;
    const campusId = db.schools?.[plain(home.team.location || home.team.displayName)];
    if (!v.id && college && campusId) {
      // ESPN gives no venue for most college baseball games; the field is on the home school's campus
      known = db.venues[campusId];
      if (known) { campus = true; const [cty, st] = known[4].split('|'); addr = { city: cty, state: st }; }
    }
    // Transit notes: the home team's (NBA, NFL), the notes of the pro team that plays at this venue
    // (a WNBA or MLS game in an NBA arena or NFL stadium), notes for this venue, or the nearest airports
    const hint = known?.[6] ? known[6].split(':') : null;
    const notes = notesFor[home.team.abbreviation] && !c.neutralSite ? notesFor[home.team.abbreviation]
      : hint ? (hint[0] === 'nba' ? NBA_VENUES : NFL_VENUES)[hint[1]] : null;
    const shared = notes?.share ? NHL_ARENAS[notes.share] : null;
    // ESPN sometimes puts the stadium's name in the city field
    const city = shared?.city || abroad?.city || (addr.city && addr.city !== v.fullName ? [addr.city, letter && addr.country].filter(Boolean).join(', ') : '');
    let info = null;
    if (shared) info = shared;
    else if (abroad) info = { city, level: abroad.level, routes: abroad.routes };
    else if (letter) info = known ? driveInfo(known[3], city) : null;
    else if (notes) info = { city, level: notes.level, routes: notes.routes };
    else if (VENUE_NOTES[v.id]?.share) info = NHL_ARENAS[VENUE_NOTES[v.id].share];
    else if (VENUE_NOTES[v.id]) info = { city, ...VENUE_NOTES[v.id] };
    else if (known) info = driveInfo(known[3], city);

    const team = t => {
      const rank = t.curatedRank?.current;
      return {
        name: t.team.displayName || t.team.name || t.team.abbreviation,
        short: (rank && rank <= 25 ? `#${rank} ` : '') + ((college && t.team.location) || (sport === 'cwc' && t.team.displayName) || t.team.shortDisplayName || t.team.name || t.team.abbreviation).replace('United States of America', 'USA'),
        logo: t.team.logo || '', record: t.records?.[0]?.summary || ''
      };
    };
    const A = team(away), H = team(home);
    const round = sport === 'cwc' ? cricketRound(c.description) : letter ? singular(roundName(e.season?.slug)) : '';
    const openA = letter && undecided(A), openH = letter && undecided(H);
    if (openA) A.short = A.name = 'To be decided';
    if (openH) H.short = H.name = 'To be decided';
    const confA = conf[away.team.id], confH = conf[home.team.id];
    const st = e.status?.type || {};
    const headline = (c.notes?.[0]?.headline || '').replace(/\s+presented by.*$/i, '').trim();
    const post = e.season?.type === 3;
    const loose = !st.completed && (letter && SET_LATER.has(sport) && c.timeValid === false || daysNotSet(sport, page));
    const tk = c.tickets?.[0];
    const when = espnStart(e, days[pi]);
    // ESPN gives cricket a placeholder time; the published ones are 10 AM, or 12:30 PM for day-night matches
    const cricket = sport === 'cwc' && c.timeValid === false && abroad && !when.lost;
    if (cricket) {
      const day = dateInZone(when.at, abroad.tz);
      when.at = zonedTime(day, (fixtures.cwcLate || []).includes(`${day} c${v.id}`) ? 12.5 * 60 : 10 * 60, abroad.tz);
    }
    out.push({
      id: `e${e.id}`, sport, rawStart: when.at, timeLost: when.lost, tbd: (c.timeValid === false && !cricket) || when.lost || loose, loose,
      vs: NEUTRAL.has(sport), round: openA && openH ? round || 'Match' : '',
      status: st.name === 'STATUS_SCHEDULED' ? '' : (st.description || ''),
      label: headline.length && headline.length <= 34 ? headline : post ? (sport === 'cfb' ? 'Bowl game' : college ? 'Postseason' : 'Playoffs') : (openA && openH ? '' : round) || (c.neutralSite && !NEUTRAL.has(sport) ? 'Neutral site' : ''),
      college, confs: [confA, confH].filter(Boolean), confGame: confA && confA === confH && confA !== 'Independent' ? confA : '',
      away: A, home: H,
      venue: campus ? `${home.team.location || H.short} campus` : (shared?.name || abroad?.name || v.fullName || 'Venue to be announced').replace(/\s*\([^)]*\)$/, ''),
      venueKey: campus ? `s${home.team.id}` : `e${letter || (usSoccer && db.venues?.[v.id] ? 's' : '')}${v.id || e.id}`, city,
      tz: (shared || abroad)?.tz || known?.[2] || 'America/New_York',
      lat: (shared || abroad || { lat: known?.[0] }).lat, lon: (shared || abroad || { lon: known?.[1] }).lon,
      place: { city: addr.city || '', state: addr.state || '', country: addr.country || '' },
      info, indoor: INDOOR.has(sport) || v.indoor === true || !!abroad?.indoor, roof: abroad?.roof || '', hours: GAME_HOURS[sport],
      note: [A.record && H.record ? `Records: ${A.short} ${A.record}, ${H.short} ${H.record}.` : '',
        usual ? `ESPN hasn't listed the stadium yet, so this is ${H.short}'s usual home.` : '',
        campus ? "ESPN doesn't say which field this game is on, so the location shown is the home school's campus." : ''].filter(Boolean).join(' '),
      affiliate: '', teamLink: null,
      ...espnPrice(tk)
    });
  }
  for (const [t, h, a, key, label] of fixtures[sport] || []) {
    const at = new Date(t).getTime(), s = STADIUMS[key];
    if (out.some(g => (g.venueKey === `e${key}` && Math.abs(g.rawStart - at) < 12 * 3600000) || (h && g.home.name === h && Math.abs(g.rawStart - at) < 4 * 86400000))) continue;
    const side = n => ({ name: n, short: n, logo: RUGBY_LOGO[n] ? `https://a.espncdn.com/i/teamlogos/rugby/teams/500/${RUGBY_LOGO[n]}.png` : '', record: '' });
    out.push({
      id: `f${sport}${t.slice(0, 13)}${key}`, sport, rawStart: at, tbd: false, status: '', vs: NEUTRAL.has(sport), round: h ? '' : label, label: h ? label : '',
      confs: [], confGame: '', away: side(a), home: side(h), venue: s.name || HOME_NAME[key], venueKey: `e${key}`, city: s.city, tz: s.tz, lat: s.lat, lon: s.lon, place: {},
      info: { city: s.city, level: s.level, routes: s.routes }, indoor: false, roof: s.roof || '', hours: GAME_HOURS[sport], note: '', affiliate: '', teamLink: null, price: null, priceSrc: null
    });
  }
  await locateUnknown(out);
  // Local date and start, now that every venue we could place has a time zone
  for (const g of out) {
    if (g.tbd) { g.date = dateInZone(g.rawStart, ET); g.start = zonedTime(g.date, ASSUMED_START[sport], g.tz); }
    else { g.start = g.rawStart; g.date = dateInZone(g.start, g.tz); }
  }
  const shown = out.filter(g => g.date >= start && g.date <= end);
  // still says the league didn't load, with what could be shown
  if (failed) throw Object.assign(failed, { partial: shown });
  return shown;
}

// Prices for NHL and MLB games: their schedules come from the leagues, so match each game to ESPN's
// listing of it (same home team, closest start time) and take ESPN's "tickets from" price.
const ESPN_PRICE_PATH = { nhl: 'hockey/nhl', mlb: 'baseball/mlb' };
const plain = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const nickname = s => plain((s || '').trim().split(/\s+/).pop());
export async function attachEspnPrices(list, start, end) {
  const sports = Object.keys(ESPN_PRICE_PATH).filter(sp => list.some(g => g.sport === sp && g.price == null));
  await Promise.all(sports.map(async sp => {
    const days = [];
    for (let d = addDays(start, -1); d <= end; d = addDays(d, 1)) days.push(d);
    const pages = await Promise.all(days.map(d =>
      getJSON(`${ESPN}/${ESPN_PRICE_PATH[sp]}/scoreboard?dates=${d.replaceAll('-', '')}`, 15000).catch(() => ({}))));
    const events = pages.flatMap((p, i) => (p.events || []).map(e => {
      const c = e.competitions?.[0];
      const when = espnStart(e, days[i]);
      // Games without a set start time (ESPN marks them, and lists them at midnight) are matched by day
      return { ...when, dayOnly: when.lost || c?.timeValid === false, day: days[i], home: c?.competitors?.find(t => t.homeAway === 'home')?.team?.displayName || '', tk: c?.tickets?.[0] };
    })).filter(e => e.tk);
    for (const g of list) {
      if (g.sport !== sp || g.price != null) continue;
      let best = null;
      for (const e of events) {
        // With a usable time, the closest start within 4 hours; without one, the same day
        const gap = e.dayOnly || g.tbd ? (dateInZone(g.start, ET) === e.day ? 0 : Infinity) : Math.abs(e.at - g.start);
        if (gap > 4 * 3600000) continue;
        const same = plain(e.home) === plain(g.home.name) ? 0 : nickname(e.home) === nickname(g.home.name) ? 1 : -1;
        if (same < 0) continue;
        if (!best || same < best.same || (same === best.same && gap < best.gap)) best = { e, same, gap };
      }
      if (best) Object.assign(g, espnPrice(best.e.tk));
    }
  }));
}

// ───────── Golf, tennis and racing, saved by scripts/build-events.mjs; airshows, festivals and park events,
// from the hand-made list in scripts/build-annual.mjs ─────────
let eventDb = null;
async function eventTable() {
  if (!eventDb) {
    const [a, b] = await Promise.all([getJSON('data/events.json'), getJSON('data/annual.json?v=41').catch(() => ({ events: [] }))]);
    eventDb = { ...a, events: [...a.events, ...b.events].sort((x, y) => x.s.localeCompare(y.s)) };
    for (const d of [a, b]) for (const [code, x] of Object.entries(d.airports || {})) AIRPORTS[code] ||= x;
  }
  return eventDb;
}
// Golf and tennis run all day; the land-by time aims to get you there for the morning
const EVENT_START = { golf: 10 * 60, tennis: 11 * 60, racing: 13 * 60, airshow: 11 * 60, festival: 10 * 60, park: 18 * 60 };
const EVENT_HOURS = { golf: 8, tennis: 8, racing: 3, airshow: 5, festival: 8, park: 4 };
// a big-city event's own transit note in place of the generic drive note
const ANNUAL = new Set(['airshow', 'festival', 'park', 'fall']);
function eventInfo(e) {
  const info = driveInfo(e.ap, e.city);
  if (!info || !ANNUAL.has(e.k)) return info;
  if (e.go) return { ...info, drive: false, level: e.lv || info.level, routes: info.routes.map(r => ({ ...r, how: e.go })) };
  const where = e.k === 'fall' ? 'the scenic roads' : e.v || e.city;
  return { ...info, routes: info.routes.map(r => ({ ...r, how: `About ${e.ap.find(x => x[0] === r.a)?.[1]} miles from ${AIRPORTS[r.a][0]} to ${where}. Plan on a rental car${e.k === 'fall' ? '' : ' or a rideshare, and allow extra time for event traffic'}.` })) };
}
export async function loadTournaments(sport, start, end) {
  const db = await eventTable();
  const out = [];
  for (const e of db.events) {
    if (e.k !== sport) continue;
    const tz = e.tz || ET;
    const first = dateInZone(new Date(e.s).getTime(), tz), last = dateInZone(new Date(e.e || e.s).getTime(), tz);
    if (last < start || first > end) continue;
    const day = first < start ? start : first;         // the first day of play inside the dates shown
    const days = [];
    for (let d = first; d <= last && days.length < 31; d = addDays(d, 1)) days.push(d);
    const timed = sport === 'racing' && e.tv;
    const begin = timed ? new Date(e.s).getTime() : zonedTime(day, e.at ?? EVENT_START[sport], tz);
    out.push({
      id: `t${e.k}${e.id}`, sport, start: begin, date: timed ? dateInZone(begin, tz) : day, tbd: false, allDay: !timed && !(e.at != null && days.length === 1),
      multiDay: days.length > 1, days, first, last, dayIndex: days.indexOf(day) + 1,
      status: '', label: e.t, title: e.n, major: !!e.m,
      away: null, home: null,
      venue: e.v || (e.city ? `${e.city}${e.region ? ', ' + e.region : ''}` : 'Location not listed'),
      venueKey: `t${e.v || e.city || e.n}`, city: e.v ? e.city : '', tz,
      lat: e.lat, lon: e.lon, info: e.ap ? eventInfo(e) : null,
      indoor: false, roof: '', hours: e.h || EVENT_HOURS[sport], note: e.note || '', affiliate: '', teamLink: null, price: null
    });
  }
  return out;
}
export async function nextEventDate(sport, after) {
  const db = await eventTable();
  const e = db.events.find(x => x.k === sport && dateInZone(new Date(x.s).getTime(), x.tz || ET) > after);
  return e ? dateInZone(new Date(e.s).getTime(), e.tz || ET) : null;
}

// ───────── Rocket launches, saved daily by scripts/build-launches.mjs from Launch Library 2 ─────────
let launchDb = null;
async function launchTable() {
  if (!launchDb) {
    launchDb = await getJSON('data/launches.json');
    for (const [code, a] of Object.entries(launchDb.airports || {})) AIRPORTS[code] ||= a;
  }
  return launchDb;
}
const LAUNCH_STATUS = { Go: 'Go for launch', TBC: 'Time to be confirmed', TBD: 'Date not final', Hold: 'On hold', 'In Flight': 'In flight' };
function launchInfo(L) {
  const routes = L.ap.filter(([c]) => AIRPORTS[c]).map(([c, mi]) => ({
    a: c, mins: driveMin(mi),
    how: `About ${mi} miles from ${AIRPORTS[c][0]} to ${L.site ? `the ${L.site} viewing spots` : 'the launch site'}. There's no transit that gets close, so plan on a rental car or a rideshare, and allow extra time: roads fill up before a launch.`
  }));
  return routes.length ? { city: L.site, drive: true, level: 1, routes } : null;
}
export async function loadLaunches(start, end) {
  const db = await launchTable();
  const out = [];
  for (const L of db.launches) {
    const t = new Date(L.s).getTime(), date = dateInZone(t, L.tz);
    if (date < start || date > end) continue;
    const ws = L.ws ? new Date(L.ws).getTime() : t, we = L.we ? new Date(L.we).getTime() : t;
    out.push({
      id: `l${L.id}`, sport: 'launch', start: t, date, tbd: !L.timed || L.st === 'TBD', allDay: false,
      status: LAUNCH_STATUS[L.st] || L.stn || '', label: L.r, title: L.n, major: /starship|artemis|crew|new glenn|falcon heavy|vulcan|sls/i.test(`${L.r} ${L.n}`),
      away: null, home: null, venue: L.loc, venueKey: `l${L.loc}`, city: '', tz: L.tz,
      lat: L.lat, lon: L.lon, info: launchInfo(L), indoor: false, roof: '', hours: 1, note: '', affiliate: '', teamLink: null, price: null,
      launch: { provider: L.p, pad: L.pad, window: [ws, we], prob: L.prob, concerns: L.wc, view: L.view, orbit: L.orbit, desc: L.desc, map: L.map, timed: L.timed, prec: L.prec }
    });
  }
  return out;
}
export async function nextLaunchDate(after) {
  const db = await launchTable();
  const L = db.launches.find(x => dateInZone(new Date(x.s).getTime(), x.tz) > after);
  return L ? dateInZone(new Date(L.s).getTime(), L.tz) : null;
}
export const launchUpdated = () => launchDb?.updated || null;

// ───────── Sky events, saved by scripts/build-sky.mjs; each card goes to the viewing spot with the best forecast ─────────
let skyDb = null;
async function skyTable() {
  if (!skyDb) {
    skyDb = await getJSON('data/sky.json?v=41');
    for (const [code, a] of Object.entries(skyDb.airports || {})) AIRPORTS[code] ||= a;
  }
  return skyDb;
}
const SKY_LABEL = { meteor: 'Meteor shower', moon: 'Full moon', lunar: 'Lunar eclipse', solar: 'Solar eclipse', planet: 'Planet', aurora: 'Northern lights', iss: 'Space Station' };
const DARK_WEIGHT = { meteor: 1, aurora: 1, planet: 0.3, iss: 0.2 };   // how much light pollution and moonlight matter
const nightOf = (k, t, tz) => dateInZone(k === 'solar' ? t : t - 6 * 3600000, tz);
function skyCards(db, start, end) {
  const out = [];
  for (const e of db.events) {
    const spots = e.s.map(([i, at, x]) => { const sp = db.spots[i], t = Date.parse(at); return { key: sp[0], name: sp[1], region: sp[2], lat: sp[3], lon: sp[4], tz: sp[5], dark: sp[6], ap: sp[7] || [], t, x: x || {}, date: nightOf(e.k, t, sp[5]) }; })
      .filter(p => p.date >= start && p.date <= end);
    if (!spots.length) continue;
    out.push({
      id: `k${e.id}`, sport: 'sky', tbd: false, allDay: false, status: '', label: SKY_LABEL[e.k], title: e.n,
      major: !!(e.x.sup || e.x.zhr >= 50 || e.x.kp >= 6 || e.k === 'solar' || e.x.kind === 'total'),
      away: null, home: null, indoor: false, roof: '', hours: e.k === 'iss' ? 1 : 2, note: '', affiliate: '', teamLink: null, price: null,
      sky: { kind: e.k, x: e.x, spots }
    });
  }
  return out;
}
function skyScore(g, p, homes) {
  const f = p.f, w = DARK_WEIGHT[g.sky.kind] || 0;
  let s = f ? 100 - f.cc * 0.85 - f.pop * 0.35 - (f.vis != null && f.vis < 16000 ? (16000 - f.vis) / 16000 * 30 : 0) : 60;
  s -= w * ((p.dark - 1) * 10 + (g.sky.x.moon || 0) * 0.15);
  if (p.x.o) s += (p.x.o - 30) * 0.3;
  if (p.x.el) s += (p.x.el - 30) / 4;
  if (p.x.alt != null && p.x.alt < 15) s -= 10;
  p.mi = homes.length ? Math.min(...homes.filter(h => AIRPORTS[h]).map(h => miles(AIRPORTS[h][1], AIRPORTS[h][2], p.lat, p.lon))) : null;
  if (Number.isFinite(p.mi)) s -= Math.min(45, p.mi / 80); else p.mi = null;
  return Math.max(0, Math.min(100, Math.round(s)));
}
function setSpot(g, p) {
  Object.assign(g, { venue: p.name, venueKey: `k${p.key}`, city: p.region, lat: p.lat, lon: p.lon, tz: p.tz, start: p.t, date: dateInZone(p.t, p.tz),
    info: skyInfo(p) });
}
function skyInfo(p) {
  const routes = p.ap.filter(([c]) => AIRPORTS[c]).map(([c, mi]) => ({ a: c, mins: driveMin(mi), how: `About ${mi} miles from ${AIRPORTS[c][0]} to ${p.name}. Plan on a rental car.` }));
  return routes.length ? { city: p.region, drive: true, level: 1, routes } : null;
}
export async function loadSky(start, end, homes) {
  const db = await skyTable();
  const list = skyCards(db, start, end);
  if (!list.length) return list;
  // cloud, rain and visibility at viewing time at every spot within the forecast's reach
  // (the service refuses a request that goes past its last day, 15 days from today in UTC)
  const today = new Date().toISOString().slice(0, 10), last = addDays(today, 15);
  const day = p => new Date(Math.round(p.t / 3600000) * 3600000).toISOString().slice(0, 10);
  const want = list.flatMap(g => g.sky.spots).filter(p => day(p) >= addDays(today, -2) && day(p) <= last);
  const days = want.map(day).sort();
  const places = [...new Map(want.map(p => [p.key, p])).values()];
  if (places.length) {
    const hourly = await hourlyFor('https://api.open-meteo.com/v1/forecast', places,
      `hourly=cloud_cover,precipitation_probability,visibility&start_date=${days[0]}&end_date=${days[days.length - 1]}&timezone=GMT`);
    const by = new Map(places.map((p, i) => [p.key, hourly[i]]));
    for (const p of want) {
      const h = by.get(p.key); if (!h) continue;
      const k = h.time.indexOf(hourKey(Math.round(p.t / 3600000) * 3600000));
      if (k >= 0 && h.cloud_cover[k] != null) p.f = { cc: Math.round(h.cloud_cover[k]), pop: Math.round(h.precipitation_probability?.[k] ?? 0), vis: h.visibility?.[k] ?? null };
    }
  }
  for (const g of list) {
    for (const p of g.sky.spots) p.score = skyScore(g, p, homes);
    g.sky.spots.sort((a, b) => b.score - a.score || (a.mi ?? 0) - (b.mi ?? 0));
    g.sky.all = g.sky.spots;
    g.sky.spots = g.sky.all.slice(0, 6);
    setSpot(g, g.sky.spots[0]);
  }
  return list;
}
export async function nextSkyDate(after) {
  const db = await skyTable();
  const days = db.events.flatMap(e => e.s.map(([i, at]) => nightOf(e.k, Date.parse(at), db.spots[i][5]))).filter(d => d > after).sort();
  return days[0] || null;
}
export const skyCloudText = f => !f ? null : `${f.pop >= 50 ? 'Rain likely' : f.cc <= 10 ? 'Clear' : f.cc <= 35 ? 'Mostly clear' : f.cc <= 70 ? 'Partly cloudy' : 'Cloudy'}, ${f.cc}% cloud`;

// ───────── Broadway, theater and stand-up comedy, from SeatGeek with the user's own client ID ─────────
// Each kind is a SeatGeek category, found by name so a renamed or renumbered category still matches.
const SG = 'https://api.seatgeek.com/2';
const SHOW_KIND = { broadway: /broadway/i, theater: /^theat(er|re)$/i, comedy: /comedy/i, concert: /^concerts?$/i };
const PLACE = { broadway: 'theater', theater: 'theater', comedy: 'venue', concert: 'venue' };
// concerts at these are open to the sky, so the weather counts
const OPEN_AIR = /amphithea|stadium|field|park\b|bowl\b|pavilion|festival|fairground|grounds|lawn|beach|green\b/i;
let sgTax = null;
async function showCategories(key) {
  sgTax ||= getJSON(`${SG}/taxonomies?client_id=${encodeURIComponent(key)}&per_page=500`, 15000).then(d => d.taxonomies || [])
    .catch(e => { sgTax = null; throw e; });
  const list = await sgTax;
  const out = {};
  for (const [k, re] of Object.entries(SHOW_KIND)) out[k] = list.filter(t => re.test(t.name.replace(/_/g, ' ')) || re.test(t.name));
  // theater covers its child categories too, except Broadway, which has its own button
  const top = out.theater.map(t => t.id);
  out.theater = [...out.theater, ...list.filter(t => top.includes(t.parent_id) && !SHOW_KIND.broadway.test(t.name))];
  return out;
}
// Theater-district shows near an arena with transit notes borrow those notes, with the distance said plainly
function nearbyNotes(lat, lon) {
  let best = null;
  for (const v of Object.values(NHL_ARENAS)) {
    if (v.lat == null || !v.routes?.length) continue;
    const d = miles(lat, lon, v.lat, v.lon);
    if (d < 1.5 && (!best || d < best.d)) best = { v, d };
  }
  return best;
}
const showCache = new Map();
export async function loadShows(kind, start, end, key) {
  if (!key) { const e = new Error('SeatGeek client ID needed'); e.nokey = true; throw e; }
  const cats = (await showCategories(key))[kind];
  if (!cats?.length) return [];
  const ck = `${kind}|${start}|${end}|${key}`;
  if (!showCache.has(ck)) showCache.set(ck, (async () => {
    // one request per category: SeatGeek doesn't document a list of ids in one filter
    const seen = new Set(), events = [];
    const pages = await Promise.all(cats.slice(0, 12).map(t => getJSON(`${SG}/events?client_id=${encodeURIComponent(key)}&taxonomies.id=${t.id}`
      + `&datetime_local.gte=${start}T00:00:00&datetime_local.lte=${end}T23:59:59&sort=score.desc&per_page=200`, 20000)));
    for (const d of pages) for (const e of d.events || []) if (!seen.has(e.id)) { seen.add(e.id); events.push(e); }
    return events;
  })().catch(e => { showCache.delete(ck); throw e; }));
  const events = await showCache.get(ck);
  airportRows ||= await getJSON('data/airports.json?v=41').then(d => d.list.map(a => [a[0], a[1], a[4], a[5], d.zones[a[6]]])).catch(() => []);
  const out = [];
  for (const e of events) {
    const v = e.venue || {}, loc = v.location;
    if (!loc || loc.lat == null || !e.datetime_utc || !v.timezone) continue;
    const isBway = (e.taxonomies || []).some(t => SHOW_KIND.broadway.test(t.name)) || /broadway/i.test(e.type || '');
    if (kind === 'theater' && isBway) continue;      // it shows under Broadway instead
    const t = new Date(e.datetime_utc + 'Z').getTime();
    const date = dateInZone(t, v.timezone);
    if (date < start || date > end) continue;
    let info = null;
    const near = nearbyNotes(loc.lat, loc.lon);
    if (near) {
      // about 20 minutes' walk a mile from the arena, or a short subway or taxi ride
      const mi = Math.max(0.5, Math.round(near.d * 2) / 2), walk = Math.max(5, Math.round(near.d * 20 / 5) * 5);
      const away = near.d < 0.3 ? 'a block away' : `about ${mi} mile${mi === 1 || mi === 0.5 ? '' : 's'} away, a ${walk}-minute walk`;
      info = { city: v.city, level: near.d < 0.3 ? near.v.level : Math.min(near.v.level, 3), routes: near.v.routes.map(r => ({ ...r, mins: r.mins + (near.d < 0.3 ? 0 : walk),
        how: `${r.how} Those directions go to ${near.v.name}; the ${PLACE[kind]} is ${away}.` })) };
    } else {
      const ap = airportRows.map(a => [a, miles(loc.lat, loc.lon, a[2], a[3])]).sort((x, y) => x[1] - y[1]).slice(0, 2);
      for (const [a] of ap) AIRPORTS[a[0]] ||= [a[1], a[2], a[3], a[4]];
      info = driveInfo(ap.map(([a, mi]) => [a[0], Math.round(mi)]), v.city);
    }
    const city = [v.city, v.state].filter(Boolean).join(', ');
    const p = e.stats?.lowest_price;
    out.push({
      id: `s${e.id}`, sport: kind, start: t, date, tbd: !!(e.time_tbd || e.datetime_tbd), allDay: false,
      status: '', label: kind === 'broadway' && v.city !== 'New York' ? 'Touring' : '',
      title: e.short_title || e.title, major: (e.score || 0) >= 0.7,
      away: null, home: null, venue: v.name || 'Venue not listed', venueKey: `s${v.id}`, city, tz: v.timezone,
      lat: loc.lat, lon: loc.lon, info, indoor: !(kind === 'concert' && OPEN_AIR.test(v.name || '')), roof: '', hours: kind === 'concert' ? 3 : 2.5, note: '', affiliate: '', teamLink: null,
      price: p != null ? Math.round(p) : null, priceSrc: 'SeatGeek', sgUrl: e.url || null, sgListings: e.stats?.listing_count ?? null, show: { score: e.score || 0, performers: (e.performers || []).map(x => x.name).slice(0, 3) }
    });
  }
  return out;
}

// Korean baseball, from the league's own schedule (scripts/build-kbo.py)
const KBO_TEAMS = { DOOSAN: 'Doosan Bears', HANWHA: 'Hanwha Eagles', KIA: 'Kia Tigers', KIWOOM: 'Kiwoom Heroes', KT: 'KT Wiz', LG: 'LG Twins', LOTTE: 'Lotte Giants', NC: 'NC Dinos', SAMSUNG: 'Samsung Lions', SSG: 'SSG Landers' };
let kboCache = null;
export async function loadKbo(start, end) {
  [kboCache] = await Promise.all([kboCache || getJSON('data/kbo.json'), venueTable()]);
  const out = [];
  for (const [i, [t, away, home, park, status]] of kboCache.games.entries()) {
    const date = t.slice(0, 10);
    if (date < start || date > end) continue;
    const s = STADIUMS['k' + park], town = park[0] + park.slice(1).toLowerCase();
    const team = c => ({ name: KBO_TEAMS[c] || c, short: (KBO_TEAMS[c] || c).split(' ')[0], logo: '' });
    out.push({
      id: `k${t}${home}${kboCache.games.slice(0, i).some(x => x[0] === t && x[2] === home) ? 'b' : ''}`, sport: 'kbo', date, start: new Date(`${t}:00+09:00`).getTime(), tbd: false, status: status || '', label: '',
      away: team(away), home: team(home), venue: s?.name || `${town} ballpark`, venueKey: `ek${park}`, city: s?.city || `${town}, South Korea`, tz: 'Asia/Seoul', lat: s?.lat, lon: s?.lon,
      place: { city: town, state: '', country: 'South Korea' }, info: s ? { city: s.city, level: s.level, routes: s.routes } : null,
      indoor: !!s?.indoor, roof: '', hours: 3.2, note: '', affiliate: '', teamLink: null, price: null, priceSrc: null
    });
  }
  await locateUnknown(out);
  return out;
}
export async function nextKboDate(after) {
  kboCache ||= await getJSON('data/kbo.json');
  return kboCache.games.map(g => g[0].slice(0, 10)).find(d => d > after) || null;
}

// The first day after `after` with games, from ESPN's season calendar or the fixtures kept by hand
export async function nextEspnDate(sport, after) {
  const listed = ['six', 'rwc'].includes(sport) ? (await fixtureTable())[sport] || [] : [];
  const [feed, hand] = await Promise.all([nextInFeed(sport, after), listed.map(f => dateInZone(new Date(f[0]).getTime(), STADIUMS[f[3]].tz)).find(d => d > after) || null]);
  return [feed, hand].filter(Boolean).sort()[0] || null;
}
async function nextInFeed(sport, after) {
  if (CUP_DATES[sport]) {
    if (after < CUP_DATES[sport][0]) return CUP_DATES[sport][0];
    if (after >= CUP_DATES[sport][1]) return null;
  }
  const d = await getJSON(`${ESPN}/${ESPN_PATH[sport]}/scoreboard${ESPN_EXTRA[sport] ? '?' + ESPN_EXTRA[sport].slice(1) : ''}`, 15000);
  const L = d.leagues?.[0];
  if (!L) return null;
  if (L.calendarType === 'day') {
    return (L.calendar || []).map(x => String(x).slice(0, 10)).find(x => x > after) || null;
  }
  if (ABROAD_KEY[sport]) {
    // cups list their rounds instead of days, so look a month at a time
    const round = (L.calendar || []).flatMap(s => s.entries || []).find(r => (r.endDate || '').slice(0, 10) > after);
    const [y, m] = [after, (round?.startDate || '').slice(0, 10)].sort().pop().split('-').map(Number);
    for (let k = 0; k < 4; k++) {
      const at = new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 7);
      const page = await getJSON(`${ESPN}/${ESPN_PATH[sport]}/scoreboard?dates=${at.replace('-', '')}&limit=300`, 15000);
      const day = (page.events || []).map(e => dateInZone(new Date(e.date).getTime(), ET)).filter(x => x > after).sort()[0];
      if (day) return day;
    }
    return null;
  }
  for (const section of L.calendar || []) {
    if (/off ?season/i.test(section.label || '')) continue;
    for (const wk of section.entries || []) {
      if ((wk.endDate || '').slice(0, 10) <= after) continue;
      const w = await getJSON(`${ESPN}/${ESPN_PATH[sport]}/scoreboard?dates=${L.season?.year}&seasontype=${section.value}&week=${wk.value}${ESPN_EXTRA[sport] || ''}`, 15000);
      const day = (w.events || []).map(e => dateInZone(new Date(e.date).getTime(), 'America/New_York')).filter(x => x > after).sort()[0];
      if (day) return day;
    }
  }
  return null;
}

// ───────── Weather ─────────
export const OFFSETS = [-2, -1, 0, 1, 2, 3, 4, 5];
const hourMs = (g, off) => Math.floor(g.start / 3600000) * 3600000 + off * 3600000;

function venueGroups(list) {
  const by = new Map();
  for (const g of list) {
    if (g.lat == null || g.lon == null) continue;
    const k = g.lat.toFixed(2) + ',' + g.lon.toFixed(2);
    if (!by.has(k)) by.set(k, { lat: g.lat, lon: g.lon, games: [] });
    by.get(k).games.push(g);
  }
  return [...by.values()];
}

// Ask for many venues in small batches, so one dropped connection only costs a few venues
async function hourlyFor(base, venues, params) {
  const out = new Array(venues.length).fill(null), size = 14, jobs = [];
  for (let i = 0; i < venues.length; i += size) {
    const part = venues.slice(i, i + size);
    const q = `latitude=${part.map(v => v.lat.toFixed(3)).join(',')}&longitude=${part.map(v => v.lon.toFixed(3)).join(',')}`;
    jobs.push(getJSON(`${base}?${q}&${params}`, 20000, 3)
      .then(d => (Array.isArray(d) ? d : [d]).forEach((x, k) => { out[i + k] = x.hourly || null; }))
      .catch(e => console.warn('Weather batch failed', e)));
  }
  await Promise.all(jobs);
  return out;
}

export async function attachWeather(all, start, end) {
  // Indoor games skip the forecast: it saves most of the weather service's limited requests on busy days
  const list = all.filter(g => !g.indoor);
  const venues = venueGroups(list);
  if (!venues.length) return;
  const units = 'temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=GMT';
  let anyFailed = false;
  const today = new Date().toISOString().slice(0, 10);
  const needA = addDays(start, -1), needB = addDays(end, 2);
  const fA = needA < addDays(today, -2) ? addDays(today, -2) : needA;
  const fB = needB > addDays(today, 15) ? addDays(today, 15) : needB;

  if (fA <= fB) {
    {
      const arr = await hourlyFor('https://api.open-meteo.com/v1/forecast', venues,
        `hourly=temperature_2m,apparent_temperature,precipitation_probability,weather_code,wind_speed_10m,is_day&start_date=${fA}&end_date=${fB}&${units}`);
      if (arr.some(x => !x)) anyFailed = true;
      venues.forEach((v, i) => {
        const h = arr[i]; if (!h) return;
        const idx = new Map(h.time.map((t, k) => [t, k]));
        for (const g of v.games) {
          const hrs = OFFSETS.map(off => {
            const k = idx.get(hourKey(hourMs(g, off)));
            if (k == null || h.temperature_2m[k] == null) return null;
            return {
              off, t: Math.round(h.temperature_2m[k]), feels: h.apparent_temperature[k] ?? h.temperature_2m[k],
              pop: Math.round(h.precipitation_probability[k] ?? 0), wind: Math.round(h.wind_speed_10m[k] ?? 0),
              code: h.weather_code[k], day: h.is_day?.[k] !== 0
            };
          });
          if (hrs[2]) { g.wxHours = hrs; g.wxSrc = 'forecast'; }
          if (g.multiDay) {
            // high, low, feels-like and rain for 10 AM to 6 PM on each day of play
            g.daily = g.days.map(d => {
              const hs = [];
              for (let m = 10 * 60; m <= 18 * 60; m += 60) { const k = idx.get(hourKey(zonedTime(d, m, g.tz))); if (k != null && h.temperature_2m[k] != null) hs.push(k); }
              if (!hs.length) return { date: d };
              const t = hs.map(k => h.temperature_2m[k]), f = hs.map(k => h.apparent_temperature[k] ?? h.temperature_2m[k]);
              const mid = hs[Math.floor(hs.length / 2)];
              return { date: d, hi: Math.round(Math.max(...t)), lo: Math.round(Math.min(...t)), feels: Math.round(f.reduce((a, b) => a + b, 0) / f.length),
                pop: Math.max(...hs.map(k => h.precipitation_probability[k] ?? 0)), code: Math.max(...hs.map(k => h.weather_code[k] ?? 0)), t: Math.round(Math.min(...t)) };
            });
          }
        }
      });
    }
  }

  // Past the forecast horizon: what is typical for that week, from the last three years
  // Typical weather only for dates past the forecast, never as a stand-in when the forecast fails
  const today0 = new Date().toISOString().slice(0, 10);
  const beyond = g => g.date > addDays(today0, 15) || g.date < addDays(today0, -2);
  const blank = venues.filter(v => v.games.some(g => !g.wxHours && beyond(g)));
  if (!blank.length) { if (anyFailed) throw new Error('some weather missing'); return; }
  const lastFull = new Date().getUTCFullYear() - 1;
  const years = []; for (let y = Math.min(+start.slice(0, 4) - 1, lastFull); years.length < 3; y--) years.push(y);
  const shift = (s, y) => y + s.slice(4);
  const packs = await Promise.all(years.map(y =>
    hourlyFor('https://archive-api.open-meteo.com/v1/archive', blank,
      `hourly=temperature_2m,apparent_temperature,precipitation,snowfall,wind_speed_10m&start_date=${addDays(shift(start, y), -4)}&end_date=${addDays(shift(end, y), 5)}&${units}`)
      .then(arr => arr.map(h => {
        const m = new Map();
        h?.time.forEach((t, k) => { if (h.temperature_2m[k] != null) m.set(t, [h.temperature_2m[k], h.precipitation[k] || 0, h.wind_speed_10m[k] || 0, h.apparent_temperature?.[k] ?? h.temperature_2m[k], h.snowfall?.[k] || 0]); });
        return m;
      }))));
  blank.forEach((v, i) => {
    for (const g of v.games) {
      if (g.wxHours || !beyond(g)) continue;
      const hrs = OFFSETS.map(off => {
        const d = new Date(hourMs(g, off));
        let n = 0, st = 0, sw = 0, sf = 0, wet = 0, snowy = 0;
        years.forEach((y, yi) => {
          const m = packs[yi]?.[i]; if (!m) return;
          for (let k = -3; k <= 3; k++) {
            const s = m.get(new Date(Date.UTC(y, d.getUTCMonth(), d.getUTCDate() + k, d.getUTCHours())).toISOString().slice(0, 13) + ':00');
            if (!s) continue;
            n++; st += s[0]; sw += s[2]; sf += s[3]; if (s[1] >= 0.25) { wet++; if (s[4] > 0) snowy++; }
          }
        });
        if (!n) return null;
        return { off, t: Math.round(st / n), feels: sf / n, pop: Math.round(100 * wet / n / 5) * 5, wind: Math.round(sw / n), code: null, day: true, snowShare: wet ? snowy / wet : null };
      });
      if (hrs[2]) { g.wxHours = hrs; g.wxSrc = 'typical'; }
    }
  });
  if (list.some(g => g.lat != null && !g.wxHours)) throw new Error('Some weather did not load');
}

// What the weather is, from the forecast's weather code
const WMO = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Rain showers', 81: 'Rain showers', 82: 'Heavy rain showers',
  85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorms', 96: 'Thunderstorms with hail', 99: 'Thunderstorms with hail' };
export const conditionText = h => (h?.code == null ? null : WMO[h.code] || null);
// What would fall: snow, ice (freezing rain or drizzle), storms or rain. Without a weather code (typical weather)
// it goes by how often it snowed in past years, or by temperature.
export function precipKind(h) {
  const c = h?.code;
  if (c != null) {
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'snow';
    if ([56, 57, 66, 67].includes(c)) return 'ice';
    if (c >= 95) return 'storm';
    if (c >= 51) return 'rain';
  }
  if (h?.snowShare != null) return h.snowShare >= 0.5 ? 'snow' : 'rain';
  return (h?.t ?? 50) <= 32 ? 'snow' : 'rain';
}
export const KIND_WORD = { snow: 'snow', ice: 'freezing rain', storm: 'storms', rain: 'rain' };

export function skyOf(h, indoor) {
  if (!h) return indoor ? 'indoor' : 'none';
  const c = h.code;
  if (c == null) return h.pop >= 50 ? (precipKind(h) === 'snow' ? 'snow' : 'rain') : h.pop >= 25 ? 'partly' : 'clear';
  if (c >= 95) return 'storm';
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'snow';
  if (c >= 51) return 'rain';
  if (c === 3 || c === 45 || c === 48) return 'cloud';
  if (c === 2) return 'partly';
  return h.day === false ? 'night' : 'clear';
}

// ───────── Scores ─────────
export const TRANSIT_SCORE = { 4: 100, 3: 80, 2: 52, 1: 18, 0: 35 };

export function scoreWeather(g) {
  g.wx = null;
  const covered = g.indoor || !!g.roof;
  if (g.wxHours) {
    const span = Math.ceil(g.hours);
    const win = g.wxHours.filter(h => h && h.off >= 0 && h.off <= span);
    if (win.length) {
      const feels = win.reduce((s, h) => s + h.feels, 0) / win.length;
      const pop = Math.max(...win.map(h => h.pop)), wind = Math.max(...win.map(h => h.wind));
      const storm = win.some(h => h.code != null && h.code >= 95);
      let s = 100;
      if (feels < 65) s -= (65 - feels) * 2.2;
      if (feels > 82) s -= (feels - 82) * 2.6;
      s -= pop * 0.6; if (storm) s -= 15;
      if (wind > 15) s -= (wind - 15) * 1.5;
      const outdoor = Math.max(0, Math.min(100, Math.round(s)));
      // Under a roof the weather only matters on the way there, so it counts for much less
      const val = g.indoor ? Math.round(72 + outdoor * 0.18) : g.roof ? Math.max(outdoor, 85) : outdoor;
      const wettest = win.reduce((a, h) => (h.pop > a.pop ? h : a), win[0]);
      g.wx = { cond: conditionText(g.wxHours[2]), kind: precipKind(wettest), t0: g.wxHours[2].t, val, outdoor, feels0: Math.round(g.wxHours[2].feels), feels: Math.round(feels), pop, wind, storm, sky: skyOf(g.wxHours[2], g.indoor) };
    }
  }
  if (!g.wx && covered) g.wx = { val: g.indoor ? 80 : 85, bare: true, sky: 'indoor' };
  g.wxScore = g.wx ? g.wx.val : 45;
  if (g.sky) {   // a sky event goes by the clouds at the best spot, not by how warm it is
    const p = g.sky.spots[0];
    if (g.wx) { g.wx.val = g.wx.outdoor = p.score; if (p.f) g.wx.cond = skyCloudText(p.f); }
    g.wxScore = p.score;
  }
}

export function weatherGrade(g) {
  if (!g.wx) return { n: 0, word: 'No forecast yet' };
  if (g.indoor) return { n: 3, word: 'Indoors' };
  if (g.wx.bare) return { n: 3, word: 'Covered' };
  const v = g.wx.val;
  return v >= 80 ? { n: 4, word: 'Ideal' } : v >= 62 ? { n: 3, word: 'Good' } : v >= 42 ? { n: 2, word: 'Iffy' } : { n: 1, word: 'Rough' };
}

// ───────── Trips: rough flight timing from the home airport ─────────
const R = 3958.8, rad = x => x * Math.PI / 180;
export function miles(aLat, aLon, bLat, bLon) {
  const dLat = rad(bLat - aLat), dLon = rad(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export const DEPLANE = 25;   // gate to curb
const EXIT = 15, CHECKIN = 45;

// The latest you can land at an airport and still be in your seat with time to spare.
// Built only from the game time and the transit notes, so it needs no flight data.
export const landBy = (g, route, prefs) => g.start - (DEPLANE + (abroad(route.a) ? IMMIGRATION : 0) + route.mins + (prefs.cushion ?? 45)) * 60000;

// ───────── Real flights, from the airlines' schedules (data/flights, built by scripts/build-flights.py) ─────────
export const AIRLINE_NAME = { AA: 'American', DL: 'Delta', UA: 'United', WN: 'Southwest', AS: 'Alaska', B6: 'JetBlue', F9: 'Frontier',
  G4: 'Allegiant', NK: 'Spirit', HA: 'Hawaiian', SY: 'Sun Country' };
// The airlines a trip may use: every one when none are ticked. "ABROAD" stands for all airlines based outside the US.
const US_AIR = new Set(Object.keys(AIRLINE_NAME));
export const okFor = prefs => air => !prefs.airlines?.length || prefs.airlines.includes(air) || (prefs.airlines.includes('ABROAD') && !US_AIR.has(air));
AIRLINE_NAME.ABROAD = 'airlines abroad';
export const OPERATOR_NAME = { OO: 'SkyWest', YX: 'Republic', '9E': 'Endeavor', MQ: 'Envoy', OH: 'PSA', C5: 'CommuteAir', G7: 'GoJet',
  ZW: 'Air Wisconsin', QX: 'Horizon', PT: 'Piedmont', YV: 'Mesa', EV: 'ExpressJet', CP: 'Compass', HA: 'Hawaiian', AS: 'Alaska' };
const MIN_CONNECT = 45, MAX_CONNECT = 300;   // minutes allowed between connecting flights
const loaded = new Map();                    // airport code: its schedule file, once downloaded (null when there is none)
let listed = null;                           // airports that have a schedule file
const fileFor = code => {
  if (!loaded.has(code)) {
    if (listed && !listed.has(code)) { loaded.set(code, null); return null; }
    const p = getJSON(`data/flights/${code}.json`, 15000, 1).then(d => {
      const byOther = rows => { const m = new Map(); for (const r of rows) { if (!m.has(r[2])) m.set(r[2], []); m.get(r[2]).push(r); } return m; };
      return { m: d.m, dBy: byOther(d.d), aBy: byOther(d.a), lf: d.lf || null, lfa: d.lfa || null };
    }).catch(() => null);
    loaded.set(code, p);
    p.then(v => loaded.set(code, v));
  }
  return loaded.get(code);
};
const ready = code => { const v = loaded.get(code); return v && typeof v.then !== 'function' ? v : null; };
// How full a nonstop usually runs in a month (percent of seats filled, from the DOT's T-100 records), by the airline
// flying it. Either end's file may hold it: the departure file for the first flight, the arrival file for a connection.
export function loadFactor(from, to, carrier, month) {
  const v = ready(from)?.lf?.[to]?.[carrier]?.[month - 1] || ready(to)?.lfa?.[from]?.[carrier]?.[month - 1];
  return v || null;
}
let zones = {};                              // every airport's time zone, for connections through any airport
const places = new Map();                    // every airport's latitude and longitude
let zonesLoaded = null;
// The home airport and up to two more the person can start from: each trip uses whichever works best
export const homesOf = prefs => [...new Set([prefs.home, ...(prefs.also || []).map(a => a?.code)].filter(Boolean))];
// Download the schedules this list of games needs: the home airports and every airport near a venue
export async function attachFlights(list, prefs) {
  if (!prefs.home) return null;
  const codes = new Set(homesOf(prefs));
  for (const g of list) for (const r of g.info?.routes || []) codes.add(r.a);
  zonesLoaded ||= getJSON('data/airports.json?v=41').then(d => { for (const a of d.list) { zones[a[0]] = d.zones[a[6]]; places.set(a[0], [a[4], a[5]]); } }).catch(() => {});
  if (!listed) listed = await getJSON('data/flights/index.json', 15000, 1).then(d => new Set(d.airports)).catch(() => null);
  // the routes abroad are a bigger download, so only when something on the list is outside the US
  if (listed && [...codes].some(c => !listed.has(c))) intlLoaded ||= getJSON('data/flights/intl.json?v=41', 15000, 1).then(d => {
    intl = { m: d.m, from: new Map(), to: new Map() };
    Object.assign(AIRLINE_NAME, d.names);
    for (const [o, dst, op, flights, full, seats, mins, since, sold] of d.s) {
      const row = { o, d: dst, op, flights, full, seats, mins, since, sold: sold || [op] };
      if (!intl.from.has(o)) intl.from.set(o, []); intl.from.get(o).push(row);
      if (!intl.to.has(dst)) intl.to.set(dst, []); intl.to.get(dst).push(row);
    }
    return getJSON('data/flights/onward.json?v=41', 15000, 1).then(x => { onward = x.to; }).catch(() => {});
  }).catch(() => { intlLoaded = null; });
  await Promise.all([zonesLoaded, intlLoaded, ...[...codes].map(fileFor)]);
  return ready(prefs.home)?.m || null;
}
export const scheduleMonth = home => ready(home)?.m || null;
// Trips abroad, from the DOT's T-100 records: every airline flying each route, how many flights in the event's month,
// how full they run and how long they take. The records have no departure times, so a trip abroad works back from the
// flight lengths to the latest moment to leave home.
let intl = null, intlLoaded = null;
let onward = {};        // { airport abroad: { airport it's reached from: [airlines] } }, from Wikipedia's airport pages
const abroad = code => !!listed && !listed.has(code);
const IMMIGRATION = 60, INTL_CONNECT = 120;   // minutes: passport control on landing, and changing to or from a long flight
// flights a day across schedule rows, counting the days of the week each one runs
const perDay = rows => rows.reduce((n, x) => { let b = x[6], c = 0; while (b) { c += b & 1; b >>= 1; } return n + c; }, 0) / 7;
const DAYS_IN = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
// One nonstop route in one month: { air, op, daily, full, open (empty seats a day), mins, since }, one per airline
function routeIn(row, mo, ok) {
  const air = row.sold.filter(ok);
  if (!air.length || !row.mins) return null;
  // a route that began since then has no flights that month yet: use its newest month and say so
  const k = row.flights[mo] || !row.since ? mo : +intl.m.slice(5) - 1;
  const n = row.flights[k];
  if (n < 2) return null;
  const daily = n / DAYS_IN[k], full = row.full[k] || null;
  return { from: row.o, to: row.d, air, op: row.op, daily, full, open: daily * row.seats * (1 - (full || 85) / 100), mins: row.mins, since: k === mo ? 0 : row.since };
}
const byOpen = (x, y) => y.open - x.open;
// Ways from `from` to `to`, where one end is a US airport with a schedule file and the other is abroad: nonstop, or
// one stop at a US gateway. Each is a list of legs, and each leg lists the airlines flying it.
function intlRoutes(H, A, mo, ok, stops, out) {
  const HF = ready(H);
  if (!intl || !HF) return [];
  const pool = (out ? intl.to : intl.from).get(A) || [], ways = new Map();
  for (const row of pool) {
    const r = routeIn(row, mo, ok), G = out ? row.o : row.d;
    if (!r || (G !== H && !stops)) continue;
    if (!ways.has(G)) ways.set(G, []);
    ways.get(G).push(r);
  }
  const list = [];
  for (const [G, longs] of ways) {
    longs.sort(byOpen);
    if (G === H) { list.push({ via: [], legs: [longs], mins: longs[0].mins, open: longs.reduce((n, r) => n + r.open, 0) }); continue; }
    const rows = ((out ? HF.dBy : HF.aBy).get(G) || []).filter(x => ok(x[0]));
    if (!rows.length || !tzOf(G)) continue;
    const short = new Map();
    for (const x of rows) { if (!short.has(x[0])) short.set(x[0], []); short.get(x[0]).push(x); }
    // a day in the trip's month, so summer time is right where one airport keeps it and the other doesn't (Phoenix, Honolulu)
    const day = `2027-${pad(mo + 1)}-15`, from = out ? H : G, to = out ? G : H;
    const l0 = leg(rows[0], from, to, day), hop = (l0.arr - l0.dep) / 60000;
    const shorts = [...short].map(([a, xs]) => {
      const f = loadFactor(from, to, xs[0][8] || a, mo + 1);
      return { from, to, air: [a], op: a, daily: perDay(xs), full: f, open: perDay(xs) * 120 * (1 - (f || 85) / 100), mins: hop };
    }).sort(byOpen);
    // leave out a rare flight when a daily one makes the same connection
    if (shorts.some(s => s.daily >= 0.95)) shorts.splice(0, shorts.length, ...shorts.filter(s => s.daily >= 0.95));
    // staying on one airline (or its regional partners) is simpler than changing airlines at the gateway
    const same = shorts.some(s => longs.some(l => l.air.includes(s.air[0])));
    const open = Math.min(longs.reduce((n, r) => n + r.open, 0), shorts.reduce((n, r) => n + r.open, 0)) * (same ? 1 : 0.5);
    list.push({ via: [G], legs: out ? [shorts, longs] : [longs, shorts], mins: longs[0].mins + INTL_CONNECT + hop, open });
  }
  return list;
}
// Low-cost airlines rarely have staff-travel deals with others, so they come last
const NO_DEALS = /ryanair|easyjet|wizz|jet2|\btui\b|volotea|transavia|vueling|smartwings|jetsmart|spring|peach|airasia|scoot|flyone|hisky|flyadeal|akasa|spicejet|sky airline|lion air|vietjet/i;
// The last leg between two airports abroad: who flies it, with no counts or fullness, and a flight length worked out from the distance
function onwardLeg(X, A, ok, out) {
  const all = (onward[A]?.[X] || []).map(x => Array.isArray(x) ? { a: x[0], seasonal: 1 } : { a: x, seasonal: 0 }).filter(x => ok(x.a));
  if (!all.length || !places.has(X) || !places.has(A)) return null;
  const cheap = x => NO_DEALS.test(x.a) ? 1 : 0, year = all.filter(x => !x.seasonal), use = (year.length ? year : all).sort((x, y) => cheap(x) - cheap(y));
  return { from: out ? X : A, to: out ? A : X, air: use.slice(0, 3).map(x => x.a), op: use[0].a, daily: null, full: null, mins: 45 + milesApart(places.get(X), places.get(A)) / 7.8,
    seasonal: !year.length, odds: (year.length ? 1 : 0.3) * (cheap(use[0]) ? 0.3 : 1) };
}
const milesApart = ([a, b], [c, d]) => {
  const r = x => x * Math.PI / 180, h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return 7917.6 * Math.asin(Math.sqrt(h));
};
// Every way there (or back), best first: direct from the US, and through another airport abroad
const waysMemo = new Map();
function waysAbroad(H, A, mo, prefs, ok, out) {
  const direct = X => {
    const k = [H, X, mo, out, prefs.stops, prefs.airlines].join('|');
    if (!waysMemo.has(k)) waysMemo.set(k, intlRoutes(H, X, mo, ok, prefs.stops, out).sort((x, y) => y.open * Math.pow(0.8, y.mins / 60) - x.open * Math.pow(0.8, x.mins / 60)));
    return waysMemo.get(k);
  };
  let list = direct(A).map(w => ({ ...w }));
  if (prefs.stops) for (const X of Object.keys(onward[A] || {})) {
    const last = onwardLeg(X, A, ok, out), w = last && direct(X)[0];
    if (w) list.push({ via: out ? [...w.via, X] : [X, ...w.via], legs: out ? [...w.legs, [last]] : [[last], ...w.legs], mins: w.mins + INTL_CONNECT + last.mins, open: Math.min(w.open, 60) * last.odds });
  }
  // nonstops first, then the most open seats a day, counting each extra hour and each extra change against it
  const best = Math.min(...list.map(x => x.mins));
  list = list.filter(x => x.mins <= best + 480);
  for (const x of list) x.worth = x.open * Math.pow(0.8, (x.mins - best) / 60) * Math.pow(0.5, x.via.length);
  return list.sort((x, y) => (x.via.length ? 1 : 0) - (y.via.length ? 1 : 0) || y.worth - x.worth);
}
// The latest you can leave home and still land by `by`. Flights from the Americas to Europe, Africa and the Middle East
// leave in the evening, so an earlier hour than that means the evening before; and little leaves in the small hours.
function leaveFor(way, by) {
  const east = c => AIRPORTS[c]?.[2] ?? places.get(c)?.[1];
  let t = by;
  for (let i = way.legs.length - 1; i >= 0; i--) {
    const { from, to, mins } = way.legs[i][0], tz = tzOf(from);
    t -= mins * 60000;
    const d = dateInZone(t, tz);
    if (mins > 330 && east(from) < -30 && east(to) > -15 && east(to) < 65) { if (t < zonedTime(d, 17 * 60, tz)) t = zonedTime(addDays(d, -1), 22 * 60, tz); }
    else if (t < zonedTime(d, 5 * 60, tz)) t = zonedTime(addDays(d, -1), (mins > 330 ? 23 : 21) * 60, tz);
    if (i) t -= INTL_CONNECT * 60000;
  }
  return Math.floor(t / 900000) * 900000;    // an estimate, so to the quarter hour
}
const longest = way => way.legs.reduce((a, b) => b[0].mins > a[0].mins ? b : a);
function abroadTrip(g, route, prefs, H, ok) {
  const A = route.a, tzA = tzOf(A), homeTz = tzOf(H), by = landBy(g, route, prefs);
  const mo = +g.date.slice(5, 7) - 1;
  const out = waysAbroad(H, A, mo, prefs, ok, true);
  if (!out.length) return null;
  for (const w of out) { w.leave = leaveFor(w, by); w.main = longest(w); }
  // home: the same day only for a short flight with the afternoon left, otherwise the next day
  const freeAt = g.start + (g.hours * 60 + EXIT + route.mins + CHECKIN + 45) * 60000;
  const near = out[0].main[0].mins < 330 && out[0].via.length < 2;
  const backDay = near && freeAt < zonedTime(g.date, 17 * 60, tzA) ? g.date : addDays(dateInZone(freeAt - 4 * 3600000, tzA), 1);
  const back = waysAbroad(H, A, +backDay.slice(5, 7) - 1, prefs, ok, false);
  const homeDay = back.length ? dateInZone(Math.max(zonedTime(backDay, 11 * 60, tzA), backDay === g.date ? freeAt : 0) + back[0].mins * 60000, homeTz) : null;
  const first = out[0], hrs = first.mins / 60;
  const seats = first.legs.map(l => Math.min(...l.map(r => r.full || 85)));
  return { kind: 'routes', from: H, airport: A, mins: route.mins, out: out.slice(0, 8), back: back.slice(0, 8), more: Math.max(0, out.length - 8), by, leave: first.leave,
    outDay: dateInZone(first.leave, homeTz), backDay, homeDay, month: intl.m,
    // shorter trips and emptier flights are easier on standby
    score: Math.max(20, Math.min(75, Math.round(74 - 1.6 * hrs - (Math.max(...seats) - 85) * 0.8 - (back.length ? 0 : 15)))),
    rank: 1.2 + Math.max(0, 0.7 - hrs / 40) + Math.min(first.open, 200) / 2000 };
}
const tzOf = code => AIRPORTS[code]?.[3] || zones[code] || null;
export const airportZone = tzOf;
const dowMemo = new Map();
const dowBit = day => { let v = dowMemo.get(day); if (v === undefined) { const [y, m, d] = day.split('-').map(Number); dowMemo.set(day, v = 1 << ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7)); } return v; };
const runs = (r, day) => (r[6] & dowBit(day)) !== 0;
const leg = (r, from, to, day) => ({ air: r[0], num: r[1], from, to, op: r[8] || '', ontime: r[7],
  dep: zonedTime(day, r[3], tzOf(from)), arr: zonedTime(addDays(day, r[5]), r[4], tzOf(to)) });
// Keep the useful options: earliest first, no repeats of the same first flight with a worse arrival
function tidy(list) {
  list.sort((x, y) => x.dep - y.dep || x.arr - y.arr || x.legs.length - y.legs.length);
  const seen = new Set(), out = [];
  for (const it of list) {
    const k = it.legs.map(l => l.air + l.num).join('>');
    const first = it.legs[0].air + it.legs[0].num;
    if (seen.has(k) || (it.legs.length > 1 && seen.has(first + '@' + it.dep))) continue;
    seen.add(k); seen.add(first + '@' + it.dep);
    out.push(it);
  }
  return out;
}
// Flights from `from` to `to` leaving on `day`: nonstop, and one stop on the same airline
const searches = new Map();
function search(from, to, day, notBefore, deadline, ok, stops, who) {
  const F = ready(from), T = ready(to);
  if (!F || !T) return null;
  const key = `${from}|${to}|${day}|${notBefore}|${deadline}|${stops}|${who}`;
  const hit = searches.get(key);
  if (hit) return hit;
  if (searches.size > 20000) searches.clear();
  const res = searchNow(F, T, from, to, day, notBefore, deadline, ok, stops);
  searches.set(key, res);
  return res;
}
function searchNow(F, T, from, to, day, notBefore, deadline, ok, stops) {
  const out = [];
  for (const r of F.dBy.get(to) || []) {
    if (!ok(r[0]) || !runs(r, day)) continue;
    const l = leg(r, from, to, day);
    if (l.dep >= notBefore && (!deadline || l.arr <= deadline)) out.push({ legs: [l], dep: l.dep, arr: l.arr });
  }
  if (stops) for (const [via, firsts] of F.dBy) {
    if (via === to || !tzOf(via)) continue;
    const seconds = T.aBy.get(via);
    if (!seconds) continue;
    for (const r1 of firsts) {
      if (!ok(r1[0]) || !runs(r1, day)) continue;
      const l1 = leg(r1, from, via, day);
      if (l1.dep < notBefore) continue;
      const dayVia = dateInZone(l1.arr, tzOf(via));
      for (const r2 of seconds) {
        if (r2[0] !== r1[0] || !runs(r2, dayVia)) continue;
        const l2 = leg(r2, via, to, dayVia);
        const gap = (l2.dep - l1.arr) / 60000;
        if (gap < MIN_CONNECT || gap > MAX_CONNECT || (deadline && l2.arr > deadline)) continue;
        out.push({ legs: [l1, l2], dep: l1.dep, arr: l2.arr });
      }
    }
  }
  return tidy(out);
}

// What the flights make possible for one game, through one airport. `find(from, to, day, notBefore, deadline)`
// returns the itineraries leaving `from` on `day` (local), from the yearly-ish schedule or from a live check.
// The first eight by departure, keeping a few nonstops even when one-stops leave earlier
const top8 = list => [...new Set([...list.filter(i => i.legs.length === 1).slice(0, 3), ...list])].slice(0, 8).sort((a, b) => a.dep - b.dep);
// Sports where leaving before the end still makes the trip worth it. Not shows or concerts: there the end is the point.
const LEAVE_EARLY = new Set(['mlb', 'aaa', 'cbase', 'nhl', 'mhk', 'nba', 'wnba', 'mbb', 'wbb', 'nfl', 'cfb', 'fcs', 'mls', 'nwsl', 'golf', 'tennis', 'racing',
  'epl', 'liga', 'seriea', 'bund', 'ucl', 'ligamx', 'kbo', 'six', 'rwc', 'wwc', 'cwc']);
// The latest you can leave your seat for a flight: out of the venue, the ride to the airport, and security
export const leaveBy = (dep, mins) => dep - (EXIT + mins + CHECKIN) * 60000;
const lfOf = l => loadFactor(l.from, l.to, l.op || l.air, +dateInZone(l.dep, tzOf(l.from) || 'UTC').slice(5, 7));
// The fullest leg of an itinerary, in percent of seats usually filled, or null when a leg has no figure
export const fullestLeg = it => { let m = 0; for (const l of it.legs) { const v = lfOf(l); if (!v) return null; m = Math.max(m, v); } return m; };
// A rough chance of a standby seat on one itinerary, from how full each leg usually runs; an even chance when unknown
const seatChance = it => it.legs.reduce((p, l) => { const v = lfOf(l); return p * (v ? Math.min(0.9, Math.max(0.15, (92 - v) / 20)) : 0.5); }, 1);
const oddsLabel = p => p >= 0.8 ? 'good' : p >= 0.55 ? 'fair' : 'risky';
// Flights leaving before 4 AM count as that night's; the next morning starts after
const MORNING = 240;
// Bad weather where a flight leaves, connects or lands, while it's there (once the airport forecasts are in)
const stormy = it => it.legs.some(l => severeAt(l.from, l.dep) || severeAt(l.to, l.arr));
// How likely you are to get home on standby: every flight home you could still make, how full each usually runs, and
// the first flight the next morning if none work. Flights on one evening fill up for the same reasons, so each extra
// flight counts for less than a separate try would. A flight through a storm counts for less again: cancellations
// put rebooked passengers in the open seats first. A rough guide from schedules and monthly averages, not seat loads.
function getHome(kind, back, A, H, day, find) {
  if (!back.length || !['day', 'red', 'early', 'same', 'before'].includes(kind)) return null;
  let storm = 0;
  const miss = back.reduce((p, it) => { const bad = stormy(it); if (bad) storm++; return p * (1 - seatChance(it) * (bad ? 0.4 : 1)); }, 1);
  const odds = 1 - Math.pow(miss, 0.6);
  let planB = null;
  if (kind === 'day' || kind === 'red' || kind === 'early') {
    try {
      const nd = addDays(day, 1), list = find(A, H, nd, zonedTime(nd, MORNING, tzOf(A)), null) || [];
      if (list.length) planB = { dep: list[0].dep, n: list.length };
    } catch { /* a live check that didn't cover the next morning */ }
  }
  const known = back.map(fullestLeg).filter(v => v != null);
  return { odds, label: oddsLabel(odds), n: back.length, known: known.length, roomy: known.filter(v => v < 80).length, last: back[back.length - 1].dep, planB, storm };
}
function tripFor(g, route, prefs, find, homeTz, H) {
  const A = route.a, day = g.date, tzA = tzOf(A);
  const by = landBy(g, route, prefs);
  const freeAt = g.start + (g.hours * 60 + EXIT + route.mins + CHECKIN) * 60000;   // back at the airport, through security
  const soonest = d => zonedTime(d, prefs.earliest, homeTz);
  let outDay = day, backDay = day, kind = null, seen = null;
  let out = find(H, A, day, soonest(day), by);
  let back = find(A, H, day, freeAt, null).filter(it => dateInZone(it.dep, tzA) === day);
  // flights just after midnight still get you home overnight
  const nd = addDays(day, 1), lateEnd = zonedTime(nd, MORNING, tzA);
  if (freeAt < lateEnd) {
    try { back = back.concat(find(A, H, nd, Math.max(freeAt, zonedTime(nd, 0, tzA)), null, lateEnd - 60000).filter(it => it.dep < lateEnd)); }
    catch (e) { if (!e.missing) throw e; /* a live check covers the evening, not always past midnight */ }
  }
  if (out.length && back.length) {
    // home the same night, or only on an overnight flight
    kind = back.some(it => dateInZone(it.arr, homeTz) === day) ? 'day' : 'red';
  } else if (out.length && LEAVE_EARLY.has(g.sport) && !g.tbd) {
    // Nothing leaves after the end: flights that leave before it, as long as you'd still see most of it
    // (60% of a game, or 3 hours of an all-day event)
    const least = Math.min(g.hours * 0.6, 3) * 3600000;
    const early = find(A, H, day, g.start + least + (EXIT + route.mins + CHECKIN) * 60000, null)
      .filter(it => it.dep < freeAt && dateInZone(it.dep, tzA) === day);
    if (early.length) {
      kind = 'early'; back = early;
      seen = Math.min(1, (leaveBy(early[early.length - 1].dep, route.mins) - g.start) / (g.hours * 3600000));
    }
  }
  if (!kind) {
    if (!back.length) { backDay = addDays(day, 1); back = find(A, H, backDay, zonedTime(backDay, 0, tzA), null, zonedTime(backDay, 1019, tzA)); }
    if (out.length) kind = 'same';
    else {
      outDay = addDays(day, -1);
      out = find(H, A, outDay, soonest(outDay), by);
      kind = out.length ? 'before' : 'none';
    }
  }
  const home = getHome(kind, back, A, H, day, find);
  const rank = (kind === 'early' ? 3.1 + 0.3 * seen : { day: 4, red: 3.5, same: 3, before: 2, none: 0.5 }[kind])
    + Math.min(out.length, 9) / 10 - (home?.label === 'risky' ? 0.3 : home?.label === 'fair' ? 0.1 : 0);
  return { kind, from: H, airport: A, mins: route.mins, out: top8(out), back: kind === 'early' ? back.slice(-8) : top8(back), more: Math.max(0, out.length - 8),
    outDay, backDay, by, freeAt, seen, getHome: home, rank };
}

// kinds: local (no flight needed), day (there and back the same day), red (home on an overnight flight),
// same (there that day, home the next), before (nothing lands in time on game day: go the day before),
// none (no flights on your airlines), nodata (no schedule for this airport)
export function planTrip(g, prefs) {
  g.trip = null;
  const homes = homesOf(prefs);
  if (!homes.length || !g.info?.routes?.length) return;
  const ok = okFor(prefs);
  const opts = [];
  const live = liveDone.get(g.id);
  for (const H of homes) {
    const homeTz = tzOf(H), extra = H === prefs.home ? 0 : 0.01;   // another home airport wins only when it's better
    for (const route of g.info.routes) {
      const A = route.a;
      if (!AIRPORTS[A]) continue;
      const near = AIRPORTS[H] && miles(AIRPORTS[H][1], AIRPORTS[H][2], AIRPORTS[A][1], AIRPORTS[A][2]) < 60;
      if (A === H || near) { opts.push({ kind: 'local', from: H, airport: A, rank: 9 - extra }); continue; }
      if (live?.a === A && homeTz && H === prefs.home) {
        // checked live for this date: use it, as long as the saved replies still cover today's settings
        try {
          const t = tripFor(g, route, prefs, (f, to, d, nb, dl, until) => liveSearch(f, to, d, nb, dl, ok, prefs.stops, until), homeTz, H);
          opts.push({ ...t, live: live.at, rank: t.rank + 0.05 });
          continue;
        } catch (e) { if (!e.missing) throw e; }
      }
      if (!ready(H) || !ready(A) || !homeTz || !tzOf(A)) {
        const r = intl && homeTz && tzOf(A) ? abroadTrip(g, route, prefs, H, ok) : null;
        if (r) opts.push({ ...r, rank: r.rank - extra });
        else opts.push({ kind: 'nodata', from: H, airport: A, rank: -extra });
        continue;
      }
      const t = tripFor(g, route, prefs, (f, to, d, nb, dl) => search(f, to, d, nb, dl, ok, prefs.stops, (prefs.airlines || []).join()), homeTz, H);
      opts.push({ ...t, month: ready(H).m, rank: t.rank - extra });
    }
  }
  opts.sort((x, y) => y.rank - x.rank);
  const t = g.trip = opts[0] || null;
  if (!t) return;
  // storms at the airports on the way, once their forecasts are in (attachAirportWeather)
  t.storms = stormsFor(t);
}

// ───────── Live check for one date (AeroDataBox through RapidAPI, the person's own key) ─────────
// Each airport timetable call covers 12 hours and costs 2 of the free plan's 400 monthly units, so the site only
// calls when asked, splits each day into two fixed halves (5 AM to 5 PM, 5 PM to 5 AM) and keeps every reply.
export const LIVE_UNITS = 2, LIVE_FREE = 400;
const LIVE_HOST = 'aerodatabox.p.rapidapi.com';
const liveData = new Map();      // `${code}|${date}|${half}`: { deps: [flight], arrs: [flight] }
const liveDone = new Map();      // game id: { a: airport checked, at: time checked }
const LS_LIVE = 'diamondWeatherLive', LIVE_KEEP = 12 * 3600000;
try {
  const s = JSON.parse(localStorage.getItem(LS_LIVE) || 'null');
  if (s) {
    for (const [k, v] of s.data || []) if (Date.now() - v.at < LIVE_KEEP) liveData.set(k, v);
    for (const [k, v] of s.done || []) if (Date.now() - v.at < LIVE_KEEP) liveDone.set(k, v);
  }
} catch { /* storage unavailable */ }
const saveLive = () => { try { localStorage.setItem(LS_LIVE, JSON.stringify({ data: [...liveData], done: [...liveDone] })); } catch { /* full or blocked */ } };
export function liveUnitsUsed() {
  try { const u = JSON.parse(localStorage.getItem('diamondWeatherUnits') || 'null'); return u?.m === new Date().toISOString().slice(0, 7) ? u.n : 0; } catch { return 0; }
}
const addUnits = n => { try { localStorage.setItem('diamondWeatherUnits', JSON.stringify({ m: new Date().toISOString().slice(0, 7), n: liveUnitsUsed() + n })); } catch { /* ignore */ } };

const halfStart = (d, h, tz) => zonedTime(d, h ? 1020 : 300, tz);
// The fixed halves of the day at `code` that cover the time from lo to hi
function halvesFor(code, lo, hi) {
  const tz = tzOf(code), out = [];
  let d = dateInZone(lo, tz), h;
  if (lo < halfStart(d, 0, tz)) { d = addDays(d, -1); h = 1; } else h = lo < halfStart(d, 1, tz) ? 0 : 1;
  while (halfStart(d, h, tz) <= hi && out.length < 6) {
    out.push(`${code}|${d}|${h}`);
    if (h) { d = addDays(d, 1); h = 0; } else h = 1;
  }
  return out;
}
const parseUtc = s => s ? Date.parse(s.replace(' ', 'T')) : NaN;
// One flight as the timetable lists it, merged with its code-share listings: every airline selling it, and who flies it
function collect(list, here, dir) {
  const byFlight = new Map();
  for (const f of list || []) {
    const mine = dir === 'd' ? f.departure : f.arrival, other = dir === 'd' ? f.arrival : f.departure;
    const oc = other?.airport?.iata;
    const dep = parseUtc((dir === 'd' ? mine : other)?.scheduledTime?.utc), arr = parseUtc((dir === 'd' ? other : mine)?.scheduledTime?.utc);
    if (!oc || isNaN(dep) || isNaN(arr) || f.isCargo) continue;
    if (other.airport.timeZone && !tzOf(oc)) zones[oc] = other.airport.timeZone;
    const [air, num] = String(f.number || '').split(' ');
    if (!air || !num) continue;
    const k = `${oc}|${dep}|${arr}`;
    let x = byFlight.get(k);
    if (!x) byFlight.set(k, x = { from: dir === 'd' ? here : oc, to: dir === 'd' ? oc : here, dep, arr, sold: {}, op: '', opName: '' });
    x.sold[air] ??= num;
    if (f.codeshareStatus !== 'IsCodeshared') { x.op = air; x.opName = f.airline?.name || ''; }
  }
  return [...byFlight.values()];
}
async function fetchHalf(key, apiKey) {
  const [code, d, h] = key.split('|');
  const from = h === '1' ? `${d}T17:00` : `${d}T05:00`, to = h === '1' ? `${addDays(d, 1)}T04:59` : `${d}T16:59`;
  const url = `https://${LIVE_HOST}/flights/airports/iata/${code}/${from}/${to}?withLeg=true&direction=Both&withCancelled=false&withCodeshared=true&withCargo=false&withPrivate=false&withLocation=false`;
  const r = await fetch(url, { headers: { 'x-rapidapi-key': apiKey, 'x-rapidapi-host': LIVE_HOST } });
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error('key'), { why: 'key' });
  if (r.status === 429) throw Object.assign(new Error('limit'), { why: 'limit' });
  if (!r.ok && r.status !== 204) throw Object.assign(new Error('http ' + r.status), { why: 'down' });
  addUnits(LIVE_UNITS);
  const body = r.status === 204 ? {} : await r.json();
  liveData.set(key, { at: Date.now(), deps: collect(body.departures, code, 'd'), arrs: collect(body.arrivals, code, 'a') });
}
// Itineraries from the live timetables; throws { missing } when a needed half hasn't been downloaded
function liveSearch(from, to, day, notBefore, deadline, ok, stops, depUntil) {
  const tzF = tzOf(from), tzT = tzOf(to);
  if (!tzF || !tzT) return [];
  const lo = Math.max(notBefore, zonedTime(day, depUntil > zonedTime(day, 300, tzF) ? 300 : 0, tzF));
  const hi = Math.min(deadline || Infinity, depUntil || Infinity, zonedTime(addDays(day, 1), 0, tzF) - 60000);
  if (hi < lo) return [];
  const need = halvesFor(from, lo, hi);
  // connections land at `to` from an hour after the first departure (not before 5 AM there) until the deadline,
  // or up to 6 hours after the last departure and no later than 5 AM the next morning
  const arrLo = Math.max(lo + 3600000, zonedTime(dateInZone(lo + 3600000, tzT), 300, tzT));
  const arrHi = deadline || Math.min(hi + 6 * 3600000, zonedTime(addDays(day, 1), 299, tzT));
  if (stops && arrHi > arrLo) need.push(...halvesFor(to, arrLo, arrHi));
  const missing = need.filter(k => !liveData.has(k));
  if (missing.length) throw { missing };
  const pick = (code, dir) => need.filter(k => k.startsWith(code + '|')).flatMap(k => liveData.get(k)[dir]);
  const carrier = (f, prefer) => prefer && f.sold[prefer] ? prefer : Object.keys(f.sold).find(ok);
  const legOf = (f, air) => ({ air, num: f.sold[air], from: f.from, to: f.to, op: f.op, opName: f.opName, ontime: null, dep: f.dep, arr: f.arr });
  const out = [];
  const deps = pick(from, 'deps').filter(f => f.dep >= lo && f.dep <= hi);
  for (const f of deps) {
    if (f.to !== to || (deadline && f.arr > deadline)) continue;
    const air = carrier(f);
    if (air) out.push({ legs: [legOf(f, air)], dep: f.dep, arr: f.arr });
  }
  if (stops) {
    const arrs = pick(to, 'arrs');
    for (const f1 of deps) {
      if (f1.to === to) continue;
      for (const f2 of arrs) {
        if (f2.from !== f1.to) continue;
        const gap = (f2.dep - f1.arr) / 60000;
        if (gap < MIN_CONNECT || gap > MAX_CONNECT || (deadline && f2.arr > deadline)) continue;
        const air = Object.keys(f1.sold).find(c => ok(c) && f2.sold[c]);   // one ticket: the same airline both ways
        if (air) out.push({ legs: [legOf(f1, air), legOf(f2, air)], dep: f1.dep, arr: f2.arr });
      }
    }
  }
  return tidy(out);
}
// Check this game's date live: download the timetables the plan needs, one call a second, then plan again
export async function checkLive(g, prefs, onStep) {
  if (!prefs.adbKey || !prefs.home || !tzOf(prefs.home)) return null;
  const routes = (g.info?.routes || []).filter(r => AIRPORTS[r.a]);
  const route = routes.find(r => r.a === g.trip?.airport) || routes[0];
  if (!route) return null;
  const ok = okFor(prefs);
  let calls = 0;
  for (let round = 0; round < 12; round++) {
    try {
      tripFor(g, route, prefs, (f, to, d, nb, dl, until) => liveSearch(f, to, d, nb, dl, ok, prefs.stops, until), tzOf(prefs.home), prefs.home);
      liveDone.set(g.id, { a: route.a, at: Date.now() });
      saveLive();
      return { calls };
    } catch (e) {
      if (!e.missing) throw e;
      for (const k of e.missing) {
        if (calls) await new Promise(r => setTimeout(r, 1100));   // the free plan allows one call a second
        await fetchHalf(k, prefs.adbKey);
        calls++;
        onStep?.(calls);
      }
      saveLive();
    }
  }
  throw Object.assign(new Error('too many'), { why: 'down' });
}
export const liveChecked = id => liveDone.get(id) || null;
export const TRIP_SCORE = { nodata: 50, routes: 55, local: 100, day: 100, red: 85, early: 80, same: 72, before: 40, none: 15 };
export const TRIP_LABEL = { local: 'Home game', day: 'Day trip', red: 'Day trip, red-eye home', early: 'Day trip, leave early', same: 'Fly in, home next day', before: 'Go the day before', none: 'No flights found', nodata: 'No route found', routes: 'Trip abroad' };
export function scoreGame(g, prefs) {
  scoreWeather(g);
  g.level = g.info?.level || 0;
  g.transitScore = TRANSIT_SCORE[g.level];
  g.arrivals = (g.info?.routes || []).filter(r => AIRPORTS[r.a]).map(r => ({ a: r.a, mins: r.mins, by: landBy(g, r, prefs) }));
  planTrip(g, prefs);
  g.tripScore = g.trip ? (TRIP_SCORE[g.trip.kind] ?? null) : null;
  const t = g.trip;
  if (t?.kind === 'routes') g.tripScore = t.score;
  // leaving early: the more of the event you'd see, the better; a shaky way home or storms on the way count against
  if (t?.kind === 'early') g.tripScore = Math.round(60 + 30 * (t.seen ?? 0.6));
  if (g.tripScore != null && t?.getHome && ['day', 'red', 'early'].includes(t.kind)) g.tripScore = Math.round(g.tripScore * ({ risky: 0.8, fair: 0.92 }[t.getHome.label] || 1));
  if (g.tripScore != null && t?.storms?.length) g.tripScore = Math.max(0, g.tripScore - 10);
  g.best = g.tripScore == null
    ? Math.round(g.wxScore * 0.6 + g.transitScore * 0.4)
    : Math.round(g.wxScore * 0.5 + g.transitScore * 0.28 + g.tripScore * 0.22);
}

// ───────── Weekend plans: two or three events in a row, flying between them ─────────
// Built from the same real schedules as single trips: home to the first event (that event's own trip), real
// flights between event cities, and the last event's flights home. Events close together need no flight.
// nonstop first, then the shortest trip, then the earliest
export const bestFirst = (x, y) => x.legs.length - y.legs.length || (x.arr - x.dep) - (y.arr - y.dep) || x.dep - y.dep;
const HOP_KINDS = new Set(['day', 'red', 'early', 'same', 'before']);   // events at home aren't part of a trip away
function hopBetween(e, f, prefs, ok, who) {
  const gapH = (f.start - (e.start + e.hours * 3600000)) / 3600000;
  if (gapH < 1.5 || f.start - e.start > 44 * 3600000) return null;
  const d = miles(e.lat, e.lon, f.lat, f.lon);
  if (d < 60) return gapH >= 1.5 + d / 20 ? { kind: 'ground', miles: Math.round(d), night: f.date > e.date } : null;
  let best = null;
  const ra = e.info.routes.filter(r => ready(r.a) && tzOf(r.a)).slice(0, 2), rb = f.info.routes.filter(r => ready(r.a) && tzOf(r.a)).slice(0, 2);
  for (const a of ra) for (const b of rb) {
    if (a.a === b.a) continue;
    const freeAt = e.start + (e.hours * 60 + EXIT + a.mins + CHECKIN) * 60000, by = landBy(f, b, prefs);
    if (by <= freeAt) continue;
    const d1 = dateInZone(freeAt, tzOf(a.a));
    let its = (search(a.a, b.a, d1, freeAt, by, ok, prefs.stops, who) || []).slice();
    for (let k = 1, day = addDays(d1, 1); k <= 1 && zonedTime(day, 0, tzOf(a.a)) < by; k++, day = addDays(day, 1))
      its.push(...(search(a.a, b.a, day, zonedTime(day, prefs.earliest, tzOf(a.a)), by, ok, prefs.stops, who) || []));
    if (!its.length) continue;
    its.sort(bestFirst);
    if (!best || its.length > best.its.length) best = { kind: 'fly', from: a.a, to: b.a, its: its.slice(0, 6), more: Math.max(0, its.length - 6), night: dateInZone(its[0].dep, tzOf(a.a)) > e.date };
  }
  return best;
}
export async function planWeekends(list, prefs, max = 6) {
  if (!homesOf(prefs).some(h => ready(h))) return [];
  const ok = okFor(prefs), who = (prefs.airlines || []).join();
  const cands = list.filter(g => g.lat != null && !g.tbd && !g.allDay && g.trip && HOP_KINDS.has(g.trip.kind) && g.info?.routes?.length
      && !/postponed|cancel|suspended/i.test(g.status) && (g.trip.kind === 'local' || g.trip.back?.length || g.trip.out?.length))
    .sort((a, b) => b.best - a.best).slice(0, 36).sort((a, b) => a.start - b.start);
  const hops = new Map();   // "i>j": the way from event i to event j
  let n = 0;
  for (let i = 0; i < cands.length; i++) for (let j = i + 1; j < cands.length; j++) {
    if (cands[j].start - cands[i].start > 44 * 3600000) break;
    if (cands[i].venueKey === cands[j].venueKey) continue;
    const h = hopBetween(cands[i], cands[j], prefs, ok, who);
    if (h) hops.set(`${i}>${j}`, h);
    if (++n % 25 === 0) await new Promise(r => setTimeout(r));   // keep the page responsive
  }
  const starts = i => cands[i].trip.kind === 'local' || cands[i].trip.out?.length;
  const ends = i => cands[i].trip.kind === 'local' || cands[i].trip.back?.length;
  const plans = [];
  const add = idx => {
    const ev = idx.map(i => cands[i]), steps = idx.slice(1).map((j, k) => hops.get(`${idx[k]}>${j}`));
    const avg = ev.reduce((s, g) => s + g.best, 0) / ev.length;
    const score = avg + (ev.length === 3 ? 5 : 0) - (ev[0].trip.kind === 'before' ? 6 : 0) - steps.filter(h => h.night).length * 2 + (new Set(ev.map(g => g.sport)).size > 1 ? 2 : 0);
    plans.push({ events: ev, hops: steps, score: Math.round(score) });
  };
  for (const [k] of hops) {
    const [i, j] = k.split('>').map(Number);
    if (!starts(i)) continue;
    if (ends(j)) add([i, j]);
    for (let m = j + 1; m < cands.length; m++) if (hops.has(`${j}>${m}`) && ends(m) && cands[m].start - cands[i].start <= 60 * 3600000) add([i, j, m]);
  }
  plans.sort((a, b) => b.score - a.score);
  // variety: skip a plan whose events are all in one already chosen
  const out = [];
  for (const p of plans) {
    if (out.some(q => p.events.every(g => q.events.includes(g)))) continue;
    if (out.filter(q => q.events[0] === p.events[0]).length >= 2) continue;
    out.push(p);
    if (out.length >= max) break;
  }
  return out;
}

// ───────── Storms at the airports on the way ─────────
// Thunderstorms, freezing rain, heavy snow or strong wind at an airport you fly through cancel flights, and the
// passengers rebooked from them take the seats standby travelers were counting on. From Open-Meteo's forecast, for
// the first few flights each way: where you leave, connect and land, an hour either side of each.
const airportWx = new Map();          // airport code: Map of UTC hour ("2026-12-14T15:00"): [weather code, snow cm, gust mph]
const airportWxDays = new Set();      // "ATL|2026-12-14": UTC days already asked for
const TRAVEL_KINDS = new Set(['day', 'red', 'early', 'same', 'before']);
function tripStops(t, all) {
  if (!t || !TRAVEL_KINDS.has(t.kind)) return [];
  const firstFew = its => all ? its || [] : (its || []).slice().sort(bestFirst).slice(0, 3);
  const stops = [];
  for (const [its, way] of [[firstFew(t.out), 'out'], [firstFew(t.back), 'back']]) for (const it of its) it.legs.forEach((l, i) => {
    stops.push({ code: l.from, at: l.dep, way, role: i ? 'connect' : 'leave' });
    stops.push({ code: l.to, at: l.arr, way, role: i === it.legs.length - 1 ? 'land' : 'connect' });
  });
  return stops;
}
const SEVERE = { storm: 4, ice: 3, snow: 2, wind: 1 };
function severeAt(code, at) {
  const m = airportWx.get(code);
  if (!m) return null;
  let worst = null;
  for (const off of [-1, 0, 1]) {
    const v = m.get(hourKey(Math.floor(at / 3600000) * 3600000 + off * 3600000));
    if (!v) continue;
    const [c, snow, gust] = v;
    const kind = c >= 95 ? 'storm' : [56, 57, 66, 67].includes(c) ? 'ice' : snow >= 1 || c === 75 || c === 86 ? 'snow' : gust >= 45 ? 'wind' : null;
    if (kind && (!worst || SEVERE[kind] > SEVERE[worst.kind])) worst = { kind, gust: Math.round(gust) };
  }
  return worst;
}
// The worst weather at each airport on the way, each direction
export function stormsFor(t) {
  const found = new Map();
  for (const s of tripStops(t)) {
    const w = severeAt(s.code, s.at);
    if (!w) continue;
    const k = `${s.code}|${s.way}`, had = found.get(k);
    if (!had || SEVERE[w.kind] > SEVERE[had.kind]) found.set(k, { ...s, ...w });
  }
  return [...found.values()].sort((a, b) => a.at - b.at);
}
// Ask for the forecast at every airport the planned trips pass through. True when something new came in.
export async function attachAirportWeather(list) {
  const today = new Date().toISOString().slice(0, 10), last = addDays(today, 15);
  const need = new Map();
  for (const g of list) for (const s of tripStops(g.trip, true)) {
    const d = new Date(s.at).toISOString().slice(0, 10);
    if (d < today || d > last || airportWxDays.has(`${s.code}|${d}`)) continue;
    if (!need.has(s.code)) need.set(s.code, new Set());
    need.get(s.code).add(d);
  }
  if (!need.size) return false;
  airportRows ||= await getJSON('data/airports.json?v=41').then(d => d.list.map(a => [a[0], a[1], a[4], a[5], d.zones[a[6]]])).catch(() => []);
  const where = new Map(airportRows.map(a => [a[0], [a[2], a[3]]]));
  const spots = [...need.keys()].map(c => ({ code: c, ll: where.get(c) || (AIRPORTS[c] && [AIRPORTS[c][1], AIRPORTS[c][2]]) }))
    .filter(x => x.ll).map(x => ({ code: x.code, lat: x.ll[0], lon: x.ll[1] }));
  if (!spots.length) return false;
  const days = [...new Set([...need.values()].flatMap(x => [...x]))].sort();
  const arr = await hourlyFor('https://api.open-meteo.com/v1/forecast', spots,
    `hourly=weather_code,snowfall,wind_gusts_10m&start_date=${days[0]}&end_date=${days[days.length - 1]}&wind_speed_unit=mph&timezone=GMT`);
  let got = false;
  spots.forEach((x, i) => {
    const h = arr[i];
    if (!h?.time || !h.weather_code) return;
    const m = airportWx.get(x.code) || new Map();
    h.time.forEach((t, k) => { if (h.weather_code[k] != null) m.set(t, [h.weather_code[k], h.snowfall?.[k] ?? 0, h.wind_gusts_10m?.[k] ?? 0]); });
    airportWx.set(x.code, m);
    for (const d of need.get(x.code)) airportWxDays.add(`${x.code}|${d}`);
    got = true;
  });
  return got;
}

// ───────── Buy tickets now, or once you're on the plane? ─────────
// Standby travelers often wait to buy until they have a seat. How many tickets are listed says whether that's safe:
// Vivid Seats' count of tickets (through ESPN), or SeatGeek's count of listings, which often hold two or more tickets.
export function ticketTiming(g) {
  const viv = g.listings ?? null, sg = g.sgListings ?? null;
  if (viv == null && sg == null) return null;
  const level = (viv ?? 0) >= 400 || (sg ?? 0) >= 150 ? 'plenty' : (viv ?? 0) >= 100 || (sg ?? 0) >= 40 ? 'some' : (viv || sg) ? 'few' : 'none';
  const useViv = viv != null && (sg == null || viv / 400 >= sg / 150);
  return useViv ? { level, n: viv, what: viv === 1 ? 'ticket' : 'tickets', where: 'Vivid Seats' }
    : { level, n: sg, what: sg === 1 ? 'listing' : 'listings', where: 'SeatGeek' };
}

// ───────── Venue checklist (data/checklists.json, built by scripts/build-checklists.mjs) ─────────
let checklistLoad = null;
export const loadChecklists = () => checklistLoad ||= getJSON('data/checklists.json', 15000, 1).catch(() => { checklistLoad = null; return null; });
// A venue's name reduced to letters and digits, to match the same place across sources
export const venueName = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');

// ───────── Two games, one trip ─────────
export function findPairs(list) {
  const pairs = [];
  const ok = list.filter(g => g.lat != null && !g.tbd && !g.title && !/postponed|cancel|final|completed/i.test(g.status))
    .sort((x, y) => x.start - y.start);
  for (let i = 0; i < ok.length; i++) for (let j = i + 1; j < ok.length; j++) {
    const a = ok[i], b = ok[j];
    if (b.start - a.start > 30 * 3600000) break;   // sorted by start: nothing later can pair with a
    if (a.start >= b.start) continue;
    const gap = (b.start - (a.start + a.hours * 3600000)) / 3600000;
    if (gap < 1.25 || b.start - a.start > 30 * 3600000) continue;
    const d = miles(a.lat, a.lon, b.lat, b.lon);
    if (d > 45) continue;
    if (a.venueKey === b.venueKey && a.sport === b.sport && a.date !== b.date) continue; // same team two nights running is a series, not a find
    const sameDay = a.date === b.date;
    if (sameDay && gap < 1.25 + d / 20) continue;
    pairs.push({ a, b, sameDay, dist: d, score: Math.round((a.best + b.best) / 2) + (sameDay ? 6 : 0) + (a.sport !== b.sport ? 3 : 0) });
  }
  pairs.sort((x, y) => y.score - x.score);
  // One suggestion per pair of venues, and each game in at most one suggestion
  const venuesUsed = new Set(), gamesUsed = new Set(), out = [];
  for (const p of pairs) {
    const k = [p.a.venueKey, p.b.venueKey].sort().join('|');
    if (venuesUsed.has(k) || gamesUsed.has(p.a.id) || gamesUsed.has(p.b.id)) continue;
    venuesUsed.add(k); gamesUsed.add(p.a.id); gamesUsed.add(p.b.id);
    out.push(p);
    if (out.length >= 8) break;
  }
  return out;
}

// ───────── Ticket prices (SeatGeek) ─────────
const SG_TYPE = { mlb: 'mlb', aaa: 'minor_league_baseball', nhl: 'nhl', nba: 'nba', nfl: 'nfl', cfb: 'ncaa_football', fcs: 'ncaa_football',
  wnba: 'wnba', mls: 'mls', nwsl: 'nwsl', mbb: 'ncaa_basketball', wbb: 'ncaa_womens_basketball', mhk: 'ncaa_hockey', cbase: 'ncaa_baseball',
  golf: 'golf', tennis: 'tennis', racing: 'auto_racing' };
export async function attachPrices(list, start, end, clientId) {
  for (const g of list) if (SG_TYPE[g.sport]) g.sgUrl = null;
  if (!clientId) return { ok: false, reason: 'nokey' };
  const sports = [...new Set(list.map(g => g.sport))].filter(sp => SG_TYPE[sp]);   // shows come with their prices already
  let matched = 0, failed = null;
  await Promise.all(sports.map(async sport => {
    try {
      const events = [];
      for (let page = 1; page <= 4; page++) {
        const d = await getJSON(`https://api.seatgeek.com/2/events?client_id=${encodeURIComponent(clientId)}&taxonomies.name=${SG_TYPE[sport]}`
          + `&datetime_utc.gte=${addDays(start, -1)}&datetime_utc.lte=${addDays(end, 2)}&per_page=250&page=${page}`, 15000);
        events.push(...(d.events || []));
        if (!d.events || d.events.length < 250) break;
      }
      for (const g of list) {
        if (g.sport !== sport || g.lat == null) continue;
        let best = null, bestGap = 5 * 3600000;
        for (const e of events) {
          const loc = e.venue?.location; if (!loc) continue;
          if (Math.abs(loc.lat - g.lat) > 0.04 || Math.abs(loc.lon - g.lon) > 0.04) continue;
          const gap = Math.abs(new Date(e.datetime_utc + 'Z').getTime() - g.start);
          if (gap < bestGap) { best = e; bestGap = gap; }
        }
        if (best) {
          g.sgUrl = best.url || null;
          g.sgListings = best.stats?.listing_count ?? null;
          const p = best.stats?.lowest_price;
          if (p != null) {
            matched++;
            if (g.price == null || p < g.price) { g.price = Math.round(p); g.priceSrc = 'SeatGeek'; }
          }
        }
      }
    } catch (e) { failed = e.message; }
  }));
  return failed && !matched ? { ok: false, reason: failed } : { ok: true, matched };
}

export function ticketLinks(g) {
  const when = new Date(g.start).toLocaleDateString('en-US', { timeZone: g.tz, year: 'numeric', month: 'short', day: 'numeric' });
  const what = matchName(g);
  return {
    vivid: g.vividUrl || null,
    seatgeek: g.sgUrl || `https://seatgeek.com/search?q=${encodeURIComponent(what)}`,
    stubhub: `https://www.stubhub.com/find/s/?q=${encodeURIComponent(`${what} ${when}`)}`,
    team: g.teamLink || null
  };
}
