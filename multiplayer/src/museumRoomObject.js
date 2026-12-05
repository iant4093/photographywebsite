// Durable Object adapter between the Cloudflare WebSocket Hibernation API and
// the platform-neutral room core in src/multiplayer/room.js.
//
// The Durable Object may be evicted from memory while sockets stay open. Each
// socket therefore carries a small serialized attachment: the room core's own
// restorable snapshot (delivered through its `persist` callback) plus the
// client-address tag. The constructor rebuilds the room from every open
// socket when the object wakes again.
//
// Address tags. The per-address limits need a tag that is the same in every
// room and across evictions for one UTC day, yet says nothing about the IP:
//   tag = first 20 bits of HMAC-SHA-256(day key, router's address hash)
// The day key is 32 random bytes the ledger creates for each day and deletes
// when the day ends; rooms fetch it with their reports and keep it in memory.
// 20 bits make about a million buckets: rooms of a dozen visitors almost
// never share one, yet each tag stands for roughly 4,000 IPv4 addresses, so
// even someone holding all of storage and that day's key could not recover
// an address from a tag. Without an answer from the ledger, a room falls
// back to a key that lives only in its own memory, as before.
//
// Budget: every room meters its own cost and reports it to the ledger
// instance (budget.js). When the ledger says the free day is nearly used up,
// the room tells each visitor it is resting until the next window, closes
// them with 4013, and refuses upgrades until then. Nothing here keeps the
// object awake: no timers, and with no sockets left the sweep alarm is
// cleared, so an empty room hibernates and is then evicted.

import { createLedger, createUsageMeter } from './budget.js'
import { CLOSE_CODES, LEDGER_NAME, LEDGER_PATH, LIMITED_HEADER, RESTING_HEADER, resolveBudget, resolveLimits } from './config.js'

export const ADDRESS_HEADER = 'x-museum-address'
const ADDRESS_PATTERN = /^[0-9a-f]{16}$/
const TAG_PATTERN = /^[0-9a-f]{5}$/
const KEY_PATTERN = /^[0-9a-f]{64}$/
const ATTACHMENT_VERSION = 1
// serializeAttachment() rejects values above 2 KiB once structured-cloned.
const MAX_ATTACHMENT_CHARS = 1_900
// A room asks the ledger before admitting a visitor if it has not heard
// from it this long, and reports its usage at least this often while busy.
const LEDGER_CHECK_MS = 60_000
const FLUSH_MS = 60_000

const defaultRuntime = {
  createPair: () => {
    const pair = new WebSocketPair()
    return [pair[0], pair[1]]
  },
  upgrade: (client, headers) => new Response(null, { status: 101, webSocket: client, headers }),
  now: () => Date.now(),
  // Answers a quiet client's keep-alive without waking the object.
  autoRespond: (ctx, text) => {
    if (typeof WebSocketRequestResponsePair === 'function') ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(text, text))
  },
}

export function addressTag(bucket) {
  return `a:${TAG_PATTERN.test(String(bucket ?? '')) ? bucket : 'unknown'}`
}

// The 20-bit bucket of a router address hash under `key` (see above).
export async function keyedAddress(key, address) {
  if (!ADDRESS_PATTERN.test(String(address ?? ''))) return 'unknown'
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(address)))
  return Array.from(mac.slice(0, 3), (byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 5)
}

function importKey(hex) {
  const bytes = new Uint8Array(hex.match(/../g).map((pair) => Number.parseInt(pair, 16)))
  return crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
}

export function exceedsBytes(text, maximum) {
  // UTF-8 needs at least one and at most three bytes per UTF-16 code unit.
  if (text.length > maximum) return true
  if (text.length * 3 <= maximum) return false
  return new TextEncoder().encode(text).byteLength > maximum
}

function closeQuietly(socket, code, reason) {
  try {
    socket.close(code, reason)
  } catch {
    // Already closed.
  }
}

/**
 * Build the Durable Object class. `createRoom` and `protocol` are injected so
 * unit tests can run against a fake room and the Worker entry binds the real
 * core without any Workers-only import in this module.
 */
