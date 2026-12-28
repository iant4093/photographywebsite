const release = new URL(self.location.href).searchParams.get('v') || 'stable'
const SHELL_CACHE = `ian-photography-shell-${release}`
const ASSET_CACHE = `ian-photography-assets-${release}`
const APP_SHELL = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg', '/theme-init.js']
const SHELL_CACHE_KEY = '/index.html'
const SENSITIVE_SHELL_PREFIXES = ['/sharedalbum', '/album', '/video', '/admin', '/dashboard', '/login']
const SHELL_LIMIT = 40
const ASSET_LIMIT = 160

function shouldRememberNavigation(request) {
  try {
    const url = new URL(request.url)
    if (url.search || url.href.includes('?')) return false
    const pathname = url.pathname.replace(/\/+/g, '/').toLowerCase()
    return !SENSITIVE_SHELL_PREFIXES.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`))
  } catch {
    return false
  }
}

async function openCache(name) {
  try { return await caches.open(name) } catch { return null }
}

async function matchCache(cache, request) {
  try { return await cache?.match(request) } catch { return undefined }
}

async function remember(cache, request, response, limit) {
  if (!cache || /(?:no-store|private)/i.test(response.headers.get('cache-control') || '')) return
  try {
    await cache.put(request, response.clone())
    const keys = await cache.keys()
    const removable = keys.filter(key => {
      const url = new URL(key.url)
      return !APP_SHELL.includes(url.pathname + url.search)
    })
    for (const key of removable.slice(0, Math.max(0, keys.length - limit))) await cache.delete(key)
  } catch { /* Storage is optional; a healthy network response must still work. */ }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await openCache(SHELL_CACHE)
    if (cache) await Promise.allSettled(APP_SHELL.map(path => cache.add(new Request(path, { cache: 'reload' }))))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, ASSET_CACHE])
    try {
      const names = await caches.keys()
      await Promise.all(names.filter(name => name.startsWith('ian-photography-') && !keep.has(name)).map(name => caches.delete(name)))
    } catch { /* Browsing works without persistent caches. */ }
    await self.clients.claim()
  })())
})

async function networkFirst(request) {
  const cache = await openCache(SHELL_CACHE)
  const fallback = async () => (await matchCache(cache, SHELL_CACHE_KEY)) || (await matchCache(cache, '/'))
  let timer
  const network = (async () => {
    try {
      const response = await fetch(request)
      if ([500, 502, 503, 504].includes(response.status)) return (await fallback()) || response
      // Only an HTML document may become an offline shell. A navigation that
      // lands on JSON (or any other body) must not be served back as a page.
      // Cache under the canonical /index.html key only and skip sensitive or
      // query-string routes so private IDs, share codes, and query parameters
      // are never persisted as Cache Storage keys.
      const contentType = (response.headers.get('content-type') || '').trim().toLowerCase()
      if (response.ok && contentType.startsWith('text/html') && shouldRememberNavigation(request)) {
        await remember(cache, SHELL_CACHE_KEY, response, SHELL_LIMIT)
      }
      return response
    } catch (error) {
      return (await fallback()) || Promise.reject(error)
    }
  })()
  try {
    return await Promise.race([network, new Promise(resolve => {
      timer = setTimeout(async () => {
        const cached = await fallback()
        // A first visit still needs the network; never synthesize success.
        if (cached) resolve(cached)
      }, 4000)
    })])
  } finally { clearTimeout(timer) }
}

async function cacheFirstAsset(request) {
  const cache = await openCache(ASSET_CACHE)
  const cached = await matchCache(cache, request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok && response.type === 'basic') await remember(cache, request, response, ASSET_LIMIT)
  return response
}

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  // API responses are `no-store` and may be private. Leave them to the network
  // entirely, including a navigation to an API URL, so JSON never reaches the
  // shell cache or its offline fallback.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/') || request.headers.has('authorization')) return
  // Signed-cookie album media is private and short-lived; never cache it or let
  // a slow image/HLS navigation lose the offline-shell race to index.html.
  if (url.pathname.startsWith('/private-media/')) return
  // Public media is cached by CloudFront and the browser; an image or video
  // navigation must not race the offline shell either.
  if (url.pathname.startsWith('/media/')) return

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request))
    return
  }

  if (url.pathname.startsWith('/assets/') || ['/favicon.svg', '/theme-init.js', '/manifest.webmanifest'].includes(url.pathname)) {
    event.respondWith(cacheFirstAsset(request))
  }
})
