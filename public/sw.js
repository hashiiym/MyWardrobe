const CACHE_VERSION = 'v1';
const SHELL_CACHE = `my-wardrobe-shell-${CACHE_VERSION}`;
const ASSET_CACHE = `my-wardrobe-assets-${CACHE_VERSION}`;

const CORE_ROUTES = [
  '/',
  '/studio',
  '/wardrobe',
  '/wardrobe/add',
  '/plan',
  '/settings',
  '/offline.html',
  '/manifest.webmanifest',
];

const CORE_ASSETS = [
  '/assets/brand/logo-mark-white.svg',
  '/assets/brand/wordmark-white.png',
  '/assets/brand/app-icon-dark-192.png',
  '/assets/brand/app-icon-dark-512.png',
  '/assets/brand/app-icon-maskable-512.png',
  '/assets/brand/apple-touch-icon.png',
  '/assets/brand/favicon.ico',
  '/assets/backgrounds/architecture-hero.svg',
  '/assets/backgrounds/fabric-onboarding-1080x1920.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL_CACHE);
      await Promise.allSettled(
        CORE_ROUTES.map((route) =>
          shell.add(new Request(route, { cache: 'reload' })).catch(() => {})
        )
      );

      const assets = await caches.open(ASSET_CACHE);
      await Promise.allSettled(
        CORE_ASSETS.map((asset) =>
          assets.add(new Request(asset, { cache: 'reload' })).catch(() => {})
        )
      );

      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== ASSET_CACHE)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Never intercept or cache non-GET requests (e.g., POST /api/scan-garment)
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;

  // Never cache API endpoints
  if (url.pathname.startsWith('/api/')) return;

  // Navigation requests: Network-first, fall back to cached route -> /studio -> /offline.html
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            const cache = await caches.open(SHELL_CACHE);
            cache.put(request, networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          const exact = await cache.match(request, { ignoreSearch: true });
          if (exact) return exact;

          const routeMatch = await cache.match(url.pathname);
          if (routeMatch) return routeMatch;

          const studioFallback = await cache.match('/studio');
          if (studioFallback) return studioFallback;

          const offlinePage = await cache.match('/offline.html');
          return (
            offlinePage ||
            new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } })
          );
        }
      })()
    );
    return;
  }

  // Immutable Next.js build chunks & local static assets: Cache-first + background cache population
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/assets/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(ASSET_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;

        try {
          const response = await fetch(request);
          if (response && response.ok) {
            cache.put(request, response.clone()).catch(() => {});
          }
          return response;
        } catch {
          return new Response('', { status: 504 });
        }
      })()
    );
    return;
  }

  // Other same-origin static/RSC GETs: Network-first with asset cache fallback
  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cache = await caches.open(SHELL_CACHE);
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      } catch {
        const cached = await caches.match(request);
        return cached || new Response('', { status: 504 });
      }
    })()
  );
});
