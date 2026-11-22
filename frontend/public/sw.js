// Service worker Forge: Web Push (Tahap 4 T5) + cache kerangka aplikasi saja (Tahap 5 D6 = A).
// /api/*, WebSocket, non-GET, dan origin lain TIDAK PERNAH dicegat atau di-cache.
const CACHE = 'forge-shell-v1'
const INDEX = '/index.html'
const STATIC = ['/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png', '/favicon.svg']
const OFFLINE_HTML = '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Forge</title></head>'
  + '<body style="background:#131722;color:#d1d4dc;font-family:sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0">'
  + '<div style="text-align:center;padding:16px"><h2>Server tidak terjangkau</h2><p>Forge tidak bisa menghubungi server.</p>'
  + '<button onclick="location.reload()" style="font-size:16px;padding:10px 18px">Coba lagi</button></div></body></html>'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const keys = await caches.keys()
  await Promise.all(keys.filter((k) => (k.startsWith('td-shell-') || k.startsWith('forge-shell-')) && k !== CACHE).map((k) => caches.delete(k)))
  await self.clients.claim()
})()))

async function cacheFirst(req) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(req)
  if (hit) return hit
  const res = await fetch(req)
  if (res && res.ok) await cache.put(req, res.clone())
  return res
}

async function navigate(req) {
  const cache = await caches.open(CACHE)
  try {
    const res = await fetch(req)
    if (res && res.ok) await cache.put(INDEX, res.clone())
    return res
  } catch {
    const hit = await cache.match(INDEX)
    return hit || new Response(OFFLINE_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return
  if (req.mode === 'navigate') { event.respondWith(navigate(req)); return }
  if (url.pathname.startsWith('/assets/') || STATIC.includes(url.pathname)) event.respondWith(cacheFirst(req))
})

self.addEventListener('push', (event) => {
  let d = {}
  try { d = event.data ? event.data.json() : {} } catch { d = { title: 'Forge', body: event.data ? event.data.text() : '' } }
  event.waitUntil(self.registration.showNotification(d.title || 'Forge', {
    body: d.body || '',
    tag: d.tag || undefined,
    icon: '/icon-192.png',
    data: { url: '/' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) if ('focus' in c) return c.focus()
    return self.clients.openWindow('/')
  })())
})
