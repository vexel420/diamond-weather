#!/usr/bin/env python3
"""Build data/flights/onward.json: which airlines fly between airports abroad, for the last leg of a trip.

The DOT's records stop at the first airport outside the US. For every airport near an event or a stadium abroad that has few flights
from the US, this reads the "Airlines and destinations" table on its English Wikipedia page (CC BY-SA 4.0, credited in
the site's footer) and keeps the airlines flying from each airport that does have flights from the US.

Usage: python3 build-onward.py [--cached FILE]   (use the pages saved in FILE, or save them there the first time)
"""
import collections, datetime, importlib.util, json, os, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, '..', 'data')
load = lambda *p: json.load(open(os.path.join(DATA, *p)))
spec = importlib.util.spec_from_file_location('flights', os.path.join(HERE, 'build-flights.py'))
sys.dont_write_bytecode = True
flights = importlib.util.module_from_spec(spec)
spec.loader.exec_module(flights)

PLENTY = 3000        # flights a year from the US that make connecting abroad unnecessary
HUB = 150            # flights a year from the US for an airport to count as a place to connect
# pages that go by another name than the airport list has
TITLES = {'AGU': 'Aguascalientes International Airport', 'CJJ': 'Cheongju International Airport', 'BSL': 'EuroAirport Basel Mulhouse Freiburg', 'LIL': 'Lille Airport', 'LIN': 'Linate Airport', 'MZT': 'Mazatlán International Airport',
          'SDR': 'Santander Airport', 'REC': 'Recife/Guararapes International Airport', 'SSA': 'Salvador Bahia Airport', 'TSV': 'Townsville Airport', 'NTL': 'Newcastle Airport (New South Wales)', 'TIJ': 'Tijuana International Airport', 'TRC': 'Torreón International Airport', 'TRS': 'Trieste Airport', 'VRN': 'Verona Villafranca Airport',
          'NCL': 'Newcastle International Airport', 'DGO': 'Durango International Airport', 'HMO': 'Hermosillo International Airport', 'MHH': 'Leonard M. Thompson International Airport', 'AXA': 'Clayton J. Lloyd International Airport',
          'ACA': 'Acapulco International Airport', 'GIG': 'Rio de Janeiro/Galeão International Airport', 'HAM': 'Hamburg Airport', 'LNZ': 'Linz Airport',
          'OSR': 'Leoš Janáček Airport Ostrava', 'ZIH': 'Ixtapa-Zihuatanejo International Airport', 'MEL': 'Melbourne Airport',
          'MEX': 'Mexico City International Airport', 'MTY': 'Monterrey International Airport', 'PVR': 'Puerto Vallarta International Airport', 'BJX': 'Del Bajío International Airport',
          'TQO': 'Tulum International Airport', 'YUL': 'Montréal–Trudeau International Airport', 'YTZ': 'Billy Bishop Toronto City Airport', 'YWG': 'Winnipeg James Armstrong Richardson International Airport',
          'YQB': 'Québec City Jean Lesage International Airport', 'YHZ': 'Halifax Stanfield International Airport', 'GRU': 'São Paulo/Guarulhos International Airport',
          'EZE': 'Ministro Pistarini International Airport', 'MDE': 'José María Córdova International Airport', 'BEL': 'Belém/Val de Cans International Airport', 'MGA': 'Augusto C. Sandino International Airport',
          'BDA': 'L.F. Wade International Airport', 'FCO': 'Rome Fiumicino Airport', 'LIS': 'Lisbon Airport', 'CPH': 'Copenhagen Airport', 'AYT': 'Antalya Airport'}


ALSO = {'EY': ['Etihad Airways'], 'MU': ['China Eastern Airlines', 'Shanghai Airlines'], 'OS': ['Austrian Airlines'], 'LX': ['Swiss International Air Lines'], 'SK': ['Scandinavian Airlines'],
        'LO': ['LOT Polish Airlines'], 'CZ': ['China Southern Airlines'], 'ET': ['Ethiopian Airlines'], 'NH': ['All Nippon Airways', 'ANA Wings'], 'HU': ['Hainan Airlines'],
        'JX': ['Starlux Airlines'], '3U': ['Sichuan Airlines'], 'LH': ['Lufthansa City Airlines', 'Air Dolomiti'], 'QF': ['QantasLink'], 'LA': ['LATAM Chile', 'LATAM Brasil', 'LATAM Perú', 'LATAM Ecuador',
        'LATAM Colombia', 'LATAM Airlines'], 'G3': ['Gol Linhas Aéreas'], 'AD': ['Azul Brazilian Airlines'], '4Y': ['Discover Airlines'], 'AM': ['Aeroméxico Connect', 'Aeroméxico'], 'MF': ['XiamenAir', 'Xiamen Airlines'],
        'WK': ['Edelweiss Air'], 'ZG': ['Zipair Tokyo'], 'IB': ['Iberia Express', 'Iberia Regional'], 'AT': ['Royal Air Maroc Express'], 'CM': ['Copa Airlines'], 'UA': ['United Airlines'], 'DL': ['Delta Air Lines'],
        'AA': ['American Airlines'], 'AS': ['Alaska Airlines'], 'HA': ['Hawaiian Airlines'], 'B6': ['JetBlue'], 'RJ': ['Royal Jordanian Airlines'], 'LY': ['Sundor'], 'BA': ['BA CityFlyer', 'BA Euroflyer'],
        'EI': ['Aer Lingus Regional'], 'KL': ['KLM Cityhopper'], 'HX': ['Hong Kong Airlines'], 'Y4': ['Volaris'], 'VB': ['Viva', 'VivaAerobus']}
