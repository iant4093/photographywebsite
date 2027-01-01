// The status desk: the MuseumRoom instance named STATUS_NAME. It hosts no
// visitors. The onion server keeps one connection open to it and sends a
// report every few minutes, and at once when an administrator asks. The admin
// dashboard connects to it to read the newest report and to ask.
//
// The server makes its own random key, so nobody ever handles one. Only its
// SHA-256 is kept here. A key the desk doesn't know waits until an
// administrator lets that server in, with one button on the dashboard.
//
// Everything hibernates: no timers and no alarm, so an idle desk costs nothing.
// A report is one message and one row written.

import { createAdminCheck } from './adminToken.js'
import { STATUS_SERVER_PATH } from './config.js'

export const PLACE_HEADER = 'x-status-place'
export const CODES = Object.freeze({ replaced: 4000, signIn: 4401, taken: 4403, busy: 4429 })
// Reports come every 5 minutes. Older than this, the server has gone quiet
// and another one may ask to take its place.
export const QUIET_MS = 15 * 60_000
const ASK_AGAIN_MS = 10_000
const MAX_MESSAGE = 20_000
const MAX_VIEWERS = 20
const MAX_WAITING = 3
const KEY = /^Bearer ([A-Za-z0-9_-]{43,86})$/
const REASONS = ['no_answer', 'wrong_answer', 'pages', 'limit', 'checker', 'no_address']

const defaultRuntime = {
  createPair: () => {
    const pair = new WebSocketPair()
    return [pair[0], pair[1]]
  },
  upgrade: (client) => new Response(null, { status: 101, webSocket: client }),
  now: () => Date.now(),
  // Answers the dashboard's keep-alive without waking the desk.
  autoRespond: (ctx) => {
    if (typeof WebSocketRequestResponsePair === 'function') ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"alive"}', '{"type":"alive"}'))
  },
}

async function sha256(text) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const whole = (value, most) => (Number.isSafeInteger(value) && value >= 0 && value <= most ? value : null)

// Only these fields, whatever a server sends.
export function cleanReport(message, at) {
  const up = message.up === true || message.up === false ? message.up : null
  return {
    at,
    up,
    reason: up !== true && REASONS.includes(message.reason) ? message.reason : null,
    ms: whole(message.ms, 600_000),
    albums: whole(message.albums, 1_000_000),
  }
}

function send(socket, message) {
  try {
    socket.send(JSON.stringify(message))
  } catch {
    // Already closed.
  }
}

function close(socket, code, reason) {
  try {
    socket.close(code, reason)
  } catch {
    // Already closed.
  }
}

export class StatusDesk {
  constructor(ctx, env = {}, runtime = {}) {
    this.platform = { ...defaultRuntime, ...runtime }
    this.ctx = ctx
    this.adminUntil = this.platform.adminUntil
      ?? createAdminCheck({ issuer: env.COGNITO_ISSUER, clientId: env.COGNITO_CLIENT_ID, now: this.platform.now })
    this.platform.autoRespond(ctx)
  }

  async load() {
    this.desk ??= { server: null, report: null, askedAt: 0, ...await this.ctx.storage.get('desk') }
    return this.desk
  }

  save() {
    return this.ctx.storage.put('desk', this.desk)
  }

  // Open connections with one role: server, waiting, viewer, or new (not signed in yet).
  who(role, except = null) {
    return this.ctx.getWebSockets().filter((socket) => socket !== except)
      .map((socket) => ({ socket, ...socket.deserializeAttachment() })).filter((entry) => entry.role === role)
  }

  async fetch(request) {
    if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket upgrade.', { status: 426 })
    }
    const now = this.platform.now()
    const isServer = new URL(request.url).pathname === STATUS_SERVER_PATH
    if (!isServer) return this.accept({ role: 'new', since: now }, MAX_VIEWERS)

