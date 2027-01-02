// Runtime configuration for the museum multiplayer Worker. Every value comes
// from wrangler.toml [vars] (or `--var` in local dev) and is validated here so
// a malformed deploy fails closed instead of opening the room to any origin.

export const ROOM_NAME = 'main'
// The one MuseumRoom instance that keeps the account-wide daily ledger
// instead of hosting visitors (see budget.js). Reached only by rooms.
export const LEDGER_NAME = 'budget'
export const LEDGER_PATH = '/internal/budget'
// The one MuseumRoom instance that is the status desk for the admin dashboard
// (see statusDesk.js), and the paths of the dashboard and the onion server.
export const STATUS_NAME = 'status'
export const STATUS_PATH = '/status'
export const STATUS_SERVER_PATH = '/status/server'
// Set by a room on a resting refusal so the router can refuse the next
// upgrades itself, without waking a Durable Object.
export const RESTING_HEADER = 'x-museum-resting-until'
// The same for one network address over its own daily share.
export const LIMITED_HEADER = 'x-museum-limited-until'

// Room 1 keeps its original name so deploying this does not move anyone.
export function roomName(index) {
  return index === 1 ? ROOM_NAME : `${ROOM_NAME}-${index}`
}

// Workers Free daily allowances (per account, reset 00:00 UTC). Checked
// against developers.cloudflare.com/durable-objects/platform/pricing and
// /workers/platform/limits in December 2026.
export const FREE_DAILY_LIMITS = Object.freeze({
  requests: 100_000, // Durable Object requests; incoming WebSocket messages bill 20:1
  workerRequests: 100_000,
  gbSeconds: 13_000,
  rowsRead: 5_000_000,
  rowsWritten: 100_000,
})
// Rest at 95%: the remaining 5,000 requests cover traffic in flight, the
// rooms' unreported counts (under 1,000 with four busy rooms) and requests
// nobody can count here (health checks, scanners).
export const BUDGET_SAFETY = 0.95
// One network address may spend at most this share of the free day's
// Durable Object requests: 25,000. Measured rates (ops/MULTIPLAYER.md): an
// active walker with company costs about 865 requests an hour, so this is a
// whole day of one player walking nonstop, 7 hours of a household of four,
// and 2.4 hours of a café of twelve all walking nonstop (over 4 at a mixed
// pace). A script flooding 12 sockets at the rate limit spends it in about
// 40 minutes, and it takes four such networks to use up the day.
export const ADDRESS_SHARE = 0.25
const ADDRESS_REQUESTS = Math.round(FREE_DAILY_LIMITS.requests * ADDRESS_SHARE)
const DAY_MS = 86_400_000

// Fallbacks used only when the shared protocol module does not export a value.
export const FALLBACK_LIMITS = Object.freeze({
  maxVisitors: 12,
  maxConnectionsPerAddress: 12,
  idleTimeoutMs: 30_000,
  pendingTimeoutMs: 10_000,
  maxMessageBytes: 2_048,
  maxRooms: 4,
})

// Sockets allowed beyond the visitor cap so the room core itself can answer a
// 13th visitor with its `full` message and let a reconnecting visitor replace
// its own stale socket before the old close is noticed.
export const SOCKET_HEADROOM = 4

// Close codes owned by the adapter. 4001 (full) and 4002 (incompatible) are the
// shared protocol codes; the room core may also send them itself.
export const CLOSE_CODES = Object.freeze({
  idle: 4000,
  full: 4001,
  incompatible: 4002,
  resting: 4013,
  limited: 4014,
  addressLimit: 4029,
  unsupportedData: 1003,
  tooLarge: 1009,
  stateLost: 1011,
  goingAway: 1001,
  tryAgainLater: 1013,
})

const ORIGIN_SPLIT = /[\s,]+/

/**
 * Parse ALLOWED_ORIGINS into a set of exact `scheme://host[:port]` origins.
 * Wildcards, `null`, paths, credentials and non-HTTP schemes are dropped.
 */
