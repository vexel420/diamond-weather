import { AIRPORTS, TRANSIT_LABEL } from './data.js?v=42';
import {
  todayStr, addDays, dateInZone, clock, pad, OFFSETS,
  loadBaseball, loadHockey, nextBaseballDate, nextHockeyDate, nhlUpdated, loadEspn, nextEspnDate, loadKbo, nextKboDate, matchName, loadTournaments, nextEventDate, loadLaunches, nextLaunchDate, launchUpdated, loadSky, nextSkyDate, skyCloudText, loadShows,
  attachWeather, attachPrices, attachEspnPrices, attachFlights, scheduleMonth, AIRLINE_NAME, OPERATOR_NAME, checkLive, liveChecked, liveUnitsUsed, LIVE_UNITS, LIVE_FREE, conditionText, precipKind, KIND_WORD, scoreGame, DEPLANE, weatherGrade, skyOf, findPairs, ticketLinks, TRIP_LABEL, miles, planWeekends, bestFirst, loadFactor,
  homesOf, leaveBy, attachAirportWeather, airportZone, ticketTiming, loadChecklists, venueName
} from './core.js?v=42';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ───────── Sports, by tab ─────────
const TABS = {
  pro: [['mlb', 'MLB'], ['aaa', 'Triple-A'], ['nhl', 'NHL'], ['nba', 'NBA'], ['nfl', 'NFL'], ['mls', 'MLS'], ['wnba', 'WNBA'], ['nwsl', 'NWSL'],
    ['golf', 'Golf'], ['tennis', 'Tennis'], ['racing', 'Racing']],
  world: [['epl', 'Premier League'], ['liga', 'La Liga'], ['seriea', 'Serie A'], ['bund', 'Bundesliga'], ['ucl', 'Champions League'], ['ligamx', 'Liga MX'],
    ['kbo', 'Korean baseball'], ['six', 'Six Nations'], ['rwc', 'Rugby World Cup'], ['wwc', "Women's World Cup"], ['cwc', 'Cricket World Cup']],
  college: [['cfb', 'Football (FBS)'], ['fcs', 'Football (FCS)'], ['mbb', "Men's basketball"], ['wbb', "Women's basketball"], ['mhk', "Men's hockey"], ['cbase', 'Baseball']],
  events: [['launch', 'Rocket launches'], ['sky', 'Sky events'], ['airshow', 'Airshows'], ['festival', 'Festivals'], ['park', 'Park events'], ['fall', 'Fall color'], ['broadway', 'Broadway'], ['theater', 'Theater'], ['comedy', 'Comedy'], ['concert', 'Concerts']]
};
const ALL_TABS = Object.values(TABS).flat();
const ALL_SPORTS = ALL_TABS.map(x => x[0]);
const WORLD = new Set(TABS.world.map(x => x[0]));
const SOCCER = new Set(['mls', 'nwsl', 'epl', 'liga', 'seriea', 'bund', 'ucl', 'ligamx', 'wwc']);
const SHOWS = ['broadway', 'theater', 'comedy', 'concert'];
const NO_PRICE = new Set(['launch', 'sky', 'airshow', 'festival', 'park', 'fall']);   // free to watch, or no price feed
const noun = (n = 2) => prefs.tab === 'events' ? (n === 1 ? 'event' : 'events') : (n === 1 ? 'game' : 'games');
const tabSports = () => prefs.tab === 'fav' ? favSports() : TABS[prefs.tab].map(x => x[0]);
const activeSports = () => prefs.tab === 'fav' ? favSports() : prefs.sports.filter(s => tabSports().includes(s));
// Favorites: whole leagues, and single teams (kept with their sport, since a school plays in several)
const favSports = () => [...new Set([...prefs.favLeagues, ...prefs.favTeams.map(t => t.s)])].filter(s => ALL_SPORTS.includes(s));
const isFavTeam = (sport, name) => !!name && prefs.favTeams.some(t => t.s === sport && t.n === name);
const isFavGame = g => prefs.favLeagues.includes(g.sport) || isFavTeam(g.sport, g.home?.name) || isFavTeam(g.sport, g.away?.name);
// The best-known conferences come first in the conference row
const POWER = ['SEC', 'Big Ten', 'ACC', 'Big 12', 'Big East'];

// ───────── State ─────────
const DEFAULTS = {
  sports: ALL_SPORTS, knownSports: ALL_SPORTS, tab: 'pro', confs: [], span: 3, sort: 'best',
  minTemp: -10, maxTemp: 115, units: 'F', tempBasis: 'actual', maxRain: 100, coverPass: true, transitOk: [1, 2, 3, 4], trip: 'any', maxPrice: 300, savedOnly: false, favLeagues: [], favTeams: [], watch: [], ntfy: '',
  home: '', also: [], airlines: [], stops: true, view: 'list', earliest: 360, cushion: 45, sgKey: '', adbKey: '', visited: {}, newOnly: false
};
let prefs = { ...DEFAULTS };
let saved = new Set();
let anchor = todayStr();
let games = [], pairs = [], open = new Set(), showAllFlights = new Set();
let flightsDone = false;
let query = '', loadSeq = 0, state = 'loading', nextDate = null, priceInfo = null, errors = [], weatherDone = false;

let storedKnown = null;
try {
  const s = JSON.parse(localStorage.getItem('diamondWeather3') || 'null');
  if (s) {
    prefs = { ...DEFAULTS, ...s.prefs }; saved = new Set(s.saved || []); storedKnown = s.prefs?.knownSports || ['mlb', 'aaa', 'nhl'];
    if (!s.prefs?.v && prefs.minTemp <= 10) prefs.minTemp = DEFAULTS.minTemp;
  }
  if (typeof prefs.transit === 'number' && !s?.prefs?.transitOk) prefs.transitOk = [1, 2, 3, 4].filter(l => l >= prefs.transit);
  delete prefs.transit;
  if (!Array.isArray(prefs.airlines)) prefs.airlines = [];
  if (prefs.airline && !prefs.airlines.length) prefs.airlines = [prefs.airline];
  delete prefs.airline; delete prefs.latest;
  if (prefs.tempBasis === 'both') prefs.tempBasis = 'actual';
  if (!Array.isArray(prefs.watch)) prefs.watch = [];
  if (!Array.isArray(prefs.also)) prefs.also = [];
  if (!prefs.visited || typeof prefs.visited !== 'object' || Array.isArray(prefs.visited)) prefs.visited = {};
  prefs.watch = prefs.watch.filter(w => w.date >= addDays(todayStr(), -1));   // games that have been played drop off
  if (prefs.home === 'PBI') { prefs.home = 'DJT'; prefs.homeLabel = (prefs.homeLabel || '').replace('PBI', 'DJT'); }   // Palm Beach's airport code changed
  prefs.v = 3;
} catch { /* storage unavailable: run with defaults */ }
// Sports added since this browser last visited start switched on
if (storedKnown) {
  const known = storedKnown;
  const added = DEFAULTS.knownSports.filter(x => !known.includes(x));
  prefs.sports = [...prefs.sports, ...added.filter(x => !prefs.sports.includes(x))];
  prefs.knownSports = DEFAULTS.knownSports;
}
// A home airport outside the venue list carries its own details, saved when it was picked
if (prefs.home && !AIRPORTS[prefs.home]) {
  if (Array.isArray(prefs.homeInfo)) AIRPORTS[prefs.home] = prefs.homeInfo;
  else prefs.home = '';
}
// So do the other home airports
prefs.also = prefs.home ? prefs.also.filter(a => a?.code && a.code !== prefs.home && (AIRPORTS[a.code] || (Array.isArray(a.info) && (AIRPORTS[a.code] = a.info)))).slice(0, 2) : [];
const store = () => { try { localStorage.setItem('diamondWeather3', JSON.stringify({ prefs, saved: [...saved] })); } catch { /* ignore */ } };

