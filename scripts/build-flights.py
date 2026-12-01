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

Usage: python3 build-flights.py [YYYY_M]   (default: the newest month published)
"""
import csv, io, json, os, sys, urllib.request, zipfile, datetime, collections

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


if __name__ == '__main__':
    main()
