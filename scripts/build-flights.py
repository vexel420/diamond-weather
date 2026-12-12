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

It also saves data/flights/intl.json: every international route the same airlines (and the regional airlines flying
for them) flew in the newest month of the DOT's T-100 International Segment records, with the number of flights. Those
records have no times, so the site shows these routes as real options to check, not as timed itineraries.

Usage: python3 build-flights.py [YYYY_M]   (default: the newest month published)
"""
import csv, io, json, os, re, sys, urllib.parse, urllib.request, http.cookiejar, zipfile, datetime, collections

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


def international_routes():
    """The newest month of T-100 International Segment (all carriers): [origin, destination, airline, flights]."""
    jar = http.cookiejar.CookieJar()
    web = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    for year in (datetime.date.today().year, datetime.date.today().year - 1):
        page = web.open(T100, timeout=120).read().decode('utf-8', 'ignore')
        field = lambda n: re.search(r'id="' + n + r'" value="([^"]*)"', page).group(1)
        form = {'__VIEWSTATE': field('__VIEWSTATE'), '__VIEWSTATEGENERATOR': field('__VIEWSTATEGENERATOR'),
                '__EVENTVALIDATION': field('__EVENTVALIDATION'), 'cboGeography': 'All', 'cboYear': str(year),
                'cboPeriod': 'All', 'btnDownload': 'Download', 'chkDownloadZip': 'on'}
        for f in ('DEPARTURES_PERFORMED', 'CARRIER', 'ORIGIN', 'ORIGIN_COUNTRY', 'DEST', 'DEST_COUNTRY', 'MONTH', 'CLASS'):
            form[f] = 'on'
        req = urllib.request.Request(T100, data=urllib.parse.urlencode(form).encode(), headers={'Referer': T100})
        blob = web.open(req, timeout=600).read()
        try:
            z = zipfile.ZipFile(io.BytesIO(blob))
        except zipfile.BadZipFile:
            continue
        name = next(n for n in z.namelist() if n.startswith('T_T100'))
        rows = list(csv.DictReader(io.TextIOWrapper(z.open(name), encoding='utf-8')))
        if not rows:
            continue
        month = max(int(r['MONTH']) for r in rows)
        flights = collections.Counter()
        for r in rows:
            if int(r['MONTH']) != month or r['CLASS'] != 'F' or r['CARRIER'] not in CARRIERS:
                continue
            if 'US' not in (r['ORIGIN_COUNTRY'], r['DEST_COUNTRY']):
                continue
            flights[(r['ORIGIN'], r['DEST'], r['CARRIER'])] += float(r['DEPARTURES_PERFORMED'] or 0)
        routes = sorted([o, d, c, round(n)] for (o, d, c), n in flights.items() if n >= 1)
        return f'{year}-{month:02d}', routes
    return None, []


def minutes(hhmm):
    s = (hhmm or '').strip()
    if not s:
        return None
    s = s.zfill(4)
    return (int(s[:2]) % 24) * 60 + int(s[2:])


def main():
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

    os.makedirs(OUT, exist_ok=True)
    for old in os.listdir(OUT):
        if old.endswith('.json'):
            os.remove(os.path.join(OUT, old))
    month = f'{y}-{m:02d}'
    for code, d in by_airport.items():
        d['d'].sort(key=lambda r: r[3]); d['a'].sort(key=lambda r: r[4])
        with open(os.path.join(OUT, f'{code}.json'), 'w') as out:
            json.dump({'m': month, 'd': d['d'], 'a': d['a']}, out, separators=(',', ':'))
    with open(os.path.join(OUT, 'index.json'), 'w') as out:
        json.dump({'m': month, 'airports': sorted(by_airport),
                   'airlines': sorted({k[0] for k in flights})}, out, separators=(',', ':'))
    print(f'{kept} flights at {len(by_airport)} airports written for {month}')
    try:
        m2, routes = international_routes()
        # T-100 names the airline flying the plane; add the airlines that sell it, from the same airport's US flights
        for r in routes:
            us_end = r[0] if r[0] in by_airport else r[1]
            rows = by_airport.get(us_end, {'d': [], 'a': []})
            sold = sorted({x[0] for x in rows['d'] + rows['a'] if (x[8] if len(x) > 8 else x[0]) == r[2]})
            r.append(sold or [r[2]])
        if routes:
            with open(os.path.join(OUT, 'intl.json'), 'w') as out:
                json.dump({'m': m2, 's': routes}, out, separators=(',', ':'))
            print(f'{len(routes)} international routes written for {m2}')
    except Exception as e:  # keep the US schedules even when the international download fails
        print('International routes not updated:', e)


if __name__ == '__main__':
    main()
