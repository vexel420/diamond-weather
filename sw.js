// Lets Diamond Weather open with no signal, for example on a plane or in a terminal with bad Wi-Fi.
// Pages, scripts and data: the network first, the saved copy if the network fails or is slow.
// Logos and fonts: the saved copy first, since they rarely change.
// Nothing that carries a key (ticket prices, live flight checks) is saved.
const CACHE = 'dw-1';
const MAX = 400;           // entries kept; the oldest go first
const SLOW = 6000;         // ms to wait on the network before using a saved copy

const NETWORK_FIRST = /^https:\/\/(statsapi\.mlb\.com|site\.api\.espn\.com|api\.open-meteo\.com)\//;
const CACHE_FIRST = /^https:\/\/(a\.espncdn\.com|www\.mlbstatic\.com|assets\.nhle\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|cdnjs\.cloudflare\.com)\//;

const WEATHER = /^https:\/\/(api|archive-api)\.open-meteo\.com\//;
const WEATHER_FRESH = 60 * 60 * 1000;   // the service limits requests, so a forecast is reused for an hour

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// The page sends the files its first visit loaded, so they are saved before it ever goes offline
self.addEventListener('message', e => {
  const urls = (e.data?.keep || []).filter(u => keepable(u));
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    for (const u of urls) {
      if (await c.match(u)) continue;
      try { const r = await fetch(u, { mode: CACHE_FIRST.test(u) || NETWORK_FIRST.test(u) ? 'cors' : 'same-origin' }); if (r.ok) await c.put(u, r); } catch {}
    }
    await trim(c);
  })());
});

const sameOrigin = u => u.startsWith(self.registration.scope);
const keepable = u => sameOrigin(u) || NETWORK_FIRST.test(u) || CACHE_FIRST.test(u);

self.addEventListener('fetch', e => {
  const req = e.request, u = req.url;
  if (req.method !== 'GET' || !keepable(u)) return;
  if (CACHE_FIRST.test(u)) e.respondWith(cacheFirst(req));
  else if (WEATHER.test(u)) e.respondWith(weather(req));
  else e.respondWith(networkFirst(req, req.mode === 'navigate'));
});

async function cacheFirst(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok || r.type === 'opaque') c.put(req, r.clone()).then(() => trim(c));
  return r;
}

// Forecasts: the saved copy for an hour, then the network, and the older copy if the service is busy
async function weather(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req);
  if (hit && Date.now() - +(hit.headers.get('x-saved') || 0) < WEATHER_FRESH) return hit;
  try {
    const r = await fetch(req, { signal: AbortSignal.timeout(hit ? SLOW : 20000) });
    if (!r.ok) return hit || r;
    const body = await r.blob();
    const keep = new Response(body, { headers: { 'content-type': 'application/json', 'x-saved': String(Date.now()) } });
    c.put(req, keep.clone()).then(() => trim(c)).catch(() => {});
    return keep;
  } catch (e) { if (hit) return hit; throw e; }
}

async function networkFirst(req, page) {
  const c = await caches.open(CACHE);
  const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()).then(() => trim(c)); return r; });
  net.catch(() => {});  // handled below; this only keeps a late failure from being reported
  // a shared link (?date=&game=) is a different URL from the saved page, so match pages without their query
  const saved = () => c.match(req, page ? { ignoreSearch: true } : undefined);
  const slow = new Promise(res => setTimeout(res, SLOW)).then(saved);
  try {
    const first = await Promise.race([net, slow]);
    if (first) return first;
    return await net;
  } catch (err) {
    const hit = await saved();
    if (hit) return hit;
    throw err;
  }
}

async function trim(c) {
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX; i++) await c.delete(keys[i]);
}
