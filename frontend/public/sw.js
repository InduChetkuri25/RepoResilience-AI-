const cacheName = 'reporesilience-shell-v2'
const shellPaths = ['/', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest']

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    const page = await fetch('/', { cache: 'reload' })
    if (!page.ok) throw new Error('Application shell unavailable')
    const html = await page.clone().text()
    const assets = Array.from(html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g), match => match[1])
    await cache.addAll([...shellPaths.slice(1), ...assets])
    await cache.put('/', page)
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('reporesilience-shell-') && name !== cacheName) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request, { cache: 'no-cache' }).catch(() => caches.match('/')))
  } else if (url.pathname.startsWith('/assets/') || shellPaths.includes(url.pathname)) {
    event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request)))
  }
})
