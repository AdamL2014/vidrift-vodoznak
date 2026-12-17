/* VidRift Music service worker: offline obálka aplikace (nejdřív síť, pak mezipaměť). Skladby a data se NEUKLÁDAJÍ. */
const VERSION = 'vidrift-music-v4';
const SHELL = [
  '/music/',
  '/music/index.html',
  '/music/music.css',
  '/music/music.js',
  '/music/manifest.webmanifest',
  '/music/icons/icon.svg',
  '/music/icons/icon-192.png',
  '/music/icons/icon-512.png',
  '/vendor/supabase.js',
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
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('vidrift-music-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || req.headers.has('range')) return;

  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match('/music/index.html')));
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
