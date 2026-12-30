// Keeps a copy of the app so it opens offline. The cache name changes with every release.
const CACHE = 'db-lin-ca9027b5'
const FILES = ["./", "assets/index-28a34e96.js", "assets/index-1463ad78.css", "manifest.webmanifest", "icon.svg", "favicon.ico", "pwa-64x64.png", "pwa-192x192.png", "pwa-512x512.png", "maskable-icon-512x512.png", "apple-touch-icon-180x180.png"]

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('db-lin-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return
  // The page itself: newest version first, saved copy when offline. Everything else: saved copy first.
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('./')))
  else e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request)))
})
