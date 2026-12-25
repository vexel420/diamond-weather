"""Builds data/flights/<airport>.json: the real airline schedule at each US airport.

Source: the US Department of Transportation's on-time records (BTS "Marketing Carrier On-Time Performance"),
which list every domestic flight the reporting airlines flew, by marketing airline (so regional flights count
under American, Delta, United and so on), with scheduled local departure and arrival times. They are public and
free to reuse. The newest month is about two months old, so the site labels the schedule with its month.

Each airport file holds the flights leaving it (d) and arriving at it (a). One row per flight that was still
operating in the last week of the month:
  [airline, flight number, other airport, departure minute, arrival minute, arrives next day (0/1),
   days of week (bit 0 = Monday ... bit 6 = Sunday), percent on time, operating airline if different]
Times are minutes after midnight, local to each airport.

It also saves data/flights/intl.json: every scheduled route between the US and abroad, on US and foreign airlines, from
the last 12 months of the DOT's T-100 International Segment records: flights and percent of seats filled in each month
(so summer-only routes show only in summer), seats per flight, and how long the flight takes. Those records have no
departure times, so the site works out when to leave home from the flight lengths and links the rest to a live check.

Each airport file also says how full each route usually runs, from the DOT's T-100 Domestic Segment records (seats
and passengers on every nonstop route, by operating airline and month): lf = {destination: {airline: [12 percents,
January to December]}} for flights leaving, and lfa the same for flights arriving (keyed by origin). Each month is
the most recent one published, so a December trip uses last December. 0 means no data for that month.

Usage: python3 build-flights.py [YYYY_M]   (default: the newest month published)
       python3 build-flights.py --intl     (only the routes abroad)
"""
import csv, io, json, math, os, re, sys, urllib.parse, urllib.request, http.cookiejar, zipfile, datetime, collections

BASE = 'https://transtats.bts.gov/PREZIP/On_Time_Marketing_Carrier_On_Time_Performance_Beginning_January_2018_{}.zip'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'flights')


def newest_month():
    today = datetime.date.today()
    for back in range(1, 9):
        y, m = today.year, today.month - back
        while m <= 0:
            y, m = y - 1, m + 12
        tag = f'{y}_{m}'
        req = urllib.request.Request(BASE.format(tag), method='HEAD')
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                if r.status == 200:
                    return tag
        except Exception:
            pass
    raise SystemExit('No recent month found on the BTS site')


# Airlines the site plans on, and the regional airlines that fly for them (T-100 lists the airline flying the plane)
CARRIERS = {'AA', 'DL', 'UA', 'WN', 'AS', 'B6', 'F9', 'G4', 'HA', 'SY', 'NK',
            'OO', 'YX', '9E', 'MQ', 'OH', 'PT', 'C5', 'G7', 'ZW', 'QX', 'YV', 'EV', 'CP'}
T100 = 'https://www.transtats.bts.gov/DL_SelectFields.aspx?gnoyr_VQ=FJE&QO_fu146_anzr=Nv4%20Pn44vr45'
T100_DOMESTIC = 'https://www.transtats.bts.gov/DL_SelectFields.aspx?gnoyr_VQ=FIM&QO_fu146_anzr=Nv4%20Pn44vr45'


def t100_rows(url, year, fields):
    """One year of a T-100 table, all months, as CSV rows; None when that year isn't published."""
    jar = http.cookiejar.CookieJar()
    web = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    page = web.open(url, timeout=120).read().decode('utf-8', 'ignore')
    field = lambda n: re.search(r'id="' + n + r'" value="([^"]*)"', page).group(1)
    form = {'__VIEWSTATE': field('__VIEWSTATE'), '__VIEWSTATEGENERATOR': field('__VIEWSTATEGENERATOR'),
            '__EVENTVALIDATION': field('__EVENTVALIDATION'), 'cboGeography': 'All', 'cboYear': str(year),
            'cboPeriod': 'All', 'btnDownload': 'Download', 'chkDownloadZip': 'on'}
    for f in fields:
        form[f] = 'on'
    req = urllib.request.Request(url, data=urllib.parse.urlencode(form).encode(), headers={'Referer': url})
    blob = web.open(req, timeout=900).read()
    try:
        z = zipfile.ZipFile(io.BytesIO(blob))
    except zipfile.BadZipFile:
        return None
    name = next(n for n in z.namelist() if n.upper().startswith('T_T100'))
    rows = list(csv.DictReader(io.TextIOWrapper(z.open(name), encoding='utf-8')))
    return rows or None


