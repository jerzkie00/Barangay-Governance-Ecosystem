const CACHE_NAME = 'bms-shell-v45';

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

async function cacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  const appUrl = new URL('./', self.registration.scope);
  const appResponse = await fetch(appUrl, { cache: 'reload' });

  if (!appResponse.ok) {
    throw new Error(`Failed to cache app shell: ${appResponse.status}`);
  }

  await cache.put(appUrl, appResponse.clone());
  const html = await appResponse.text();
  const assetPaths = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css|webmanifest|png|jpe?g|webp|svg|ico)(?:[?#][^"']*)?)["']/gi)]
    .map(match => new URL(match[1], self.registration.scope))
    .filter(isSameOrigin);

  for (const assetUrl of assetPaths) {
    const response = await fetch(assetUrl, { cache: 'reload' });
    if (!response.ok) {
      throw new Error(`Failed to cache app asset ${assetUrl.pathname}: ${response.status}`);
    }
    await cache.put(assetUrl, response);
  }

}

self.addEventListener('install', event => {
  event.waitUntil(cacheAppShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(cacheNames => Promise.all(
        cacheNames
          .filter(cacheName => cacheName.startsWith('bms-shell-') && cacheName !== CACHE_NAME)
          .map(cacheName => caches.delete(cacheName))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const requestUrl = new URL(event.request.url);
  if (event.request.method !== 'GET' || !isSameOrigin(requestUrl)) return;
  if (requestUrl.pathname.startsWith('/api/')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);

    try {
      const request = event.request.mode === 'navigate'
        ? new Request(event.request, { cache: 'no-cache' })
        : event.request;
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        event.waitUntil(cache.put(event.request, response.clone()));
      }
      return response;
    } catch (error) {
      const cachedResponse = await cache.match(event.request);
      if (cachedResponse) return cachedResponse;

      if (event.request.mode === 'navigate') {
        const appShell = await cache.match(new URL('./', self.registration.scope));
        if (appShell) return appShell;
      }

      throw error;
    }
  })());
});
