// The build injects the asset version and static asset allowlist.
// No dynamic recording, object URL, IndexedDB entry or export is cached here.
const scope = new URL(self.registration.scope).pathname
const cachePrefix = scope === '/' ? 'shotlab-app-' : 'shotlab-scope-' + encodeURIComponent(scope) + '-app-'
const cacheName = cachePrefix + assetVersion
const scopedFiles = new Set(files.map((file) => scope + file.slice(1)))

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll([...scopedFiles].map((file) => new Request(file, { cache: 'reload' })))),
  )
})
self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith(cachePrefix) && name !== cacheName) await caches.delete(name)
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return
  const file = u.pathname === scope ? scope + 'index.html' : u.pathname
  if (!scopedFiles.has(file)) return
  e.respondWith(
    (async () => {
      const cache = await caches.open(cacheName)
      return (await cache.match(file)) ?? fetch(e.request)
    })(),
  )
})
