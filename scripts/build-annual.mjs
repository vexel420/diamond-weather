// Builds data/annual.json: airshows, yearly festivals, national park events and peak fall color, from the hand-made list below,
// with where each is held and the nearest airports with airline service. Places are found with Open-Meteo's
// geocoder once and kept. Run by hand after editing the list: `node scripts/build-annual.mjs`.
//
// Sources for the 2027 dates: the Blue Angels' official 2027 show schedule (blueangels.navy.mil), the
// Thunderbirds' updated 2027 schedule (released Dec. 8, 2026), and each festival's or park's own announcement.
// Only dates that have been announced are listed; add the rest as they are published.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const here = p => new URL(p, import.meta.url);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Local transit notes for big-city events, used in place of the generic drive note
const NYC = 'From JFK, the AirTrain and subway; from LaGuardia, the Q70 bus and subway; from Newark, the AirTrain and NJ Transit to Penn Station. Streets close early, so allow time to walk in.';
const DC = 'From DCA, Metro Blue or Yellow Line; from Dulles, the Silver Line; from BWI, MARC or Amtrak to Union Station. Smithsonian station is closest to the Mall and the Tidal Basin.';
const CHI = "From O'Hare, CTA Blue Line; from Midway, CTA Orange Line, into the Loop.";
const SF = 'From SFO or Oakland, BART into San Francisco, then Muni.';
const BOS = 'From Logan, the Silver Line or Blue Line downtown, then the Red Line to Charles/MGH for the Esplanade.';