def domestic_loads():
    """{(origin, dest, airline): [percent full, January..December]} from the newest data for each month."""
    seats = collections.defaultdict(lambda: [[0, 0, 0] for _ in range(12)])   # seats, passengers, flights
    done_months = set()
    this_year = datetime.date.today().year
    for year in (this_year, this_year - 1, this_year - 2):
        rows = t100_rows(T100_DOMESTIC, year, ('SEATS', 'PASSENGERS', 'DEPARTURES_PERFORMED', 'CARRIER', 'ORIGIN', 'DEST', 'MONTH', 'CLASS'))
        if not rows:
            continue
        months = {int(r['MONTH']) for r in rows} - done_months     # a newer year already covers the rest
        for r in rows:
            mo = int(r['MONTH'])
            if mo not in months or r['CLASS'] != 'F' or r['CARRIER'] not in CARRIERS:
                continue
            s = seats[(r['ORIGIN'], r['DEST'], r['CARRIER'])][mo - 1]
            s[0] += float(r['SEATS'] or 0); s[1] += float(r['PASSENGERS'] or 0); s[2] += float(r['DEPARTURES_PERFORMED'] or 0)
        done_months |= months
        print(f'Seats and passengers: {year}, months {sorted(months)}')
        if len(done_months) == 12:
            break
    # at least four flights in the month, or the share is too noisy to mean much
    return {k: [min(100, round(100 * p / s)) if s > 0 and n >= 4 else 0 for s, p, n in v] for k, v in seats.items()}


# Airlines abroad that fly to the US on a schedule: the code they sell under, and the name people know.
# DOT lists each airline's subsidiaries apart; they count under the main one.
ABROAD = {'AC': 'Air Canada', 'WS': 'WestJet', 'PD': 'Porter', 'TS': 'Air Transat', 'F8': 'Flair', 'AM': 'Aeromexico', 'Y4': 'Volaris', 'VB': 'Viva',
          'CM': 'Copa', 'AV': 'Avianca', 'LA': 'LATAM', 'G3': 'GOL', 'AD': 'Azul', 'AR': 'Aerolineas Argentinas', 'H8': 'Sky Peru', 'DM': 'Arajet',
          'BW': 'Caribbean Airlines', 'KX': 'Cayman Airways', '2T': 'BermudAir', 'BA': 'British Airways', 'VS': 'Virgin Atlantic', 'EI': 'Aer Lingus',
          'AF': 'Air France', 'KL': 'KLM', 'LH': 'Lufthansa', 'LX': 'Swiss', 'OS': 'Austrian', 'SN': 'Brussels Airlines', '4Y': 'Discover', 'WK': 'Edelweiss',
          'DE': 'Condor', 'IB': 'Iberia', 'LL': 'Level', 'UX': 'Air Europa', 'TP': 'TAP Air Portugal', 'S4': 'Azores Airlines', 'AZ': 'ITA Airways', 'NO': 'Neos',
          'SK': 'SAS', 'AY': 'Finnair', 'FI': 'Icelandair', 'N0': 'Norse Atlantic', 'BF': 'French Bee', 'B0': 'La Compagnie', 'LO': 'LOT', 'JU': 'Air Serbia',
          'TK': 'Turkish Airlines', 'LY': 'El Al', 'EK': 'Emirates', 'QR': 'Qatar Airways', 'EY': 'Etihad', 'SV': 'Saudia', 'RJ': 'Royal Jordanian', 'KU': 'Kuwait Airways',
          'GF': 'Gulf Air', 'MS': 'EgyptAir', 'AT': 'Royal Air Maroc', 'ET': 'Ethiopian', 'KQ': 'Kenya Airways', 'HY': 'Uzbekistan Airways', 'AI': 'Air India',
          'JL': 'Japan Airlines', 'NH': 'ANA', 'ZG': 'ZIPAIR', 'KE': 'Korean Air', 'OZ': 'Asiana', 'YP': 'Air Premia', 'LJ': 'Jin Air', '7C': 'Jeju Air',
          'CX': 'Cathay Pacific', 'HX': 'Hong Kong Airlines', 'BR': 'EVA Air', 'CI': 'China Airlines', 'JX': 'STARLUX', 'SQ': 'Singapore Airlines', 'PR': 'Philippine Airlines',
          'CA': 'Air China', 'MU': 'China Eastern', 'CZ': 'China Southern', 'HU': 'Hainan', 'MF': 'Xiamen', '3U': 'Sichuan', 'QF': 'Qantas', 'NZ': 'Air New Zealand',
          'FJ': 'Fiji Airways', 'TN': 'Air Tahiti Nui'}