SHORT = {'Thai Airways International': 'Thai Airways', 'Jet2.com': 'Jet2', 'EasyJet': 'easyJet', 'TUI Airways': 'TUI', 'TUI fly Belgium': 'TUI', 'TUI fly Deutschland': 'TUI', 'TUI fly Netherlands': 'TUI',
         'Norwegian Air Shuttle': 'Norwegian', 'Aegean Airlines': 'Aegean', 'flydubai': 'Flydubai', 'arkia': 'Arkia', 'Juneyao Airlines': 'Juneyao Air'}


def ask(titles, what):
    """Up to 50 pages in one request, waiting as long as the server says when it's busy."""
    q = {'action': 'query', 'format': 'json', 'formatversion': 2, 'redirects': 1, 'maxlag': 5, 'titles': '|'.join(titles), **what}
    for n in range(12):
        req = urllib.request.Request('https://en.wikipedia.org/w/api.php', data=urllib.parse.urlencode(q).encode(), headers={'User-Agent': 'airport-route-builder/1.0 (python-urllib)'})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                d = json.load(r)
            if 'error' not in d:
                return d['query']
            wait = 10
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503):
                raise
            wait = int(e.headers.get('retry-after') or 0)
        time.sleep(max(wait, 3) + 3 * n)
    raise SystemExit('Wikipedia is too busy; keeping the saved connections')


TEXT = {'prop': 'revisions', 'rvprop': 'content', 'rvslots': 'main'}


def pages(wanted, what=TEXT):
    """{title asked for: [final title, wikitext]}, following redirects"""
    out = {}
    for i in range(0, len(wanted), 50):
        d = ask(wanted[i:i + 50], what)
        moved = {x['from']: x['to'] for k in ('normalized', 'redirects') for x in d.get(k, [])}
        text = {p['title']: p['revisions'][0]['slots']['main']['content'] if p.get('revisions') else '' for p in d.get('pages', []) if not p.get('missing')}
        for t in wanted[i:i + 50]:
            end = t
            for _ in range(4):
                end = moved.get(end, end)
            if end in text:
                out[t] = [end, text[end]]
        time.sleep(1)
    return out


def cells(body):
    """A template's arguments, split at the pipes that aren't inside a link or another template."""
    out, depth, cur, i = [], 0, '', 0
    while i < len(body):
        two = body[i:i + 2]
        if two in ('[[', '{{'):
            depth += 1; cur += two; i += 2
        elif two in (']]', '}}'):
            depth -= 1; cur += two; i += 2
        elif body[i] == '|' and depth == 0:
            out.append(cur); cur = ''; i += 1
        else:
            cur += body[i]; i += 1
    return out + [cur]


def tables(text):
    """(airline, destinations) from the passenger tables, not the ones under a cargo heading."""
    text = re.sub(r'<!--.*?-->', '', text, flags=re.S)
    text = re.sub(r'<ref[^>/]*/>|<ref.*?</ref>', '', text, flags=re.S)
    for m in re.finditer(r'\{\{\s*airport[- _]?dest(?:ination)?[- _]?list', text, re.I):
        under = re.findall(r"\n(?:=+|;|''')\s*(\w+)", text[:m.start()])
        if under and re.match('cargo|freight', under[-1], re.I):
            continue
        depth, i = 1, m.end()
        while i < len(text) and depth:
            two = text[i:i + 2]
            depth += (two == '{{') - (two == '}}')
            i += 2 if two in ('{{', '}}') else 1
        args = [a.strip() for a in cells(text[m.end():i - 2])]
        args = [a for a in args[1:] if not re.match(r'^[\w ]+\s*=', a)]
        yield from zip(args[::2], args[1::2])


LINK = re.compile(r'\[\[([^\]|]+)(?:\|([^\]]*))?\]\]([^\[\n]*)')
plain = lambda s: re.sub(r'[^a-z0-9]+', ' ', unicodedata.normalize('NFKD', s.replace('–', ' ').replace('ı', 'i')).encode('ascii', 'ignore').decode().lower()).strip()


