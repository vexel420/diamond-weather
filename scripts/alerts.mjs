// Trip alerts, run by .github/workflows/alerts.yml with the site's own planning code.
//   node scripts/alerts.mjs digest   the best day trips and a weekend plan for the next two weeks
//   node scripts/alerts.mjs prices   price drops on watched games
// Settings come from the ALERTS repository variable (copied from the site's Trip settings), never from this
// repository. Writes OUT/title.txt, OUT/body.md and OUT/push.txt when there is something to send.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

const mode = process.argv[2] || 'digest';
const root = new URL('../', import.meta.url);
const OUT = process.env.OUT || 'alert-out';
const STATE = process.env.STATE || 'alert-state/state.json';
const settings = (() => { try { return JSON.parse(process.env.ALERTS || ''); } catch { return null; } })();
if (!settings?.home) { console.log('No ALERTS settings with a home airport: nothing to do.'); process.exit(0); }

// The site's code fetches its data files by relative path; here they come from the checkout
const webFetch = globalThis.fetch;
globalThis.fetch = (url, opts) => {
  if (/^https?:/.test(String(url))) return webFetch(url, opts);
  const file = new URL(String(url).split('?')[0], root);
  return Promise.resolve(existsSync(file) ? new Response(readFileSync(file), { headers: { 'content-type': 'application/json' } }) : new Response('not found', { status: 404 }));
};
const coreSrc = readFileSync(new URL('js/core.js', root), 'utf8');
const dataSpec = coreSrc.match(/from '\.\/(data\.js[^']*)'/)[1];   // the same module instance the site's code uses
const { AIRPORTS } = await import(new URL(`js/${dataSpec}`, root));
const C = await import(new URL('js/core.js', root));

const prefs = {
  home: settings.home, airlines: settings.airlines || [], stops: settings.stops ?? true, earliest: settings.earliest ?? 360,
  cushion: settings.cushion ?? 45, units: settings.units || 'F', transitOk: settings.transitOk || [1, 2, 3, 4]
};
if (!AIRPORTS[prefs.home] && Array.isArray(settings.homeInfo)) AIRPORTS[prefs.home] = settings.homeInfo;
// other home airports the trips can start from
prefs.also = (Array.isArray(settings.also) ? settings.also : []).filter(a => a?.code && (AIRPORTS[a.code] || (Array.isArray(a.info) && (AIRPORTS[a.code] = a.info)))).slice(0, 2);
const site = settings.site || '';
const sgKey = process.env.SEATGEEK_CLIENT_ID || '';
const ESPN_SPORTS = ['nba', 'nfl', 'mls', 'wnba', 'nwsl', 'cfb', 'fcs', 'mbb', 'wbb', 'mhk', 'cbase'];
const SHOWS = ['broadway', 'theater', 'comedy', 'concert'];

async function loadAll(sports, start, end) {
  const jobs = [];
  if (sports.some(s => s === 'mlb' || s === 'aaa')) jobs.push(C.loadBaseball(start, end, sports));
  if (sports.includes('nhl')) jobs.push(C.loadHockey(start, end));
  for (const s of sports) {
    if (ESPN_SPORTS.includes(s)) jobs.push(C.loadEspn(s, start, end));
    if (['golf', 'tennis', 'racing'].includes(s)) jobs.push(C.loadTournaments(s, start, end));
    if (s === 'launch') jobs.push(C.loadLaunches(start, end));
    if (SHOWS.includes(s) && sgKey) jobs.push(C.loadShows(s, start, end, sgKey));
  }
  const lists = await Promise.all(jobs.map(j => j.catch(e => { console.warn('A schedule did not load:', e.message); return []; })));
  return lists.flat().filter(g => sports.includes(g.sport));
}

