// Face model files (library + models) never change for a given version, so they are kept on the
// device after the first download: the attendance tablet then starts without downloading ~10 MB.
const FACE_MODEL_CACHE = 'tafi-face-model-v2'
const FACE_MODEL_PREFIXES = [
  'https://cdn.jsdelivr.net/npm/@vladmandic/human@',
  'https://cdn.jsdelivr.net/npm/onnxruntime-web@', // runs the SFace face-template model
  `${self.location.origin}/models/`, // SFace model (file name carries its version)
]

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter((name) => name.startsWith('tafi-face-model-') && name !== FACE_MODEL_CACHE).map((name) => caches.delete(name)))
    await self.clients.claim()
  })())
})

async function faceModelResponse(request) {
  const cache = await caches.open(FACE_MODEL_CACHE)
  const cached = await cache.match(request.url)
  if (cached) return cached
  const response = await fetch(request)
  // Opaque (no-cors) or failed responses are not stored.
  if (response.ok && response.type !== 'opaque') {
    cache.put(request.url, response.clone()).catch(() => {})
  }
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  if (FACE_MODEL_PREFIXES.some((prefix) => request.url.startsWith(prefix))) {
    event.respondWith(faceModelResponse(request))
    return
  }

  // App pages always come from the network, so a new version shows up right after a deploy.
  if (request.mode === 'navigate') event.respondWith(fetch(request))
})

// Phone notifications: a request is waiting for this person (sent by the send-push function).
self.addEventListener('push', (event) => {
  let message = {}
  try {
    message = event.data ? event.data.json() : {}
  } catch {
    message = { body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(self.registration.showNotification(message.title || 'Triton ACCE', {
    body: message.body || '',
    tag: message.tag || undefined,
    renotify: Boolean(message.tag),
    icon: '/tafi-attendance-icon-192.png',
    badge: '/favicon-48.png',
    data: { url: message.url || '/' },
  }))
})

// Tapping a notification opens (or brings back) the app it was turned on in.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const open = windows.find((client) => client.url.startsWith(target)) ?? windows[0]
    if (open) {
      await open.focus()
      if (!open.url.startsWith(target) && 'navigate' in open) await open.navigate(target).catch(() => {})
      return
    }
    await self.clients.openWindow(target)
  })())
})
