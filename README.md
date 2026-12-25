# Diamond Weather

Pick the game by the forecast, the ride in from the airport, and whether you can fly there and back in a day.
Four tabs, plus Favorites:

- **Pro:** MLB, Triple-A, NHL, NBA, NFL, MLS, WNBA, NWSL, golf (PGA Tour, LPGA), tennis (ATP, WTA) and racing (F1, NASCAR Cup, IndyCar).
- **World:** soccer from the Premier League, La Liga, Serie A, the Bundesliga, the Champions League and Liga MX; Korean baseball (KBO); rugby's Six Nations and the 2027 Rugby World Cup; and the 2027 Women's World Cup and Cricket World Cup.
- **College:** FBS and FCS football, men's and women's Division I basketball, men's hockey and baseball, with a conference filter.
- **Events:** rocket launches, airshows (Blue Angels, Thunderbirds, Oshkosh, SUN 'n FUN), festivals, parades and fireworks, national park events, peak fall color trips, sky events (meteor showers, eclipses, full and super moons, bright planets, northern lights, Space Station passes), Broadway, theater, stand-up comedy and concerts.

Show the results as a list or on a map (Leaflet with OpenStreetMap tiles, loaded the first time you open the map): pins are colored by the overall rating, and tapping one shows what's on there.

Venue events also have **Your bag**: the NFL's league-wide clear-bag rule on NFL games, a note that most ballparks ban backpacks on MLB games, and links to the venue's bag policy and to luggage storage on a map around the venue, for day-trippers with a carry-on.

Every event's details have **Share link** (opens the site straight to that event, even for someone with that sport turned off) and **Add to calendar** (a calendar file with the event and the best flights there and back, plus the other options).

**Venue checklist:** mark the places you've been, from an event's details (**Mark as been here**) or from the
**Venue checklist** under Filters, which lists every MLB, Triple-A, NHL, NBA, NFL, WNBA, MLS and NWSL home venue with a
count for each league. Events there show "✓ Been here" (and a check on their map pin), and **Only places I haven't
been** hides them. A building counts wherever it's listed: TD Garden marked from the NBA list also counts for the
Bruins. Saved only in the browser.

**Buy tickets now or once you have a seat?** Standby travelers often wait to buy until they're on the plane. The
tickets section says whether that's safe, from how many tickets are listed: Vivid Seats' count (through ESPN, no key
needed) or SeatGeek's count of listings (with a SeatGeek client ID). 400 or more tickets, or 150 or more listings:
safe to wait. 100 or more tickets, or 40 or more listings: probably fine, look again the morning you fly. Fewer: buy
before you fly, and the card is tagged "Few tickets left".

A static site: no build step and no server. Open `index.html` through any web server, or publish the folder with GitHub Pages.

## Where the data comes from

| What | Source | Notes |
| --- | --- | --- |
| MLB and Triple-A schedules | MLB Stats API | Loaded live in the browser |
| NBA, NFL, MLS, WNBA, NWSL and college schedules | ESPN's public scoreboard feed | Loaded live in the browser. It is unofficial and undocumented, so ESPN could change it without notice. It also carries a "tickets from" price from Vivid Seats, used for NHL and MLB games too. |
| Leagues abroad | ESPN's public scoreboard feed | Loaded live in the browser. Several leagues list a round on one placeholder day until TV picks the days; those matches are tagged "Day may change" (`SET_LATER` and `daysNotSet` in `js/core.js`). |
| Korean baseball | The KBO's English schedule (eng.koreabaseball.com) | `scripts/build-kbo.py` saves the season to `data/kbo.json`; the daily schedule Action refreshes it. LG and Doosan play at Seoul Olympic Stadium from 2027 to 2031 while their new dome is built. Japan's league (NPB) is left out: its site doesn't allow its schedule to be reused. |
| Rugby and World Cups | ESPN's scoreboard feed, with gaps filled from English Wikipedia | `data/fixtures.json` holds the 2027 Six Nations and the Rugby World Cup knockouts until ESPN lists them, and which Cricket World Cup matches are day-night (ESPN shows every match at 10 AM). |
| Stadiums abroad | `js/abroad.js` | Positions from English Wikipedia and transit directions from the airports written by hand, by ESPN venue id. A stadium not in the file gets its city's position and airports from `data/venues.json`; the weekly build lists those under "No directions yet". |
| Golf, tennis and racing | `data/events.json` | `scripts/build-events.mjs` reads each tour's season from ESPN. ESPN rarely says where these events are, so locations come from ESPN's city (tennis), the race name (NASCAR, IndyCar) or hand-written tables in the script (golf, F1, upcoming tennis). Events it cannot place still show, without weather or airports, and the script lists them. Refreshed weekly. |
| College conferences | `data/conferences.json` | Each college team's conference per sport, from ESPN's conference lists, saved by `scripts/build-venues.mjs`. |
| Venue locations for ESPN sports | `data/venues.json` | ESPN names each venue's city but not its coordinates, so `scripts/build-venues.mjs` looks each city up with Open-Meteo's geocoder and finds the nearest airports in the same country. A GitHub Action refreshes it weekly. Venues missing from the file are looked up in the browser. ESPN gives no venue for most college baseball games, so those use the home school's campus. |
| Team logos | ESPN; Triple-A from MLB | `data/logos.json` maps NHL and MLB teams to ESPN's logos (`scripts/build-logos.mjs`, refreshed weekly). The page trims each logo's empty space and draws them all at the same size. |
| NHL schedule | NHL schedule service | The NHL does not allow requests from web pages, so `scripts/build-nhl.mjs` saves it to `data/nhl.json`. A GitHub Action refreshes it daily. |
| Weather | Open-Meteo | Hourly forecast with feels-like temperature, up to 16 days out. Beyond that, what is typical for the week over the past three years. Indoor games skip the forecast to stay within Open-Meteo's free limits. |
| Rocket launches | The Space Devs' Launch Library 2 (free, no key) | `scripts/build-launches.mjs` saves upcoming launches to `data/launches.json` every six hours (`.github/workflows/launches.yml`). Only launches with a set date are listed, from sites the public can travel to; launches known only to the hour or day show as "Time to be announced". Viewing notes for the Space Coast, Vandenberg, Starbase and Wallops are in the script. Watching is free, so the price filter never hides a launch. |
| Airshows, festivals, park events and fall color | Hand-made list | `scripts/build-annual.mjs` holds the announced 2027 dates, and each fall color region's usual peak window (it shifts with the weather, so the card says to check the local foliage report). Dates come from the Blue Angels' official schedule, the Thunderbirds' updated schedule, and each festival's and park's own announcement. Run it by hand after editing the list; it places each event with Open-Meteo's geocoder and writes `data/annual.json` with the nearest airports. Big-city events carry their own transit notes. None have prices, so the price filter never hides them. |
| Sky events | Astronomy Engine (computed, no key); NOAA SWPC 3-day Kp forecast; CelesTrak orbit elements | `scripts/build-sky.mjs` saves the next year of meteor shower peaks, full moons, eclipses and planets, plus northern lights nights and Space Station passes for the next few days, to `data/sky.json` every six hours (same workflow as launches). Each event lists the dark-sky parks and viewing spots where it can be seen. In the browser, the spots are ranked by Open-Meteo's cloud cover, rain chance and visibility at viewing time, how dark the sky is (and moonlight, for meteors), and distance from your home airport; the card goes to the best one. Comets aren't listed: there's no free forecast feed for them. |
| Broadway, theater, comedy and concerts | SeatGeek | Loaded in the browser with your own free SeatGeek client ID (Trip settings), with prices. Without one, the Events tab says so and still shows launches. Shows near an arena with transit notes reuse those notes plus the walk; others get their nearest airports. |
| Ticket prices | SeatGeek | Needs a free client ID, entered in Trip settings. Stored only in the browser. |
| How many tickets are listed | ESPN (Vivid Seats' count); SeatGeek | ESPN's scoreboard carries how many tickets Vivid Seats has listed for each game; SeatGeek events carry a count of listings. Used for the buy-now-or-wait advice. |
| Venue checklists | `data/checklists.json` | `scripts/build-checklists.mjs` lists each league's home venues: MLB and Triple-A ballparks from the MLB Stats API, NHL arenas from the table in `js/data.js`, and for the NBA, NFL, WNBA, MLS and NWSL the venue each team plays most of its home games at this season, from ESPN's team schedules. Refreshed weekly with the venues. |
| Storms at airports | Open-Meteo | Hourly weather codes, snowfall and wind gusts at the airports each trip passes through, up to 16 days out. |
| Transit notes | `js/data.js` | Written by hand for MLB, Triple-A, NHL, NBA and NFL venues, and for about 90 college venues with real transit (`VENUE_NOTES`, by ESPN venue id). Every other venue gets its nearest airports and a drive estimate. Edit this file to correct a route. |
| Flight schedules | US Department of Transportation (BTS on-time records) | `scripts/build-flights.py` reads the newest monthly file of every domestic flight the large US airlines flew and saves each airport's departures and arrivals to `data/flights/`. Refreshed weekly; the month is shown on the site. When the DOT's site is down, the refresh keeps the previous schedules and still updates everything else. |
| International routes | US Department of Transportation (T-100 international segments) | `scripts/build-flights.py` also saves every scheduled route between the US and another country, on US and foreign airlines, to `data/flights/intl.json`: flights and percent of seats filled in each month of the last year, seats per flight and flight length. `python3 scripts/build-flights.py --intl` refreshes only this file. |
| Connections abroad | English Wikipedia's airport pages (CC BY-SA 4.0) | `scripts/build-onward.py` reads the "Airlines and destinations" table of each airport near an upcoming event abroad that has few flights from the US, and saves which airlines fly there from airports that do have them to `data/flights/onward.json`. A page that can't be read keeps last week's connections. |
| Home airport list | `data/airports.json` | About 3,280 airports with airline service worldwide, from OurAirports (public domain). `scripts/fill-airports.py` then adds any airport in the schedules or international routes that is missing, from the airportsdata package (MIT), and applies airport code changes (Palm Beach is now DJT). It runs weekly after the flight schedules. Rebuild from scratch with `scripts/build-airports.py`, then run `fill-airports.py`. |

## Flights

Trips are planned from real scheduled flights, never from distance guesses. For each game the site looks for
nonstop flights, and one-stop flights on the same airline, from your home airport that land by your land-by time,
then for flights home after the game (counting flights that leave before 4 AM as that night's). That decides the
label: Day trip (there and back the same day), Day trip, red-eye home, Fly in, home next day, or Go the day before.
Every flight is listed with its number, times and on-time record.

**Leave-by times:** each flight home on the day shows when to leave your seat: 15 minutes to get out of the venue,
the ride to the airport, and 45 minutes for security. When that's before the end, it also says where the game would
be, like "in the 7th inning" or "in the 3rd period".

**Day trip, leave early:** when nothing leaves after the end but flights leave before it, the trip is still a day
trip if you'd see at least 60% of the game (or 3 hours of an all-day event). The card shows the latest leave-by time.
Not for shows and concerts, where the end is the point.

**Getting home:** good, fair or risky, from every flight home you could still make that night, how full each route
usually runs, and bad weather on the way. Flights on one evening fill up for the same reasons, so each extra flight
counts for less than a separate try would. It also gives the first flight the next morning, in case you don't get on.
Cards with a risky trip home are tagged "Tight getting home". A rough guide from schedules and monthly averages, not
seat loads.

**Storm warnings:** the forecast at the airports where you leave, connect and land, for the first few itineraries each
way, within an hour of each flight: thunderstorms, freezing rain, heavy snow (1 cm an hour or more) or gusts of
45 mph or more. Cancellations put rebooked passengers in the open seats first, so standby lists stall. The card is
tagged with the worst one (for example "⚠ Thunderstorms at ATL"), flights through it count for less in the getting-home
odds, and the plan suggests going a flight earlier or routing around that airport.

**More than one home airport:** Trip settings take up to two more airports you can start from (for example BWI and
IAD as well as DCA). Each trip uses whichever works best, and says "From BWI" when it isn't your main airport. Your
main airport wins a tie.

The schedules come from the Department of Transportation's on-time records, which are free and public but about two
months old, and cover domestic flights by American, Delta, United, Southwest, Alaska, JetBlue, Frontier and Allegiant
(regional flights count under the airline they fly for). The site can't see seat loads.

**Weekend plans** (with a home airport and 3 or 7 days shown): "Find weekend plans" links two or three events
into one trip from the same schedules: your flight to the first event, real flights between event cities (or the
drive, when they're close), the nights in between, and the flight home after the last one. Each step shows the best
flight (nonstop first, then the shortest) and how many others work.

**How full flights run:** each flight shows how full its route usually runs in that month (passengers over seats,
by the airline flying it), from the DOT's T-100 Domestic Segment records, using the same month of the latest year
published. Routes that usually run 90% full or more are marked "tight for standby"; under 75%, "usually has empty
seats". It's an average for the route and month, not a seat count for one flight.

**Trips abroad:** outside the US, the Department of Transportation publishes routes and monthly totals but no times. For
an event abroad the site lists the ways there and back in the event's month, best first: nonstops, one stop at a US
gateway, or a further connection abroad ("Via ATL and AMS"). Each leg shows who flies it, how often and how full it
usually runs; connections abroad show only the airlines. "Leave by" works back from the start: the ride to the venue,
your spare time, an hour for passport control, the flight lengths and two hours for each change, with flights to
Europe, Africa and the Middle East leaving in the evening. Flight lengths that only foreign airlines could report are
estimated from distance and direction. Ticking airlines in Trip settings limits trips to them; "Airlines abroad" adds
every airline based outside the US. Check the times with the live check or your airline's app.

`scripts/build-events.mjs` picks the airports for each event abroad: those with the most flights from the US within
reach first, then ones big enough to connect to (`scripts/airport-sizes.json`, counted from the CC0 Virtual Radar Server
data).

### Live check (optional, personal use)

With an AeroDataBox key (RapidAPI's free Basic plan: 400 units a month) entered in Trip settings, each game's
details get a "Check live flights" button. It downloads the real timetables for that exact date (including airports
outside the US), usually 4 calls of 2 units each, and replans the trip from them. Replies are kept in the browser for
12 hours. The key is stored only in that browser, never in this repository. Free AeroDataBox plans are for personal
use, so before other people use the live check, move to a paid plan or a server that holds the key.

## Alerts: weekly digest and price drops

`.github/workflows/alerts.yml` runs `scripts/alerts.mjs`, which uses the site's own planning code:

- **Mondays, about 7 AM Eastern:** the best day trips from your home airports for the next two weeks (from your
  favorites if you have any), trips that need a night away, and a plan for the next weekend. Each trip notes its
  leave-by time when you'd leave early, how getting home looks, storms on the way, and games with few tickets left. Posted as a GitHub issue
  that mentions you, so GitHub emails you and the GitHub app can notify your phone. Last week's digest is closed.
- **Daily:** price checks on games you watch (the "Watch price" button on a game's tickets). It tells you once a price
  is at least $5 or 10% under what it was when you started watching, and again only if it keeps falling.

To turn it on:

1. In the site, open Trip settings and tap **Copy alert settings**.
2. On GitHub, in this repository: Settings, Secrets and variables, Actions, Variables tab, **New repository variable**
   named `ALERTS`. Paste and save. Copy and update it again after changing favorites or watching a price.
3. Optional, phone push without GitHub: tap **Make a private topic** in Trip settings, subscribe to it in the free ntfy
   app, and add it as a repository **secret** named `NTFY_TOPIC`.
4. Optional: add your SeatGeek client ID as a secret named `SEATGEEK_CLIENT_ID` for SeatGeek prices and shows.
5. To try it now: Actions, Trip alerts, Run workflow.

Settings never go in the repository's files: the variable and secrets are private to the repository's owner.

## Feedback, offline use and load speed

- Every event card ends with **Report a problem**. It opens a new GitHub issue with the event, date, place, the tester's home airport and a link back to the card already filled in; the tester only says what looks wrong. Testers need a free GitHub account.
- `sw.js` lets the page open with no signal, for example from the home screen on a plane. The page, scripts and data are fetched from the network first, and the saved copy is used if the network fails or takes more than 6 seconds. Logos and fonts are used from the saved copy. A note at the top says when the page is offline. Ticket prices and live flight checks, which carry keys, are never saved. Offline, only dates the page already loaded have games.
- Team logos come from ESPN's image resizer at 96 px (about 4 KB each instead of about 60 KB), which cut the first load from about 1.7 MB to 0.7 MB. If a resized logo fails, the page falls back to the full one.

## Publish with GitHub Pages

1. Push this folder to a GitHub repository.
2. In the repository: Settings, Pages, set Source to "Deploy from a branch", branch `main`, folder `/ (root)`.
3. In Settings, Actions, General, set Workflow permissions to "Read and write" so the daily NHL refresh and the weekly venue and event refresh can save their updates.

## After changing a file

Browsers hold on to old copies of the scripts. When you change anything in `js/`, `css/` or `data/airports.json`,
raise the `?v=` number in `index.html`, `js/app.js` and `js/core.js` (it must be the same number everywhere).
The offline copy follows the same numbers, so a raised number also refreshes it. If you change `sw.js` itself, raise `CACHE` in it.

## Run locally

    python3 -m http.server 8000

Then open http://localhost:8000.