def main():
    airports = {a[0]: a for a in load('airports.json')['list']}
    us = set(load('flights', 'index.json')['airports'])
    from_us = collections.Counter()
    for r in load('flights', 'intl.json')['s']:
        if r[0] in us:
            from_us[r[1]] += sum(r[3])
    near = {c for e in load('events.json')['events'] for c, _ in e.get('ap') or [] if e['e'][:10] >= str(datetime.date.today())}
    # the airports named in the directions for stadiums abroad, and those near stadiums that have none yet
    with open(os.path.join(HERE, '..', 'js', 'abroad.js'), encoding='utf-8') as f:
        near |= set(re.findall(r"\br\('([A-Z]{3})'", f.read()))
    near |= {c for k, v in load('venues.json')['venues'].items() if k[0].isalpha() and v[4].split('|')[-1] for c, _ in v[3]}
    want = sorted(c for c in near if c in airports and c not in us and from_us[c] < PLENTY)
    title = lambda c: TITLES.get(c) or airports[c][3]
    hubs = {c for c, n in from_us.items() if n >= HUB and c in airports}
    cache = sys.argv[sys.argv.index('--cached') + 1] if '--cached' in sys.argv else None
    if cache and os.path.exists(cache):
        got, tops, links = json.load(open(cache))
    else:
        got = pages([title(c) for c in want])
        tops = pages(sorted({title(c) for c in hubs}), {**TEXT, 'rvsection': 0})
        # where every airport link in the tables ends up
        targets = sorted({t.split('#')[0].strip() for _, x in got.values() for _, d in tables(x) for t, _, _ in LINK.findall(d)})
        links = {t: end for t, (end, _) in pages(targets, {'prop': 'info'}).items()}
        if cache:
            json.dump([got, tops, links], open(cache, 'w'))
    is_page = lambda c, text: re.search(r'IATA\s*=\s*(?:<!--.*?-->)?\s*' + c, text)
    page_of = {}
    for c in hubs:
        if title(c) in tops and is_page(c, tops[title(c)][1]):
            page_of[tops[title(c)][0]] = c
    lost = sorted(((from_us[c], c, title(c)) for c in hubs if c not in page_of.values()), reverse=True)
    if lost:
        print('Places to connect with no page found:', lost)
    codes = {plain(n): c for c, n in flights.ABROAD.items()}
    # the names Wikipedia uses for airlines the site already has, subsidiaries under the airline that sells them
    codes.update((plain(n), c) for c, names in ALSO.items() for n in names)
    to, missing, unknown, bad = {}, [], collections.Counter(), []
    for c in want:
        page = got.get(title(c))
        if not page:
            missing.append((c, title(c))); continue
        if not is_page(c, page[1]):
            bad.append((c, page[0])); continue
        found = {}
        for airline, dests in tables(page[1]):
            name = LINK.search(airline)
            name = (name.group(2) or name.group(1)) if name else re.sub(r"[\[\]{}']|<[^>]+>", '', airline)
            name = re.sub(r'\s*\(.*?\)$', '', name).strip()
            if not name:
                continue
            kind = ''
            for part in re.split(r"('''[^']*''')", dests):
                if part.startswith("'''"):
                    kind = part.lower(); continue
                if 'charter' in kind:
                    continue
                for target, shown, after in LINK.findall(part):
                    if re.match(r'\s*\((?:begins|resumes|ends|suspended)', after, re.I):
                        continue
                    hub = page_of.get(links.get(target.split('#')[0].strip()))
                    if not hub:
                        unknown[target] += 1
                    elif hub != c:
                        at = found.setdefault(hub, {})
                        code, off = codes.get(plain(name)) or SHORT.get(name, name), 1 if 'seasonal' in kind else 0
                        at[code] = min(off, at.get(code, 1))
        if found:
            to[c] = {h: [[a, s] if s else a for a, s in sorted(x.items(), key=lambda y: y[1])] for h, x in sorted(found.items())}
        else:
            bad.append((c, page[0], 'no table'))
    print(f'{len(to)} of {len(want)} airports read; {sum(len(x) for x in to.values())} connections')
    if missing or bad:
        print('No page:', missing, '\nNot used:', bad)
    if '--unknown' in sys.argv:
        print(unknown.most_common(400))
    # a page that couldn't be read this time keeps last time's connections
    path = os.path.join(DATA, 'flights', 'onward.json')
    if os.path.exists(path):
        was = json.load(open(path))['to']
        for c in want:
            if c not in to and c in was:
                to[c] = was[c]
    with open(path, 'w') as f:
        json.dump({'updated': str(datetime.date.today()), 'to': to}, f, separators=(',', ':'), ensure_ascii=False)


main()
