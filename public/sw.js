/* INTERCEPT//01 offline cache.
 * Hand-rolled service worker (no plugin dependency). The complete
 * precache list — production HTML, every hashed JS/CSS chunk, the web
 * manifest and the icon — is generated at build time into
 * precache-manifest.js by vite.config.ts and loaded below, so install
 * precaches the full asset set atomically (cache.addAll is all-or-
 * nothing: if any URL fails, installation fails and skipWaiting never
 * runs, so a half-cached worker can never falsely claim offline
 * readiness; any previously active worker keeps serving). The cache
 * name embeds a content hash of the asset list, so each new build gets
 * a fresh cache and activate (below) deletes the old ones.
 *
 * After install, same-origin GETs are served cache-first with runtime
 * population, and navigations fall back to the cached shell, so a
 * booth reload works with the network disabled.
 */
try {
  // Generated at build time; absent in dev/manual runs without a build,
  // hence the static fallback list below.
  importScripts('./precache-manifest.js');
} catch (error) {
  // Fall through to the shell-only fallback list.
}

const CACHE_NAME = self.__PRECACHE_CACHE_NAME__ || 'intercept01-v1';

const PRECACHE_URLS = self.__PRECACHE_URLS__ || [
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
];

// Absolute URLs of the known precache entries, resolved against the
// registration scope (Round 11). cache.addAll() stores these responses
// with a request Origin of "null" while the stored responses carry
// `Vary: Origin`; real asset requests instead carry the concrete Origin
// (e.g. http://localhost:4173), so default Vary-aware matching misses
// every precached asset offline. Matching with { ignoreVary: true } is
// therefore used for these exact URLs only — they are the versioned,
// immutable precache set, so ignoring Vary cannot serve a wrong variant.
// Everything else keeps ordinary Vary-aware matching.
const PRECACHE_URL_SET = new Set(
  PRECACHE_URLS.map((url) => new URL(url, self.registration.scope).href),
);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigations: network first (fresh shell when online), cached shell offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          const cached = (await cache.match('./index.html')) || (await cache.match(request));
          return cached || Response.error();
        }),
    );
    return;
  }

  // Static assets: cache-first, populate the cache from the network on a miss.
  // Precached URLs ignore Vary (see PRECACHE_URL_SET above); all other
  // resources keep default Vary-aware matching.
  const matchOptions = PRECACHE_URL_SET.has(url.href) ? { ignoreVary: true } : undefined;
  event.respondWith(
    caches.match(request, matchOptions).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});