const fmtDay = (date, opts = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
const monthName = m => m ? new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 15)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'latest';
const name = g => g.title || `${g.away.name} at ${g.home.name}`;
const deg = t => prefs.units === 'C' ? `${Math.round((t - 32) * 5 / 9)}°C` : `${Math.round(t)}°F`;
const link = g => site ? ` · [open](${site}?date=${g.date})` : '';
const air = a => C.AIRLINE_NAME[a] || a;
function flight(it) {
  if (!it) return '';
  const f = it.legs[0], l = it.legs.at(-1);
  return `${air(f.air)} ${f.num}${it.legs.length > 1 ? ` via ${f.to}` : ''} ${C.clock(it.dep, AIRPORTS[f.from]?.[3])}–${C.clock(it.arr, AIRPORTS[l.to]?.[3])}`;
}
const best = list => list?.length ? list.slice().sort(C.bestFirst)[0] : null;
function line(g) {
  const t = g.trip, bits = [];
  if (t?.kind === 'local') bits.push('home game, no flight');
  else if (t) {
    const leave = t.kind === 'early' && t.back.length ? `, leave by ${C.clock(C.leaveBy(t.back.at(-1).dep, t.mins), g.tz)}` : '';
    bits.push(`${C.TRIP_LABEL[t.kind]}${t.from && t.from !== prefs.home ? ` from ${t.from}` : ''}: out ${flight(best(t.out))}${t.out.length > 1 ? ` (+${t.out.length - 1})` : ''}, home ${flight(best(t.back))}${t.back.length > 1 ? ` (+${t.back.length - 1})` : ''}${leave}`);
    if (t.getHome && ['day', 'red', 'early'].includes(t.kind)) bits.push(`getting home: ${t.getHome.label}`);
    for (const x of t.storms || []) bits.push(`⚠ ${{ storm: 'thunderstorms', ice: 'freezing rain', snow: 'heavy snow', wind: 'strong wind' }[x.kind]} at ${x.code}`);
  }
  if (g.wx && !g.wx.bare) bits.push(`${deg(g.wx.t0)}${g.wx.pop >= 10 ? `, ${g.wx.pop}% ${C.KIND_WORD[g.wx.kind] || 'rain'}` : ''}`);
  else if (g.indoor || g.wx?.bare) bits.push('indoors');
  if (g.price != null) bits.push(`from $${g.price}`);
  const tt = C.ticketTiming(g);
  if (tt?.level === 'few') bits.push(`only ${tt.n} ${tt.what} listed: buy before you fly`);
  return `- **${fmtDay(g.date)}, ${g.tbd ? 'time TBA' : C.clock(g.start, g.tz)}** · ${name(g)} · ${g.venue}${link(g)}\n  ${bits.join(' · ')}`;
}

async function digest() {
  const days = Math.min(16, settings.days || 14);
  const start = C.todayStr(), end = C.addDays(start, days - 1);
  const favs = (settings.favLeagues?.length || 0) + (settings.favTeams?.length || 0);
  const favSports = [...new Set([...(settings.favLeagues || []), ...(settings.favTeams || []).map(t => t.s)])];
  const sports = favs ? favSports : (settings.sports || ['mlb', 'nhl', 'nba', 'nfl']);
  const isFav = g => !favs || settings.favLeagues?.includes(g.sport)
    || settings.favTeams?.some(t => t.s === g.sport && (t.n === g.home?.name || t.n === g.away?.name));
  // a week at a time keeps the schedule services' replies small
  let list = [];
  for (let d = start; d <= end; d = C.addDays(d, 7)) list.push(...await loadAll(sports, d, [C.addDays(d, 6), end].sort()[0]));
  list = list.filter(g => isFav(g) && g.lat != null && !/postponed|cancel|final|completed/i.test(g.status || ''));
  console.log(`${list.length} events in ${sports.join(', ')} from ${start} to ${end}`);
  await C.attachWeather(list, start, end).catch(e => console.warn('Weather:', e.message));
  await C.attachEspnPrices(list, start, end).catch(() => {});
  if (sgKey) await C.attachPrices(list, start, end, sgKey).catch(() => {});
  await C.attachFlights(list, prefs);
  for (const g of list) C.scoreGame(g, prefs);
  // storms at the airports on the way change the picks, so score again once those forecasts are in
  if (await C.attachAirportWeather(list).catch(() => false)) for (const g of list) C.scoreGame(g, prefs);
  const ok = list.filter(g => !g.level || prefs.transitOk.includes(g.level));
  const dayTrips = ok.filter(g => ['day', 'red', 'early'].includes(g.trip?.kind)).sort((a, b) => b.best - a.best).slice(0, 8);
  const overnight = ok.filter(g => g.trip?.kind === 'same').sort((a, b) => b.best - a.best).slice(0, 4);
  // the next Friday to Sunday inside the window
  let fri = start; while (new Date(fri + 'T12:00:00Z').getUTCDay() !== 5) fri = C.addDays(fri, 1);
  const wkList = ok.filter(g => g.date >= fri && g.date <= C.addDays(fri, 2));
  const plans = fri <= end ? (await C.planWeekends(wkList, prefs, 2)) : [];

  const owner = process.env.OWNER ? `@${process.env.OWNER} ` : '';
  const out = [`${owner}Your trips from ${C.homesOf(prefs).join(', ')} for ${fmtDay(start, { month: 'short', day: 'numeric' })} to ${fmtDay(end, { month: 'short', day: 'numeric' })}${prefs.airlines.length ? `, on ${prefs.airlines.map(air).join(', ')}` : ''}${favs ? ', from your favorites' : ''}.`, ''];
  out.push('### Best day trips', dayTrips.length ? dayTrips.map(line).join('\n') : '_No day trips in these dates._', '');
  if (overnight.length) out.push('### Fly in, home the next day', overnight.map(line).join('\n'), '');
  if (plans.length) {
    out.push(`### Weekend plan, ${fmtDay(fri, { month: 'short', day: 'numeric' })}`);
    for (const p of plans) out.push(`- ${p.events.map(g => `${name(g)} (${fmtDay(g.date, { weekday: 'short' })} ${C.clock(g.start, g.tz)}, ${g.venue})`).join(', then ')}`
      + `\n  ${p.hops.map(h => h.kind === 'ground' ? (h.miles < 3 ? 'same area' : `about ${h.miles} miles by road`) : `fly ${h.from}–${h.to}: ${flight(best(h.its))}`).join('; ')}`);
    out.push('');
  }
  out.push(`<sub>Flights from the airlines' ${monthName(C.scheduleMonth(prefs.home))} schedules (US DOT records), weather from Open-Meteo. Check your airline's non-rev listing before you go.${site ? ` Full details on [Diamond Weather](${site}).` : ''}</sub>`);
  const top = dayTrips[0];
  write(`Trips from ${prefs.home}, week of ${fmtDay(start, { month: 'short', day: 'numeric' })}`, out.join('\n'),
    top ? `Top day trip: ${name(top)}, ${fmtDay(top.date)}. ${dayTrips.length} day trips this fortnight.` : 'No day trips in the next two weeks.');
}

