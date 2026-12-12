"""Keeps data/airports.json complete: every airport the airlines' schedules and international routes use.

Run after build-flights.py. It reads data/flights/index.json (US schedules) and data/flights/intl.json (international
routes), and adds any airport missing from data/airports.json, with its location and time zone from the airportsdata
package (pip install airportsdata; public data, MIT licence). It also applies airport code changes, such as Palm Beach
moving from PBI to DJT, to the airport list and to the venue and event files.

Usage: python3 fill-airports.py
"""
import json, os, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
# Airports whose code changed: old code -> new code
RENAMED = {'PBI': 'DJT'}
STATES = {'Alabama': 'AL', 'Alaska': 'AK', 'Arizona': 'AZ', 'Arkansas': 'AR', 'California': 'CA', 'Colorado': 'CO', 'Connecticut': 'CT',
  'Delaware': 'DE', 'District of Columbia': 'DC', 'Florida': 'FL', 'Georgia': 'GA', 'Hawaii': 'HI', 'Idaho': 'ID', 'Illinois': 'IL', 'Indiana': 'IN',
  'Iowa': 'IA', 'Kansas': 'KS', 'Kentucky': 'KY', 'Louisiana': 'LA', 'Maine': 'ME', 'Maryland': 'MD', 'Massachusetts': 'MA', 'Michigan': 'MI',
  'Minnesota': 'MN', 'Mississippi': 'MS', 'Missouri': 'MO', 'Montana': 'MT', 'Nebraska': 'NE', 'Nevada': 'NV', 'New Hampshire': 'NH',
  'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND', 'Ohio': 'OH', 'Oklahoma': 'OK',
  'Oregon': 'OR', 'Pennsylvania': 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC', 'South Dakota': 'SD', 'Tennessee': 'TN', 'Texas': 'TX',
  'Utah': 'UT', 'Vermont': 'VT', 'Virginia': 'VA', 'Washington': 'WA', 'West Virginia': 'WV', 'Wisconsin': 'WI', 'Wyoming': 'WY',
  'Alberta': 'AB', 'British Columbia': 'BC', 'Manitoba': 'MB', 'New Brunswick': 'NB', 'Newfoundland and Labrador': 'NL', 'Nova Scotia': 'NS',
  'Ontario': 'ON', 'Prince Edward Island': 'PE', 'Quebec': 'QC', 'Saskatchewan': 'SK', 'Northwest Territories': 'NT', 'Nunavut': 'NU', 'Yukon': 'YT'}


def load(name, default=None):
    p = os.path.join(ROOT, name)
    return json.load(open(p, encoding='utf-8')) if os.path.exists(p) else default


def main():
    try:
        import airportsdata
    except ImportError:
        sys.exit('Needs the airportsdata package: pip install airportsdata')
    ref = airportsdata.load('IATA')
    ap = load('airports.json')
    zones, rows = ap['zones'], ap['list']
    have = {r[0]: r for r in rows}

    # Code changes: the old entry takes the new code, and the old code stays searchable
    for old, new in RENAMED.items():
        if old in have and new not in have:
            r = have.pop(old)
            r[0] = new
            if new in ref: r[3] = ref[new]['name']
            alt = f'{old} {r[7] if len(r) > 7 else ""}'.strip()
            r[7:] = [alt]
            have[new] = r
            print(f'renamed {old} to {new}')
    for name in ('venues.json', 'events.json'):
        p = os.path.join(ROOT, name)
        if not os.path.exists(p): continue
        text = open(p, encoding='utf-8').read()
        changed = text
        for old, new in RENAMED.items():
            changed = changed.replace(f'"{old}"', f'"{new}"')
        if changed != text:
            open(p, 'w', encoding='utf-8').write(changed)
            print(f'updated codes in {name}')

    # Every airport the schedules and routes touch
    need = set(load('flights/index.json', {}).get('airports', []))
    for s in load('flights/intl.json', {}).get('s', []):
        need.update(s[:2])
    # Country names as the list already writes them, keyed by the reference data's country code
    country = {}
    for code, r in have.items():
        x = ref.get(code)
        if x and x['country'] not in ('US', 'CA') and len(r[2]) > 2: country.setdefault(x['country'], r[2])
    added, unknown = [], []
    for code in sorted(need - set(have)):
        x = ref.get(code)
        if not x or not x['tz']:
            unknown.append(code)
            continue
        if x['tz'] not in zones: zones.append(x['tz'])
        c = x['country']
        region = STATES.get(x['subd'], x['subd']) if c in ('US', 'CA') else country.get(c, c)
        have[code] = [code, x['city'], region, x['name'], round(float(x['lat']), 3), round(float(x['lon']), 3), zones.index(x['tz'])]
        added.append(code)
    out = {'source': 'OurAirports (public domain), plus every airport in the airline schedules and routes (airportsdata, MIT)',
           'zones': zones, 'list': sorted(have.values(), key=lambda r: r[0])}
    json.dump(out, open(os.path.join(ROOT, 'airports.json'), 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
    print(f'{len(out["list"])} airports; added {len(added)}: {" ".join(added)}')
    if unknown: print('no location found for:', ' '.join(unknown))


if __name__ == '__main__':
    main()
