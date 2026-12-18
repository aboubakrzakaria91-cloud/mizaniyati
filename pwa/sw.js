// Offline support. The build fills in this version's exact files, so the app opens without internet, and a new
// version installs in the background and takes over only when the page asks (the «تحديث جديد متاح» banner).
// The server (/api/…) is never cached: budget data travels only through sync.
const VERSION = '__VERSION__';
const PRECACHE = [/* __PRECACHE__ */];
const CACHE = 'mizaniyati-' + VERSION;
const PAGE = './';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('mizaniyati') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'skip-waiting') self.skipWaiting();
});

// The page itself: from the network when it answers within 3 seconds (so updates arrive), else the saved copy.
function page(req) {
  return new Promise((resolve) => {
    let done = false;
    const fallback = () => caches.open(CACHE).then((c) => c.match(PAGE)).then((hit) => { if (!done && hit) { done = true; resolve(hit); } });
    const timer = setTimeout(fallback, 3000);
    fetch(req).then((res) => {
      clearTimeout(timer);
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(PAGE, copy)); }
      if (!done) { done = true; resolve(res); }
    }).catch(() => {
      clearTimeout(timer);
      caches.open(CACHE).then((c) => c.match(PAGE)).then((hit) => { if (!done) { done = true; resolve(hit || Response.error()); } });
    });
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') { e.respondWith(page(req)); return; }
  // Everything else is a file of this build (hashed names never change content): the saved copy first.
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
});
