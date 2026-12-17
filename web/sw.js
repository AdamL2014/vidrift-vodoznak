/* VidRift service worker: offline obálka aplikace (nejdřív síť, pak mezipaměť). Data a videa ze serveru se NEUKLÁDAJÍ. */
const VERSION = 'vidrift-v42';
const SHELL = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/i18n.js',
  '/vendor/supabase.js',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/favicon-32.png',
  '/fonts/chakra-petch-latin-700-normal.woff2',
  '/fonts/chakra-petch-latin-ext-700-normal.woff2',
  '/fonts/exo-2-latin-400-normal.woff2',
  '/fonts/exo-2-latin-ext-400-normal.woff2',
  '/fonts/exo-2-latin-700-normal.woff2',
  '/fonts/exo-2-latin-ext-700-normal.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('vidrift-v42') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Videa a Range požadavky nikdy nezachytáváme.
  if (req.headers.has('range') || url.pathname.startsWith('/media/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/index.html'))
    );
    return;
  }

  event.respondWith(
    fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(VERSION).then((cache) => cache.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req))
  );
});
