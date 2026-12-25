// Which airports to offer for a place: used by build-events.mjs and build-venues.mjs
import { readFileSync } from 'node:fs';

const here = p => new URL(p, import.meta.url);
export const ap = JSON.parse(readFileSync(here('../data/airports.json'), 'utf8'));
const rad = x => x * Math.PI / 180;
export const miles = (aLat, aLon, bLat, bLon) => {
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLon - aLon) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
};
const BIG = new Set('ATL BOS BWI CLT DCA DEN DFW DAL DTW EWR FLL HOU IAD IAH JFK LAS LAX LGA MCO MDW MIA MSP ORD PDX PHL PHX SAN SEA SFO SLC STL BNA AUS OAK SMF MSY SAT MCI CLE PIT IND CMH CVG RDU MKE TPA MEM SDF JAX ABQ OMA BUF SJC RSW DJT YYZ YUL YVR LHR LGW MAD BCN FRA MUC CDG DUB MEX GRU SYD MEL DXB DOH SIN HND NRT ICN PEK PVG FCO MXP AMS ZRH VIE BRU'.split(' '));
// Outside the US: airports with flights from the US first, then ones big enough to connect to
const flightsDir = here('../data/flights/');
const usAirports = new Set(JSON.parse(readFileSync(new URL('index.json', flightsDir), 'utf8')).airports);
const CITIES = JSON.parse(readFileSync(here('airport-sizes.json'), 'utf8')).cities;
const fromUS = {};
for (const [o, d, , n] of JSON.parse(readFileSync(new URL('intl.json', flightsDir), 'utf8')).s) if (usAirports.has(o)) fromUS[d] = (fromUS[d] || 0) + n.reduce((a, b) => a + b, 0);
// Airports across water or a closed border from places that look close: only for events within this many miles
const APART = { BAH: 35, DOH: 60, PMI: 45, IBZ: 25, MAH: 30, BIA: 70, AJA: 70, BDA: 25, NAS: 25, DND: 10, JMK: 15, JTR: 15, JSI: 15, GCM: 25, UTP: 45, HBA: 60, LST: 60 };
export function airportsAbroad(near) {
  const shut = near.some(x => x.a[0] !== 'UTP' && x.mi <= APART[x.a[0]]);
  const can = near.filter(x => APART[x.a[0]] ? x.mi <= APART[x.a[0]] : !shut);
  const us = x => fromUS[x.a[0]] || 0, pull = x => us(x) * Math.exp(-x.mi / 35);
  const size = x => CITIES[x.a[0]] || 0;
  let served = can.filter(x => us(x) >= 100 && x.mi <= 125).sort((x, y) => pull(y) - pull(x)).filter((x, i, l) => i < 2 && pull(x) >= 0.15 * pull(l[0]));
  if (!served.length) served = can.filter(x => us(x) >= 100 && x.mi <= 170).slice(0, 1);
  const main = can.find(x => us(x) >= 100 || size(x) >= 30), small = can.find(x => size(x) >= 3) || can[0] || near[0];
  const picks = [];
  // a small airport close by is worth it only when the bigger one is a long way off
  if (!main || main.mi - small.mi > 45) picks.push(small);
  // so is a bigger one without US flights, against one that has them
  if (main && (us(main) || !served.length || served[0].mi - main.mi > 45)) picks.push(main);
  // a much bigger airport not far off has far more ways in
  const huge = main && !us(main) && !served.length && can.find(x => x.mi <= main.mi + 60 && size(x) >= 3 * size(main));
  if (huge) picks.push(huge);
  for (const x of served) if (!picks.includes(x) && picks.length < (us(main) ? 2 : 3)) picks.push(x);
  return picks.sort((x, y) => x.mi - y.mi);
}
// In the US: when the nearest airport is tiny and no big one is near, the nearest with a real schedule
const departures = {};
const busy = code => departures[code] ??= JSON.parse(readFileSync(new URL(`${code}.json`, flightsDir), 'utf8')).d.length;
export function airportsUS(near) {
  const usNear = near.filter(x => usAirports.has(x.a[0])), picks = usNear.slice(0, 1);
  const big = usNear.find(x => BIG.has(x.a[0]) && x.mi <= 170) || (picks[0] && busy(picks[0].a[0]) < 20 && usNear.find(x => x.mi <= 90 && busy(x.a[0]) >= 40));
  if (big && big !== picks[0]) picks.push(big);
  return picks;
}
// Every airport within a few hundred miles, nearest first
export const airportsNear = (lat, lon) => ap.list.filter(a => Math.abs(a[4] - lat) < 4 && Math.abs(a[5] - lon) < 6)
  .map(a => ({ a, mi: miles(lat, lon, a[4], a[5]) })).sort((x, y) => x.mi - y.mi);