RENAMED = {'PBI': 'DJT'}      # Palm Beach's code changed in 2026
SOLD_BY = {'QK': 'AC', 'RV': 'AC', 'P3': 'PD', '07Q': 'F8', '5D': 'AM', 'Q6': 'Y4', 'N3': 'Y4', 'TA': 'AV', 'LR': 'AV', '2K': 'AV',
           'LP': 'LA', 'JJ': 'LA', 'XL': 'LA', '4C': 'LA', '8R': 'WK', 'NOS': 'NO', 'Z0': 'N0'}


def international_routes(tables=None):
    """Every scheduled route between the US and abroad, from the last 12 months of T-100 International Segment.

    Returns (newest month, rows): [origin, destination, airline flying it, flights in each calendar month (January
    to December, the latest year of each), percent of seats filled in each, seats per flight, minutes gate to gate
    (0 when no US airline flies it: only they report times), month it began if it's new, else 0]."""
    year = datetime.date.today().year
    fields = ('DEPARTURES_PERFORMED', 'SEATS', 'PASSENGERS', 'RAMP_TO_RAMP', 'CARRIER', 'ORIGIN', 'ORIGIN_COUNTRY', 'DEST', 'DEST_COUNTRY', 'MONTH', 'CLASS')
    months = collections.defaultdict(lambda: collections.defaultdict(lambda: [0, 0, 0]))   # route: {year * 12 + month: flights, seats, passengers}
    times = collections.defaultdict(lambda: [0, 0])                                        # (origin, destination): minutes, flights
    seen = set()
    for y in (year, year - 1, year - 2):
        rows = tables.get(y) if tables else t100_rows(T100, y, fields)
        for r in rows or []:
            c = SOLD_BY.get(r['CARRIER'], r['CARRIER'])
            if r['CLASS'] != 'F' or (r['ORIGIN_COUNTRY'] == 'US') == (r['DEST_COUNTRY'] == 'US') or not (c in CARRIERS or c in ABROAD):
                continue
            n, mo = float(r['DEPARTURES_PERFORMED'] or 0), y * 12 + int(r['MONTH']) - 1
            if n <= 0:
                continue
            seen.add(mo)
            r['ORIGIN'], r['DEST'] = (RENAMED.get(x, x) for x in (r['ORIGIN'], r['DEST']))
            m = months[(r['ORIGIN'], r['DEST'], c)][mo]
            m[0] += n; m[1] += float(r['SEATS'] or 0); m[2] += float(r['PASSENGERS'] or 0)
            if float(r['RAMP_TO_RAMP'] or 0) > 0:
                t = times[(r['ORIGIN'], r['DEST'])]
                t[0] += float(r['RAMP_TO_RAMP']); t[1] += n
        if len(seen) >= 21:       # a full year, and the year before to tell seasonal routes from dropped ones
            break
    if not seen:
        return None, []
    newest = max(seen)
    last_of = collections.defaultdict(int)
    for (o, d, c), m in months.items():
        last_of[c] = max(last_of[c], max(m))
    out = []
    for (o, d, c), m in months.items():
        # airlines abroad report late; a US airline missing from the newest month has stopped flying
        end = last_of[c]
        if newest - end > (0 if c in CARRIERS else 5):
            continue
        year_of = [m.get(k, [0, 0, 0]) for k in range(end - 11, end + 1)]
        # a month that was disrupted (under half of the year before) on a route that has since recovered: the year before
        level = lambda ks: sum(m.get(k, [0])[0] for k in ks)
        if level(range(end - 2, end + 1)) >= 0.6 * level(range(end - 14, end - 11)):
            year_of = [m[k - 12] if k - 12 in m and k < end - 2 and x[0] < 0.5 * m[k - 12][0] and min(level([k - 13]), level([k - 11])) > 0.6 * m[k - 12][0]
                       and m[k - 12][0] >= 20 and level(range(k + 1, k + 4)) > 1.5 * x[0] else x for k, x in zip(range(end - 11, end + 1), year_of)]
        if sum(x[0] for x in year_of) < 8:
            continue
        # dropped: nothing in the last three months, though it flew in the same three a year before
        if not any(k in m for k in range(end - 2, end + 1)) and any(k in m for k in range(end - 14, end - 11)):
            continue
        fl, pct = [0] * 12, [0] * 12
        for k, (n, seats, pax) in zip(range(end - 11, end + 1), year_of):
            fl[k % 12] = round(n)
            pct[k % 12] = min(100, round(100 * pax / seats)) if seats > 0 and n >= 4 else 0
        first = min(m)
        new = first if first > max(min(seen), end - 11) and all(k in m for k in range(first, end + 1)) else 0
        seats, flown = sum(x[1] for x in year_of), sum(x[0] for x in year_of)
        t = times.get((o, d), [0, 0])
        out.append([o, d, c, fl, pct, round(seats / flown), round(t[0] / t[1]) if t[1] >= 4 else 0,
                    f'{new // 12}-{new % 12 + 1:02d}' if new else 0])
    out.sort(key=lambda r: (r[0], r[1], -sum(r[3])))
    return f'{newest // 12}-{newest % 12 + 1:02d}', out