export function defineMuseumRoom({ createRoom, protocol = {}, runtime = {} }) {
  const platform = { ...defaultRuntime, ...runtime }
  const codes = { ...CLOSE_CODES, ...(protocol.CLOSE_CODES ?? {}) }

  return class MuseumRoom {
    constructor(ctx, env = {}) {
      this.ctx = ctx
      this.env = env
      this.limits = resolveLimits(env, protocol)
      this.budget = resolveBudget(env)
      // About 50 reports per window at a tiny test budget, every 50 billed requests (1,000 messages) at the real one.
      this.flushEvery = Math.max(1, Math.min(50, Math.floor(this.budget.requests / 50)))
      this.meter = createUsageMeter()
      this.restingUntil = 0
      this.checkedAt = -Infinity
      this.flushing = null
      // The ledger's tag key for the day, tags over their own daily share
      // (until the day ends), and open sockets per tag in the other rooms.
      this.dayKey = null
      this.limited = new Map()
      this.elsewhere = {}
      this.roomId = ctx.id?.toString?.() ?? crypto.randomUUID()
      this.peers = new Map()
      this.sockets = new Map()
      this.tags = new Map()
      this.room = createRoom({
        now: platform.now,
        maxVisitors: this.limits.maxVisitors,
        rooms: this.limits.maxRooms,
        idleTimeoutMs: this.limits.idleTimeoutMs,
        persist: (peer, snapshot) => {
          const socket = this.sockets.get(peer)
          if (socket) this.store(socket, snapshot)
        },
      })
      // A visitor alone in the room goes quiet and only sends protocol.ALIVE_TEXT
      // now and then; the runtime answers it while this object stays hibernated.
      if (protocol.ALIVE_TEXT) platform.autoRespond(this.ctx, protocol.ALIVE_TEXT)
      // Waking from hibernation: rebuild room membership from attachments.
      for (const socket of this.ctx.getWebSockets()) this.restore(socket)
    }

    async fetch(request) {
      // Only rooms send this (the router forwards /room upgrades alone), and
      // only to the ledger instance.
      if (new URL(request.url).pathname === LEDGER_PATH) return this.report(request)
      if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') {
        return new Response('Expected a WebSocket upgrade.', { status: 426 })
      }
      // Another room may have used up the day while this one was idle, and
      // a new day needs the ledger's new tag key.
      const now = platform.now()
      if (now - this.checkedAt >= LEDGER_CHECK_MS || this.dayKey?.window !== this.windowOf(now)) await this.flush()
      if (this.restingUntil > platform.now()) {
        this.meter.upgrade(platform.now())
        const until = this.restingUntil
        return this.refuse(codes.resting, 'resting', { type: 'resting', until }, { [RESTING_HEADER]: String(until) })
      }
      this.restingUntil = 0
      // No await between the cap checks and acceptWebSocket, so concurrent
      // upgrades cannot both slip under a cap.
      const tag = await this.tagFor(request.headers.get(ADDRESS_HEADER))
      this.meter.upgrade(platform.now(), tag)
      if (this.limited.get(tag) > platform.now()) {
        const until = this.limited.get(tag)
        return this.refuse(codes.limited, 'limited', { type: 'resting', until, reason: 'address' }, { [LIMITED_HEADER]: String(until) })
      }
      if (this.ctx.getWebSockets().length >= this.limits.maxSockets) {
        // Say how many rooms there are, so the client walks on to the next.
        const { maxVisitors, maxRooms } = this.limits
        return this.refuse(codes.full, 'full', { type: 'full', maxVisitors, ...(maxRooms > 1 ? { rooms: maxRooms } : {}) })
      }
      // The cap counts this address's sockets in every room, as the ledger last heard.
      const here = this.ctx.getWebSockets(tag).length
      if (here + (this.elsewhere[tag] ?? 0) >= this.limits.maxConnectionsPerAddress) {
        return this.refuse(codes.addressLimit, 'too many connections')
      }
      const [client, server] = platform.createPair()
      this.ctx.acceptWebSocket(server, [tag])
      this.settled = false
      this.tags.set(server, tag)
      const peer = this.peerFor(server)
      this.store(server, null)
      this.room.connect(peer)
      await this.ensureAlarm()
      // A second socket from one address: tell the ledger now, so the other
      // rooms see it at once and an address cannot fill every room at once.
      if (here + (this.elsewhere[tag] ?? 0) > 0 && tag !== addressTag()) await this.flush()
      return platform.upgrade(client)
    }

    async webSocketMessage(socket, message) {
      const now = platform.now()
      this.meter.message(now, this.tags.get(socket))
      const peer = this.peers.get(socket) ?? this.restore(socket)
      if (peer) {
        if (typeof message !== 'string') this.evict(socket, codes.unsupportedData, 'text frames only')
        else if (exceedsBytes(message, this.limits.maxMessageBytes)) this.evict(socket, codes.tooLarge, 'message too large')
        else this.room.receive(peer, message)
      }
      if (this.meter.pending.requests >= this.flushEvery || now - this.checkedAt >= FLUSH_MS) await this.flush()
      await this.settle()
    }

    async webSocketClose(socket) {
      this.meter.event(platform.now(), 0)
      this.forget(socket)
      // Complete the closing handshake; harmless if the runtime already did.
      closeQuietly(socket, 1000, 'closing')
      await this.settle()
    }

    async webSocketError(socket) {
      this.meter.event(platform.now(), 0)
      this.forget(socket)
      await this.settle()
    }

    async alarm() {
      const now = platform.now()
      this.meter.event(now)
      // The ledger's only alarm deletes the day's key and counts at its end.
      if (!this.peers.size) {
        this.ledgerBook ??= createLedger({ storage: this.ctx.storage, limits: this.budget, now: platform.now })
        this.meter.reads()
        if (await this.ledgerBook.expire()) return
      }
      // Keep-alives answered while hibernated still prove a visitor is there.
      for (const [socket, peer] of this.peers) {
        const answered = this.ctx.getWebSocketAutoResponseTimestamp?.(socket)
        if (answered) this.room.touch?.(peer, answered.getTime())
      }
      const next = this.room.sweep(now)
      if (Number.isFinite(next)) {
        await this.ctx.storage.setAlarm(next)
        this.meter.writes()
      }
      if (now - this.checkedAt >= FLUSH_MS) await this.flush()
      await this.settle()
    }

    async ensureAlarm() {
      // A new socket must be swept by its hello deadline even if the next
      // idle sweep was scheduled further out.
      const due = platform.now() + this.limits.sweepAfterMs
      const current = await this.ctx.storage.getAlarm()
      this.meter.reads()
      if (current === null || current > due) {
        await this.ctx.storage.setAlarm(due)
        this.meter.writes()
      }
    }

    // The room just emptied: report what this wake cost and clear the sweep,
    // leaving nothing scheduled, so the object can hibernate and be evicted.
    async settle() {
      if (this.peers.size || this.settled) return
      this.settled = true
      await this.ctx.storage.deleteAlarm()
      this.meter.writes()
      await this.flush()
    }

    ledger() {
      const namespace = this.env.MUSEUM_ROOM
      return namespace ? namespace.get(namespace.idFromName(LEDGER_NAME)) : null
    }

    // Sends the metered usage to the ledger and rests if it says so. Fails
    // open: without an answer the room keeps going (the free plan cannot
    // bill, it can only refuse), and the usage is reported next time.
    // A flush asked for while one is in flight runs once more after it, so
    // sockets accepted meanwhile are reported too.
    flush() {
      if (this.flushing) {
        this.flushAgain = true
        return this.flushing
      }
      this.flushing = (async () => {
        do {
          this.flushAgain = false
          await this.sendUsage()
        } while (this.flushAgain)
      })().finally(() => {
        this.flushing = null
      })
      return this.flushing
    }

    windowOf(time) {
      return Math.floor(time / this.budget.windowMs)
    }

    async tagFor(address) {
      // Without the ledger's key, one that lives only in this object's memory.
      this.fallbackKey ??= crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      const key = this.dayKey?.window === this.windowOf(platform.now()) ? this.dayKey.key : await this.fallbackKey
      return addressTag(await keyedAddress(key, address))
    }

    // Open sockets per tag in this room, for the cross-room connection cap.
    socketCounts() {
      const counts = {}
      for (const tag of this.tags.values()) counts[tag] = (counts[tag] ?? 0) + 1
      return counts
    }

    async sendUsage() {
      const stub = this.ledger()
      const usage = this.meter.take()
      const sockets = this.socketCounts()
      try {
        if (!stub) throw new Error('no ledger binding')
        const response = await stub.fetch(`https://ledger.internal${LEDGER_PATH}`,
          { method: 'POST', body: JSON.stringify({ ...usage, room: this.roomId, sockets }) })
        const answer = await response.json()
        if (KEY_PATTERN.test(String(answer.key)) && answer.key !== this.dayKey?.hex) {
          this.dayKey = { window: answer.window, hex: answer.key, key: await importKey(answer.key) }
        }
        this.limited = new Map((Array.isArray(answer.limited) ? answer.limited : []).map((tag) => [tag, answer.limitedUntil]))
        this.elsewhere = {}
        for (const [tag, count] of Object.entries(answer.connections ?? {})) {
          const others = count - (sockets[tag] ?? 0)
          if (others > 0) this.elsewhere[tag] = others
        }
        if (answer.restingUntil > platform.now()) this.rest(answer.restingUntil)
        else this.enforce()
      } catch {
        this.meter.restore(usage)
      }
      this.checkedAt = platform.now()
    }

    // Lets go of sockets whose address used its daily share, and of the newest
    // ones of an address with too many open across rooms.
    enforce() {
      const now = platform.now()
      const counts = this.socketCounts()
      for (const [tag, count] of Object.entries(counts)) {
        const until = this.limited.get(tag)
        const excess = until > now ? count : count + (this.elsewhere[tag] ?? 0) - this.limits.maxConnectionsPerAddress
        if (excess <= 0) continue
        const sockets = [...this.tags].filter(([, socketTag]) => socketTag === tag).map(([socket]) => socket).slice(-excess)
        for (const socket of sockets) {
          if (until > now) {
            try {
              socket.send(JSON.stringify({ type: 'resting', until, reason: 'address' }))
            } catch {
              // Already closed.
            }
            this.evict(socket, codes.limited, 'limited')
          } else this.evict(socket, codes.addressLimit, 'too many connections')
        }
      }
    }

    // The free day is nearly used up: tell everyone why and let them go.
    rest(until) {
      this.restingUntil = until
      const text = JSON.stringify({ type: 'resting', until })
      for (const socket of this.ctx.getWebSockets()) {
        try {
          socket.send(text)
        } catch {
          // Already closed.
        }
        this.evict(socket, codes.resting, 'resting')
      }
    }

    // Ledger instance only: add a room's report to the day and answer.
    async report(request) {
      this.meter.event(platform.now())
      this.ledgerBook ??= createLedger({ storage: this.ctx.storage, limits: this.budget, now: platform.now })
      let usage = {}
      try {
        usage = await request.json()
      } catch {
        // An empty or malformed report adds nothing.
      }
      return Response.json(await this.ledgerBook.report(usage))
    }

    refuse(code, reason, message = null, headers = undefined) {
      const [client, server] = platform.createPair()
      server.accept()
      if (message) server.send(JSON.stringify(message))
      server.close(code, reason)
      return platform.upgrade(client, headers)
    }

    peerFor(socket) {
      const peer = {
        send(text) {
          socket.send(text)
        },
        // The room has already removed the peer whenever it closes one.
        close: (code, reason) => {
          // Flooding counts against the address's daily share.
          if (code === codes.rateLimited) this.meter.strike(this.tags.get(socket))
          this.release(socket)
          closeQuietly(socket, code, reason)
        },
      }
      this.peers.set(socket, peer)
      this.sockets.set(peer, socket)
      return peer
    }

    restore(socket) {
      let attachment
      try {
        attachment = socket.deserializeAttachment()
      } catch {
        attachment = null
      }
      if (!attachment || attachment.v !== ATTACHMENT_VERSION) {
        closeQuietly(socket, codes.stateLost, 'session state lost')
        return null
      }
      this.tags.set(socket, typeof attachment.tag === 'string' ? attachment.tag : addressTag())
      const peer = this.peerFor(socket)
      if (attachment.room == null) {
        // Hibernated before its hello: it starts a fresh hello window.
        this.room.connect(peer)
      } else if (this.room.restore(peer, attachment.room) === false) {
        this.release(socket)
        closeQuietly(socket, codes.stateLost, 'session state lost')
        return null
      }
      return peer
    }

    store(socket, snapshot) {
      const attachment = { v: ATTACHMENT_VERSION, tag: this.tags.get(socket) ?? addressTag(), room: snapshot ?? null }
      try {
        if (JSON.stringify(attachment).length > MAX_ATTACHMENT_CHARS) attachment.room = null
        socket.serializeAttachment(attachment)
      } catch {
        // A closed socket cannot carry an attachment; the close handler cleans up.
      }
    }

    evict(socket, code, reason) {
      this.forget(socket)
      closeQuietly(socket, code, reason)
    }

    release(socket) {
      const peer = this.peers.get(socket)
      if (!peer) return null
      this.peers.delete(socket)
      this.sockets.delete(peer)
      this.tags.delete(socket)
      return peer
    }

    forget(socket) {
      const peer = this.release(socket)
      if (peer) this.room.disconnect(peer)
    }
  }
}