async function prices() {
  const today = C.todayStr();
  const watch = (settings.watch || []).filter(w => w.date >= today);
  if (!watch.length) { console.log('No watched games ahead.'); return; }
  let state = {};
  try { state = JSON.parse(readFileSync(STATE, 'utf8')); } catch { /* first run */ }
  const drops = [];
  for (const date of [...new Set(watch.map(w => w.date))]) {
    const here = watch.filter(w => w.date === date);
    const list = await loadAll([...new Set(here.map(w => w.sport))], date, date);
    await C.attachEspnPrices(list, date, date).catch(() => {});
    if (sgKey) await C.attachPrices(list, date, date, sgKey).catch(() => {});
    for (const w of here) {
      const g = list.find(x => x.id === w.id);
      if (g?.price == null) continue;
      const last = state[w.id];
      // a real drop: at least $5 or 10% under the price when you started watching, and under the last one we told you about
      if (g.price <= w.price - Math.max(5, w.price * 0.1) && (last == null || g.price < last)) {
        drops.push({ w, g });
        state[w.id] = g.price;
      }
    }
  }
  mkdirSync(STATE.replace(/\/[^/]*$/, ''), { recursive: true });
  writeFileSync(STATE, JSON.stringify(state));
  if (!drops.length) { console.log(`Checked ${watch.length} watched game${watch.length === 1 ? "" : "s"}: no new drops.`); return; }
  const owner = process.env.OWNER ? `@${process.env.OWNER} ` : '';
  const body = [`${owner}Ticket prices dropped on ${drops.length === 1 ? 'a game' : 'games'} you're watching:`, '',
    ...drops.map(({ w, g }) => `- **${name(g)}**, ${fmtDay(g.date)} at ${g.venue}: now **$${g.price}** on ${g.priceSrc || w.src}, down $${w.price - g.price} from $${w.price}${link(g)}`), '',
    '<sub>Prices change fast and may not include fees.</sub>'].join('\n');
  const first = drops[0];
  write(drops.length === 1 ? `Price drop: ${name(first.g)}, now $${first.g.price}` : `Price drops on ${drops.length} games`, body,
    drops.map(({ g, w }) => `${name(g)}: $${g.price} (was $${w.price})`).join('\n'));
}

function write(title, body, push) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/title.txt`, title);
  writeFileSync(`${OUT}/body.md`, body);
  writeFileSync(`${OUT}/push.txt`, push);
  console.log(`${title}\n\n${body}`);
}

await (mode === 'prices' ? prices() : digest());