export function parseAllowedOrigins(value) {
  const origins = new Set()
  for (const candidate of String(value ?? '').split(ORIGIN_SPLIT)) {
    const origin = normalizeOrigin(candidate)
    if (origin) origins.add(origin)
  }
  return origins
}

export function normalizeOrigin(candidate) {
  const text = String(candidate ?? '').trim()
  if (!text || text.includes('*') || text === 'null') return null
  let url
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password) return null
  if ((url.pathname && url.pathname !== '/') || url.search || url.hash) return null
  // Plain HTTP is accepted only for loopback development servers.
  if (url.protocol === 'http:' && !isLoopback(url.hostname)) return null
  return url.origin
}

function isLoopback(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
}

function boundedInteger(raw, fallback, minimum, maximum) {
  if (raw === undefined || raw === null || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < minimum || value > maximum) return fallback
  return value
}

/**
 * Resolve numeric limits. Protocol constants win over fallbacks; env vars may
 * only tighten them (never exceed the protocol's own ceiling).
 */
export function resolveLimits(env = {}, protocol = {}) {
  const timing = protocol.TIMING ?? {}
  const ceiling = boundedInteger(protocol.MAX_VISITORS, FALLBACK_LIMITS.maxVisitors, 1, 64)
  const maxMessageBytes = boundedInteger(protocol.MAX_MESSAGE_BYTES, FALLBACK_LIMITS.maxMessageBytes, 256, 65_536)
  const idleCeiling = boundedInteger(timing.idleTimeoutMs, FALLBACK_LIMITS.idleTimeoutMs, 1_000, 3_600_000)
  const pendingTimeoutMs = boundedInteger(timing.pendingTimeoutMs, FALLBACK_LIMITS.pendingTimeoutMs, 1_000, 3_600_000)
  const maxVisitors = boundedInteger(env.MAX_VISITORS, ceiling, 1, ceiling)
  const roomCeiling = boundedInteger(protocol.LIMITS?.maxRooms, FALLBACK_LIMITS.maxRooms, 1, 16)
  const idleTimeoutMs = boundedInteger(env.IDLE_TIMEOUT_MS, idleCeiling, 1_000, idleCeiling)
  return {
    maxVisitors,
    maxSockets: maxVisitors + SOCKET_HEADROOM,
    maxConnectionsPerAddress: boundedInteger(
      env.MAX_CONNECTIONS_PER_ADDRESS,
      FALLBACK_LIMITS.maxConnectionsPerAddress,
      1,
      maxVisitors,
    ),
    idleTimeoutMs,
    // First sweep is due when an unanswered hello would expire.
    sweepAfterMs: Math.min(idleTimeoutMs, pendingTimeoutMs),
    maxMessageBytes,
    maxRooms: boundedInteger(env.MAX_ROOMS, roomCeiling, 1, roomCeiling),
  }
}

/**
 * Daily budget the rooms stop at. Env vars may only lower each allowance
 * (the load test uses a tiny one); BUDGET_WINDOW_MS shortens the "day" for
 * tests. Windows align to the epoch, so the default ends at UTC midnight.
 */
export function resolveBudget(env = {}) {
  const limit = (name, free) => {
    const ceiling = Math.floor(free * BUDGET_SAFETY)
    return boundedInteger(env[name], ceiling, 1, ceiling)
  }
  return {
    requests: limit('BUDGET_REQUESTS', FREE_DAILY_LIMITS.requests),
    workerRequests: limit('BUDGET_WORKER_REQUESTS', FREE_DAILY_LIMITS.workerRequests),
    gbSeconds: limit('BUDGET_GB_SECONDS', FREE_DAILY_LIMITS.gbSeconds),
    rowsRead: limit('BUDGET_ROWS_READ', FREE_DAILY_LIMITS.rowsRead),
    rowsWritten: limit('BUDGET_ROWS_WRITTEN', FREE_DAILY_LIMITS.rowsWritten),
    windowMs: boundedInteger(env.BUDGET_WINDOW_MS, DAY_MS, 10_000, DAY_MS),
    addressRequests: boundedInteger(env.ADDRESS_DAILY_REQUESTS, ADDRESS_REQUESTS, 1, ADDRESS_REQUESTS),
  }
}
