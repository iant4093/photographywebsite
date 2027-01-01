// Edge router: validates the request, hashes the client address for
// per-address limits, and forwards accepted WebSocket upgrades to room
// `?room=N` (1 when absent; rooms are MuseumRoom instances main, main-2, ...).
//
// The only state is per isolate and in memory: when the rooms rest until,
// and which address hashes are over their own daily share until when, both
// learned from a room's refusal. Until then this isolate refuses those
// upgrades itself, costing one Worker request and no Durable Object request.

import {
  CLOSE_CODES, LIMITED_HEADER, RESTING_HEADER, STATUS_NAME, STATUS_PATH, STATUS_SERVER_PATH, parseAllowedOrigins, resolveLimits, roomName,
} from './config.js'
import { ADDRESS_HEADER } from './museumRoomObject.js'
import { PLACE_HEADER } from './statusDesk.js'

const ROOM_INDEX = /^[1-9]\d?$/
// What a Durable Object call throws once the account is past a free daily
// limit; Cloudflare does not document the exact text, so match loosely.
const OVER_LIMIT = /free tier|exceeded|daily limit|quota/i
const DAY_MS = 86_400_000
// Remembered over-share addresses per isolate; the oldest is forgotten first.
const MAX_LIMITED = 1_000

const defaultRuntime = {
  createPair: () => {
    const pair = new WebSocketPair()
    return [pair[0], pair[1]]
  },
  upgrade: (client) => new Response(null, { status: 101, webSocket: client }),
  now: () => Date.now(),
}

const SECURITY_HEADERS = Object.freeze({
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
})

export function respond(body, status, extraHeaders = {}) {
  const isJson = body !== null && typeof body === 'object'
  return new Response(isJson ? JSON.stringify(body) : body, {
    status,
    headers: {
      ...SECURITY_HEADERS,
      'content-type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
      ...extraHeaders,
    },
  })
}

// One household or phone gets a whole IPv6 /64, and can hop within it at
// will, so per-address limits count the /64 prefix. IPv4 is used as is.
export function addressPrefix(address) {
  const value = String(address || '').trim().toLowerCase()
  if (!value.includes(':')) return value
  const [head, tail = ''] = value.split('::')
  const left = head ? head.split(':') : []
  const right = value.includes('::') && tail ? tail.split(':') : []
  const groups = value.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left
  return `${groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '')).join(':')}::/64`
}

export async function hashAddress(address) {
  const value = addressPrefix(address)
  if (!value) return 'unknown'
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest).slice(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function createWorker({ protocol = {}, runtime = {} } = {}) {
  const platform = { ...defaultRuntime, ...runtime }
  let restingUntil = 0
  const limited = new Map()

  // Accept and close at once, so the browser sees a close code (and a reason
  // to wait) instead of an opaque failed handshake.
  function refuse(code, reason, message = null) {
    const [client, server] = platform.createPair()
    server.accept()
    if (message) server.send(JSON.stringify(message))
    server.close(code, reason)
    return platform.upgrade(client)
  }

  // The desk learns a server's network and town, never its address.
  async function statusDesk(request, env, url) {
    const headers = new Headers({ upgrade: 'websocket' })
    const key = request.headers.get('authorization')
    if (key) headers.set('authorization', key)
    const place = [request.cf?.asOrganization, request.cf?.city].filter(Boolean).join(', ')
    headers.set(PLACE_HEADER, place.replace(/[^\x20-\x7e]/g, ''))
    const stub = env.MUSEUM_ROOM.get(env.MUSEUM_ROOM.idFromName(STATUS_NAME))
    try {
      return await stub.fetch(new Request(`${url.origin}${url.pathname}`, { headers }))
    } catch {
      return refuse(CLOSE_CODES.tryAgainLater, 'unavailable')
    }
  }

  const rest = (until) => refuse(CLOSE_CODES.resting, 'resting', { type: 'resting', until })

  return {
    async fetch(request, env) {
      const url = new URL(request.url)

      if (url.pathname === '/health') {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          return respond('Method not allowed.', 405, { allow: 'GET, HEAD' })
        }
        return respond({
          ok: true,
          service: 'museum-multiplayer',
          protocol: protocol.PROTOCOL_VERSION ?? null,
          release: env.RELEASE_SHA || 'development',
          artifact: env.ARTIFACT_SHA256 || 'development',
        }, 200)
      }

      const isServer = url.pathname === STATUS_SERVER_PATH
      const isStatus = isServer || url.pathname === STATUS_PATH
      if (url.pathname !== '/room' && !isStatus) return respond('Not found.', 404)
      if (request.method !== 'GET') return respond('Method not allowed.', 405, { allow: 'GET' })
      if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') {
        return respond('Expected a WebSocket upgrade.', 426, { upgrade: 'websocket' })
      }
      const origin = request.headers.get('origin')
      if (!isServer && (!origin || !parseAllowedOrigins(env.ALLOWED_ORIGINS).has(origin))) {
        return respond('Origin not allowed.', 403)
      }
      if (isStatus) return statusDesk(request, env, url)

      const room = url.searchParams.get('room') ?? '1'
      const index = Number(room)
      if (!ROOM_INDEX.test(room) || index > resolveLimits(env, protocol).maxRooms) {
        return respond('Unknown room.', 400)
      }
      if (platform.now() < restingUntil) return rest(restingUntil)

      const address = await hashAddress(request.headers.get('cf-connecting-ip'))
      if (limited.get(address) > platform.now()) {
        return refuse(CLOSE_CODES.limited, 'limited', { type: 'resting', until: limited.get(address), reason: 'address' })
      }
      limited.delete(address)

      const headers = new Headers(request.headers)
      // Never trust a client-supplied value for the limiter key, and pass the
      // room only the hashed address (which it re-keys), never the address.
      for (const name of ['cf-connecting-ip', 'true-client-ip', 'x-forwarded-for', 'x-real-ip']) headers.delete(name)
      headers.set(ADDRESS_HEADER, address)
      const forwarded = new Request(request.url, { method: 'GET', headers })
      const stub = env.MUSEUM_ROOM.get(env.MUSEUM_ROOM.idFromName(roomName(index)))
      let response
      try {
        response = await stub.fetch(forwarded)
      } catch (error) {
        if (!OVER_LIMIT.test(String(error?.message))) return refuse(CLOSE_CODES.tryAgainLater, 'unavailable')
        // Cloudflare refused the Durable Object call: past a daily limit
        // the guard did not see coming. Rest this isolate until 00:00 UTC.
        restingUntil = (Math.floor(platform.now() / DAY_MS) + 1) * DAY_MS
        return rest(restingUntil)
      }
      const until = Number(response.headers.get(RESTING_HEADER))
      if (until > platform.now()) restingUntil = until
      const over = Number(response.headers.get(LIMITED_HEADER))
      if (over > platform.now()) {
        if (limited.size >= MAX_LIMITED) limited.delete(limited.keys().next().value)
        limited.set(address, over)
      }
      return response
    },
  }
}