// ───────── Formatting ─────────
function niceDate(s, opts) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', opts || { weekday: 'long', month: 'long', day: 'numeric' });
}
const shortDate = s => niceDate(s, { weekday: 'short', month: 'short', day: 'numeric' });
const toC = f => Math.round((f - 32) * 5 / 9);
const tMain = f => prefs.units === 'C' ? toC(f) : Math.round(f);   // the main number: °C when chosen, else °F
const deg = f => prefs.units === 'both' ? `${Math.round(f)}°F / ${toC(f)}°C` : `${tMain(f)}°`;
const bigTemp = f => prefs.units === 'both' ? `${Math.round(f)}°F<small>${toC(f)}°C</small>` : `${tMain(f)}°`;
const dur = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${pad(m % 60)} min`;
const LEAGUE_NAME = Object.fromEntries(ALL_TABS.map(([k, n]) => [k, k === 'launch' ? 'rocket launches' : n]));
const SPORT_NAME = { ...Object.fromEntries(ALL_TABS), launch: 'Rocket launch', sky: 'Sky event', airshow: 'Airshow', festival: 'Festival', park: 'Park event', fall: 'Fall color', concert: 'Concert' };
const START_WORD = { mlb: 'first pitch', aaa: 'first pitch', nhl: 'puck drop', nba: 'tip-off', nfl: 'kickoff', mls: 'kickoff', wnba: 'tip-off', nwsl: 'kickoff',
  epl: 'kickoff', liga: 'kickoff', seriea: 'kickoff', bund: 'kickoff', ucl: 'kickoff', ligamx: 'kickoff', kbo: 'first pitch', six: 'kickoff', rwc: 'kickoff', wwc: 'kickoff', cwc: 'the first ball',
  golf: 'morning play', tennis: 'the day session', racing: 'the race', cfb: 'kickoff', fcs: 'kickoff', mbb: 'tip-off', wbb: 'tip-off', mhk: 'puck drop', cbase: 'first pitch',
  launch: 'liftoff', sky: 'peak viewing', airshow: 'the show', festival: 'the start', park: 'the start', fall: 'the drive', broadway: 'curtain', theater: 'curtain', comedy: 'the show', concert: 'the show' };
const PLACE_WORD = { mlb: 'ballpark', aaa: 'ballpark', nhl: 'arena', nba: 'arena', nfl: 'stadium', mls: 'stadium', wnba: 'arena', nwsl: 'stadium',
  epl: 'stadium', liga: 'stadium', seriea: 'stadium', bund: 'stadium', ucl: 'stadium', ligamx: 'stadium', kbo: 'ballpark', six: 'stadium', rwc: 'stadium', wwc: 'stadium', cwc: 'ground',
  golf: 'course', tennis: 'venue', racing: 'track', cfb: 'stadium', fcs: 'stadium', mbb: 'arena', wbb: 'arena', mhk: 'arena', cbase: 'ballpark',
  launch: 'viewing spots', sky: 'viewing spot', airshow: 'show site', festival: 'festival', park: 'park', fall: 'scenic area', broadway: 'theater', theater: 'theater', comedy: 'venue', concert: 'venue' };

const ICON = {
  clear: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3 7 7M17 17l1.7 1.7M18.7 5.3 17 7M7 17l-1.7 1.7"/>',
  night: '<path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7Z"/>',
  partly: '<circle cx="8.5" cy="8.5" r="3"/><path d="M8.5 2.8v1.4M2.8 8.5h1.4M4.5 4.5l1 1M12.5 4.5l-1 1"/><path d="M9 19.5h8.2a3.3 3.3 0 0 0 .4-6.6 4.6 4.6 0 0 0-8.8 1.3A2.7 2.7 0 0 0 9 19.5Z"/>',
  cloud: '<path d="M7 18.5h10a4 4 0 0 0 .5-8 5.6 5.6 0 0 0-10.8 1.6A3.2 3.2 0 0 0 7 18.5Z"/>',
  rain: '<path d="M7 15h10a4 4 0 0 0 .5-8A5.6 5.6 0 0 0 6.7 8.6 3.2 3.2 0 0 0 7 15Z"/><path d="M8.5 18l-1 2.5M12.5 18l-1 2.5M16.5 18l-1 2.5"/>',
  storm: '<path d="M7 14.5h10a4 4 0 0 0 .5-8A5.6 5.6 0 0 0 6.7 8.1 3.2 3.2 0 0 0 7 14.5Z"/><path d="m12.5 15.5-2.2 3.3h3.2l-1.8 3"/>',
  snow: '<path d="M7 14.5h10a4 4 0 0 0 .5-8A5.6 5.6 0 0 0 6.7 8.1 3.2 3.2 0 0 0 7 14.5Z"/><path d="M8.5 18.5h.01M12 20h.01M15.5 18.5h.01M12 17h.01"/>',
  indoor: '<path d="M3.5 19.5v-7a8.5 8.5 0 0 1 17 0v7M3.5 19.5h17M9 19.5v-4.5h6v4.5"/>',
  none: '<circle cx="12" cy="12" r="8"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1 1-1.1 1.8M12 16.5h.01"/>'
};
const TONE = { clear: '#e8a400', partly: '#e8a400', night: '#5b6bd6', rain: 'var(--rain)', storm: '#7a4fd6', snow: '#4aa3c7', cloud: 'var(--faint)', indoor: 'var(--faint)', none: 'var(--faint)' };
const icon = (name, size = 22) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${TONE[name]}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
const chev = '<svg class="chev" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m6 9.5 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// ───────── Loading ─────────
const SOURCES = [
  { label: 'Baseball', sports: ['mlb', 'aaa'], load: (a, b) => loadBaseball(a, b, prefs.sports), next: e => nextBaseballDate(e, prefs.sports) },
  { label: 'NHL', sports: ['nhl'], load: loadHockey, next: async e => nextHockeyDate(e) },
  { label: 'NBA', sports: ['nba'], load: (a, b) => loadEspn('nba', a, b), next: e => nextEspnDate('nba', e) },
  { label: 'NFL', sports: ['nfl'], load: (a, b) => loadEspn('nfl', a, b), next: e => nextEspnDate('nfl', e) },
  { label: 'MLS', sports: ['mls'], load: (a, b) => loadEspn('mls', a, b), next: e => nextEspnDate('mls', e) },
  { label: 'WNBA', sports: ['wnba'], load: (a, b) => loadEspn('wnba', a, b), next: e => nextEspnDate('wnba', e) },
  { label: 'NWSL', sports: ['nwsl'], load: (a, b) => loadEspn('nwsl', a, b), next: e => nextEspnDate('nwsl', e) },
  { label: 'Golf', sports: ['golf'], load: (a, b) => loadTournaments('golf', a, b), next: e => nextEventDate('golf', e) },
  { label: 'Tennis', sports: ['tennis'], load: (a, b) => loadTournaments('tennis', a, b), next: e => nextEventDate('tennis', e) },
  { label: 'Racing', sports: ['racing'], load: (a, b) => loadTournaments('racing', a, b), next: e => nextEventDate('racing', e) },
  ...TABS.world.map(([k, label]) => ({ label, sports: [k], ...(k === 'kbo' ? { load: loadKbo, next: nextKboDate } : { load: (a, b) => loadEspn(k, a, b), next: e => nextEspnDate(k, e) }) })),
  { label: 'FBS football', sports: ['cfb'], load: (a, b) => loadEspn('cfb', a, b), next: e => nextEspnDate('cfb', e) },
  { label: 'FCS football', sports: ['fcs'], load: (a, b) => loadEspn('fcs', a, b), next: e => nextEspnDate('fcs', e) },
  { label: "Men's college basketball", sports: ['mbb'], load: (a, b) => loadEspn('mbb', a, b), next: e => nextEspnDate('mbb', e) },
  { label: "Women's college basketball", sports: ['wbb'], load: (a, b) => loadEspn('wbb', a, b), next: e => nextEspnDate('wbb', e) },
  { label: "Men's college hockey", sports: ['mhk'], load: (a, b) => loadEspn('mhk', a, b), next: e => nextEspnDate('mhk', e) },
  { label: 'College baseball', sports: ['cbase'], load: (a, b) => loadEspn('cbase', a, b), next: e => nextEspnDate('cbase', e) },
  { label: 'Rocket launch', sports: ['launch'], load: loadLaunches, next: nextLaunchDate },
  { label: 'Sky events', sports: ['sky'], load: (a, b) => loadSky(a, b, homesOf(prefs)), next: nextSkyDate },
  { label: 'Airshows', sports: ['airshow'], load: (a, b) => loadTournaments('airshow', a, b), next: e => nextEventDate('airshow', e) },
  { label: 'Festivals', sports: ['festival'], load: (a, b) => loadTournaments('festival', a, b), next: e => nextEventDate('festival', e) },
  { label: 'Park events', sports: ['park'], load: (a, b) => loadTournaments('park', a, b), next: e => nextEventDate('park', e) },
  { label: 'Fall color', sports: ['fall'], load: (a, b) => loadTournaments('fall', a, b), next: e => nextEventDate('fall', e) },
  // shows come from SeatGeek and need the user's own free client ID; there's no calendar to look ahead with
  { label: 'Broadway', sports: ['broadway'], load: (a, b) => loadShows('broadway', a, b, prefs.sgKey), next: async () => null },
  { label: 'Theater', sports: ['theater'], load: (a, b) => loadShows('theater', a, b, prefs.sgKey), next: async () => null },
  { label: 'Comedy', sports: ['comedy'], load: (a, b) => loadShows('comedy', a, b, prefs.sgKey), next: async () => null },
  { label: 'Concerts', sports: ['concert'], load: (a, b) => loadShows('concert', a, b, prefs.sgKey), next: async () => null }
];
let needKey = [];   // shows asked for without a SeatGeek client ID
let sgSaid = '';     // SeatGeek's own reason when listings didn't load
async function load() {
  const seq = ++loadSeq;
  state = 'loading'; errors = []; needKey = []; sgSaid = ''; nextDate = null; priceInfo = null; weatherDone = false; flightsDone = false;
  render();
  const start = anchor, end = addDays(anchor, prefs.span - 1);
  const sources = SOURCES.filter(x => x.sports.some(sp => activeSports().includes(sp)));
  const lists = await Promise.all(sources.map(x =>
    x.load(start, end).catch(e => { if (e.nokey) needKey.push(x.label); else { errors.push(x.label); if (x.sports.some(s => SHOWS.includes(s))) sgSaid ||= sgReason(e); console.error(e); } return e.partial || []; })));
  if (seq !== loadSeq) return;
  games = lists.flat().filter(g => activeSports().includes(g.sport) && (prefs.tab !== 'fav' || isFavGame(g)));
  if (!games.length) {
    if (sources.length && errors.length && errors.length + needKey.length === sources.length) { state = 'error'; render(); return; }
    // a team's next game isn't known without loading its league day by day, so Favorites only suggests a longer range
    const cands = prefs.tab === 'fav' && prefs.favTeams.length ? [] : await Promise.all(sources.map(x => x.next(end).catch(() => null)));
    if (seq !== loadSeq) return;
    nextDate = cands.filter(Boolean).sort()[0] || null;
    state = 'ready'; render(); return;
  }
  rescore();
  state = 'ready'; render();           // show the schedule right away, then fill in weather and prices
  if (focusId) {
    const el = document.querySelector(`.game[data-id="${CSS.escape(focusId)}"]`);
    if (el) el.scrollIntoView({ block: 'start' });
    else if (games.some(g => g.id === focusId)) { listLimit = games.length; render(); document.querySelector(`.game[data-id="${CSS.escape(focusId)}"]`)?.scrollIntoView({ block: 'start' }); }
  }
  await Promise.all([
    attachWeather(games, start, end).catch(e => { errors.push('weather'); console.error(e); })
      .then(() => { if (seq === loadSeq) { weatherDone = true; rescore(); render(); } }),
    attachEspnPrices(games, start, end).catch(e => console.warn('ESPN prices unavailable', e))
      .then(() => attachPrices(games, start, end, prefs.sgKey)).then(r => { priceInfo = r; }).catch(() => { priceInfo = { ok: false, reason: 'failed' }; })
      .then(() => { if (seq === loadSeq) render(); }),
    attachFlights(games, prefs).catch(e => console.warn('Flight schedules unavailable', e))
      .then(() => seq === loadSeq && rescoreGently()).then(done => { if (done && seq === loadSeq) { flightsDone = true; render(); return stormCheck(seq); } })
  ]);
  if (seq !== loadSeq) return;
  weatherDone = true;
  rescore(); render();
}
function rescore() { games.forEach(g => scoreGame(g, prefs)); pairs = findPairs(games.filter(g => passes(g))); }
// Forecasts at the airports the planned trips pass through, for storm warnings
function stormCheck(seq, round = 0) {
  return attachAirportWeather(games).then(got => {
    if (!got || seq !== loadSeq) return;
    rescore(); render();
    // a trip that moved off a stormy route may pass airports that haven't been forecast yet
    if (!round) return stormCheck(seq, 1);
  }).catch(e => console.warn('Airport forecasts unavailable', e));
}
// The same, a few games at a time, so taps and typing still go through while flights are planned
let planSeq = 0;
async function rescoreGently() {
  const mine = ++planSeq, list = games;
  for (let i = 0; i < list.length; i += 10) {
    if (mine !== planSeq || list !== games) return false;
    for (const g of list.slice(i, i + 10)) scoreGame(g, prefs);
    await new Promise(r => setTimeout(r));
  }
  if (mine !== planSeq || list !== games) return false;
  rescore();   // every search is remembered now, so this last full pass is quick and uses the latest weather too
  return true;
}

// ───────── Filters ─────────
const hasPrices = () => games.some(g => g.price != null);
// Each filter that's on: its name and what turning it off means
function activeFilters() {
  const f = [], add = (name, off) => f.push({ name, off });
  if (prefs.minTemp > DEFAULTS.minTemp) add('Coldest', { minTemp: DEFAULTS.minTemp });
  if (prefs.maxTemp < DEFAULTS.maxTemp) add('Hottest', { maxTemp: DEFAULTS.maxTemp });
  if (prefs.maxRain < DEFAULTS.maxRain) add('Chance of rain', { maxRain: DEFAULTS.maxRain });
  if (prefs.transitOk.length < 4) add('Getting from the airport', { transitOk: DEFAULTS.transitOk });
  if (prefs.trip !== 'any' && prefs.home) add(prefs.trip === 'day' ? 'Day trip' : 'Fly in that day', { trip: 'any' });
  if (prefs.maxPrice < DEFAULTS.maxPrice && hasPrices()) add('Ticket price', { maxPrice: DEFAULTS.maxPrice });
  if (prefs.savedOnly) add('Saved venues', { savedOnly: false });
  if (prefs.newOnly) add('Not been there', { newOnly: false });
  if (prefs.tab === 'college' && prefs.confs.length) add('Conference', { confs: [] });
  if (query) add('Search', { query: '' });
  return f;
}
const filterCount = () => activeFilters().length;
function passes(g, off) {
  const p = off ? { ...prefs, ...off } : prefs;
  if (g.id === focusId) return true;
  const q = off && 'query' in off ? '' : query.toLowerCase();
  if (q && ![g.title, g.label, g.away?.name, g.home?.name, g.venue, g.city, g.affiliate, ...(g.confs || [])].some(s => (s || '').toLowerCase().includes(q))) return false;
  if (p.tab === 'college' && p.confs.length && !(g.confs || []).some(c => p.confs.includes(c))) return false;
  if (p.savedOnly && !saved.has(g.venueKey)) return false;
  if (p.newOnly && isVisited(g)) return false;
  if (g.level > 0 && !p.transitOk.includes(g.level)) return false;   // venues with no notes always show
  if (p.home && p.trip !== 'any' && (g.trip || flightsDone)) {
    const k = g.trip?.kind;
    if (p.trip === 'day' && !(k === 'day' || k === 'red' || k === 'early' || k === 'local')) return false;
    if (p.trip === 'same' && !(k === 'day' || k === 'red' || k === 'early' || k === 'same' || k === 'local')) return false;
  }
  if (p.maxPrice < DEFAULTS.maxPrice && hasPrices() && !NO_PRICE.has(g.sport) && (g.price == null || g.price > p.maxPrice)) return false;   // watching a launch is free
  const wxOn = p.minTemp > DEFAULTS.minTemp || p.maxTemp < DEFAULTS.maxTemp || p.maxRain < DEFAULTS.maxRain;
  if (!wxOn) return true;
  if ((g.indoor || g.roof) && p.coverPass) return true;
  // a forecast that is still loading or didn't load says nothing about the weather, so it doesn't hide the event
  if (!g.wx) return !weatherDone || errors.includes('weather');
  if (g.wx.bare) return false;
  const t = p.tempBasis === 'feels' ? g.wx.feels0 : g.wx.t0;
  // A slider at its end shows "Any" and sets no limit, so colder than -10°F or hotter than 115°F still counts
  const coldOk = p.minTemp <= DEFAULTS.minTemp || t >= p.minTemp;
  const hotOk = p.maxTemp >= DEFAULTS.maxTemp || t <= p.maxTemp;
  return coldOk && hotOk && (p.maxRain >= DEFAULTS.maxRain || g.wx.pop <= p.maxRain);
}

// ───────── Card pieces ─────────
function weatherFact(g) {
  const gr = weatherGrade(g), w = g.wx;
  if (g.lat == null && g.title) return `<div class="fact"><div class="k">${icon('none')} Location not listed</div><div class="s">No forecast without a location</div></div>`;
  if (!w && errors.includes('weather')) return `<div class="fact"><div class="k">${icon('none')} Forecast didn't load</div><div class="s">Refresh to try again</div></div>`;
  if (!w) return `<div class="fact"><div class="k">${icon('none')} ${state === 'ready' && !weatherDone ? 'Loading forecast' : 'No forecast yet'}</div><div class="s">${state === 'ready' && !weatherDone ? 'One moment' : `Check back closer to the ${prefs.tab === 'events' ? 'date' : 'game'}`}</div></div>`;
  if (w.bare) return `<div class="fact"><div class="k">${icon('indoor')} ${g.indoor ? 'Indoors' : esc(g.roof)}</div><div class="s">Plays in any weather</div></div>`;
  const typ = g.wxSrc === 'typical';
  const wet = w.pop >= 5 ? `, ${w.pop}% chance of ${KIND_WORD[w.kind]}` : '';
  const sub = `${typ ? 'Typical for the week' : w.cond || 'Forecast'}, feels like ${deg(w.feels0)}${wet}${g.roof ? ', roof' : ''}`;
  return `<div class="fact"><div class="k">${icon(w.sky)} <span class="temp">${bigTemp(w.t0)}</span></div><div class="s"><span class="dot g${g.indoor ? 0 : gr.n}" style="display:inline-block;margin-right:6px"></span>${esc(sub)}</div></div>`;
}
function transitFact(g) {
  if (!g.info) return `<div class="fact"><div class="k"><span class="dot"></span> No transit notes</div><div class="s">Not a regular home venue</div></div>`;
  const r = g.trip ? g.info.routes.find(x => x.a === g.trip.airport) || g.info.routes[0] : g.info.routes[0];
  const more = g.info.routes.length - 1;
  return `<div class="fact"><div class="k"><span class="dot g${g.level}"></span> ${g.info.drive ? (g.level >= 2 ? 'Short ride' : 'Needs a car') : TRANSIT_LABEL[g.level]}</div><div class="s">About ${r.mins} min ${g.info.drive ? 'by car ' : ''}from ${r.a}${more ? `, +${more} airport${more > 1 ? 's' : ''}` : ''}</div></div>`;
}
const spare = m => m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : m === 60 ? '1 hour' : `${m / 60} hours`;
const startWord = g => START_WORD[g.sport] || 'the start';
const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
// Where an event would be at a given time: "about the 7th inning", "in the 3rd period", "around halftime"
function progressAt(g, ms) {
  const mins = (ms - g.start) / 60000, f = mins / (g.hours * 60), sp = g.sport;
  if (f <= 0) return 'before the start';
  if (f >= 1) return 'after the end';
  if (['mlb', 'aaa', 'cbase', 'kbo'].includes(sp)) return `about the ${ordinal(Math.min(9, Math.floor(f * 9) + 1))} inning`;
  if (sp === 'nhl' || sp === 'mhk') return f < 0.25 ? 'in the 1st period' : f < 0.36 ? 'at the first intermission' : f < 0.62 ? 'in the 2nd period' : f < 0.72 ? 'at the second intermission' : 'in the 3rd period';
  if (sp === 'mbb') return f < 0.47 ? 'in the 1st half' : f < 0.55 ? 'around halftime' : 'in the 2nd half';
  if (['nba', 'wnba', 'wbb', 'nfl', 'cfb', 'fcs'].includes(sp)) return f < 0.24 ? 'in the 1st quarter' : f < 0.47 ? 'in the 2nd quarter' : f < 0.55 ? 'around halftime' : f < 0.78 ? 'in the 3rd quarter' : 'in the 4th quarter';
  if (SOCCER.has(sp)) {
    if (mins > 47 && mins < 62) return 'around halftime';
    const m = mins <= 47 ? mins : 45 + (mins - 62);
    return `about the ${ordinal(Math.max(5, Math.min(90, Math.round(m / 5) * 5)))} minute`;
  }
  return `after about ${spare(Math.max(15, Math.round(mins / 15) * 15))} there`;
}
const eventWord = g => g.title ? (SHOWS.includes(g.sport) ? 'show' : 'event') : 'game';
// The airport the trip estimate chose, or the first one in the notes
function mainArrival(g) {
  if (!g.arrivals?.length) return null;
  return (g.trip && g.arrivals.find(x => x.a === g.trip.airport)) || g.arrivals[0];
}
const viaText = w => w.via.length ? `Via ${w.via.join(' and ')}` : 'Nonstop';
// lengths abroad are estimates: to the nearest quarter hour
const hoursText = m => { const q = Math.round(m / 15) * 15; return `${Math.floor(q / 60)}h${q % 60 ? ` ${q % 60}m` : ''}`; };
// "Leave Thu, home Sun"
const shortDay = d => niceDate(d, { weekday: 'short' });
const tripDays = (g, t) => `Leave ${shortDay(t.outDay)}${t.homeDay ? `, home ${shortDay(t.homeDay)}` : ''}`;
const airlineText = () => prefs.airlines.length ? prefs.airlines.map(a => AIRLINE_NAME[a] || a).join(', ') : 'any airline';
const monthName = m => m ? new Date(+m.slice(0, 4), +m.slice(5, 7) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : '';
// How full the way home usually runs abroad: its fullest leg, taking the emptiest airline on each leg
function homeFull(t) {
  const legs = (t.back?.[0]?.legs || []).map(rows => Math.min(...rows.map(r => r.full).filter(Boolean)));
  const known = legs.filter(Number.isFinite);
  return known.length ? Math.max(...known) : null;
}
function tripFact(g) {
  const arr = mainArrival(g);
  if (!arr) return `<div class="fact"><div class="k"><span class="dot"></span> No arrival time</div><div class="s">No airport notes here</div></div>`;
  const by = clock(arr.by, AIRPORTS[arr.a][3]);
  const t = prefs.home ? g.trip : null;
  if (!t) return `<div class="fact"><div class="k">Land by ${g.tbd ? 'time pending' : by}</div><div class="s">${g.tbd ? 'Start time not confirmed' : `at ${arr.a}, with ${spare(prefs.cushion)} to spare`}</div></div>`;
  if (prefs.home && !scheduleMonth(prefs.home) && t.kind === 'nodata' && !flightsDone) return `<div class="fact"><div class="k">Checking flights</div><div class="s">One moment</div></div>`;
  let tone = { local: 4, day: 4, red: 3, early: 3, same: 3, before: 2, none: 1, nodata: 0, routes: 2 }[t.kind];
  if (t.getHome?.label === 'risky' && ['day', 'red', 'early'].includes(t.kind)) tone = Math.min(tone, 2);
  const tz = c => AIRPORTS[c]?.[3];
  const n = k => `${k} flight${k === 1 ? '' : 's'}`;
  let sub, chip = '';
  if (t.kind === 'local') sub = 'No flight needed';
  else if (t.kind === 'nodata') sub = `To ${t.airport} on ${airlineText()}`;
  else if (t.kind === 'routes') {
    const w = t.out[0], airs = [...new Set(w.main.map(r => AIRLINE_NAME[r.air[0]] || r.air[0]))];
    sub = `${viaText(w)} on ${airs.slice(0, 2).join(' or ')}, about ${hoursText(w.mins)}`;
    const f = homeFull(t);
    if (f != null && !g.tbd) { chip = ` <span class="fu${f >= 90 ? ' hi' : f < 75 ? ' lo' : ''}">Home ${f}% full</span>`; tone = f >= 90 ? 1 : f < 75 ? 3 : 2; }
  }
  else if (t.kind === 'none') sub = `Nothing on ${airlineText()} in the schedule`;
  else if (t.kind === 'red') sub = `${n(t.out.length + t.more)} there in time, overnight home`;
  else if (t.kind === 'day') sub = `${n(t.out.length + t.more)} there in time, ${n(t.getHome?.n ?? t.back.length)} home after`;
  else if (t.kind === 'early') { const at = leaveBy(t.back[t.back.length - 1].dep, t.mins); sub = `Leave by ${clock(at, g.tz)}, ${progressAt(g, at)}`; }
  else if (t.kind === 'same') sub = `${n(t.out.length + t.more)} there in time, home the next day`;
  else sub = `Nothing lands in time that day`;
  if (t.from && t.from !== prefs.home && t.kind !== 'nodata') sub = t.kind === 'local' ? `Near ${t.from}, no flight needed` : `From ${t.from}: ${sub}`;
  if (g.tbd && t.kind !== 'local') sub = 'Start time not confirmed';
  if (t.live) sub += ' (checked live)';
  return `<div class="fact"><div class="k"><span class="dot g${tone}"></span> ${t.kind === 'routes' ? tripDays(g, t) : TRIP_LABEL[t.kind]}</div><div class="s">${esc(sub)}${chip}</div></div>`;
}
function priceFact(g) {
  if (g.price != null) return `<div class="price"><div class="amt"><small>from</small>$${g.price}</div><div class="s">Details ${chev}</div></div>`;
  return `<div class="price"><div class="s">Details ${chev}</div></div>`;
}
// Logos come with different amounts of empty space around them. Each one is measured once, trimmed to
// its artwork, and drawn at the same visual size: square logos at LOGO_BASE, wide ones a little shorter.
const LOGO_BASE = 1.6, LOGO_MAX_W = 2.4;                  // in em of the team name
const LOGO_CORS = /^https:\/\/(a\.espncdn\.com|www\.mlbstatic\.com)\//; // hosts that let the page measure their images
const logoFit = new Map();
function measureLogo(img) {
  const N = 120, c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d', { willReadFrequently: true });
  const iw = img.naturalWidth || N, ih = img.naturalHeight || N;
  const r = Math.min(N / iw, N / ih), dw = iw * r, dh = ih * r, ox = (N - dw) / 2, oy = (N - dh) / 2;
  x.drawImage(img, ox, oy, dw, dh);
  let px;
  try { px = x.getImageData(0, 0, N, N).data; } catch { return null; }
  let x0 = N, y0 = N, x1 = -1, y1 = -1;
  for (let y = 0; y < N; y++) for (let k = 0; k < N; k++) {
    if (px[(y * N + k) * 4 + 3] > 24) { if (k < x0) x0 = k; if (k > x1) x1 = k; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  const bx = (x0 - ox) / dw, by = (y0 - oy) / dh, bw = (x1 - x0 + 1) / dw, bh = (y1 - y0 + 1) / dh;
  const aspect = (bw * iw) / (bh * ih);
  let h = LOGO_BASE / Math.sqrt(Math.max(aspect, 1));
  if (h * aspect > LOGO_MAX_W) h = LOGO_MAX_W / aspect;
  const w = h * aspect, fw = w / bw, fh = h / bh;
  const em = n => `${n.toFixed(3)}em`;
  return { box: `width:${em(w)};height:${em(h)}`, img: `position:absolute;max-width:none;width:${em(fw)};height:${em(fh)};left:${em(-bx * fw)};top:${em(-by * fh)}` };
}
document.addEventListener('load', e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.parentElement?.classList.contains('logo')) return;
  const src = img.getAttribute('src');
  if (!logoFit.has(src)) logoFit.set(src, measureLogo(img));
  const fit = logoFit.get(src);
  if (fit) { img.parentElement.style.cssText = fit.box; img.style.cssText = fit.img; }
}, true);
// ESPN's logos are 500px squares, about 60 KB each; its image resizer sends a 96px copy of about 4 KB
const ESPN_LOGO = /^https:\/\/a\.espncdn\.com(\/i\/teamlogos\/[^?]+\.png)$/;
const smallLogo = url => { const m = ESPN_LOGO.exec(url); return m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&h=96&w=96` : url; };
function teamHTML(t) {
  if (!t.logo) return `<span class="t">${esc(t.short)}</span>`;
  const src = smallLogo(t.logo), fit = logoFit.get(src);
  return `<span class="t"><span class="logo"${fit ? ` style="${fit.box}"` : ''}><img src="${esc(src)}" alt=""${LOGO_CORS.test(src) ? ' crossorigin="anonymous"' : ''}${fit ? ` style="${fit.img}"` : ''} loading="lazy"${src !== t.logo ? ` data-full="${esc(t.logo)}"` : ''} onerror="if(this.dataset.full){this.src=this.dataset.full;this.removeAttribute('data-full')}else this.parentNode.remove()"></span>${esc(t.short)}</span>`;
}

function dailyHTML(g) {
  if (!g.daily?.some(d => d.hi != null)) return `<p class="hint">Day-by-day forecasts appear once the dates are within about two weeks.</p>`;
  return `<div class="daily">${g.daily.map((d, i) => `<div class="day">
      <span class="d"><b>${niceDate(d.date, { weekday: 'short' })}</b> ${niceDate(d.date, { month: 'short', day: 'numeric' })}</span>
      ${d.hi == null ? '<span></span><span class="muted">No forecast yet</span><span></span>' : `${icon(skyOf({ code: d.code, pop: d.pop, day: true }, false), 18)}
      <span class="hl">${tMain(d.hi)}° / ${tMain(d.lo)}°<small>feels ${tMain(d.feels)}°</small><span class="c">${esc(conditionText(d) || '')}</span></span>
      <span class="r${d.pop >= 30 ? ' wet' : ''} ${precipKind(d)}">${d.pop}% ${KIND_WORD[precipKind(d)]}</span>`}</div>`).join('')}</div>`;
}
function hoursHTML(g) {
  if (!g.wxHours) return `<p class="hint">${state === 'ready' && errors.includes('weather') ? "The forecast service didn't answer. Refresh to try again." : 'No hourly forecast for this date yet.'}</p>`;
  const cells = g.wxHours.map((h, i) => {
    const t = new Date(g.start + OFFSETS[i] * 3600000).toLocaleTimeString('en-US', { timeZone: g.tz, hour: 'numeric' }).replace(/\s?AM/i, 'a').replace(/\s?PM/i, 'p');
    if (!h) return `<div class="hr"><span class="h">${t}</span><span class="t muted">–</span></div>`;
    return `<div class="hr${OFFSETS[i] === 0 ? ' first' : ''}">
      <span class="h">${t}</span>${icon(skyOf(h, false), 18)}<span class="t">${tMain(h.t)}°</span>${prefs.units === 'both' ? `<span class="t2">${toC(h.t)}°C</span>` : ''}<span class="fl">${tMain(h.feels)}°</span>
      <span class="bar ${precipKind(h)}" title="${esc(conditionText(h) || '')}${conditionText(h) ? '. ' : ''}${h.pop}% chance of ${KIND_WORD[precipKind(h)]}"><i style="height:${h.pop}%"></i></span>
      <span class="p${h.pop >= 30 ? ' wet' : ''} ${precipKind(h)}">${h.pop}%</span><span class="w">${h.wind}<i> mph</i></span></div>`;
  }).join('');
  const cap = g.wxSrc === 'typical'
    ? 'Typical for the week · grey is feels-like'
    : 'Grey is feels-like · bars are chance of rain or snow · wind mph';
  return `<div class="hours">${cells}</div><p class="cap">${cap}</p>`;
}
function mapsLink(g, r) {
  const o = encodeURIComponent(`${AIRPORTS[r.a]?.[0] || r.a} Airport (${r.a})`), d = encodeURIComponent(`${g.venue}, ${g.city}`);
  return `https://www.google.com/maps/dir/?api=1&origin=${o}&destination=${d}&travelmode=transit`;
}
function routesHTML(g) {
  if (!g.info) return `<p class="hint">No transit notes for this venue. <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(g.venue)}" target="_blank" rel="noopener">Find it on the map</a></p>`;
  return g.info.routes.map(r => {
    const arr = g.arrivals?.find(x => x.a === r.a);
    return `<div class="route">
    <h5>From ${esc(r.a)} <span>${esc(AIRPORTS[r.a]?.[0] || '')}, about ${r.mins} min</span></h5>
    ${arr && !g.tbd ? `<p class="land">Land by ${clock(arr.by, AIRPORTS[r.a][3])}</p>` : ''}
    <p>${esc(r.how)}</p>
    <a href="${mapsLink(g, r)}" target="_blank" rel="noopener">Live transit directions</a></div>`;
  }).join('');
}
// How full a flight's route usually runs in its month, from the DOT's seat and passenger counts
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function fullness(l) {
  const mo = +dateInZone(l.dep, AIRPORTS[l.from]?.[3] || 'America/New_York').slice(5, 7);
  const pct = loadFactor(l.from, l.to, l.op || l.air, mo);
  return pct ? { pct, month: MONTHS[mo - 1] } : null;
}
function planHTML(g) {
  const arr = mainArrival(g);
  if (!arr) return `<p class="hint">No airport notes for this venue, so there is no arrival time to aim for.</p>`;
  const tzOf = code => AIRPORTS[code][3];
  const place = PLACE_WORD[g.sport] || 'venue';
  const li = [];
  if (g.allDay) li.push(`<li><span>Times aim for ${startWord(g)} at ${clock(g.start, g.tz)}.</span></li>`);
  if (g.loose) li.push(`<li class="no"><span>The league hasn't set the days for this round, so this match can still move by a day or two. These times assume ${clock(g.start, g.tz)} on the day shown. Check before you book.</span></li>`);
  else if (g.tbd) li.push(`<li class="no"><span>${g.timeLost ? `ESPN isn't giving the ${startWord(g)} time right now` : `The ${startWord(g)} time hasn't been announced`}, so these times assume ${clock(g.start, g.tz)}. Check the time before you book.</span></li>`);
  const others = g.arrivals.filter(x => x.a !== arr.a);
  li.push(`<li class="yes"><span><b>Land by ${clock(arr.by, tzOf(arr.a))} at ${arr.a}</b>${others.map(o => ` · ${clock(o.by, tzOf(o.a))} at ${o.a}`).join('')}</span></li>`);
  let extra = '';
  const t = prefs.home ? g.trip : null;
  if (!prefs.home) {
    extra = `<div class="acts"><button class="btn ghost" data-do="settings" type="button">Set home airport</button></div>`;
    return `<div class="plan"><ul>${li.join('')}</ul>${extra}</div>`;
  }
  if (t?.kind === 'local') li.push(`<li class="yes"><span>${esc(t.airport)} is in your home area. No flight needed.</span></li>`);
  const head = `<ul>${li.join('')}</ul>`;
  if (!t || t.kind === 'local') return `<div class="plan">${head}</div>`;
  if (t.kind === 'nodata') return `<div class="plan">${head}<p class="hint">No route to ${esc(t.airport)} on ${esc(airlineText())} in the schedules.</p>${prefs.airlines.length && !prefs.airlines.includes('ABROAD') && t.airport && !scheduleMonth(t.airport) ? `<button class="btn ghost" data-do="abroad" type="button">Include airlines abroad</button>` : ''}${liveHTML(g, t)}</div>`;
  if (t.kind === 'routes') return `<div class="plan">${head}${routesPlan(g, t)}${liveHTML(g, t)}<p class="src">Flights in ${MONTHS[+t.outDay.slice(5, 7) - 1]}, from the year to ${monthName(t.month)} · flight lengths approximate · no departure times</p></div>`;
  const tz = c => AIRPORTS[c]?.[3];
  const name = a => AIRLINE_NAME[a] || a;
  const hm = ms => { const m = Math.round(ms / 60000); return `${Math.floor(m / 60)}h ${pad(m % 60)}m`; };
  const itin = (it, back) => {
    const first = it.legs[0], last = it.legs[it.legs.length - 1];
    // home flights on the day: when to leave your seat, and where the event would be if that's before the end
    const at = back && t.backDay === g.date ? leaveBy(it.dep, t.mins) : null;
    const leave = at ? `<span class="leave">Leave by ${clock(at, g.tz)}${at < g.start + g.hours * 3600000 ? `, ${progressAt(g, at)}` : ''}</span>` : '';
    const late = back && dateInZone(first.dep, tz(first.from)) !== t.backDay ? 'After midnight · ' : '';
    const stop = late + (it.legs.length > 1 ? `1 stop, ${it.legs[0].to} (${Math.round((it.legs[1].dep - it.legs[0].arr) / 60000)} min)` : 'Nonstop');
    const full = it.legs.map(fullness);
    const legs = it.legs.map((l, i) => `<span class="leg">${it.legs.length > 1 ? `<span class="pr">${l.from}–${l.to}</span>` : ''}<b>${esc(l.air)} ${l.num}</b>${l.op && l.op !== l.air ? `<span class="op">${esc(l.opName || OPERATOR_NAME[l.op] || l.op)}</span>` : ''}${l.ontime != null ? `<span>${l.ontime}% on time</span>` : ''}${full[i] ? `<span class="fu${full[i].pct >= 90 ? ' hi' : full[i].pct < 75 ? ' lo' : ''}">${full[i].pct}% full</span>` : ''}</span>`).join('');
    return `<li><span class="when">${clock(first.dep, tz(first.from))} → ${clock(last.arr, tz(last.to))}<span>${hm(last.arr - first.dep)} · ${stop}</span>${leave}</span><span class="fl">${legs}</span></li>`;
  };
  const SHOW = 4, all = showAllFlights.has(g.id);
  // the best few (fewest stops, shortest), shown in time order
  const pick = its => all || its.length <= SHOW ? its : its.slice().sort(bestFirst).slice(0, SHOW).sort((x, y) => x.dep - y.dep);
  const list = (its, back) => its.length ? `<ul class="itins">${pick(its).map(it => itin(it, back)).join('')}</ul>` : '';
  const hidden = all ? 0 : Math.max(0, t.out.length - SHOW) + Math.max(0, t.back.length - SHOW);
  const dayName = d => niceDate(d, { weekday: 'long', month: 'short', day: 'numeric' });
  let body = '';
  if (t.kind === 'none') {
    body = `<p class="hint">No flights on ${esc(airlineText())} get from ${homesOf(prefs).join(' or ')} to ${t.airport} nonstop or with one stop on the same airline${prefs.stops ? '' : '. One-stop flights are turned off'}.</p>`
      + (prefs.stops ? '' : `<button class="link" data-do="stops" type="button">Include one-stop flights</button>`);
  } else {
    const nOut = t.out.length + t.more;
    body += `<h5>There${t.from !== prefs.home ? ` from ${esc(t.from)}` : ''} · ${dayName(t.outDay)}<span>${t.kind === 'before' ? 'Day before · ' : ''}${nOut} flight${nOut === 1 ? '' : 's'}</span></h5>${list(t.out)}`;
    const homeTag = t.kind === 'early' ? 'Leaves before the end' : t.kind === 'red' ? 'Overnight' : t.backDay === g.date ? `From ${clock(t.freeAt, tz(t.airport))}` : 'Next day';
    body += t.back.length
      ? `<h5>Home${t.from !== prefs.home ? ` to ${esc(t.from)}` : ''} · ${dayName(t.backDay)}<span>${homeTag}</span></h5>${getHomeHTML(g, t)}${list(t.back, true)}`
      : `<h5>Home</h5><p class="hint">No flights home on ${esc(airlineText())} the same night or the next day.</p>`;
    if (hidden) body += `<button class="btn ghost more-fl" data-do="all-flights" type="button">Show ${hidden} more</button>`;
  }
  const source = t.live ? `Live timetables, checked ${new Date(t.live).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : `${monthName(t.month)} schedules · seat loads not shown`;
  return `<div class="plan">${head}${stormHTML(t)}${body}${t.live ? '' : liveHTML(g, t)}<p class="src">${source}</p></div>`;
}
// How likely getting home is: the flights left, how full they usually run, and the next morning's first flight
function getHomeHTML(g, t) {
  const h = t.getHome;
  if (!h) return '';
  const tz = AIRPORTS[t.airport]?.[3] || airportZone(t.airport);
  const head = { good: 'Getting home looks good.', fair: 'Getting home: fair.', risky: 'Getting home is risky.' }[h.label];
  const when = t.kind === 'early' ? 'tonight' : t.backDay === g.date ? `after the ${eventWord(g)}` : niceDate(t.backDay, { weekday: 'long' });
  const flights = h.n === 1 ? `Only 1 flight home ${when}, at ${clock(h.last, tz)}.` : `${h.n} flights home ${when}, the last at ${clock(h.last, tz)}.`;
  const room = h.known ? ` ${h.roomy} of ${h.known} usually ${h.roomy === 1 ? 'has' : 'have'} room.` : '';
  const storm = h.storm ? ` Bad weather is forecast along ${h.storm === h.n ? (h.n === 1 ? 'that route' : 'all of them') : `${h.storm} of them`}, which makes standby harder.` : '';
  const planB = h.planB ? ` Backup: first flight next morning ${clock(h.planB.dep, tz)}.` : '';
  return `<p class="gethome ${h.label}"><b>${head}</b> ${esc(flights + room + storm + planB)}</p>`;
}
// Thunderstorms, ice, heavy snow or strong wind at an airport on the way
const STORM_WORD = { storm: 'Thunderstorms', ice: 'Freezing rain', snow: 'Heavy snow', wind: 'Strong wind' };
function stormHTML(t) {
  if (!t?.storms?.length) return '';
  const rows = t.storms.map(x => {
    const tz = AIRPORTS[x.code]?.[3] || airportZone(x.code) || 'UTC';
    const day = new Date(x.at).toLocaleDateString('en-US', { timeZone: tz, weekday: 'long' });
    const what = x.kind === 'wind' ? `Strong wind, with gusts near ${x.gust} mph, is` : x.kind === 'storm' ? 'Thunderstorms are' : `${STORM_WORD[x.kind]} is`;
    const role = x.role === 'connect' ? `when you connect there on the way ${x.way === 'out' ? 'there' : 'home'}` : x.way === 'out' ? (x.role === 'leave' ? 'when you leave' : 'when you land') : (x.role === 'leave' ? 'when you fly home' : 'when you land at home');
    return `<li>${what} forecast at ${esc(x.code)} around ${clock(x.at, tz)} ${day}, ${role}.</li>`;
  });
  return `<div class="storms"><ul>${rows.join('')}</ul><p class="hint">Go a flight earlier, or route around it.</p></div>`;
}
// Trips abroad: each way there and back, with who flies each leg, how often and how full
function routesPlan(g, t) {
  const H = t.from || prefs.home, homeTz = AIRPORTS[H]?.[3] || airportZone(H);
  const often = d => d >= 0.95 ? `${Math.round(d)} a day` : `${Math.max(1, Math.round(d * 7))} a week`;
  const legHTML = rows => {
    // regional partners flying for the same airline add up
    const by = new Map();
    for (const r of rows) {
      const k = r.air.map(a => AIRLINE_NAME[a] || a).join(' or '), x = by.get(k);
      if (!x) by.set(k, { ...r, k }); else { x.full = x.full && r.full ? Math.round((x.full * x.daily + r.full * r.daily) / (x.daily + r.daily)) : x.full || r.full; x.daily += r.daily; }
    }
    return [...by.values()].map((r, i) => `<span class="leg"><span class="pr">${i ? '' : `${r.from}–${r.to}`}</span><b>${esc(r.k)}</b>${r.daily ? `<span>${often(r.daily)}</span>` : ''}${r.seasonal ? '<span>Seasonal</span>' : ''}${r.full ? `<span class="fu${r.full >= 90 ? ' hi' : r.full < 75 ? ' lo' : ''}">${r.full}% full</span>` : ''}${r.since ? `<span>New since ${MONTHS[+r.since.slice(5) - 1]}</span>` : ''}</span>`).join('');
  };
  const item = (w, home) => `<li><span class="when">${viaText(w)}<span>about ${hoursText(w.mins)}</span>${home ? '' : `<span class="leave">Leave ${H} by ${niceDate(dateInZone(w.leave, homeTz), { weekday: 'short', month: 'short', day: 'numeric' })}, ${clock(w.leave, homeTz)}</span>`}</span><span class="fl">${w.legs.map(legHTML).join('')}</span></li>`;
  const SHOW = 3, all = showAllFlights.has(g.id);
  const list = (ws, home) => `<ul class="itins">${(all ? ws : ws.slice(0, SHOW)).map(w => item(w, home)).join('')}</ul>`;
  const day = d => niceDate(d, { weekday: 'long', month: 'short', day: 'numeric' });
  const hidden = all ? 0 : Math.max(0, t.out.length - SHOW) + Math.max(0, t.back.length - SHOW);
  return `<h5>There${H !== prefs.home ? ` from ${esc(H)}` : ''} · ${day(t.outDay)}</h5>${list(t.out)}
    <h5>Home${H !== prefs.home ? ` to ${esc(H)}` : ''} · ${day(t.backDay)}${t.homeDay && t.homeDay !== t.backDay ? `<span>Lands ${shortDay(t.homeDay)}</span>` : ''}</h5>${t.back.length ? list(t.back, true) : `<p class="hint">No route home on ${esc(airlineText())}.</p>`}
    ${hidden ? `<button class="btn ghost more-fl" data-do="all-flights" type="button">Show ${hidden} more</button>` : ''}`;
}
// The live-check button, for anyone who has added their own AeroDataBox key
const liveState = new Map();   // game id: 'busy' with progress, or an error
function liveHTML(g, t) {
  if (!prefs.adbKey) return '';
  const st = liveState.get(g.id);
  const used = liveUnitsUsed();
  if (st?.busy) return `<div class="acts"><button class="btn ghost" type="button" disabled>Checking live flights${st.n ? ` (${st.n})` : ''}…</button></div>`;
  const err = st?.why === 'key' ? 'AeroDataBox didn\'t accept the key. Check it in settings, and that you subscribed to the Basic plan.'
    : st?.why === 'limit' ? 'AeroDataBox says the limit is reached: too many checks this month, or too fast. Try again later.'
    : st?.why ? 'The live check didn\'t finish. AeroDataBox may be busy; try again.' : '';
  return `<div class="acts live"><button class="btn ghost" data-do="live" type="button">Check live flights for ${esc(niceDate(g.date, { month: 'short', day: 'numeric' }))}</button>
    <span class="muted">${used} of ${LIVE_FREE} units used</span></div>${err ? `<p class="hint warn">${err}</p>` : ''}`;
}

// Launch details in place of tickets: the window, how firm the date is, and where people watch
function launchHTML(g, isSaved) {
  const L = g.launch, [ws, we] = L.window;
  const li = [];
  if (!L.timed) li.push(`<li class="no"><span>${L.prec === 'HR' ? `Only the hour is set so far: around ${clock(g.start, g.tz)}.` : 'Only the date is set so far, not the time.'} Times firm up a few days out.</span></li>`);
  else if (we - ws > 60000) li.push(`<li class="yes"><span><b>Launch window ${clock(ws, g.tz)} to ${clock(we, g.tz)}.</b> It can go any time in the window, so be in place by the start.</span></li>`);
  else li.push(`<li class="yes"><span><b>Instantaneous window at ${clock(ws, g.tz)}.</b> It goes on the second or not at all that day.</span></li>`);
  if (L.prob != null) li.push(`<li><span>The launch weather forecast gives a ${L.prob}% chance the weather allows a launch${L.concerns ? `. Concerns: ${esc(L.concerns)}` : ''}.</span></li>`);
  li.push(`<li><span>Launches slip often, sometimes on the day. Check the morning you fly, and keep a backup plan for getting home.</span></li>`);
  return `<div class="block"><h4>The launch</h4>
    <div class="plan"><ul>${li.join('')}</ul></div>
    ${L.view ? `<p class="hint" style="margin:10px 0">${esc(L.view)}</p>` : ''}
    <p class="hint">${esc([L.provider, L.pad].filter(Boolean).join(', '))}${L.orbit ? `, to ${esc(L.orbit.toLowerCase())}` : ''}.${L.desc ? ` ${esc(L.desc.length > 260 ? L.desc.slice(0, L.desc.lastIndexOf(' ', 250)) + '…' : L.desc)}` : ''}</p>
    <div class="acts" style="margin-top:10px">
      ${L.map ? `<a class="btn ghost" href="${esc(L.map)}" target="_blank" rel="noopener">Pad on a map</a>` : ''}
      <button class="btn ghost save" data-do="save" aria-pressed="${isSaved}" type="button">${isSaved ? 'Saved site' : 'Save site'}</button>
    </div></div>`;
}

// What you can carry in, and where to leave a carry-on for the day
const BAG_RULE = {
  nfl: 'NFL stadiums allow one clear bag up to 12 × 6 × 12 inches (or a one-gallon clear freezer bag), plus a small clutch up to 4.5 × 6.5 inches.',
  mlb: "Most ballparks don't allow backpacks, and each park sets its own size limit."
};
function bagHTML(g) {
  if (g.lat == null || g.sky || g.launch || ['fall', 'park'].includes(g.sport)) return '';
  const place = [g.venue, g.city].filter(Boolean).join(', ');
  return `<div class="block"><h4>Your bag</h4>
    ${BAG_RULE[g.sport] ? `<p class="hint" style="margin-bottom:10px">${BAG_RULE[g.sport]}</p>` : ''}
    <div class="acts">
      <a class="btn ghost" href="https://www.google.com/search?q=${encodeURIComponent(`${place} bag policy`)}" target="_blank" rel="noopener">Bag policy</a>
      <a class="btn ghost" href="https://www.google.com/maps/search/luggage+storage/@${g.lat},${g.lon},15z" target="_blank" rel="noopener">Luggage storage nearby</a>
    </div></div>`;
}

// Sky event facts and the viewing spots, best forecast first
const DARK_WORD = { 1: 'Dark sky', 2: 'Rural sky', 3: 'Some light pollution' };
function skyFacts(g) {
  const { kind, x } = g.sky, p = g.sky.spots[0], f = [];
  if (kind === 'meteor') f.push(`Up to ${x.zhr} meteors an hour`, `Moon ${x.moon}% lit`);
  if (kind === 'moon') f.push(`${x.km.toLocaleString('en-US')} km away`);
  if (kind === 'lunar') f.push(x.total ? `Total for ${x.total} min` : `Partial for ${x.partial} min`);
  if (kind === 'solar' && p.x.o) f.push(`${p.x.o}% of the sun covered`);
  if (kind === 'planet') f.push(`${x.body}, magnitude ${x.mag}`, x.when === 'morning' ? 'Before sunrise, low in the east' : x.when === 'evening' ? 'After sunset, low in the west' : 'Up all night');
  if (kind === 'aurora') f.push(`Kp ${x.kp}`);
  if (kind === 'iss' && p.x.el) f.push(`${p.x.el}° high, ${p.x.from} to ${p.x.to}, ${p.x.min} min`);
  return f;
}
const skyTone = p => !p.f ? '' : p.f.cc <= 35 && p.f.pop < 30 ? 'good' : p.f.cc <= 70 && p.f.pop < 50 ? 'warn' : 'bad';
const skyCast = g => g.sky.all.some(p => p.f);
function skyHTML(g) {
  const rows = g.sky.spots.map((p, i) => `<li${i ? '' : ' class="best"'}><span class="rk">${i + 1}</span><div>
    <a href="https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}" target="_blank" rel="noopener"><b>${esc(p.name)}</b></a> <span class="rg">${esc(p.region)}</span>
    <div class="sm"><span class="sk ${skyTone(p)}">${esc(skyCloudText(p.f) || 'No forecast yet')}${p.f?.pop >= 20 && p.f.pop < 50 ? `, ${p.f.pop}% rain` : ''}</span>
    <span>${clock(p.t, p.tz, true)}${g.sky.kind === 'iss' && p.x.el ? `, ${p.x.el}° high` : ''}</span><span>${DARK_WORD[p.dark]}</span>${p.mi != null ? `<span>${Math.round(p.mi).toLocaleString('en-US')} mi from home</span>` : ''}</div></div></li>`).join('');
  const facts = skyFacts(g);
  return `<div class="block"><h4>Where to watch</h4>
    ${facts.length ? `<p class="hint" style="margin-bottom:10px">${esc(facts.join(' · '))}</p>` : ''}
    <ol class="spots">${rows}</ol></div>`;
}

// A map on each sky card: every spot the event can be seen from, the top spots numbered.
// Colored by the forecast once it reaches the date, by sky darkness before that.
let skyMaps = [];
function drawSkyMaps() {
  skyMaps = skyMaps.filter(m => m.getContainer().isConnected || (m.remove(), false));
  const els = [...document.querySelectorAll('.skymap')].filter(el => !el.dataset.on);
  if (!els.length) return;
  loadLeaflet().then(L => {
    for (const el of els) {
      const g = games.find(x => x.id === el.dataset.id);
      if (!el.isConnected || el.dataset.on || !g?.sky) continue;
      el.dataset.on = '1';
      // on phones a swipe over the map scrolls the page; the + and - buttons zoom
      const touch = matchMedia('(pointer: coarse)').matches;
      const m = L.map(el, { worldCopyJump: true, scrollWheelZoom: false, dragging: !touch, touchZoom: !touch, tap: false });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
      const cast = skyCast(g), fit = [];
      for (const p of g.sky.all) {
        const rank = g.sky.spots.indexOf(p), big = rank >= 0, size = big ? 24 : 14;
        const t = cast ? skyTone(p) : { 1: 'good', 2: 'warn' }[p.dark] || '';
        const html = `<span class="pin ${{ good: 'g4', warn: 'g2', bad: 'g1' }[t] || ''}${big ? '' : ' sm'}${rank === 0 ? ' on' : ''}">${big ? rank + 1 : ''}</span>`;
        L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] }), title: `${p.name}, ${p.region}`, zIndexOffset: big ? 1000 - rank : 0 })
          .bindPopup(`<b>${esc(p.name)}</b>, ${esc(p.region)}<br>${esc(skyCloudText(p.f) || DARK_WORD[p.dark])}<br>${clock(p.t, p.tz, true)}`).addTo(m);
        if (big) fit.push([p.lat, p.lon]);
      }
      for (const code of homesOf(prefs)) {
        const H = AIRPORTS[code];
        if (!H) continue;
        L.marker([H[1], H[2]], { icon: L.divIcon({ className: '', html: '<span class="pin home sm">✈</span>', iconSize: [18, 18], iconAnchor: [9, 9] }), title: `Home: ${code}`, interactive: false }).addTo(m);
        if (fit.length && miles(H[1], H[2], fit[0][0], fit[0][1]) < 2500) fit.push([H[1], H[2]]);
      }
      if (fit.length === 1) m.setView(fit[0], 7); else m.fitBounds(fit, { padding: [24, 24], maxZoom: 7 });
      skyMaps.push(m);
    }
  }).catch(e => console.warn(e));
}

// ───────── Share and calendar ─────────
function shareUrl(g) {
  const u = new URL(location.href.split('?')[0].split('#')[0]);
  u.searchParams.set('date', g.date); u.searchParams.set('game', g.id); u.searchParams.set('sport', g.sport);
  return u.toString();
}
// A prefilled GitHub issue that names the event, so testers only describe what looks wrong
const REPO = 'https://github.com/vexel420/diamond-weather';
function reportUrl(g) {
  const title = matchName(g);
  const lines = [
    '**What looks wrong?**', '', '', '**What did you expect?**', '', '', '---',
    `Event: ${title}`, `Date: ${g.date}${g.tbd ? ' (time not confirmed)' : ''}`, `Kind: ${SPORT_NAME[g.sport] || g.sport}`,
    `Place: ${[g.venue, g.city].filter(Boolean).join(', ')}`,
    prefs.home ? `Home airport: ${homesOf(prefs).join(', ')}` : null, `Link: ${shareUrl(g)}`,
    `Screen: ${innerWidth}px wide, ${/iPhone|iPad|Android/.test(navigator.userAgent) ? 'phone or tablet' : 'computer'}`
  ].filter(s => s !== null);
  const u = new URL(REPO + '/issues/new');
  u.searchParams.set('title', `Problem: ${title}, ${g.date}`);
  u.searchParams.set('body', lines.join('\n'));
  return u.toString();
}
async function shareGame(g, row) {
  const url = shareUrl(g), title = matchName(g);
  const say = t => { const m = row.querySelector('[data-share-msg]'); if (m) m.textContent = t; };
  if (navigator.share) { try { await navigator.share({ title, text: `${title}, ${niceDate(g.date, { month: 'short', day: 'numeric' })}`, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); say('Link copied'); } catch { prompt('Copy this link:', url); }
}
const icsTime = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = s => String(s).replace(/\\/g, '\\\\').replace(/[,;]/g, m => '\\' + m).replace(/\n/g, '\\n');
function downloadIcs(g) {
  const title = matchName(g), stamp = icsTime(Date.now()), events = [];
  const add = (uid, start, end, summary, where, desc) => events.push(['BEGIN:VEVENT', `UID:${uid}@diamond-weather`, `DTSTAMP:${stamp}`,
    `DTSTART:${icsTime(start)}`, `DTEND:${icsTime(end)}`, `SUMMARY:${icsText(summary)}`, where ? `LOCATION:${icsText(where)}` : '', desc ? `DESCRIPTION:${icsText(desc)}` : ''].filter(Boolean).join('\r\n') + '\r\nEND:VEVENT');
  add(g.id, g.start, g.start + (g.hours || 3) * 3600000, title, [g.venue, g.city].filter(Boolean).join(', '),
    `${g.tbd ? 'Start time not confirmed. ' : ''}${shareUrl(g)}`);
  const t = prefs.home ? g.trip : null;
  const fly = (its, label) => {
    if (!its?.length) return;
    const list = its.slice().sort(bestFirst), it = list[0], f = it.legs[0], l = it.legs[it.legs.length - 1];
    const name = a => AIRLINE_NAME[a] || a;
    const others = list.slice(1, 5).map(x => `${clock(x.dep, AIRPORTS[x.legs[0].from]?.[3])} ${name(x.legs[0].air)} ${x.legs[0].num}${x.legs.length > 1 ? ` via ${x.legs[0].to}` : ''}`);
    add(`${g.id}-${label === "Fly there" ? "out" : "back"}`, it.dep, it.arr, `${label}: ${f.from} to ${l.to}, ${it.legs.map(x => `${name(x.air)} ${x.num}`).join(' + ')}`, `${f.from} airport`,
      `${it.legs.map(x => `${name(x.air)} ${x.num} ${x.from} to ${x.to}`).join('; ')}.${others.length ? ` Other options: ${others.join(', ')}.` : ''} From the airlines' schedules; check your non-rev listing.`);
  };
  // trips abroad have no flight times, only the latest moment to leave
  if (t?.kind === 'routes') add(`${g.id}-out`, t.leave, t.leave + 1800000, `Latest time to leave ${t.from} for ${title}`, `${t.from} airport`,
    `${viaText(t.out[0])} to ${t.airport}, about ${hoursText(t.out[0].mins)}. Worked out from flight lengths, not a timetable: check the flight times.`);
  else if (t && t.out) { fly(t.out, 'Fly there'); fly(t.back, 'Fly home'); }
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Diamond Weather//EN', 'CALSCALE:GREGORIAN', ...events, 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = `${title.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'event'}.ics`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const watchOf = g => prefs.watch.find(w => w.id === g.id);
// Why SeatGeek turned the request down, in plain words, with its own message
function sgReason(e) {
  const said = e.detail ? ` SeatGeek said: "${e.detail}".` : '';
  if (e.status === 401 || e.status === 403) return `SeatGeek didn't accept the client ID in Trip settings.${said} Paste the Client ID from seatgeek.com/account/develop (not the Client Secret), and check that the app there is approved.`;
  if (e.status === 429) return `SeatGeek is limiting requests right now.${said} Try again in a few minutes.`;
  if (e.status) return `SeatGeek answered with an error (${e.status}).${said} Try again in a few minutes.`;
  return "SeatGeek didn't answer. Check your connection and try again.";
}
// Buy now, or once you're on the plane? From how many tickets are listed.
function buyText(g, tt) {
  const n = tt.n.toLocaleString('en-US'), w = eventWord(g);
  return {
    plenty: `<b>Safe to wait.</b> ${n} ${tt.what} listed on ${tt.where}, so you can buy once you have a seat on the plane.`,
    some: `<b>Probably fine to wait.</b> ${n} ${tt.what} listed on ${tt.where}. Look again the morning you fly.`,
    few: `<b>Buy before you fly.</b> Only ${n} ${tt.what} listed on ${tt.where}. If this is the ${w} you want, don't wait until you're on the plane, or have a backup.`,
    none: `<b>Nothing listed right now.</b> ${tt.where} shows no tickets: it may be sold out, or sales haven't opened. Check the box office before you fly.`
  }[tt.level];
}
// ───────── Venue checklist ─────────
// Places you've been, saved in this browser by the key each schedule uses for the venue and by its name, so the
// same building counts whichever league or source lists it
const LEAGUE_LIST = { mlb: 'mlb', aaa: 'aaa', nhl: 'nhl', nba: 'nba', nfl: 'nfl', wnba: 'wnba', mls: 'mls', nwsl: 'nwsl' };
const NO_NAME = /to be announced|not listed|campus$/i;
let visitedNames = null, checklists = null;
const visitedNameSet = () => visitedNames ||= new Set(Object.values(prefs.visited).filter(v => v.n && !NO_NAME.test(v.n)).map(v => venueName(v.n)));
const beenTo = (key, name) => !!prefs.visited[key] || (!!name && !NO_NAME.test(name) && visitedNameSet().has(venueName(name)));
const isVisited = g => !!g.venueKey && g.sport !== 'launch' && beenTo(g.venueKey, g.venue);
function toggleVisited(key, name, city) {
  if (beenTo(key, name)) {
    // unmark the place under every key it was saved with
    const nm = venueName(name);
    for (const [k, v] of Object.entries(prefs.visited)) if (k === key || (nm && venueName(v.n) === nm)) delete prefs.visited[k];
  } else prefs.visited[key] = { n: name || '', c: city || '', at: todayStr() };
  visitedNames = null; store();
}
function leagueOf(g) {
  const id = LEAGUE_LIST[g.sport];
  return id && checklists?.leagues.find(l => l.id === id) || null;
}
function venueHTML(g, been) {
  if (g.sport === 'launch' || !g.venueKey) return '';
  if (!checklists) loadChecklists().then(d => { if (d && !checklists) { checklists = d; render(); } });
  const l = leagueOf(g);
  const done = l ? l.items.filter(it => beenTo(it.k, it.n)).length : 0;
  return `<div class="block"><h4>Your venues</h4>
    <div class="acts"><button class="btn ghost" data-do="visited" aria-pressed="${been}" type="button">${been ? '✓ Been here' : 'Mark as been here'}</button>
    <button class="link" data-do="checklist" data-league="${l ? l.id : ''}" type="button">Venue checklist</button></div>
    ${l ? `<p class="hint" style="margin-top:8px">You've been to ${done} of ${l.items.length} ${esc(l.name)}.</p>` : ''}
  </div>`;
}
async function openChecklist(focus) {
  $('venueDlg').showModal();
  const d = checklists || await loadChecklists();
  if (!d) { $('venueLists').innerHTML = `<p class="hint err">The venue lists didn't load. Check your connection, then try again.</p>`; return; }
  checklists = d;
  $('venueLists').innerHTML = d.leagues.map(l => `<section class="vl" id="vl-${l.id}"><h3>${esc(l.name[0].toUpperCase() + l.name.slice(1))} <small data-count="${l.id}"></small></h3>
    <div class="meter" aria-hidden="true"><span data-meter="${l.id}"></span></div>
    <div class="vgrid">${l.items.map(it => `<button type="button" class="vchip" data-k="${esc(it.k)}" data-n="${esc(it.n)}" data-c="${esc(it.c || '')}" aria-pressed="false"><span class="ck" aria-hidden="true"></span><span><b>${esc(it.n)}</b><small>${esc((it.t || []).join(', '))}</small></span></button>`).join('')}</div></section>`).join('');
  markChecklist();
  if (focus) $(`vl-${focus}`)?.scrollIntoView({ block: 'start' });
}
function markChecklist() {
  for (const b of $('venueLists').querySelectorAll('.vchip')) {
    const on = beenTo(b.dataset.k, b.dataset.n);
    b.setAttribute('aria-pressed', String(on)); b.querySelector('.ck').textContent = on ? '✓' : '';
  }
  for (const l of checklists?.leagues || []) {
    const done = l.items.filter(it => beenTo(it.k, it.n)).length;
    const c = $('venueLists').querySelector(`[data-count="${l.id}"]`), m = $('venueLists').querySelector(`[data-meter="${l.id}"]`);
    if (c) c.textContent = `${done} of ${l.items.length}`;
    if (m) m.style.width = `${Math.round(done / l.items.length * 100)}%`;
  }
}
$('venueLists').addEventListener('click', e => {
  const b = e.target.closest('.vchip');
  if (!b) return;
  toggleVisited(b.dataset.k, b.dataset.n, b.dataset.c);
  markChecklist();
});
$('venueDlg').addEventListener('close', () => { if (state === 'ready') refilter(); });

function cardHTML(g, rank, showDate) {
  const isOpen = open.has(g.id), isSaved = saved.has(g.venueKey);
  const off = /postponed|cancel|suspended/i.test(g.status);
  const tags = [];
  if (rank === 1) tags.push('<span class="tag top">Top pick</span>');
  if (prefs.tab !== 'fav' && isFavGame(g)) tags.push('<span class="tag star">★ Favorite</span>');
  tags.push(`<span class="tag">${SPORT_NAME[g.sport]}</span>`);
  if (g.label) tags.push(`<span class="tag">${esc(g.label)}</span>`);
  if (g.major) tags.push('<span class="tag">Major</span>');
  if (g.confGame) tags.push(`<span class="tag">${esc(g.confGame)}</span>`);
  const w = watchOf(g);
  if (w && g.price != null && g.price !== w.price) tags.push(`<span class="tag ${g.price < w.price ? 'down' : 'up'}">${g.price < w.price ? '▼' : '▲'} $${Math.abs(g.price - w.price)} since watching</span>`);
  if (g.status && !/^(scheduled|pre-game|warmup)$/i.test(g.status)) tags.push(`<span class="tag${off ? ' alert' : ''}">${esc(g.status)}</span>`);
  const tr = prefs.home ? g.trip : null;
  if (tr?.storms?.length) { const x = tr.storms.slice().sort((a, b) => ({ storm: 4, ice: 3, snow: 2, wind: 1 }[b.kind] - { storm: 4, ice: 3, snow: 2, wind: 1 }[a.kind]))[0]; tags.push(`<span class="tag alert">⚠ ${STORM_WORD[x.kind]} at ${esc(x.code)}</span>`); }
  else if (tr?.getHome?.label === 'risky' && ['day', 'red', 'early'].includes(tr.kind)) tags.push('<span class="tag alert">Tight getting home</span>');
  const tt = ticketTiming(g);
  if (tt?.level === 'few') tags.push('<span class="tag alert">Few tickets left</span>');
  if (g.loose) tags.push('<span class="tag alert">Day may change</span>');
  const been = isVisited(g);
  if (been) tags.push('<span class="tag been">✓ Been here</span>');
  const dayWord = g.allDay ? (g.sport === 'golf' && g.days.length === 4 ? `Round ${g.dayIndex} of 4` : g.multiDay ? `Day ${g.dayIndex} of ${g.days.length}` : 'All day') : '';
  const when = g.allDay ? `${showDate ? `<b>${shortDate(g.date)}</b>` : ''}<b>${dayWord}</b>` : `${showDate ? `<b>${shortDate(g.date)}</b>` : ''}<b>${g.tbd ? (g.timeLost ? `${startWord(g)[0].toUpperCase()}${startWord(g).slice(1)} time unavailable` : 'Time to be announced') : clock(g.start, g.tz, true)}</b>`;
  const t = ticketLinks(g);
  const detail = !isOpen ? '' : `<div class="detail">
      <div>
        ${g.sky ? skyHTML(g) : ''}
        ${g.indoor ? '' : `<div class="block"><h4>Hour by hour${g.multiDay ? `, ${shortDate(g.date)}` : ''} at ${esc(g.venue)}</h4>${hoursHTML(g)}</div>`}
        ${g.multiDay ? `<div class="block"><h4>Day by day, 10 AM to 6 PM</h4>${dailyHTML(g)}</div>` : ''}
        <div class="block"><h4>Flights</h4>${planHTML(g)}</div>
      </div>
      <div>
        <div class="block"><h4>Airport to the ${PLACE_WORD[g.sport] || 'venue'}</h4>${routesHTML(g)}</div>
        ${bagHTML(g)}
        ${g.launch ? launchHTML(g, isSaved) : g.sky || g.sport === 'fall' ? (g.note ? `<div class="block"><p class="hint">${esc(g.note)}</p></div>` : '') : `<div class="block"><h4>Tickets${g.price != null ? `, from $${g.price} on ${esc(g.priceSrc || 'SeatGeek')}` : ''}</h4>
          ${tt ? `<p class="buy ${tt.level}">${buyText(g, tt)}</p>` : ''}
          ${g.note ? `<p class="hint" style="margin-bottom:10px">${esc(g.note)}</p>` : ''}
          ${w ? `<p class="hint" style="margin-bottom:10px">Watching since ${esc(new Date(w.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}, when it was $${w.price}. Copy your alert settings again (Trip settings) so the daily check knows.</p>` : ''}
          <div class="acts">
            ${t.vivid ? `<a class="btn ${g.priceSrc === 'Vivid Seats' ? 'accent' : 'ghost'}" href="${esc(t.vivid)}" target="_blank" rel="noopener">Vivid Seats</a>` : ''}
            <a class="btn ${g.priceSrc === 'Vivid Seats' ? 'ghost' : 'accent'}" href="${esc(t.seatgeek)}" target="_blank" rel="noopener">SeatGeek</a>
            <a class="btn ghost" href="${esc(t.stubhub)}" target="_blank" rel="noopener">StubHub</a>
            ${t.team ? `<a class="btn ghost" href="${esc(t.team)}" target="_blank" rel="noopener">Team box office</a>` : ''}
            ${g.price != null || w ? `<button class="btn ghost" data-do="watch" aria-pressed="${!!w}" type="button">${w ? '★ Watching price' : '☆ Watch price'}</button>` : ''}
            <button class="btn ghost save" data-do="save" aria-pressed="${isSaved}" type="button">${isSaved ? 'Saved venue' : 'Save venue'}</button>
          </div>
        </div>`}
        <div class="block"><h4>Share and plan</h4>
          <div class="acts">
            <button class="btn ghost" data-do="share" type="button">Share link</button>
            <button class="btn ghost" data-do="ics" type="button">Add to calendar</button>
            <span class="muted" data-share-msg aria-live="polite"></span>
          </div>
          <p class="src"><a href="${esc(reportUrl(g))}" target="_blank" rel="noopener">Report a problem</a></p>
        </div>
        ${venueHTML(g, been)}
        <div class="block"><h4>Favorites</h4>
          <div class="acts stars">
            ${[g.away, g.home].filter(t => t?.name && t.name !== 'To be decided').map(t => { const on = isFavTeam(g.sport, t.name); return `<button class="btn ghost" data-do="fav-team" data-team="${esc(t.name)}" data-short="${esc(t.short)}" aria-pressed="${on}" type="button"><span class="st" aria-hidden="true">${on ? '★' : '☆'}</span>${esc(t.short)}</button>`; }).join('')}
            ${(on => `<button class="btn ghost" data-do="fav-league" aria-pressed="${on}" type="button"><span class="st" aria-hidden="true">${on ? '★' : '☆'}</span>All ${esc(LEAGUE_NAME[g.sport])}</button>`)(prefs.favLeagues.includes(g.sport))}
          </div>
        </div>
      </div>
    </div>`;
  return `<article class="game${isOpen ? ' open' : ''}${off ? ' dim' : ''}" data-id="${g.id}">
    <div class="game-main" role="button" tabindex="0" aria-expanded="${isOpen}" data-do="toggle">
      <div class="who">
        <div class="eyebrow">${when}${tags.join('')}</div>
        <div class="teams">${g.title || g.round ? `<span class="t title">${esc(g.title || g.round)}</span>` : g.vs ? `${teamHTML(g.home)}<span class="at">vs</span>${teamHTML(g.away)}` : `${teamHTML(g.away)}<span class="at">at</span>${teamHTML(g.home)}`}</div>
        <div class="venue${g.sky ? ' sky-line' : ''}">${g.sky ? `Best view: <b>${esc(g.venue)}</b>, ${esc(g.city)}${g.sky.spots.length > 1 ? ` · ${g.sky.spots.length - 1} more spot${g.sky.spots.length > 2 ? 's' : ''}` : ''}` : `${esc(g.venue)}${g.city ? ', ' + esc(WORLD.has(g.sport) ? g.city.replace(/, [^,]+$/, '') : g.city) : ''}`}${g.multiDay ? `, ${shortDate(g.first)} to ${shortDate(g.last)}` : ''}${isSaved ? ', saved' : ''}</div>
      </div>
      <div class="facts">${weatherFact(g)}${transitFact(g)}${tripFact(g)}</div>
      ${priceFact(g)}
    </div>${g.sky ? `<div class="skyface"><div class="skymap" data-id="${esc(g.id)}"></div>
      <p class="skykey">${skyCast(g) ? '<i class="g4"></i>Clear <i class="g2"></i>Some cloud <i class="g1"></i>Cloudy or rain' : '<i class="g4"></i>Dark sky <i class="g2"></i>Rural sky <i></i>Some light pollution'}</p></div>` : ''}${detail}
  </article>`;
}

// ───────── Map ─────────
// Leaflet and OpenStreetMap's tiles load the first time the map is shown
let leaflet = null, map = null, pinLayer = null, mapPick = null, mapFit = '', mapFar = 0;
const loadLeaflet = () => leaflet ||= new Promise((ok, fail) => {
  const css = document.createElement('link');
  css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
  document.head.append(css);
  const js = document.createElement('script');
  js.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
  js.onload = () => ok(window.L);
  js.onerror = () => { leaflet = null; css.remove(); js.remove(); fail(new Error('Map library did not load')); };
  document.head.append(js);
});
let mapNoteText = '';
const farText = () => ` ${mapFar} more ${mapFar === 1 ? 'place is' : 'places are'} far away: zoom out to see ${mapFar === 1 ? 'it' : 'them'}.`;
const placeKey = g => `${g.lat.toFixed(3)},${g.lon.toFixed(3)}`;
const tone = g => g.best >= 75 ? 4 : g.best >= 55 ? 2 : 1;
function mapView(shown) {
  const list = $('list'), wrap = $('mapWrap');
  wrap.hidden = false;
  const placed = shown.filter(g => g.lat != null && g.lon != null);
  const places = new Map();
  for (const g of placed) { const k = placeKey(g); if (!places.has(k)) places.set(k, []); places.get(k).push(g); }
  for (const l of places.values()) l.sort((a, b) => b.best - a.best || a.start - b.start);
  if (mapPick && !places.has(mapPick)) mapPick = null;
  const missing = shown.length - placed.length;
  mapNoteText = `Colors show the overall rating: green is a good pick, amber is mixed, red is hard going. Tap a pin to see what's on there.${missing ? ` ${missing} ${noun(missing)} without a location ${missing === 1 ? "isn't" : "aren't"} on the map.` : ''}`;
  $('mapNote').textContent = mapNoteText + (mapFar ? farText() : '');
  const picked = mapPick ? places.get(mapPick) : null;
  list.innerHTML = picked
    ? `<div class="map-head"><h3>${esc(picked[0].venue)}${picked[0].city ? `, ${esc(picked[0].city)}` : ''}</h3><button class="link" type="button" data-do="map-clear">Clear</button></div><div class="cards">${picked.map(g => cardHTML(g, 0, prefs.span > 1)).join('')}</div>`
    : '';
  drawSkyMaps();
  loadLeaflet().then(L => {
    if (prefs.view !== 'map' || wrap.hidden) return;
    if (!map) {
      map = L.map('map', { zoomControl: true, worldCopyJump: true }).setView([39.5, -97], 4);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
      pinLayer = L.layerGroup().addTo(map);
    }
    map.invalidateSize();
    pinLayer.clearLayers();
    const pts = [];
    for (const [k, l] of places) {
      const g = l[0], ll = [g.lat, g.lon];
      pts.push(ll);
      const icon = L.divIcon({ className: '', html: `<span class="pin g${tone(g)}${k === mapPick ? ' on' : ''}${isVisited(g) ? ' been' : ''}">${l.length > 1 ? l.length : ''}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] });
      L.marker(ll, { icon, title: `${g.venue}: ${l.length} ${noun(l.length)}`, keyboard: true, zIndexOffset: k === mapPick ? 1000 : tone(g) * 100 })
        .on('click', () => { mapPick = k; render(); $('list').scrollIntoView({ behavior: 'smooth', block: 'start' }); })
        .addTo(pinLayer);
    }
    for (const code of homesOf(prefs)) {
      const H = AIRPORTS[code];
      if (H) L.marker([H[1], H[2]], { icon: L.divIcon({ className: '', html: '<span class="pin home" title="Home airport">✈</span>', iconSize: [30, 30], iconAnchor: [15, 15] }), title: `Home: ${code}`, interactive: false }).addTo(pinLayer);
    }
    // zoom to the pins when the set of places changes, not every time a card opens
    const fit = [...places.keys()].sort().join('|');
    if (fit !== mapFit) {
      mapFit = fit;
      // zoom to where most events are: one overseas event shouldn't shrink the whole map
      const mid = i => pts.map(x => x[i]).sort((x, y) => x - y)[Math.floor(pts.length / 2)];
      const near = pts.length > 2 ? pts.filter(x => miles(x[0], x[1], mid(0), mid(1)) < 2500) : pts;
      const view = near.length ? near : pts;
      if (view.length === 1) map.setView(view[0], 10);
      else if (view.length) map.fitBounds(view, { padding: [30, 30], maxZoom: 11 });
      mapFar = pts.length - view.length;
      $('mapNote').textContent = mapNoteText;
      if (mapFar) $('mapNote').textContent += farText();
    }
  }).catch(() => { $('mapNote').textContent = "The map didn't load. Check your connection, or switch back to the list."; });
}

// ───────── Weekend plans ─────────
const wk = { key: '', busy: false, plans: null };
const wkKey = shown => `${loadSeq}|${homesOf(prefs).join()}|${prefs.airlines.join()}|${prefs.stops}|${prefs.cushion}|${prefs.earliest}|${shown.map(g => g.id).join()}`;
const placeName = g => g.info?.city || g.city || g.venue;
const eventName = g => matchName(g, 'short');
function itinShort(it) {
  const f = it.legs[0], l = it.legs[it.legs.length - 1], name = a => AIRLINE_NAME[a] || a;
  return `${name(f.air)} ${f.num}${it.legs.length > 1 ? ` via ${f.to}` : ''}, ${clock(it.dep, AIRPORTS[f.from]?.[3])} to ${clock(it.arr, AIRPORTS[l.to]?.[3])}`;
}
function planCard(p) {
  const H = prefs.home, day = (t, tz) => niceDate(dateInZone(t, tz), { weekday: 'short' });
  const steps = [];
  const fly = (from, to, list, more) => { const its = list.slice().sort(bestFirst); return `<li class="fly"><b>${day(its[0].dep, AIRPORTS[from]?.[3])}</b><span>Fly ${from} to ${to}: ${esc(itinShort(its[0]))}${its.length + (more || 0) > 1 ? ` <span class="muted">(+${its.length - 1 + (more || 0)} more)</span>` : ''}</span></li>`; };
  const night = g => `<li class="night"><b></b><span>Night in ${esc(placeName(g))}</span></li>`;
  const ev = g => `<li class="ev"><b>${day(g.start, g.tz)} ${clock(g.start, g.tz)}</b><span><button class="link" type="button" data-do="wk-go" data-gid="${g.id}">${esc(eventName(g))}</button>, ${esc(g.venue)}</span></li>`;
  const first = p.events[0], last = p.events[p.events.length - 1];
  if (first.trip.kind !== 'local') {
    steps.push(fly(first.trip.from || H, first.trip.airport, first.trip.out));
    if (first.trip.kind === 'before') steps.push(night(first));
  }
  p.events.forEach((g, i) => {
    steps.push(ev(g));
    const h = p.hops[i];
    if (!h) return;
    if (h.night) steps.push(night(g));
    steps.push(h.kind === 'ground'
      ? `<li><b></b><span>${h.miles < 3 ? 'Same area' : `About ${h.miles} miles`} to ${esc(placeName(p.events[i + 1]))}${h.miles < 3 ? '' : ', by car or transit'}</span></li>`
      : fly(h.from, h.to, h.its, h.more));
    // flying in the evening before a next-day event means a night in that city
    const next = p.events[i + 1];
    if (h.kind === 'fly' && dateInZone(h.its.slice().sort(bestFirst)[0].arr, AIRPORTS[h.to]?.[3]) < next.date) steps.push(night(next));
  });
  if (last.trip.kind === 'local') steps.push(`<li><b></b><span>Home: no flight needed</span></li>`);
  else {
    if (last.trip.backDay !== last.date) steps.push(night(last));
    steps.push(fly(last.trip.airport, last.trip.from || H, last.trip.back).replace('</span></li>', `${last.trip.kind === 'early' ? ' <span class="muted">(leaves before the end)</span>' : ''}</span></li>`));
  }
  const cities = [...new Set(p.events.map(placeName))];
  return `<div class="wk"><h4>${esc(cities.join(', then '))}</h4><ol class="wk-steps">${steps.join('')}</ol></div>`;
}
function weekendHTML(shown) {
  if (!prefs.home || prefs.span < 2) return '';
  const key = wkKey(shown);
  if (wk.key !== key) { wk.key = key; wk.busy = false; wk.plans = null; }
  let body;
  if (wk.plans) body = wk.plans.length ? `<div class="pair-row">${wk.plans.map(planCard).join('')}</div>`
    : `<p class="hint">No two events in these dates link up on ${esc(airlineText())}: the flights between them don't land in time. Try 7 days, or more airlines.</p>`;
  else if (wk.busy) body = `<p class="hint">Finding plans…</p>`;
  else if (!flightsDone) return '';
  else return `<div class="pairs weekend"><button class="btn ghost" type="button" data-do="wk-find">Find weekend plans</button></div>`;
  return `<div class="pairs weekend"><h3>Weekend plans</h3>${body}</div>`;
}
async function findWeekends() {
  const shown = games.filter(g => passes(g)), key = wkKey(shown);
  wk.key = key; wk.busy = true; render();
  const plans = await planWeekends(shown, prefs).catch(e => { console.error(e); return []; });
  if (wk.key !== key) return;
  wk.busy = false; wk.plans = plans; render();
}

function pairsHTML() {
  if (!pairs.length) return '';
  return `<div class="pairs"><h3>Two games, one trip</h3><div class="pair-row">${pairs.map(p => {
    const leg = g => `<div class="leg"><time>${clock(g.start, g.tz)}</time><b>${esc(matchName(g, 'short'))}</b></div>`;
    const where = p.sameDay ? `${shortDate(p.a.date)}, same day` : `${shortDate(p.a.date)} and ${niceDate(p.b.date, { weekday: 'short' })}`;
    const apart = p.a.venueKey === p.b.venueKey || p.a.venue === p.b.venue ? 'same venue' : p.dist < 1 ? 'next door' : `${Math.round(p.dist)} mi apart`;
    return `<button class="pair" type="button" data-do="pair" data-a="${p.a.id}" data-b="${p.b.id}">
      <span class="where">${esc(p.a.city && p.b.city && p.a.city !== p.b.city ? `${p.a.city} and ${p.b.city}` : (p.a.city || p.b.city))}, ${apart}</span><span class="where">${where}</span>${leg(p.a)}${leg(p.b)}</button>`;
  }).join('')}</div></div>`;
}

// ───────── Render ─────────
function render() {
  syncControls();
  const list = $('list'), count = $('count'), notice = $('notice'), end = addDays(anchor, prefs.span - 1);
  const range = prefs.span === 1 ? niceDate(anchor) : `${niceDate(anchor, { month: 'short', day: 'numeric' })} to ${niceDate(end, { month: 'short', day: 'numeric' })}`;
  $('pairs').innerHTML = ''; notice.innerHTML = ''; $('foot').hidden = true; $('mapWrap').hidden = true;

  if (state === 'loading') {
    count.textContent = `Loading ${noun()} for ${range}`;
    list.innerHTML = `<div class="cards">${'<div class="skel"></div>'.repeat(5)}</div>`;
    return;
  }
  if (state === 'error') {
    count.textContent = '';
    list.innerHTML = sgSaid && activeSports().every(x => SHOWS.includes(x))
      ? `<div class="empty"><h3>SeatGeek didn't send the listings</h3><p>${esc(sgSaid)}</p><div class="acts"><button class="btn primary" data-do="settings" type="button">Open settings</button><button class="btn ghost" data-do="reload" type="button">Try again</button></div></div>`
      : `<div class="empty"><h3>The schedule didn't load</h3><p>The schedule service didn't answer. Check your connection and try again.</p><div class="acts"><button class="btn primary" data-do="reload" type="button">Try again</button></div></div>`;
    return;
  }
  if (prefs.tab === 'fav' && !activeSports().length) {
    count.textContent = '';
    list.innerHTML = `<div class="empty"><h3>No favorites yet</h3><p>Add whole leagues here, or open any game and tap the star by a team's name to follow just that team.</p><div class="acts"><button class="btn primary" data-do="fav-leagues" type="button">Add leagues</button></div></div>`;
    return;
  }
  if (!activeSports().length) {
    count.textContent = '';
    list.innerHTML = prefs.tab === 'events' ? `<div class="empty"><h3>Pick a kind of event</h3><p>Tap All, or turn on rocket launches, sky events, airshows, festivals, park events, fall color, Broadway, theater, comedy or concerts above.</p></div>`
      : `<div class="empty"><h3>Pick a sport</h3><p>Tap All, or turn on any sport above, to see what's on.</p></div>`;
    return;
  }
  const keyNote = needKey.length ? `<div class="note"><p>${esc(needKey.join(', ').replace(/, ([^,]*)$/, ' and $1'))} ${needKey.length > 1 ? 'come' : 'comes'} from SeatGeek. Add your free SeatGeek client ID in settings to see shows and their prices.</p><button class="link" data-do="settings" type="button">Open settings</button></div>` : '';
  if (!games.length && needKey.length && needKey.length === activeSports().filter(x => SHOWS.includes(x)).length && activeSports().every(x => SHOWS.includes(x))) {
    count.textContent = '';
    list.innerHTML = `<div class="empty"><h3>Shows need a SeatGeek client ID</h3><p>Broadway, theater, comedy and concert listings, with prices, come from SeatGeek. Their client ID is free: sign in at seatgeek.com/account/develop, create an app, and paste the client ID into settings. It stays in this browser.</p><div class="acts"><button class="btn primary" data-do="settings" type="button">Open settings</button></div></div>`;
    return;
  }
  if (!games.length) {
    count.textContent = '';
    notice.innerHTML = keyNote;
    const picked = prefs.tab === 'events' ? 'the events you picked' : 'the sports you picked';
    list.innerHTML = `<div class="empty"><h3>No ${noun()} ${prefs.span === 1 ? 'on' : 'from'} ${esc(range)}</h3>
      <p>${nextDate ? `The next ${noun()} in ${prefs.tab === 'fav' ? 'your favorites' : picked} are on ${esc(niceDate(nextDate, { weekday: 'long', month: 'long', day: 'numeric', ...(nextDate.slice(0, 4) !== todayStr().slice(0, 4) ? { year: 'numeric' } : {}) }))}.` : prefs.tab === 'fav' ? 'None of your favorites play on these dates.' : `Nothing is on the calendar for these dates in ${picked}.`}</p>
      ${!nextDate && prefs.tab === 'fav' && prefs.span < 7 ? `<div class="acts"><button class="btn primary" data-do="span7" type="button">Look at 7 days</button></div>` : ''}
      ${nextDate ? `<div class="acts"><button class="btn primary" data-do="jump" data-date="${nextDate}" type="button">Go to ${esc(niceDate(nextDate, { month: 'long', day: 'numeric' }))}</button></div>` : ''}</div>`;
    return;
  }

  const shown = games.filter(g => passes(g));
  const bySport = activeSports().map(s => { const n = shown.filter(g => g.sport === s).length; return n ? `${n} ${s === 'launch' ? (n === 1 ? 'rocket launch' : 'rocket launches') : s === 'sky' ? (n === 1 ? 'sky event' : 'sky events') : ['airshow', 'festival', 'park'].includes(s) ? `${SPORT_NAME[s].toLowerCase()}${n === 1 ? '' : 's'}` : s === 'fall' ? (n === 1 ? 'fall color trip' : 'fall color trips') : s === 'concert' ? (n === 1 ? 'concert' : 'concerts') : SPORT_NAME[s]}` : ''; }).filter(Boolean).join(', ');
  const events = shown.filter(g => g.title).length;
  const what = !shown.length ? noun(0) : !events ? (shown.length === 1 ? 'game' : 'games') : events === shown.length ? (shown.length === 1 ? 'event' : 'events') : 'games and events';
  count.innerHTML = `<strong>${shown.length} ${what}</strong>, ${esc(range)}${bySport && activeSports().length > 1 ? ` <span class="muted">(${bySport})</span>` : ''}`;

  const notes = [];
  if (errors.includes('weather')) notes.push(`<div class="note warn"><p>Some forecasts didn't load. The weather service may be busy.</p><button class="link" data-do="reload" type="button">Try again</button></div>`);
  // one note for every schedule that failed
  const failed = SOURCES.filter(src => errors.includes(src.label) && !SHOWS.includes(src.sports[0])).map(src => src.label);
  if (failed.length) notes.push(`<div class="note warn"><p>${esc(failed.join(', ').replace(/, ([^,]*)$/, ' and $1'))} didn't load.</p><button class="link" data-do="reload" type="button">Try again</button></div>`);
  // one note for every SeatGeek listing that failed: they fail for the same reason
  const sgFailed = SOURCES.filter(src => SHOWS.includes(src.sports[0]) && errors.includes(src.label)).map(src => src.label);
  if (sgFailed.length) notes.push(`<div class="note warn"><p>${esc(sgFailed.join(', ').replace(/, ([^,]*)$/, ' and $1'))} listings from SeatGeek didn't load. ${esc(sgSaid || 'Check your SeatGeek client ID in settings.')}</p><button class="link" data-do="settings" type="button">Open settings</button></div>`);
  if (!prefs.home) notes.push(`<div class="note"><p>Set your home airport to see flights.</p><button class="link" data-do="settings" type="button">Set home airport</button></div>`);
  if (prefs.sgKey && priceInfo && !priceInfo.ok) notes.push(`<div class="note warn"><p>Ticket prices didn't load. Check that your SeatGeek client ID is right.</p><button class="link" data-do="settings" type="button">Open settings</button></div>`);
  notice.innerHTML = notes.join('');

  if (!shown.length) {
    const on = activeFilters();
    list.innerHTML = `<div class="empty"><h3>No ${noun()} match your filters</h3><div class="acts">${on.map((f, i) => { const n = games.filter(g => passes(g, f.off)).length; return n ? `<button class="btn ghost" data-do="filter-off" data-i="${i}" type="button">Turn off “${esc(f.name)}” · ${n}</button>` : ''; }).join('')}${on.length === 1 ? '' : `<button class="btn primary" data-do="reset" type="button">Turn off all · ${games.length}</button>`}</div></div>`;
    return;
  }
  if (prefs.view === 'map') { mapView(shown); return; }
  $('pairs').innerHTML = weekendHTML(shown) + pairsHTML();

  const byTime = (a, b) => a.start - b.start;
  const left = Math.max(0, shown.length - listLimit);
  const more = left ? `<div class="more-row"><button class="btn ghost" data-do="more-games" type="button">Show ${Math.min(PAGE, left)} more</button><span class="muted">${left} more not shown yet</span></div>` : '';
  if (prefs.sort === 'time') {
    const all = shown.slice().sort((a, b) => a.date.localeCompare(b.date) || byTime(a, b)).slice(0, listLimit);
    const days = [...new Set(all.map(g => g.date))];
    list.innerHTML = days.map(d => {
      const l = all.filter(g => g.date === d), total = shown.filter(g => g.date === d).length;
      return `<h3 class="group">${esc(niceDate(d))} <small>${total} ${noun(total)}</small></h3><div class="cards">${l.map(g => cardHTML(g, 0, false)).join('')}</div>`;
    }).join('') + more;
  } else {
    const val = { best: g => g.best, wx: g => g.wxScore, transit: g => g.transitScore, trip: g => g.tripScore ?? -1, price: g => (g.price == null ? -1e6 : -g.price) }[prefs.sort];
    const l = shown.slice().sort((a, b) => (val(b) - val(a)) || (b.best - a.best) || byTime(a, b)).slice(0, listLimit);
    list.innerHTML = `<div class="cards">${l.map((g, i) => cardHTML(g, prefs.sort === 'best' ? i + 1 : 0, prefs.span > 1)).join('')}</div>` + more;
  }

  drawSkyMaps();
  const foot = $('foot'); foot.hidden = false;
  const upd = nhlUpdated();
  foot.innerHTML = `<p>Land-by times allow ${DEPLANE} minutes to get off the plane, the transit ride, and ${spare(prefs.cushion)} to spare before the start; change the spare time in Trip settings.</p>
    <p>Best overall ranks games by weather, the airport-to-venue ride${prefs.home ? ' and how easy the flight is' : ''}. Weather looks at the hours you would be in your seat: a feels-like temperature between ${deg(65)} and ${deg(82)}, the highest rain chance, wind and storms. The temperature filters use either the actual or the feels-like temperature at the start, as you choose. Indoor and roofed venues are mostly shielded from it.</p>
    <p>Transit times are estimates without checked bags, written by hand; service thins out late, so check the last train before a night game. All times are local to the venue.</p>
    ${prefs.tab === 'events' || games.some(g => g.launch || g.sky || g.show) ? `<p>Rocket launches from The Space Devs' Launch Library 2${launchUpdated() ? ` (updated ${new Date(launchUpdated()).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})` : ''}, listing launches from sites the public can visit once the date is set. Broadway, theater, comedy and concert listings and prices come from SeatGeek; concerts at amphitheaters, stadiums and parks get the weather. Airshows, festivals and park events are a hand-made list from each team's, festival's and park's announced dates; fall color uses each region's usual peak window. Sky events are computed with Astronomy Engine; northern lights from NOAA's Kp forecast; Space Station passes from CelesTrak.</p>` : ''}
    ${games.some(g => g.trip?.kind === 'routes') ? `<p>Flights between the US and abroad come from the Department of Transportation's monthly records, and connections beyond from Wikipedia's airport pages (<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>).</p>` : ''}
    <p>Schedules from MLB, the NHL and ESPN${upd ? ` (NHL refreshed ${new Date(upd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})` : ''}, weather from Open-Meteo${hasPrices() ? `, prices from ${[...new Set(games.filter(g => g.price != null).map(g => g.priceSrc || 'SeatGeek'))].join(' and ')}` : ''}. College basketball covers Division I. ESPN lists only some college baseball games.</p>`;
}

function syncControls() {
  $('dateIn').value = anchor;
  const press = (id, attr, val) => document.querySelectorAll(`#${id} button`).forEach(b => b.setAttribute('aria-pressed', String(b.dataset[attr] === String(val))));
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === prefs.tab)));
  if (prefs.tab === 'fav') {
    $('sports').innerHTML = prefs.favLeagues.map(s => `<button type="button" class="fav" data-unfav-league="${s}" aria-label="Stop following ${esc(SPORT_NAME[s])}">${esc(SPORT_NAME[s])}<span class="x" aria-hidden="true">×</span></button>`).join('')
      + prefs.favTeams.map((t, i) => `<button type="button" class="fav" data-unfav-team="${i}" aria-label="Stop following ${esc(t.n)}">${esc(t.short || t.n)}<span class="muted">&nbsp;${esc(SPORT_NAME[t.s] || '')}</span><span class="x" aria-hidden="true">×</span></button>`).join('')
      + `<button type="button" class="add" data-do="fav-leagues">+ Add leagues</button>`;
  } else {
  const allOn = tabSports().every(x => prefs.sports.includes(x));
  $('sports').innerHTML = `<button type="button" data-sport="all" aria-pressed="${allOn}" title="Turn every sport on this tab on, or all off">All</button>`
    + TABS[prefs.tab].map(([k, name]) => `<button type="button" data-sport="${k}" aria-pressed="${prefs.sports.includes(k)}">${esc(name)}</button>`).join('');
  }
  confRow();
  press('spanSeg', 'span', prefs.span); press('viewSeg', 'view', prefs.view); press('basisSeg', 'b', prefs.tempBasis);
  document.querySelectorAll('#transitOpts input').forEach(i => { i.checked = prefs.transitOk.includes(+i.dataset.level); });
 press('tripSeg', 'trip', prefs.home ? prefs.trip : 'any');
  document.querySelectorAll('#tripSeg button').forEach(b => { b.disabled = !prefs.home && b.dataset.trip !== 'any'; });
  const set = (id, v) => { const el = $(id); if (el.value !== String(v)) el.value = v; };
  set('minTemp', prefs.minTemp); set('maxTemp', prefs.maxTemp); set('maxRain', prefs.maxRain); set('maxPrice', prefs.maxPrice); set('sortSel', prefs.sort);
  $('minTempOut').textContent = prefs.minTemp <= DEFAULTS.minTemp ? 'Any' : deg(prefs.minTemp);
  $('maxTempOut').textContent = prefs.maxTemp >= DEFAULTS.maxTemp ? 'Any' : deg(prefs.maxTemp);
  document.querySelectorAll('#unitSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.u === prefs.units)));
  $('maxRainOut').textContent = prefs.maxRain >= 100 ? 'Any' : prefs.maxRain + '%';
  $('maxPriceOut').textContent = prefs.maxPrice >= DEFAULTS.maxPrice ? 'Any' : '$' + prefs.maxPrice;
  $('priceBox').hidden = !hasPrices();
  $('stops').checked = prefs.stops; $('coverPass').checked = prefs.coverPass; $('savedOnly').checked = prefs.savedOnly; $('newOnly').checked = prefs.newOnly;
  $('savedCount').textContent = saved.size ? `(${saved.size})` : '';
  $('tripBtnText').innerHTML = prefs.home ? `From ${prefs.home}${prefs.also.length ? ` +${prefs.also.length}` : ''}` : 'Home airport';
  $('tripHint').innerHTML = prefs.home
    ? `From ${homesOf(prefs).join(', ')} on ${esc(airlineText())}`
    : 'Set your home airport first';
  $('sortSel').querySelector('[value=trip]').disabled = !prefs.home;
  $('sortSel').querySelector('[value=price]').disabled = !hasPrices();
  const n = filterCount(); $('filterBadge').hidden = !n; $('filterBadge').textContent = n;
}
const fmtMin = m => { const h = Math.floor(m / 60) % 24; return `${h % 12 || 12}:${pad(m % 60)} ${h < 12 ? 'AM' : 'PM'}`; };

// ───────── Events ─────────
// Long lists start with the first 40 games; "Show more" adds 40 at a time
const PAGE = 40;
let listLimit = PAGE;
function setAnchor(s) { if (s) { anchor = s; open.clear(); focusId = null; listLimit = PAGE; load(); } }
// On the Favorites tab an unstarred game leaves the list; elsewhere only its star changes
function favChanged() { store(); if (prefs.tab === 'fav') { games = games.filter(isFavGame); refilter(); } else render(); }
function openFavs() {
  const box = (s, name) => `<label class="check"><input type="checkbox" value="${s}"${prefs.favLeagues.includes(s) ? ' checked' : ''}><span>${esc(name)}</span></label>`;
  $('favPro').innerHTML = TABS.pro.map(([s, n]) => box(s, n)).join('');
  $('favWorld').innerHTML = TABS.world.map(([s, n]) => box(s, n)).join('');
  $('favCollege').innerHTML = TABS.college.map(([s, n]) => box(s, n)).join('');
  $('favEvents').innerHTML = TABS.events.map(([s, n]) => box(s, n)).join('');
  $('favDlg').showModal();
}
$('favForm').onsubmit = e => {
  if (e.submitter?.value !== 'save') return;
  prefs.favLeagues = [...document.querySelectorAll('#favDlg input:checked')].map(i => i.value);
  store();
  if (prefs.tab !== 'fav') { prefs.tab = 'fav'; store(); }
  setAnchor(anchor);
};
function refilter() { store(); listLimit = PAGE; pairs = findPairs(games.filter(g => passes(g))); render(); }
function replan() { store(); rescore(); render(); }

$('prevBtn').onclick = () => setAnchor(addDays(anchor, -prefs.span));
$('nextBtn').onclick = () => setAnchor(addDays(anchor, prefs.span));
$('todayBtn').onclick = () => setAnchor(todayStr());
$('weekendBtn').onclick = () => {
  const t = todayStr(), [y, m, d] = t.split('-').map(Number), dow = new Date(y, m - 1, d).getDay();
  prefs.span = 3; store();
  setAnchor(dow === 6 ? addDays(t, -1) : dow === 0 ? addDays(t, -2) : addDays(t, 5 - dow));
};
$('dateIn').onchange = e => setAnchor(e.target.value);
$('viewSeg').onclick = e => { const b = e.target.closest('button'); if (b && b.dataset.view !== prefs.view) { prefs.view = b.dataset.view; store(); render(); } };
$('spanSeg').onclick = e => { const b = e.target.closest('button'); if (b) { prefs.span = +b.dataset.span; store(); setAnchor(anchor); } };
// Conferences present in the loaded college games, plus any already chosen
let confsOpen = false;
function confRow() {
  const row = $('confs');
  row.hidden = prefs.tab !== 'college' || (!games.length && !prefs.confs.length);
  if (row.hidden) return;
  const counts = {};
  for (const g of games) for (const c of new Set(g.confs || [])) counts[c] = (counts[c] || 0) + 1;
  for (const c of prefs.confs) counts[c] ||= 0;
  const names = Object.keys(counts).sort((a, b) => ((POWER.indexOf(a) + 1 || 99) - (POWER.indexOf(b) + 1 || 99)) || (counts[b] - counts[a]) || a.localeCompare(b));
  const limit = 10, shown = confsOpen ? names : names.slice(0, limit);
  for (const c of prefs.confs) if (!shown.includes(c)) shown.push(c);
  row.innerHTML = `<span class="lbl">Conference</span><button type="button" data-conf="" aria-pressed="${!prefs.confs.length}">All</button>`
    + shown.map(c => `<button type="button" data-conf="${esc(c)}" aria-pressed="${prefs.confs.includes(c)}">${esc(c)}</button>`).join('')
    + (names.length > limit ? `<button type="button" class="more" data-more="1">${confsOpen ? 'Fewer' : `${names.length - limit} more`}</button>` : '');
}
document.querySelector('.tabs').onclick = e => {
  const b = e.target.closest('[data-tab]'); if (!b || b.dataset.tab === prefs.tab) return;
  prefs.tab = b.dataset.tab; store(); setAnchor(anchor);
};
$('confs').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.more) { confsOpen = !confsOpen; confRow(); return; }
  const c = b.dataset.conf;
  prefs.confs = !c ? [] : prefs.confs.includes(c) ? prefs.confs.filter(x => x !== c) : [...prefs.confs, c];
  refilter();
};
$('sports').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.do === 'fav-leagues') { openFavs(); return; }
  if (b.dataset.unfavLeague) { prefs.favLeagues = prefs.favLeagues.filter(x => x !== b.dataset.unfavLeague); store(); setAnchor(anchor); return; }
  if (b.dataset.unfavTeam) { prefs.favTeams = prefs.favTeams.filter((_, i) => i !== +b.dataset.unfavTeam); store(); setAnchor(anchor); return; }
  const s = b.dataset.sport, all = tabSports();
  if (s === 'all') prefs.sports = all.every(x => prefs.sports.includes(x)) ? prefs.sports.filter(x => !all.includes(x)) : [...new Set([...prefs.sports, ...all])];
  else prefs.sports = prefs.sports.includes(s) ? prefs.sports.filter(x => x !== s) : [...prefs.sports, s];
  store(); setAnchor(anchor);
};
$('sortSel').onchange = e => { prefs.sort = e.target.value; listLimit = PAGE; store(); render(); };
$('unitSeg').onclick = e => { const b = e.target.closest('button'); if (b) { prefs.units = b.dataset.u; store(); render(); } };
$('basisSeg').onclick = e => { const b = e.target.closest('button'); if (b) { prefs.tempBasis = b.dataset.b; refilter(); } };
$('transitOpts').onchange = () => { prefs.transitOk = [...document.querySelectorAll('#transitOpts input:checked')].map(i => +i.dataset.level); refilter(); };
$('tripSeg').onclick = e => { const b = e.target.closest('button'); if (b && !b.disabled) { prefs.trip = b.dataset.trip; refilter(); } };
['minTemp', 'maxTemp', 'maxRain', 'maxPrice'].forEach(id => { $(id).oninput = e => { prefs[id] = +e.target.value; refilter(); }; });
let typing = 0;
$('q').oninput = e => { clearTimeout(typing); typing = setTimeout(() => { query = e.target.value.trim(); refilter(); }, 180); };
$('savedOnly').onchange = e => { prefs.savedOnly = e.target.checked; refilter(); };
$('newOnly').onchange = e => { prefs.newOnly = e.target.checked; refilter(); };
$('checklistBtn').onclick = () => openChecklist();
$('coverPass').onchange = e => { prefs.coverPass = e.target.checked; refilter(); };
$('stops').onchange = e => { prefs.stops = e.target.checked; replan(); };
function resetFilters() {
  for (const k of ['minTemp', 'maxTemp', 'maxRain', 'coverPass', 'transitOk', 'trip', 'maxPrice', 'savedOnly', 'newOnly']) prefs[k] = DEFAULTS[k];
  query = ''; $('q').value = ''; refilter();
}
$('resetBtn').onclick = resetFilters;
$('filtersBtn').onclick = () => document.body.classList.add('filters-open');
$('railDone').onclick = () => document.body.classList.remove('filters-open');

function act(el) {
  const row = el.closest('.game'), g = row && games.find(x => x.id === row.dataset.id);
  switch (el.dataset.do) {
    case 'map-clear': mapPick = null; render(); break;
    case 'visited': if (g) { toggleVisited(g.venueKey, g.venue, g.city); render(); } break;
    case 'checklist': openChecklist(el.dataset.league); break;
    case 'share': if (g) shareGame(g, row); break;
    case 'ics': if (g) downloadIcs(g); break;
    case 'watch': if (g) {
      if (watchOf(g)) prefs.watch = prefs.watch.filter(w => w.id !== g.id);
      else if (g.price != null) prefs.watch.push({ id: g.id, sport: g.sport, date: g.date, title: matchName(g), venue: g.venue, price: g.price, src: g.priceSrc || 'Vivid Seats', at: Date.now() });
      store(); render();
    } break;
    case 'wk-find': findWeekends(); break;
    case 'wk-go': {
      const id = el.dataset.gid;
      open.add(id); listLimit = Math.max(listLimit, games.length); render();
      document.querySelector(`.game[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      break;
    }
    case 'toggle': if (g) { open.has(g.id) ? open.delete(g.id) : open.add(g.id); render(); } break;
    case 'save': if (g) { saved.has(g.venueKey) ? saved.delete(g.venueKey) : saved.add(g.venueKey); refilter(); } break;
    case 'stops': prefs.stops = true; replan(); break;
    case 'abroad': prefs.airlines.push('ABROAD'); replan(); break;
    case 'settings': openSettings(); break;
    case 'fav-leagues': openFavs(); break;
    case 'span7': prefs.span = 7; store(); setAnchor(anchor); break;
    case 'fav-team': if (g) {
      const n = el.dataset.team;
      prefs.favTeams = isFavTeam(g.sport, n) ? prefs.favTeams.filter(t => !(t.s === g.sport && t.n === n)) : [...prefs.favTeams, { s: g.sport, n, short: el.dataset.short }];
      favChanged();
    } break;
    case 'fav-league': if (g) {
      prefs.favLeagues = prefs.favLeagues.includes(g.sport) ? prefs.favLeagues.filter(x => x !== g.sport) : [...prefs.favLeagues, g.sport];
      favChanged();
    } break;
    case 'live': if (g && !liveState.get(g.id)?.busy) {
      liveState.set(g.id, { busy: true, n: 0 }); render();
      checkLive(g, prefs, n => { liveState.set(g.id, { busy: true, n }); render(); })
        .then(() => liveState.delete(g.id))
        .catch(e => { console.warn('Live check failed', e); liveState.set(g.id, { why: e.why || 'down' }); })
        .then(() => { rescore(); render(); stormCheck(loadSeq); });
    } break;
    case 'reload': load(); break;
    case 'reset': resetFilters(); break;
    case 'filter-off': {
      const f = activeFilters()[+el.dataset.i]; if (!f) break;
      if ('query' in f.off) { query = ''; $('q').value = ''; } else Object.assign(prefs, f.off);
      refilter();
    } break;
    case 'jump': setAnchor(el.dataset.date); break;
    case 'more-games': listLimit += PAGE; render(); break;
    case 'all-flights': if (g) { showAllFlights.add(g.id); render(); } break;
    case 'pair': {
      open.add(el.dataset.a); open.add(el.dataset.b); listLimit = Math.max(listLimit, games.length); render();   // both games must be on the page
      document.querySelector(`.game[data-id="${el.dataset.a}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      break;
    }
  }
}
document.querySelector('.results').addEventListener('click', e => {
  if (e.target.closest('a')) return;
  const el = e.target.closest('[data-do]'); if (el) act(el);
});
document.querySelector('.results').addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.game-main')) { e.preventDefault(); act(e.target); }
});

// ───────── Trip settings ─────────
const dlg = $('tripDlg');
$('airlineOpts').innerHTML = ['AA', 'DL', 'UA', 'WN', 'AS', 'B6', 'F9', 'G4', 'ABROAD'].map(c => `<label class="check"><input type="checkbox" value="${c}"><span>${c === 'ABROAD' ? 'Airlines abroad' : AIRLINE_NAME[c]}</span></label>`).join('');
const timeOpts = (from, to) => { let s = ''; for (let m = from; m <= to; m += 30) s += `<option value="${m}">${fmtMin(m)}</option>`; return s; };
$('earliestIn').innerHTML = timeOpts(300, 600);
$('cushionIn').innerHTML = [30, 45, 60, 90, 120].map(m => `<option value="${m}">${spare(m)}</option>`).join('');

// Home airport picker: a searchable list of every airport with airline service
let airportDb = null, airportLoad = null, pick = null, matches = [], hi = -1;
function loadAirports() {
  airportLoad ||= fetch('data/airports.json?v=42')
    .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then(d => {
      airportDb = d.list.map(a => ({
        code: a[0], city: a[1], region: a[2], name: a[3], lat: a[4], lon: a[5], tz: d.zones[a[6]],
        home: a[2].length === 2, hay: `${a[1]} ${a[3]} ${a[7] || ''} ${a[2]}`.toLowerCase()
      }));
    })
    .catch(e => { airportLoad = null; throw e; });
  return airportLoad;
}
const airportLabel = a => `${a.code}  ${a.city}${a.region ? ', ' + a.region : ''}`;
function searchAirports(q) {
  q = q.trim().toLowerCase();
  if (!q || !airportDb) return [];
  const found = [];
  for (const a of airportDb) {
    const code = a.code.toLowerCase(), at = a.hay.indexOf(q);
    let tier = -1;
    if (code === q) tier = 0;
    else if (code.startsWith(q)) tier = 1;
    else if (at === 0) tier = 2;
    else if (q.length >= 2 && new RegExp('[\\s/(-]' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(a.hay)) tier = 3; // start of a later word
    if (tier >= 0) found.push([tier, a]);
  }
  // Exact and prefix matches first, North American airports ahead of the rest of the world
  found.sort((x, y) => (x[0] - y[0]) || (y[1].home - x[1].home) || x[1].code.localeCompare(y[1].code));
  return found.slice(0, 40).map(x => x[1]);
}
function showMatches() {
  const ul = $('homeList'), inp = $('homeIn'), q = inp.value;
  $('homeClear').hidden = !q;
  if (pick || !q.trim()) { ul.hidden = true; inp.setAttribute('aria-expanded', 'false'); return; }
  matches = searchAirports(q); hi = matches.length ? 0 : -1;
  ul.innerHTML = !airportDb ? '<li class="none">Loading airports</li>'
    : !matches.length ? '<li class="none">No airport matches that. Try the three-letter code or the city.</li>'
    : matches.map((a, i) => `<li role="option" id="ap${i}" data-i="${i}" aria-selected="${i === hi}"><b>${a.code}</b><span>${esc(a.city)}${a.region ? ', ' + esc(a.region) : ''}</span>${a.name && a.name !== a.city ? `<small>${esc(a.name)}</small>` : ''}</li>`).join('');
  ul.hidden = false; inp.setAttribute('aria-expanded', 'true');
}
function moveHi(d) {
  if (!matches.length) return;
  hi = (hi + d + matches.length) % matches.length;
  $('homeList').querySelectorAll('li').forEach((li, i) => { li.setAttribute('aria-selected', String(i === hi)); if (i === hi) li.scrollIntoView({ block: 'nearest' }); });
  $('homeIn').setAttribute('aria-activedescendant', `ap${hi}`);
}
function choose(a) {
  pick = a; $('homeIn').value = airportLabel(a); $('homeMsg').hidden = true;
  $('homeIn').removeAttribute('aria-activedescendant');
  showMatches();
}
function homeError(msg) { const m = $('homeMsg'); m.textContent = msg; m.className = 'hint err'; m.hidden = false; }

function openSettings() {
  pick = prefs.home ? { code: prefs.home, keep: true } : null;
  $('homeIn').value = prefs.home ? (prefs.homeLabel || `${prefs.home}  ${AIRPORTS[prefs.home]?.[0] || ''}`.trim()) : '';
  $('homeClear').hidden = !prefs.home; $('homeList').hidden = true; $('homeMsg').hidden = true;
  $('alsoIn').value = prefs.also.map(a => a.code).join(', '); $('alsoMsg').className = 'hint'; $('alsoMsg').textContent = ALSO_HINT;
  document.querySelectorAll('#airlineOpts input').forEach(i => { i.checked = prefs.airlines.includes(i.value); });
  $('earliestIn').value = prefs.earliest; $('cushionIn').value = prefs.cushion; $('sgIn').value = prefs.sgKey; $('adbIn').value = prefs.adbKey;
  $('ntfyOut').value = prefs.ntfy || ''; $('copyAlertsOut').textContent = '';
  dlg.showModal();
  loadAirports().then(showMatches).catch(() => homeError("The airport list didn't load. Check your connection, then close and reopen settings."));
}
$('tripBtn').onclick = openSettings;
const ALSO_HINT = 'Up to two more airports you can start from, like BWI, IAD. Each trip uses whichever works best.';
// What the alert job needs, for the ALERTS repository variable. Keys never go in it: they are separate secrets.
function alertSettings() {
  return JSON.stringify({
    v: 1, site: location.origin + location.pathname.replace(/index\.html$/, ''), days: 14,
    home: prefs.home, homeInfo: prefs.home ? AIRPORTS[prefs.home] : null, also: prefs.also, airlines: prefs.airlines, stops: prefs.stops, earliest: prefs.earliest, cushion: prefs.cushion,
    units: prefs.units, transitOk: prefs.transitOk, sports: prefs.sports, favLeagues: prefs.favLeagues, favTeams: prefs.favTeams,
    watch: prefs.watch.map(({ id, sport, date, title, venue, price, src }) => ({ id, sport, date, title, venue, price, src }))
  });
}
$('copyAlerts').onclick = async () => {
  const text = alertSettings(), out = $('copyAlertsOut');
  if (!prefs.home) { out.textContent = 'Set your home airport first.'; return; }
  try { await navigator.clipboard.writeText(text); out.textContent = `Copied${prefs.watch.length ? `, with ${prefs.watch.length} watched game${prefs.watch.length === 1 ? '' : 's'}` : ''}.`; }
  catch { prompt('Copy these settings:', text); }
};
$('ntfyNew').onclick = () => {
  if (prefs.ntfy && !confirm('Make a new topic? Your phone stops getting alerts until you subscribe to the new one and update the secret.')) return;
  const abc = 'abcdefghijklmnopqrstuvwxyz234567', r = crypto.getRandomValues(new Uint8Array(20));
  prefs.ntfy = 'dw-' + [...r].map(x => abc[x % 32]).join('');
  $('ntfyOut').value = prefs.ntfy; store();
};
$('homeIn').addEventListener('input', () => { pick = null; $('homeMsg').hidden = true; showMatches(); });
$('homeIn').addEventListener('focus', e => { if (pick) e.target.select(); });
$('homeIn').addEventListener('keydown', e => {
  const listOpen = !$('homeList').hidden;
  if (e.key === 'ArrowDown') { e.preventDefault(); moveHi(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); moveHi(-1); }
  else if (e.key === 'Enter' && listOpen) { e.preventDefault(); if (matches[hi]) choose(matches[hi]); }
  else if (e.key === 'Escape' && listOpen) { e.preventDefault(); $('homeList').hidden = true; }
});
$('homeList').addEventListener('mousedown', e => e.preventDefault()); // keep focus in the box while picking
$('homeList').addEventListener('click', e => { const li = e.target.closest('li[data-i]'); if (li) choose(matches[+li.dataset.i]); });
$('homeClear').onclick = () => { pick = null; $('homeIn').value = ''; $('homeMsg').hidden = true; showMatches(); $('homeIn').focus(); };

$('tripForm').addEventListener('submit', e => {
  if (e.submitter?.value !== 'save') return;
  const typed = $('homeIn').value.trim();
  if (typed && !pick) {
    // Typed a code without tapping a row: accept it if it is an exact airport code
    const exact = airportDb?.find(a => a.code === typed.toUpperCase());
    if (exact) choose(exact);
    else { e.preventDefault(); homeError('Choose an airport from the list so the code is one we know.'); $('homeIn').focus(); showMatches(); return; }
  }
  // other home airports: exact codes from the airport list, up to two, not the main one
  const alsoCodes = [...new Set($('alsoIn').value.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean))];
  const mainCode = typed ? pick.code : '';
  const also = [];
  for (const c of alsoCodes) {
    if (c === mainCode) continue;
    const a = airportDb?.find(x => x.code === c);
    if (!a) { e.preventDefault(); const m = $('alsoMsg'); m.textContent = airportDb ? `${c} isn't an airport code we know. Use three-letter codes, like BWI.` : "The airport list hasn't loaded yet. Try again in a moment."; m.className = 'hint err'; $('alsoIn').focus(); return; }
    also.push({ code: c, info: [a.city, a.lat, a.lon, a.tz] });
  }
  if (also.length > 2) { e.preventDefault(); const m = $('alsoMsg'); m.textContent = 'Two more airports at most.'; m.className = 'hint err'; $('alsoIn').focus(); return; }
  const keyChanged = $('sgIn').value.trim() !== prefs.sgKey;
  Object.assign(prefs, { airlines: [...document.querySelectorAll('#airlineOpts input:checked')].map(i => i.value), earliest: +$('earliestIn').value, cushion: +$('cushionIn').value, sgKey: $('sgIn').value.trim(), adbKey: $('adbIn').value.trim() });
  prefs.also = mainCode ? also : [];
  for (const a of prefs.also) AIRPORTS[a.code] ||= a.info;
  if (!typed) { prefs.home = ''; prefs.homeInfo = null; prefs.homeLabel = ''; prefs.trip = 'any'; }
  else if (!pick.keep) {
    prefs.home = pick.code; prefs.homeLabel = airportLabel(pick);
    prefs.homeInfo = [pick.city, pick.lat, pick.lon, pick.tz];
    AIRPORTS[pick.code] ||= prefs.homeInfo;
  }
  store();
  if (keyChanged) load();
  else { rescore(); render(); attachFlights(games, prefs).then(rescoreGently).then(done => { if (done) { flightsDone = true; render(); stormCheck(loadSeq); } }); }
});

const params = new URLSearchParams(location.search);
const jump = params.get('date');
if (/^\d{4}-\d{2}-\d{2}$/.test(jump || '')) anchor = jump;
// A shared link opens one event: its tab and sport are switched on, and it shows even if a filter would hide it
let focusId = params.get('game') || null;
const focusSport = params.get('sport');
if (focusId && ALL_SPORTS.includes(focusSport)) {
  prefs.tab = Object.keys(TABS).find(t => TABS[t].some(([k]) => k === focusSport)) || prefs.tab;
  if (!prefs.sports.includes(focusSport)) prefs.sports = [...prefs.sports, focusSport];
  open.add(focusId);
}
// Works offline from the home screen: sw.js keeps a copy of the page and the last data it loaded
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(reg => {
    // the files this visit already loaded, so the first visit is enough to open offline next time
    const seen = performance.getEntriesByType('resource').map(e => e.name).concat(location.href.split('#')[0]);
    reg.active?.postMessage({ keep: seen });
  }).catch(() => {});
}
const offlineBar = $('offline');
const showOnline = () => { if (offlineBar) offlineBar.hidden = navigator.onLine; };
addEventListener('online', () => { showOnline(); load(); });
addEventListener('offline', showOnline);
showOnline();
load();