def fill_times(routes):
    """Flight lengths for the routes only foreign airlines fly: fitted to the timed ones, by distance and how far
    east the flight goes (the jet stream makes westbound flights longer). Within about 20 minutes on most routes."""
    with open(os.path.join(OUT, '..', 'airports.json')) as f:
        at = {a[0]: (math.radians(a[4]), math.radians(a[5])) for a in json.load(f)['list']}

    def shape(o, d):
        if o not in at or d not in at:
            return None
        (a, b), (c, e) = at[o], at[d]
        turn = (e - b + math.pi) % (2 * math.pi) - math.pi
        h = math.sin((c - a) / 2) ** 2 + math.cos(a) * math.cos(c) * math.sin(turn / 2) ** 2
        mi = 7917.6 * math.asin(math.sqrt(h))
        return [1, mi, 3958.8 * turn * math.cos((a + c) / 2)]
    known = [(x, t) for (o, d), t in {(r[0], r[1]): r[6] for r in routes if r[6]}.items() if (x := shape(o, d))]
    # least squares for the three weights
    m = [[sum(x[i] * x[j] for x, _ in known) for j in range(3)] + [sum(x[i] * t for x, t in known)] for i in range(3)]
    for i in range(3):
        for j in range(3):
            if j != i:
                k = m[j][i] / m[i][i]
                m[j] = [q - k * p for q, p in zip(m[j], m[i])]
    w = [m[i][3] / m[i][i] for i in range(3)]
    guess = lambda x: sum(a * b for a, b in zip(w, x))
    off = sorted(abs(guess(x) - t) for x, t in known)
    print(f'Flight lengths: {len(known)} reported; the estimate for the rest is within {off[len(off) // 2]:.0f} min on half of them, {off[len(off) * 9 // 10]:.0f} on 90%')
    for r in routes:
        if not r[6] and (x := shape(r[0], r[1])):
            r[6] = 5 * round(guess(x) / 5)


def write_international(by_airport, tables=None):
    month, routes = international_routes(tables)
    fill_times(routes)
    # T-100 names the airline flying the plane; add the airlines that sell it, from the same airport's US flights
    for r in routes:
        us_end = r[0] if r[0] in by_airport else r[1]
        rows = by_airport.get(us_end, {'d': [], 'a': []})
        sold = sorted({x[0] for x in rows['d'] + rows['a'] if (x[8] if len(x) > 8 else x[0]) == r[2]}) if r[2] in CARRIERS else []
        r.append(0 if (sold or [r[2]]) == [r[2]] else sold)
    if routes:
        with open(os.path.join(OUT, 'intl.json'), 'w') as out:
            json.dump({'v': 2, 'm': month, 'names': {c: ABROAD[c] for c in sorted({r[2] for r in routes}) if c in ABROAD}, 's': routes}, out, separators=(',', ':'))
        print(f'{len(routes)} international routes written for the year to {month}')


def minutes(hhmm):
    s = (hhmm or '').strip()
    if not s:
        return None
    s = s.zfill(4)
    return (int(s[:2]) % 24) * 60 + int(s[2:])


