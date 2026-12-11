const CACHE_NAME = 'smartstock-pos-v1'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(['/', '/index.html', '/manifest.json'])),
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  const url = event.request.url
  if (
    event.request.method !== 'GET' ||
    url.includes('/api/') ||
    url.includes('/@vite') ||
    url.includes('node_modules')
  ) {
    return
  }
  event.respondWith(
    fetch(event.request).catch(async () => {
      const cached = await caches.match(event.request)
      return cached || Response.error()
    }),
  )
})