// [kind, label, name, first day, last day, city, state, venue, options]
// options: at = local start in minutes (for the land-by time), h = hours, m = major, go = transit note,
// lv = transit level for go (4 rail to the door … 2 bus or short ride), note = shown on the card
const A = (label, name, s, e, city, region, v, o = {}) => ['airshow', label, name, s, e, city, region, v, { at: 11 * 60, h: 5, ...o }];
const BA = 'Blue Angels', TB = 'Thunderbirds';
const LIST = [
  // ── Airshows: Blue Angels (official 2027 schedule)
  A(BA, 'Blue Angels at NAF El Centro', '2027-03-13', '2027-03-13', 'El Centro', 'California', 'Naval Air Facility El Centro'),
  A(BA, 'California Capital Airshow', '2027-03-20', '2027-03-21', 'Rancho Cordova', 'California', 'Mather Airport'),
  A(BA, 'Blue Angels at MCAS Beaufort', '2027-04-03', '2027-04-04', 'Beaufort', 'South Carolina', 'Marine Corps Air Station Beaufort'),
  A(BA, "SUN 'n FUN Aerospace Expo", '2027-04-06', '2027-04-11', 'Lakeland', 'Florida', 'Lakeland Linder International Airport', { m: true, note: 'The Blue Angels fly April 10 and 11.' }),
  A(BA, 'Georgia Skies Air Show at Robins AFB', '2027-04-17', '2027-04-18', 'Warner Robins', 'Georgia', 'Robins Air Force Base'),
  A(BA, 'Blue Angels in Fort Worth', '2027-04-24', '2027-04-25', 'Fort Worth', 'Texas', 'NAS JRB Fort Worth'),
  A(BA, 'Blue Angels in Ocala', '2027-05-01', '2027-05-02', 'Ocala', 'Florida', 'Ocala International Airport'),
  A(BA, 'Blue Angels in Des Moines', '2027-05-08', '2027-05-09', 'Des Moines', 'Iowa', null),
  A(BA, 'Fort Lauderdale Air Show', '2027-05-15', '2027-05-16', 'Fort Lauderdale', 'Florida', 'Fort Lauderdale Beach'),
  ['airshow', `${BA} and ${TB}`, 'Great New England Air Show', '2027-05-22', '2027-05-23', 'Chicopee', 'Massachusetts', 'Westover Air Reserve Base', { at: 11 * 60, h: 5, m: true }],
  A(BA, 'Blue Angels at the Naval Academy', '2027-05-26', '2027-05-26', 'Annapolis', 'Maryland', 'U.S. Naval Academy', { at: 14 * 60, h: 2 }),
  A(BA, 'Atlantic City Air Show', '2027-05-29', '2027-05-30', 'Atlantic City', 'New Jersey', 'Atlantic City beach'),
  A(BA, 'Blue Angels in Eau Claire', '2027-06-12', '2027-06-13', 'Eau Claire', 'Wisconsin', 'Chippewa Valley Regional Airport'),
  A(BA, 'Blue Angels in Topeka', '2027-06-19', '2027-06-20', 'Topeka', 'Kansas', null),
  A(BA, 'Duluth Airshow', '2027-06-26', '2027-06-27', 'Duluth', 'Minnesota', 'Duluth International Airport'),
  A(BA, 'National Cherry Festival Air Show', '2027-07-03', '2027-07-04', 'Traverse City', 'Michigan', 'West Grand Traverse Bay'),
  A(BA, 'Blue Angels in Columbus', '2027-07-10', '2027-07-11', 'Columbus', 'Ohio', null),
  A(BA, 'Pensacola Beach Air Show', '2027-07-17', '2027-07-17', 'Pensacola Beach', 'Florida', 'Pensacola Beach', { m: true }),
  A(BA, 'Milwaukee Air and Water Show', '2027-07-24', '2027-07-25', 'Milwaukee', 'Wisconsin', 'Bradford Beach'),
  A(BA, 'Seafair Air Show', '2027-08-07', '2027-08-08', 'Seattle', 'Washington', 'Lake Washington', { go: 'From SEA, Link light rail toward downtown; get off at Columbia City or Mount Baker and walk to the lake.', lv: 3 }),
  A(BA, 'Kaneohe Bay Air Show', '2027-08-14', '2027-08-15', 'Kaneohe', 'Hawaii', 'Marine Corps Base Hawaii'),
  A(BA, 'Blue Angels in Great Falls', '2027-08-21', '2027-08-22', 'Great Falls', 'Montana', 'Malmstrom Air Force Base'),
  A(BA, 'New York Air Show', '2027-08-28', '2027-08-29', 'Montgomery', 'New York', 'Orange County Airport'),
  A(BA, 'Blue Angels in Branson', '2027-09-04', '2027-09-06', 'Branson', 'Missouri', null),
  A(BA, 'NAS Oceana Air Show', '2027-09-18', '2027-09-19', 'Virginia Beach', 'Virginia', 'Naval Air Station Oceana'),
  A(BA, 'Miramar Air Show', '2027-09-25', '2027-09-26', 'San Diego', 'California', 'MCAS Miramar', { m: true }),
  A(BA, 'Lake Tahoe Air Show', '2027-10-02', '2027-10-03', 'Stateline', 'Nevada', 'Lake Tahoe'),
  A(BA, 'San Francisco Fleet Week', '2027-10-09', '2027-10-10', 'San Francisco', 'California', 'San Francisco Bay', { m: true, go: `${SF} Watch from Marina Green or Fisherman's Wharf.`, lv: 3 }),
  A(BA, 'Wings Over Houston', '2027-10-16', '2027-10-17', 'Houston', 'Texas', 'Ellington Airport'),
  A(BA, 'Sea and Sky Air Show', '2027-10-23', '2027-10-24', 'Jacksonville Beach', 'Florida', 'Jacksonville Beach'),
  A(BA, 'Blue Angels in Hammond', '2027-10-30', '2027-10-31', 'Hammond', 'Louisiana', 'Hammond Northshore Regional Airport'),
  A(BA, 'Blue Angels Homecoming Air Show', '2027-11-05', '2027-11-06', 'Pensacola', 'Florida', 'Naval Air Station Pensacola', { m: true }),
  // ── Airshows: Thunderbirds (updated 2027 schedule)
  A(TB, 'Thunder and Lightning Over Arizona', '2027-03-20', '2027-03-21', 'Tucson', 'Arizona', 'Davis-Monthan Air Force Base'),
  A(TB, 'March Air Fest', '2027-03-27', '2027-03-28', 'Riverside', 'California', 'March Air Reserve Base'),
  A(TB, 'Thunderbirds at Barksdale AFB', '2027-04-03', '2027-04-04', 'Bossier City', 'Louisiana', 'Barksdale Air Force Base'),
  A(TB, 'Thunderbirds at Eglin AFB', '2027-04-10', '2027-04-11', 'Valparaiso', 'Florida', 'Eglin Air Force Base'),
  A(TB, 'Space Coast Air Show', '2027-04-17', '2027-04-18', 'Cocoa Beach', 'Florida', 'Cocoa Beach'),
  A(TB, 'Thunderbirds in Augusta', '2027-04-24', '2027-04-25', 'Augusta', 'Georgia', null),
  A(TB, 'Warriors Over the Wasatch', '2027-05-01', '2027-05-02', 'Layton', 'Utah', 'Hill Air Force Base'),
  A(TB, 'Wings Over Wayne', '2027-05-08', '2027-05-09', 'Goldsboro', 'North Carolina', 'Seymour Johnson Air Force Base'),
  A(TB, 'Bethpage Air Show', '2027-05-15', '2027-05-16', 'Wantagh', 'New York', 'Jones Beach State Park', { m: true }),
  A(TB, 'Thunderbirds at Scott AFB', '2027-06-12', '2027-06-13', 'Mascoutah', 'Illinois', 'Scott Air Force Base'),
  A(TB, 'Ocean City Air Show', '2027-06-19', '2027-06-20', 'Ocean City', 'Maryland', 'Ocean City beach'),
  A(TB, 'Dayton Air Show', '2027-06-26', '2027-06-27', 'Vandalia', 'Ohio', 'Dayton International Airport', { m: true }),
  A(TB, 'Battle Creek Field of Flight', '2027-07-03', '2027-07-05', 'Battle Creek', 'Michigan', 'W.K. Kellogg Airport'),
  A(TB, 'Thunderbirds in Harrisburg', '2027-07-10', '2027-07-11', 'Harrisburg', 'Pennsylvania', null),
  A(TB, 'Thunder Over Michigan', '2027-07-17', '2027-07-18', 'Ypsilanti', 'Michigan', 'Willow Run Airport'),
  A(TB, 'Thunderbirds at Vance AFB', '2027-07-24', '2027-07-24', 'Enid', 'Oklahoma', 'Vance Air Force Base'),
  A(TB, 'Gary Air Show', '2027-08-07', '2027-08-08', 'Gary', 'Indiana', 'Marquette Park beach'),
  A(TB, 'Chicago Air and Water Show', '2027-08-14', '2027-08-15', 'Chicago', 'Illinois', 'North Avenue Beach', { m: true, go: `${CHI} Then the Red Line to Clark/Division and walk to North Avenue Beach.`, lv: 3 }),
  A(TB, 'Fargo AirSho', '2027-08-21', '2027-08-22', 'Fargo', 'North Dakota', 'Hector International Airport'),
  A(TB, 'Oregon International Air Show', '2027-08-28', '2027-08-29', 'McMinnville', 'Oregon', null),
  A(TB, 'Cleveland National Air Show', '2027-09-04', '2027-09-06', 'Cleveland', 'Ohio', 'Burke Lakefront Airport', { m: true, go: 'From CLE, the RTA Red Line downtown to Tower City, then walk to the lakefront.', lv: 3 }),
  A(TB, 'Carolina Beach Air Show', '2027-09-11', '2027-09-12', 'Carolina Beach', 'North Carolina', 'Carolina Beach'),
  A(TB, 'Joint Base Andrews Air Show', '2027-09-18', '2027-09-19', 'Camp Springs', 'Maryland', 'Joint Base Andrews'),
  A(TB, 'California International Airshow', '2027-09-25', '2027-09-26', 'Salinas', 'California', 'Salinas Municipal Airport'),
  A(TB, 'Pacific Airshow', '2027-10-02', '2027-10-03', 'Huntington Beach', 'California', 'Huntington Beach', { m: true }),
  A(TB, 'Thunderbirds in El Paso', '2027-10-09', '2027-10-10', 'El Paso', 'Texas', null),
  A(TB, 'Thunder Over the Rock', '2027-10-16', '2027-10-17', 'Jacksonville', 'Arkansas', 'Little Rock Air Force Base'),
  A(TB, 'Wings Over Homestead', '2027-10-23', '2027-10-24', 'Homestead', 'Florida', 'Homestead Air Reserve Base'),
  A(TB, 'Thunderbirds in Sanford', '2027-10-30', '2027-10-31', 'Sanford', 'Florida', 'Orlando Sanford International Airport'),
  A(TB, 'Stuart Air Show', '2027-11-03', '2027-11-05', 'Stuart', 'Florida', 'Witham Field'),
  // ── Other big airshows
  A('Airshow', 'EAA AirVenture Oshkosh', '2027-07-26', '2027-08-01', 'Oshkosh', 'Wisconsin', 'Wittman Regional Airport', { at: 9 * 60, h: 8, m: true }),

  // ── Festivals, parades and fireworks
  ['festival', 'New Year', "Times Square New Year's Eve", '2026-12-31', '2026-12-31', 'New York', 'New York', 'Times Square', { at: 20 * 60, h: 5, m: true, go: `${NYC} Viewing areas fill by mid-afternoon.`, lv: 3 }],
  ['festival', 'Parade', 'Rose Parade', '2027-01-01', '2027-01-01', 'Pasadena', 'California', 'Colorado Boulevard', { at: 8 * 60, h: 3, m: true, go: 'From Burbank or LAX, the Metro A Line to Pasadena (Memorial Park or Lake) or a rideshare. Streets close early; curb spots go by dawn.', lv: 2 }],
  ['festival', 'Mardi Gras', 'Mardi Gras Day', '2027-02-09', '2027-02-09', 'New Orleans', 'Louisiana', 'St. Charles Avenue and Canal Street', { at: 8 * 60, h: 9, m: true, go: 'From MSY, the Airport Express bus or a rideshare downtown; parade routes close streets, so walk the last part.', lv: 2 }],
  ['festival', "St. Patrick's Day", "Chicago St. Patrick's Day Parade and river dyeing", '2027-03-13', '2027-03-13', 'Chicago', 'Illinois', 'Chicago River and Columbus Drive', { at: 9 * 60, h: 5, go: `${CHI} The river is dyed near the Michigan Avenue bridge at 9 AM; the parade starts at noon.`, lv: 3 }],
  ['festival', "St. Patrick's Day", "New York St. Patrick's Day Parade", '2027-03-17', '2027-03-17', 'New York', 'New York', 'Fifth Avenue', { at: 11 * 60, h: 5, go: `${NYC} The parade runs up Fifth Avenue from 44th to 79th Street.`, lv: 3 }],
  ['festival', 'Cherry blossoms', 'National Cherry Blossom Festival', '2027-03-20', '2027-04-11', 'Washington', 'District of Columbia', 'Tidal Basin', { at: 10 * 60, h: 8, m: true, go: DC, lv: 4, note: "The festival's 100th year. The parade is April 10." }],
  ['festival', 'Music', 'Ultra Music Festival', '2027-03-26', '2027-03-28', 'Miami', 'Florida', 'Bayfront Park', { at: 13 * 60, h: 9, go: 'From MIA, Metrorail Orange Line to Government Center, a short walk to Bayfront Park.', lv: 3 }],
  ['festival', 'Parade', 'National Cherry Blossom Festival Parade', '2027-04-10', '2027-04-10', 'Washington', 'District of Columbia', 'Constitution Avenue', { at: 11 * 60, h: 2, go: DC, lv: 4 }],
  ['festival', 'Fourth of July', 'Fourth of July fireworks on the National Mall', '2027-07-04', '2027-07-04', 'Washington', 'District of Columbia', 'National Mall', { at: 21 * 60, h: 1, m: true, go: `${DC} Security lines start in the afternoon.`, lv: 4 }],
  ['festival', 'Fourth of July', "Macy's Fourth of July Fireworks", '2027-07-04', '2027-07-04', 'New York', 'New York', null, { at: 21 * 60 + 20, h: 1, m: true, go: NYC, lv: 3 }],
  ['festival', 'Fourth of July', 'Boston Pops Fireworks Spectacular', '2027-07-04', '2027-07-04', 'Boston', 'Massachusetts', 'Hatch Shell, Charles River Esplanade', { at: 20 * 60, h: 3, go: `${BOS} The Esplanade fills by afternoon.`, lv: 3 }],
  ['festival', 'Music', 'Outside Lands', '2027-08-06', '2027-08-08', 'San Francisco', 'California', 'Golden Gate Park', { at: 12 * 60, h: 10, go: `${SF} Take the N Judah or the 5 Fulton toward Golden Gate Park.`, lv: 3 }],
  ['festival', 'State fair', 'Iowa State Fair', '2027-08-12', '2027-08-22', 'Des Moines', 'Iowa', 'Iowa State Fairgrounds', { at: 9 * 60, h: 9, m: true }],
  ['festival', 'State fair', 'Minnesota State Fair', '2027-08-26', '2027-09-06', 'Falcon Heights', 'Minnesota', 'Minnesota State Fairgrounds', { at: 9 * 60, h: 9, m: true }],
  ['festival', 'Balloons', 'Albuquerque International Balloon Fiesta', '2027-10-02', '2027-10-10', 'Albuquerque', 'New Mexico', 'Balloon Fiesta Park', { at: 6 * 60, h: 4, m: true, note: 'Mass ascensions start at dawn; balloons fly only in calm weather.' }],
  ['festival', 'Parade', "Macy's Thanksgiving Day Parade", '2027-11-25', '2027-11-25', 'New York', 'New York', 'Central Park West to Herald Square', { at: 8 * 60 + 30, h: 3, m: true, go: NYC, lv: 3 }],
  ['festival', 'New Year', "Times Square New Year's Eve", '2027-12-31', '2027-12-31', 'New York', 'New York', 'Times Square', { at: 20 * 60, h: 5, m: true, go: `${NYC} Viewing areas fill by mid-afternoon.`, lv: 3 }],

  // ── Peak fall color: typical peak windows from past years; the real peak shifts with the weather
  ...[
    ['Fall color in the North Woods', '2027-09-20', '2027-10-05', 'Lutsen', 'Minnesota', 'North Shore of Lake Superior'],
    ['Fall color in the Adirondacks', '2027-09-20', '2027-10-05', 'Lake Placid', 'New York', 'Adirondack Mountains'],
    ['Fall color at Maroon Bells', '2027-09-15', '2027-09-30', 'Aspen', 'Colorado', 'Maroon Bells'],
    ['Fall color on the Enchanted Circle', '2027-09-25', '2027-10-10', 'Taos', 'New Mexico', 'Enchanted Circle Scenic Byway'],
    ['Fall color in the Green Mountains', '2027-09-25', '2027-10-10', 'Stowe', 'Vermont', 'Green Mountains'],
    ['Fall color in the White Mountains', '2027-09-25', '2027-10-12', 'Conway', 'New Hampshire', 'Kancamagus Highway'],
    ['Fall color in the Upper Peninsula', '2027-09-25', '2027-10-10', 'Marquette', 'Michigan', 'Upper Peninsula'],
    ['Fall color in the Berkshires', '2027-10-01', '2027-10-20', 'Lenox', 'Massachusetts', 'Berkshire Hills'],
    ['Fall color at Acadia', '2027-10-05', '2027-10-20', 'Bar Harbor', 'Maine', 'Acadia National Park'],
    ['Fall color in Door County', '2027-10-05', '2027-10-20', 'Sturgeon Bay', 'Wisconsin', 'Door Peninsula'],
    ['Fall color in the Catskills', '2027-10-05', '2027-10-25', 'Hunter', 'New York', 'Catskill Mountains'],
    ['Fall color in the Poconos', '2027-10-05', '2027-10-25', 'Jim Thorpe', 'Pennsylvania', 'Pocono Mountains'],
    ['Fall color in the Columbia River Gorge', '2027-10-10', '2027-10-31', 'Hood River', 'Oregon', 'Columbia River Gorge'],
    ['Fall color at New River Gorge', '2027-10-10', '2027-10-25', 'Fayetteville', 'West Virginia', 'New River Gorge National Park'],
    ['Fall color on the Blue Ridge Parkway', '2027-10-10', '2027-10-31', 'Asheville', 'North Carolina', 'Blue Ridge Parkway'],
    ['Fall color in Shenandoah', '2027-10-15', '2027-10-31', 'Luray', 'Virginia', 'Skyline Drive, Shenandoah National Park'],
    ['Fall color in Hocking Hills', '2027-10-15', '2027-10-31', 'Logan', 'Ohio', 'Hocking Hills State Park'],
    ['Fall color in Brown County', '2027-10-15', '2027-10-31', 'Nashville', 'Indiana', 'Brown County State Park'],
    ['Fall color in the Smokies', '2027-10-15', '2027-11-05', 'Gatlinburg', 'Tennessee', 'Great Smoky Mountains National Park'],
    ['Fall color in the Ozarks', '2027-10-20', '2027-11-05', 'Eureka Springs', 'Arkansas', 'Ozark Mountains']
  ].map(([n, s, e, city, region, v]) => ['fall', 'Typical peak', n, s, e, city, region, v, { at: 10 * 60, h: 7,
    note: 'This is the usual peak window; it can shift a week or more with the weather. Check the local foliage report before you fly.' }]),

  // ── National park events
  ['park', 'Night sky', 'Death Valley Dark Sky Festival', '2027-02-05', '2027-02-07', 'Furnace Creek', 'California', 'Death Valley National Park', { at: 17 * 60, h: 5 }],
  ['park', 'Night sky', 'Everglades Dark Sky Celebration', '2027-02-27', '2027-02-27', 'Homestead', 'Florida', 'Everglades National Park', { at: 17 * 60, h: 5 }],
  ['park', 'Night sky', 'Grand Canyon Star Party', '2027-05-29', '2027-06-05', 'Grand Canyon Village', 'Arizona', 'Grand Canyon National Park, South Rim', { at: 20 * 60, h: 3, m: true }],
  ['park', 'Night sky', 'Sequoia and Kings Canyon Dark Sky Festival', '2027-08-27', '2027-08-29', 'Three Rivers', 'California', 'Sequoia National Park', { at: 18 * 60, h: 5 }]
];

