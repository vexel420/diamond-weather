"""Builds data/kbo.json, the Korean baseball season, from the league's English schedule.

https://eng.koreabaseball.com/Schedule/DailySchedule.aspx shows one month at a time and moves on with a
"next" button that posts the page's form back. Dates and times are Korean.
Each game: ["2027-03-20T14:00", away, home, ballpark, "Postponed" when it was called off].

Run: python3 scripts/build-kbo.py
"""
import html, http.cookiejar, json, os, re, sys, time, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone

URL = 'https://eng.koreabaseball.com/Schedule/DailySchedule.aspx'
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'kbo.json')
web = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
web.addheaders = [('User-Agent', 'schedule-reader/1.0 (python-urllib)')]


def page(form=None):
    data = urllib.parse.urlencode(form).encode() if form else None
    for n in range(4):
        try:
            return web.open(urllib.request.Request(URL, data=data, headers={'Referer': URL}), timeout=30).read().decode('utf-8')
        except OSError:
            if n == 3:
                raise
            time.sleep(4 * (n + 1))


def cells(row):
    return [re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', c))).strip() for c in re.findall(r'<td[^>]*>(.*?)</td>', row, re.S)]


games, text = [], page()
for step in range(12):
    shown = re.search(r'(20\d\d)\.(\d\d)', re.sub(r'<script.*?</script>', '', text, flags=re.S))
    if not shown:
        sys.exit('The schedule page has changed: no month on it')
    year, month, day = shown[1], shown[2], None
    for row in re.findall(r'<tr[^>]*>(.*?)</tr>', text, re.S):
        c = cells(row)
        if len(c) == 10:   # the first game of a day also has the date and the kind of game
            day, kind, c = f'{year}-{c[0][:5].replace(".", "-")}', c[1], c[2:]
        if len(c) != 8 or not day or kind not in ('REGULAR', 'POST SEASON', 'POSTSEASON') or not re.fullmatch(r'\d\d:\d\d', c[0]):
            continue
        off = re.search(r'cancel|postpone|suspend', c[7], re.I)
        games.append([f'{day}T{c[0]}', c[1], c[3], c[6]] + (['Postponed'] if off else []))
    if month == '11':
        break
    form = {n: html.unescape(v) for n, v in re.findall(r'<input type="hidden" name="([^"]+)"[^>]*value="([^"]*)"', text)}
    button = next(n for n in re.findall(r'<input[^>]*name="([^"]+)"', text) if n.endswith('btnNext'))
    time.sleep(2)
    text = page({**form, f'{button}.x': '5', f'{button}.y': '5'})

today = datetime.now(timezone(timedelta(hours=9))).strftime('%Y-%m-%d')
games = sorted(g for g in games if g[0][:10] >= today)
if not games and int(today[5:7]) in range(4, 9):
    sys.exit('No games found in mid-season; keeping the saved schedule')
with open(OUT, 'w', encoding='utf-8') as f:
    f.write('{"updated":"%s","source":"%s","games":[\n%s\n]}\n' % (today, URL, ',\n'.join(json.dumps(g, separators=(',', ':')) for g in games)))
print(f'Wrote {len(games)} games, {games[0][0] if games else "-"} to {games[-1][0] if games else "-"}; ballparks: {sorted({g[3] for g in games})}')