def main():
    if '--intl' in sys.argv:      # only the routes abroad, on top of the US schedules already saved
        have = {f[:-5]: json.load(open(os.path.join(OUT, f))) for f in os.listdir(OUT) if re.fullmatch(r'[A-Z0-9]{3}\.json', f)}
        return write_international(have)
    tag = sys.argv[1] if len(sys.argv) > 1 else newest_month()
    print('Month:', tag)
    with urllib.request.urlopen(BASE.format(tag), timeout=600) as r:
        blob = r.read()
    z = zipfile.ZipFile(io.BytesIO(blob))
    name = next(n for n in z.namelist() if n.endswith('.csv'))
    y, m = (int(x) for x in tag.split('_'))
    last_day = (datetime.date(y + (m == 12), m % 12 + 1, 1) - datetime.timedelta(days=1)).day

    flights = {}
    with z.open(name) as f:
        rows = csv.DictReader(io.TextIOWrapper(f, encoding='utf-8', newline=''))
        rows.fieldnames = [h.strip() for h in rows.fieldnames]
        for row in rows:
            dep, arr = minutes(row['CRSDepTime']), minutes(row['CRSArrTime'])
            if dep is None or arr is None:
                continue
            key = (row['IATA_Code_Marketing_Airline'], row['Flight_Number_Marketing_Airline'], row['Origin'], row['Dest'], dep, arr)
            f_ = flights.get(key)
            if not f_:
                f_ = flights[key] = {'days': set(), 'last': 0, 'n': 0, 'ok': 0, 'ops': collections.Counter(), 'elapsed': row['CRSElapsedTime']}
            day = int(row['DayofMonth'])
            f_['n'] += 1
            f_['last'] = max(f_['last'], day)
            if day > last_day - 21:                     # days of the week from the last three weeks
                f_['days'].add(int(row['DayOfWeek']))
            if row['Cancelled'].startswith('0') and row['ArrDel15'].strip().startswith('0'):
                f_['ok'] += 1
            f_['ops'][row['IATA_Code_Operating_Airline']] += 1

    by_airport = collections.defaultdict(lambda: {'d': [], 'a': []})
    kept = 0
    for (air, num, org, dst, dep, arr), f_ in flights.items():
        # still flying at the end of the month, and more than a one-off
        if f_['last'] < last_day - 6 or f_['n'] < 2 or not f_['days']:
            continue
        mask = sum(1 << (d - 1) for d in f_['days'])
        try:
            elapsed = int(float(f_['elapsed']))
        except ValueError:
            elapsed = 0
        # Local clock times: a flight can land at an earlier clock time without crossing midnight (Eastern to
        # Central, say). Pick the reading whose clock difference is closest to the scheduled flight length;
        # time zones only shift it by a few hours.
        next_day = 0
        if arr < dep and elapsed > 0:
            next_day = 1 if abs(arr + 1440 - dep - elapsed) < abs(arr - dep - elapsed) else 0
        op = f_['ops'].most_common(1)[0][0]
        ontime = round(100 * f_['ok'] / f_['n'])
        base = [air, int(num), None, dep, arr, next_day, mask, ontime] + ([op] if op != air else [])
        by_airport[org]['d'].append(base[:2] + [dst] + base[3:])
        by_airport[dst]['a'].append(base[:2] + [org] + base[3:])
        kept += 1

    loads = {}
    try:
        loads = domestic_loads()
    except Exception as e:  # the schedules still matter without it
        print('Seats and passengers not updated:', e)
    lf, lfa = collections.defaultdict(dict), collections.defaultdict(dict)
    for (o, d, c), pct in loads.items():
        if any(pct):
            lf[o].setdefault(d, {})[c] = pct
            lfa[d].setdefault(o, {})[c] = pct

    os.makedirs(OUT, exist_ok=True)
    for old in os.listdir(OUT):
        if old.endswith('.json') and old != 'intl.json':   # keep the last international routes if their download fails
            os.remove(os.path.join(OUT, old))
    month = f'{y}-{m:02d}'
    for code, d in by_airport.items():
        d['d'].sort(key=lambda r: r[3]); d['a'].sort(key=lambda r: r[4])
        doc = {'m': month, 'd': d['d'], 'a': d['a']}
        if code in lf: doc['lf'] = lf[code]
        if code in lfa: doc['lfa'] = lfa[code]
        with open(os.path.join(OUT, f'{code}.json'), 'w') as out:
            json.dump(doc, out, separators=(',', ':'))
    with open(os.path.join(OUT, 'index.json'), 'w') as out:
        json.dump({'m': month, 'airports': sorted(by_airport),
                   'airlines': sorted({k[0] for k in flights})}, out, separators=(',', ':'))
    print(f'{kept} flights at {len(by_airport)} airports written for {month}')
    try:
        write_international(by_airport)
    except Exception as e:  # keep the US schedules even when the international download fails
        print('International routes not updated:', e)


if __name__ == '__main__':
    main()
