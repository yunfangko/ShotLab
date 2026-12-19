// The build injects a content-addressed name and static asset allowlist.
// No dynamic recording, object URL, IndexedDB entry or export is cached here.
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll(files.map((file) => new Request(file, { cache: 'reload' })))),
  )
})
self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith('shotlab-app-') && name !== cacheName) await caches.delete(name)
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return
  const file = u.pathname === '/' ? '/index.html' : u.pathname
  if (!files.includes(file)) return
  e.respondWith(
    (async () => {
      const cache = await caches.open(cacheName)
      return (await cache.match(file)) ?? fetch(e.request)
    })(),
  )
})
