// Builds data/checklists.json: every team's home venue in the leagues people collect (MLB parks, NHL arenas and
// so on), for the site's venue checklist. Keys match the ones the site's schedules use for each venue, so marking a
// place from a game card and from the checklist is the same thing.
//   MLB and Triple-A: MLB's team list (venue ids match the MLB schedule)
//   NHL: the arena table in js/data.js (keyed by home team, as the NHL schedule is)
//   NBA, NFL, WNBA, MLS, NWSL: the venue each team plays most home games at in ESPN's schedule (ESPN venue ids)
// Run: node scripts/build-checklists.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { NHL_ARENAS } from '../js/data.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url, tries = 3) {
  for (let n = 1; ; n++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) { if (n >= tries) throw e; await sleep(800 * n); }
  }
}
// Names as people know them: ESPN keeps a few old or oddly written ones, and adds a city in brackets to some
const RENAME = { 'Reliant Stadium': 'NRG Stadium', 'crypto.com Arena': 'Crypto.com Arena' };
const tidyName = s => { const t = (s || '').replace(/\s*\([^)]*\)$/, '').trim(); return RENAME[t] || t; };
const norm = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const venues = JSON.parse(readFileSync('data/venues.json', 'utf8')).venues;   // ESPN venue id: [lat, lon, tz, airports, "City|ST", name, ...]
const venueByName = new Map(Object.entries(venues).map(([id, v]) => [norm(v[5]), id]));
const nhlTeams = JSON.parse(readFileSync('data/nhl.json', 'utf8')).teams;

const leagues = [];
const add = (id, name, byKey) => {
  const items = [...byKey.values()].map(x => ({ ...x, t: [...new Set(x.t)] }))
    .sort((a, b) => (a.t[0] || a.n).localeCompare(b.t[0] || b.n));
  if (items.length) leagues.push({ id, name, items });
  console.log(`${id}: ${items.length} venues`);
};

// MLB and Triple-A
for (const [id, name, sportId] of [['mlb', 'MLB ballparks', 1], ['aaa', 'Triple-A ballparks', 11]]) {
  const d = await get(`https://statsapi.mlb.com/api/v1/teams?sportId=${sportId}&hydrate=venue(location)`);
  const byKey = new Map();
  for (const t of d.teams || []) {
    const v = t.venue;
    if (!v?.id || !t.active) continue;
    const k = `v${v.id}`, e = byKey.get(k) || { k, n: v.name, t: [], c: v.location?.city || t.locationName || '' };
    e.t.push(t.teamName || t.clubName || t.name);
    byKey.set(k, e);
  }
  add(id, name, byKey);
}

// NHL
{
  const byKey = new Map();
  for (const [abbr, a] of Object.entries(NHL_ARENAS)) {
    if (!nhlTeams[abbr] || !a?.name) continue;
    byKey.set(`n${abbr}`, { k: `n${abbr}`, n: a.name, t: [nhlTeams[abbr].short || nhlTeams[abbr].name], c: a.city || '' });
  }
  add('nhl', 'NHL arenas', byKey);
}

// ESPN leagues: the venue of most home games in the team's latest schedule, else its team page's venue
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports';
for (const [id, name, path] of [['nba', 'NBA arenas', 'basketball/nba'], ['nfl', 'NFL stadiums', 'football/nfl'], ['wnba', 'WNBA arenas', 'basketball/wnba'],
  ['mls', 'MLS stadiums', 'soccer/usa.1'], ['nwsl', 'NWSL stadiums', 'soccer/usa.nwsl']]) {
  const list = await get(`${ESPN}/${path}/teams`);
  const teams = (list.sports?.[0]?.leagues?.[0]?.teams || []).map(x => x.team).filter(t => t?.id && t.isActive !== false);
  const byKey = new Map();
  for (const t of teams) {
    await sleep(250);
    let vid = null, vname = '', city = '';
    // where the team actually plays: ESPN's team pages can still list a venue the team has left
    const sched = await get(`${ESPN}/${path}/teams/${t.id}/schedule`).catch(() => null);
    const count = new Map();
    for (const e of sched?.events || []) {
      const c = e.competitions?.[0];
      const home = c?.competitors?.find(x => x.homeAway === 'home');
      if (!c || c.neutralSite || String(home?.team?.id) !== String(t.id) || !c.venue?.fullName) continue;
      const key = c.venue.fullName;
      count.set(key, { n: (count.get(key)?.n || 0) + 1, city: c.venue.address?.city || '', id: c.venue.id || null });
    }
    const top = [...count].sort((a, b) => b[1].n - a[1].n)[0];
    if (top) { vname = top[0]; city = top[1].city; vid = top[1].id || venueByName.get(norm(vname)) || null; }
    else {
      const page = await get(`${ESPN}/${path}/teams/${t.id}`).catch(() => null);
      const fv = page?.team?.franchise?.venue;
      if (fv?.fullName) { vid = fv.id || venueByName.get(norm(fv.fullName)) || null; vname = fv.fullName; city = fv.address?.city || ''; }
    }
    if (!vname) { console.warn(`  no home venue for ${t.displayName}`); continue; }
    if (!city && vid && venues[vid]) city = venues[vid][4].split('|')[0];
    const k = vid ? `e${vid}` : `x${norm(vname)}`;
    const e = byKey.get(k) || { k, n: tidyName(vname), t: [], c: city };
    e.t.push(t.shortDisplayName || t.name || t.displayName);
    byKey.set(k, e);
  }
  add(id, name, byKey);
}

const ORDER = ['mlb', 'nhl', 'nba', 'nfl', 'wnba', 'mls', 'nwsl', 'aaa'];
leagues.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
const file = 'data/checklists.json';
const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
if (old && JSON.stringify(old.leagues) === JSON.stringify(leagues)) console.log('No changes.');
else {
  writeFileSync(file, JSON.stringify({ updated: new Date().toISOString(), leagues }) + '\n');
  console.log(`Wrote ${file}`);
}
