const CACHE_PREFIX = 'shattered-crown-';
const CACHE = CACHE_PREFIX + 'round-2-v1';
const SHELL = [
  './', './index.html', './style.css', './manifest.webmanifest', './favicon.ico',
  './assets/icon-180.png', './assets/icon-192.png', './assets/icon-512.png',
  ...['data', 'input', 'audio', 'ui', 'sprites', 'world', 'battle', 'main'].map(name => './js/' + name + '.js'),
  './assets/Tilemap/tilemap_packed.png',
  './assets/roguelike-rpg/Spritesheet/roguelikeSheet_transparent.png',
  ...['panel_brown', 'panel_beige', 'cursorSword_gold', 'cursorGauntlet_bronze', 'iconCircle_brown']
    .map(name => './assets/ui-rpg/PNG/' + name + '.png'),
  ...['footstep00', 'footstep01', 'footstep02', 'footstep03', 'footstep04', 'knifeSlice', 'chop',
    'handleCoins', 'metalPot1', 'metalLatch', 'bookOpen', 'bookClose', 'bookFlip1']
    .map(name => './assets/rpg-audio/Audio/' + name + '.ogg'),
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) {
        try { await cache.put(request, response.clone()); }
        catch (e) { /* The network response still works when storage is full. */ }
      }
      return response;
    } catch (e) {
      return await cache.match(request) ||
        (request.mode === 'navigate' && await cache.match('./index.html')) ||
        Response.error();
    }
  })());
});
