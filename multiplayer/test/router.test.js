import { describe, expect, it } from 'vitest'
import { CLOSE_CODES as WORKER_CODES, FALLBACK_LIMITS, normalizeOrigin, parseAllowedOrigins, resolveLimits } from '../src/config.js'
import { ADDRESS_HEADER } from '../src/museumRoomObject.js'
import { createWorker, hashAddress, respond } from '../src/router.js'
import { CLOSE_CODES as PROTOCOL_CODES } from '../../src/multiplayer/protocol.js'

const SITE = 'https://iantruongphotography.com'

function namespace() {
  const calls = []
  return {
    calls,
    idFromName(name) {
      calls.push(['idFromName', name])
      return `id:${name}`
    },
    get(id) {
      calls.push(['get', id])
      return {
        fetch: async (request) => {
          calls.push(['fetch', request])
          return new Response('forwarded', { status: 200 })
        },
      }
    },
  }
}

function env(overrides = {}) {
  return { ALLOWED_ORIGINS: `${SITE} http://localhost:5173`, MUSEUM_ROOM: namespace(), ...overrides }
}

function request(path, init = {}) {
  return new Request(`https://museum.example.workers.dev${path}`, init)
}

const upgrade = { upgrade: 'websocket', origin: SITE }

describe('configuration', () => {
  it('keeps only exact HTTPS origins and loopback HTTP origins', () => {
    const origins = parseAllowedOrigins(
      `${SITE}, https://www.iantruongphotography.com/ http://localhost:5173 http://127.0.0.1:4173 `
      + 'http://[::1]:5173 http://evil.test https://*.test null ftp://x.test https://u:p@x.test '
      + 'https://x.test/path https://x.test/?q https://x.test/#h not-a-url',
    )
    expect([...origins]).toEqual([
      SITE,
      'https://www.iantruongphotography.com',
      'http://localhost:5173',
      'http://127.0.0.1:4173',
      'http://[::1]:5173',
    ])
    expect(parseAllowedOrigins(undefined).size).toBe(0)
    expect(normalizeOrigin(undefined)).toBeNull()
  })

  it('lets env tighten but never exceed protocol limits', () => {
    expect(resolveLimits()).toEqual({
      maxVisitors: 12,
      maxSockets: 16,
      maxConnectionsPerAddress: 12,
      idleTimeoutMs: FALLBACK_LIMITS.idleTimeoutMs,
      sweepAfterMs: FALLBACK_LIMITS.pendingTimeoutMs,
      maxMessageBytes: FALLBACK_LIMITS.maxMessageBytes,
      maxRooms: 4,
    })
    const protocol = { MAX_VISITORS: 12, MAX_MESSAGE_BYTES: 4096, TIMING: { idleTimeoutMs: 30_000, pendingTimeoutMs: 40_000 } }
    expect(resolveLimits({ MAX_VISITORS: '8', MAX_CONNECTIONS_PER_ADDRESS: '2', IDLE_TIMEOUT_MS: '10000' }, protocol))
      .toEqual({ maxVisitors: 8, maxSockets: 12, maxConnectionsPerAddress: 2, idleTimeoutMs: 10_000, sweepAfterMs: 10_000, maxMessageBytes: 4096,
        maxRooms: 4 })
    expect(resolveLimits({ MAX_VISITORS: '50', MAX_CONNECTIONS_PER_ADDRESS: '1.5', IDLE_TIMEOUT_MS: '' }, protocol))
      .toMatchObject({ maxVisitors: 12, maxConnectionsPerAddress: 12, idleTimeoutMs: 30_000, sweepAfterMs: 30_000 })
    expect(resolveLimits({}, { MAX_VISITORS: 0, MAX_MESSAGE_BYTES: null }).maxVisitors).toBe(12)
  })
})

describe('worker router', () => {
  const worker = createWorker({ protocol: { PROTOCOL_VERSION: 3 } })

  it('reports health with release identity and hardened headers', async () => {
    const response = await worker.fetch(request('/health'), env({ RELEASE_SHA: 'a'.repeat(40), ARTIFACT_SHA256: 'b'.repeat(64) }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      ok: true,
      service: 'museum-multiplayer',
      protocol: 3,
      release: 'a'.repeat(40),
      artifact: 'b'.repeat(64),
    })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-type')).toContain('application/json')
    const local = await createWorker().fetch(request('/health', { method: 'HEAD' }), env())
    expect(local.status).toBe(200)
    const body = await createWorker().fetch(request('/health'), env())
    expect(await body.json()).toMatchObject({ protocol: null, release: 'development', artifact: 'development' })
    expect((await worker.fetch(request('/health', { method: 'POST' }), env())).status).toBe(405)
  })

  it('rejects unknown paths, wrong methods and plain HTTP requests to /room', async () => {
    expect((await worker.fetch(request('/'), env())).status).toBe(404)
    const post = await worker.fetch(request('/room', { method: 'POST', headers: upgrade }), env())
    expect(post.status).toBe(405)
    expect(post.headers.get('allow')).toBe('GET')
    const plain = await worker.fetch(request('/room', { headers: { origin: SITE } }), env())
    expect(plain.status).toBe(426)
    expect(await plain.text()).toBe('Expected a WebSocket upgrade.')
  })

  it('rejects missing and unlisted origins before touching the Durable Object', async () => {
    const bindings = env()
    for (const headers of [{ upgrade: 'websocket' }, { ...upgrade, origin: 'https://evil.test' }]) {
      const response = await worker.fetch(request('/room', { headers }), bindings)
      expect(response.status).toBe(403)
    }
    expect(bindings.MUSEUM_ROOM.calls).toEqual([])
  })

  it('forwards allowed upgrades to the single named room with a server-derived address key', async () => {
    const bindings = env()
    const response = await worker.fetch(request('/room', {
      headers: { ...upgrade, 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '203.0.113.7', [ADDRESS_HEADER]: 'spoofed' },
    }), bindings)
    expect(response.status).toBe(200)
    const [first, second, third] = bindings.MUSEUM_ROOM.calls
    expect(first).toEqual(['idFromName', 'main'])
    expect(second).toEqual(['get', 'id:main'])
    const forwarded = third[1]
    expect(forwarded.headers.get(ADDRESS_HEADER)).toBe(await hashAddress('203.0.113.7'))
    expect(forwarded.headers.get(ADDRESS_HEADER)).toMatch(/^[0-9a-f]{16}$/)
    expect(forwarded.headers.get('upgrade')).toBe('websocket')
    expect(forwarded.headers.get('cf-connecting-ip')).toBeNull()
    expect(forwarded.headers.get('x-forwarded-for')).toBeNull()
  })

  it('hashes a missing address to a shared unknown bucket', async () => {
    expect(await hashAddress('')).toBe('unknown')
    expect(await hashAddress(null)).toBe('unknown')
  })

  it('renders plain-text responses', async () => {
    const response = respond('hi', 418)
    expect(response.headers.get('content-type')).toContain('text/plain')
    expect(await response.text()).toBe('hi')
  })
})

describe('close codes shared with the browser client', () => {
  it('match, so the client recognises every refusal the room sends', () => {
    for (const name of ['idle', 'full', 'incompatible', 'addressLimit']) {
      expect(WORKER_CODES[name]).toBe(PROTOCOL_CODES[name])
    }
  })
})
