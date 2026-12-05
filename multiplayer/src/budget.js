// Daily budget guard. The Workers Free plan never bills: past a daily
// allowance Cloudflare simply fails requests until 00:00 UTC. The guard stops
// first, at BUDGET_SAFETY of each allowance, so visitors get a clear "resting"
// message instead of broken sockets.
//
// Each room meters what it costs in memory and reports the totals to the
// ledger (the MuseumRoom instance named LEDGER_NAME) every `flushEvery`
// billed requests or FLUSH_MS, when it empties, and before it accepts a
// visitor after a quiet spell. The ledger adds reports up per window (a UTC
// day by default) and answers with the time the rooms rest until, if any.
// The allowances are per account, so one ledger covers every room.
//
// Abuse: reports also carry each address tag's share (see museumRoomObject.js
// for how tags are made), so no single network can spend more than
// `addressRequests` of the day, and each room's open sockets per tag, so the
// connection cap holds across rooms. The ledger keeps the day's random tag
// key; a new day gets a new key and the old one, with the day's counts, is
// deleted.

export const BILLING = Object.freeze({
  // Incoming WebSocket messages bill 20 to one request; outgoing ones are free.
  messagesPerRequest: 20,
  // Duration bills 128 MB per object while it handles an event. An object
  // eligible for hibernation is not billed while idle. Cloudflare's own
  // example assumes 10 ms per message; charge 25 ms, but never more than the
  // time since the previous event, so a busy room is billed its wall time.
  gbPerObject: 0.125,
  eventMs: 25,
})

// A socket closed for flooding costs its address this many requests on top
// of what it sent: a script that keeps reconnecting to flood hits its cap fast.
export const STRIKE_REQUESTS = 250
// The day's per-address counts are one storage row; keep it well under 128 KiB.
export const MAX_ADDRESSES = 3_000
// A room that stops reporting (evicted without a final report) stops counting.
const LIVE_MS = 180_000

const METRICS = Object.freeze(['requests', 'workerRequests', 'gbSeconds', 'rowsRead', 'rowsWritten'])
const empty = () => ({ ...Object.fromEntries(METRICS.map((name) => [name, 0])), addresses: {} })
const amount = (value) => (Number.isFinite(value) && value > 0 ? value : 0)
const TAG = /^a:[0-9a-f]{5}$/

function addTo(map, tag, value) {
  if (!TAG.test(String(tag)) || !amount(value)) return
  map[tag] = (map[tag] ?? 0) + amount(value)
}

export function createUsageMeter() {
  let pending = empty()
  let lastEventAt = -Infinity
  const meter = {
    get pending() {
      return pending
    },
    // Any invocation of the object: duration, plus `requests` billed requests
    // (charged to `tag` too when it came from a visitor).
    event(now, requests = 1, tag = null) {
      pending.requests += requests
      pending.gbSeconds += Math.max(0, Math.min(BILLING.eventMs, now - lastEventAt)) / 1000 * BILLING.gbPerObject
      lastEventAt = Math.max(lastEventAt, now)
      if (tag) addTo(pending.addresses, tag, requests)
    },
    message(now, tag = null) {
      meter.event(now, 1 / BILLING.messagesPerRequest, tag)
    },
    // A WebSocket upgrade costs a Worker request and a Durable Object request.
    upgrade(now, tag = null) {
      meter.event(now, 1, tag)
      pending.workerRequests += 1
    },
    strike(tag) {
      addTo(pending.addresses, tag, STRIKE_REQUESTS)
    },
    reads(rows = 1) {
      pending.rowsRead += rows
    },
    writes(rows = 1) {
      pending.rowsWritten += rows
    },
    take() {
      const usage = pending
      pending = empty()
      return usage
    },
    // Puts back a report the ledger never received.
    restore(usage) {
      for (const name of METRICS) pending[name] += usage[name]
      for (const [tag, value] of Object.entries(usage.addresses)) addTo(pending.addresses, tag, value)
    },
  }
  return meter
}

function randomKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function createLedger({ storage, limits, now }) {
  let totals = null
  // Open sockets per tag, per room, as each room last reported. Memory only:
  // after an eviction the rooms' next reports (within a minute) rebuild it.
  const live = new Map()

  async function load(time) {
    const window = Math.floor(time / limits.windowMs)
    let reads = 0
    if (!totals) {
      const saved = await storage.get('ledger')
      totals = saved && typeof saved === 'object' ? { ...empty(), ...saved } : null
      reads = 1
    }
    let fresh = false
    if (totals?.window !== window || typeof totals.key !== 'string') {
      // A new day: new tag key, fresh counts. The old key is overwritten below.
      totals = { window, ...empty(), key: randomKey() }
      fresh = true
    }
    totals.rowsRead += reads
    return fresh
  }

  function restingUntil(time) {
    const over = METRICS.some((name) => totals[name] >= limits[name])
    const until = (totals.window + 1) * limits.windowMs
    return over && until > time ? until : 0
  }

  // Keeps the day's per-address row bounded: the smallest counts go first.
  function trimAddresses() {
    const entries = Object.entries(totals.addresses)
    if (entries.length <= MAX_ADDRESSES) return
    entries.sort((a, b) => b[1] - a[1])
    totals.addresses = Object.fromEntries(entries.slice(0, MAX_ADDRESSES))
  }

  function connections(time) {
    const counts = {}
    for (const [room, entry] of live) {
      if (time - entry.at > LIVE_MS) {
        live.delete(room)
        continue
      }
      for (const [tag, count] of Object.entries(entry.sockets)) counts[tag] = (counts[tag] ?? 0) + count
    }
    return counts
  }

  return {
    async report(usage = {}) {
      const time = now()
      const fresh = await load(time)
      for (const name of METRICS) totals[name] += amount(usage[name])
      for (const [tag, value] of Object.entries(usage.addresses ?? {})) addTo(totals.addresses, tag, value)
      trimAddresses()
      if (typeof usage.room === 'string' && usage.room) {
        const sockets = {}
        for (const [tag, count] of Object.entries(usage.sockets ?? {})) {
          if (TAG.test(tag) && Number.isSafeInteger(count) && count > 0) sockets[tag] = count
        }
        if (Object.keys(sockets).length) live.set(usage.room, { at: time, sockets })
        else live.delete(usage.room)
      }
      // This report is itself a request, an event and a row write (two on a
      // new day, which also schedules the old key's deletion).
      totals.requests += 1
      totals.gbSeconds += BILLING.eventMs / 1000 * BILLING.gbPerObject
      totals.rowsWritten += fresh ? 2 : 1
      await storage.put('ledger', totals)
      const until = (totals.window + 1) * limits.windowMs
      if (fresh) await storage.setAlarm(until)
      return {
        restingUntil: restingUntil(time),
        window: totals.window,
        key: totals.key,
        // Tags over their own share, rested until the day ends.
        limited: Object.entries(totals.addresses).filter(([, value]) => value >= limits.addressRequests).map(([tag]) => tag),
        limitedUntil: until,
        connections: connections(time),
      }
    },
    // The day ended: delete its key and counts. Nothing is scheduled after.
    async expire() {
      const time = now()
      const saved = totals ?? await storage.get('ledger')
      if (!saved || typeof saved !== 'object') return false
      if (Math.floor(time / limits.windowMs) === saved.window) {
        await storage.setAlarm((saved.window + 1) * limits.windowMs)
        return true
      }
      await storage.delete('ledger')
      totals = null
      return true
    },
    get totals() {
      return totals
    },
  }
}
