// Face model files (library + models) never change for a given version, so they are kept on the
// device after the first download: the attendance tablet then starts without downloading ~10 MB.
const FACE_MODEL_CACHE = 'tafi-face-model-v1'
const FACE_MODEL_PREFIX = 'https://cdn.jsdelivr.net/npm/@vladmandic/human@'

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

  if (request.url.startsWith(FACE_MODEL_PREFIX)) {
    event.respondWith(faceModelResponse(request))
    return
  }

  // App pages always come from the network, so a new version shows up right after a deploy.
  if (request.mode === 'navigate') event.respondWith(fetch(request))
})