const outPath = here('../data/annual.json');
const old = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : { events: [] };
const known = new Map((old.events || []).filter(e => e.lat != null).map(e => [`${e.city}|${e.region}`, [e.lat, e.lon, e.tz]]));
async function locate(city, region) {
  const key = `${city}|${region}`;
  if (known.has(key)) { const [lat, lon, tz] = known.get(key); return { lat, lon, tz }; }
  const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=20&language=en&countryCode=US`);
  const hits = res.ok ? (await res.json()).results || [] : [];
  const hit = hits.find(h => h.admin1 === region);
  await sleep(150);
  if (!hit) return null;
  const loc = { lat: +hit.latitude.toFixed(3), lon: +hit.longitude.toFixed(3), tz: hit.timezone };
  known.set(key, [loc.lat, loc.lon, loc.tz]);
  return loc;
}

const ap = JSON.parse(readFileSync(here('../data/airports.json'), 'utf8'));
const served = new Set(JSON.parse(readFileSync(here('../data/flights/index.json'), 'utf8')).airports);
const rad = x => x * Math.PI / 180;
const miles = (a, b, c, d) => 2 * 3958.8 * Math.asin(Math.sqrt(Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2));

const airports = {}, out = [], missing = [];
for (const [k, t, n, s, e, city, region, v, o] of LIST) {
  const loc = await locate(city, region);
  if (!loc) { missing.push(`${n} (${city}, ${region})`); continue; }
  const near = ap.list.filter(a => served.has(a[0]) && Math.abs(a[4] - loc.lat) < 4 && Math.abs(a[5] - loc.lon) < 5)
    .map(a => ({ a, mi: Math.round(miles(loc.lat, loc.lon, a[4], a[5])) })).filter(x => x.mi <= 200).sort((x, y) => x.mi - y.mi).slice(0, 3);
  for (const { a } of near) airports[a[0]] = [a[1], a[4], a[5], ap.zones[a[6]]];
  const id = `${s}-${n.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`.slice(0, 60);
  out.push({ k, t, id, n, s: `${s}T18:00Z`, e: `${e}T18:00Z`, tv: false, m: !!o.m, city, region, v: v || undefined,
    lat: loc.lat, lon: loc.lon, tz: loc.tz, ap: near.map(x => [x.a[0], x.mi]), at: o.at, h: o.h, go: o.go, lv: o.lv, note: o.note });
}
out.sort((a, b) => a.s.localeCompare(b.s));
writeFileSync(outPath, JSON.stringify({ updated: new Date().toISOString(), airports, events: out }));
const count = {}; for (const e of out) count[e.k] = (count[e.k] || 0) + 1;
console.log(`Wrote ${out.length} events`, count);
if (missing.length) { console.log('Not placed:\n  ' + missing.join('\n  ')); process.exitCode = 1; }