    const key = KEY.exec(request.headers.get('authorization') || '')
    if (!key) return new Response('Missing key.', { status: 401 })
    const [hash, desk] = [await sha256(key[1]), await this.load()]
    const known = desk.server?.hash === hash
    if (!known && desk.server && now - (desk.report?.at ?? 0) < QUIET_MS) return this.refuse(CODES.taken, 'another server is reporting')
    for (const entry of [...this.who('server'), ...this.who('waiting')]) {
      if (entry.hash === hash) close(entry.socket, CODES.replaced, 'replaced')
    }
    const attachment = { role: known ? 'server' : 'waiting', hash, since: now, place: (request.headers.get(PLACE_HEADER) || '').slice(0, 80) }
    const response = this.accept(attachment, known ? Infinity : MAX_WAITING)
    if (known) send(this.accepted, { type: 'check' })
    this.tell()
    return response
  }

  // Keeps fewer than `most` connections of a role: the oldest ones make room.
  makeRoom(role, most) {
    const held = this.who(role).sort((a, b) => a.since - b.since)
    for (const { socket } of held.slice(0, Math.max(0, held.length - most + 1))) close(socket, CODES.busy, 'busy')
  }

  accept(attachment, most) {
    this.makeRoom(attachment.role, most)
    const [client, server] = this.platform.createPair()
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment(attachment)
    this.accepted = server
    return this.platform.upgrade(client)
  }

  refuse(code, reason) {
    const [client, server] = this.platform.createPair()
    server.accept()
    server.close(code, reason)
    return this.platform.upgrade(client)
  }

  async webSocketMessage(socket, text) {
    let message = null
    try {
      if (typeof text === 'string' && text.length <= MAX_MESSAGE) message = JSON.parse(text)
    } catch {
      // Not ours.
    }
    const from = socket.deserializeAttachment()
    if (!message || typeof message !== 'object') return
    if (from?.role === 'server') {
      if (message.type !== 'report') return
      const desk = await this.load()
      desk.report = cleanReport(message, this.platform.now())
      desk.askedAt = 0
      await this.save()
      this.tell()
    } else if (from?.role === 'new') {
      const until = message.type === 'sign-in' ? await this.adminUntil(message.token) : 0
      if (!until) {
        close(socket, CODES.signIn, 'sign in')
        return
      }
      this.makeRoom('viewer', MAX_VIEWERS)
      socket.serializeAttachment({ role: 'viewer', since: from.since, until })
      await this.load()
      this.tell([{ socket }])
    } else if (from?.role === 'viewer') {
      if (from.until <= this.platform.now()) close(socket, CODES.signIn, 'sign in')
      else if (message.type === 'check') await this.ask()
      else if (message.type === 'let-in') await this.letIn(message.id)
    }
  }

  async ask() {
    const [desk, now] = [await this.load(), this.platform.now()]
    if (now - desk.askedAt < ASK_AGAIN_MS) return
    // Kept, so a server that reconnects a moment later still counts as asked.
    desk.askedAt = now
    await this.save()
    for (const { socket } of this.who('server')) send(socket, { type: 'check' })
    this.tell()
  }

  async letIn(id) {
    const chosen = this.who('waiting').find((entry) => entry.hash.slice(0, 16) === id)
    if (!chosen) return
    const desk = await this.load()
    for (const { socket } of this.who('server')) close(socket, CODES.taken, 'another server was let in')
    const { socket, hash, since, place } = chosen
    socket.serializeAttachment({ role: 'server', hash, since, place })
    Object.assign(desk, { server: { hash }, report: null, askedAt: this.platform.now() })
    await this.save()
    send(socket, { type: 'check' })
    this.tell()
  }

  async webSocketClose(socket) {
    const from = socket.deserializeAttachment()
    close(socket, 1000, 'closing')
    if (from?.role !== 'server' && from?.role !== 'waiting') return
    await this.load()
    this.tell(undefined, socket)
  }

  webSocketError(socket) {
    return this.webSocketClose(socket)
  }

  async alarm() {}

  // Sends viewers the whole picture, with the desk's own clock so a wrong one on their side doesn't matter.
  tell(viewers = this.who('viewer'), gone = null) {
    const { server, report, askedAt } = this.desk
    const now = this.platform.now()
    const message = {
      type: 'status',
      now,
      known: Boolean(server),
      connected: this.who('server', gone).length > 0,
      report,
      askedAt: askedAt || null,
      waiting: this.who('waiting', gone).map(({ hash, place, since }) => ({ id: hash.slice(0, 16), place, since })),
    }
    for (const { socket, until } of viewers) {
      if (until <= now) close(socket, CODES.signIn, 'sign in')
      else send(socket, message)
    }
  }
}
