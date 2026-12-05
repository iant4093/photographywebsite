// Test doubles for the Workers runtime and the room core interface:
// createMuseumRoom({ now, maxVisitors, idleTimeoutMs }) ->
//   { connect, receive, disconnect, serialize, restore, sweep, visitorCount }

export function createFakeRoom(options) {
  const peers = new Map()
  let nextId = 1
  const send = (peer, text) => {
    try {
      peer.send(text)
    } catch {
      // Mirrors the real room: the host notices the close separately.
    }
  }
  const room = {
    options,
    calls: [],
    sweepResult: null,
    restoreResult: true,
    connect(peer, helloText) {
      room.calls.push(['connect', helloText])
      peers.set(peer, { id: null, last: options.now() })
    },
    receive(peer, text) {
      room.calls.push(['receive', text])
      const state = peers.get(peer)
      if (!state) return
      state.last = options.now()
      if (text === 'hello') {
        state.id = state.id ?? nextId++
        send(peer, JSON.stringify({ type: 'welcome', id: state.id }))
        options.persist?.(peer, room.serialize(peer))
      }
      if (text === 'broadcast') for (const other of peers.keys()) send(other, 'echo')
      if (text === 'kick') {
        peers.delete(peer)
        peer.close(4002, 'incompatible')
      }
      if (text === 'touch-stranger') options.persist?.({}, { id: 0 })
    },
    disconnect(peer) {
      room.calls.push(['disconnect'])
      peers.delete(peer)
    },
    serialize(peer) {
      const state = peers.get(peer)
      return state?.id ? { id: state.id, last: state.last, pad: room.pad } : null
    },
    restore(peer, attachment) {
      room.calls.push(['restore', attachment])
      if (!room.restoreResult) return false
      peers.set(peer, { id: attachment.id, last: attachment.last })
      return true
    },
    sweep(now) {
      room.calls.push(['sweep', now])
      return room.sweepResult
    },
    get visitorCount() {
      return [...peers.values()].filter((state) => state.id).length
    },
  }
  return room
}

export class FakeSocket {
  constructor() {
    this.sent = []
    this.closed = null
    this.accepted = false
    this.attachment = undefined
    this.throwOnSend = false
    this.throwOnClose = false
    this.throwOnAttach = false
    this.throwOnDeserialize = false
  }

  accept() {
    this.accepted = true
  }

  send(text) {
    if (this.throwOnSend) throw new Error('closed')
    this.sent.push(text)
  }

  close(code, reason) {
    if (this.throwOnClose) throw new Error('closed')
    this.closed = { code, reason }
  }

  serializeAttachment(value) {
    if (this.throwOnAttach) throw new Error('closed')
    this.attachment = structuredClone(value)
  }

  deserializeAttachment() {
    if (this.throwOnDeserialize) throw new Error('corrupt')
    return this.attachment === undefined ? null : structuredClone(this.attachment)
  }
}

export function createState(existing = []) {
  const sockets = existing.map((socket) => ({ socket, tags: socket.tags ?? [] }))
  const storage = {
    alarm: null,
    values: new Map(),
    writes: 0,
    setAlarm: async (at) => {
      storage.alarm = at
    },
    getAlarm: async () => storage.alarm,
    deleteAlarm: async () => {
      storage.alarm = null
    },
    delete: async (key) => {
      storage.writes += 1
      return storage.values.delete(key)
    },
    get: async (key) => structuredClone(storage.values.get(key)),
    put: async (key, value) => {
      storage.writes += 1
      storage.values.set(key, structuredClone(value))
    },
  }
  return {
    storage,
    sockets,
    acceptWebSocket(socket, tags = []) {
      socket.accepted = true
      sockets.push({ socket, tags })
    },
    getWebSockets(tag) {
      return sockets
        .filter((entry) => !entry.socket.closed && (tag === undefined || entry.tags.includes(tag)))
        .map((entry) => entry.socket)
    },
  }
}

export function createRuntime(clock = { value: 1_000 }) {
  const pairs = []
  return {
    clock,
    pairs,
    createPair() {
      const pair = [new FakeSocket(), new FakeSocket()]
      pairs.push(pair)
      return pair
    },
    upgrade(client, headers) {
      return { status: 101, webSocket: client, headers: new Headers(headers) }
    },
    now: () => clock.value,
  }
}

export function upgradeRequest(headers = {}) {
  return new Request('https://room.test/room', {
    headers: { upgrade: 'websocket', ...headers },
  })
}

// A MUSEUM_ROOM namespace whose instances are real adapter objects built by
// `create(name)`, so rooms reach the ledger instance through stub.fetch.
export function createNamespace(create) {
  const objects = new Map()
  const namespace = {
    calls: [],
    failing: null,
    objects,
    idFromName: (name) => `id:${name}`,
    get(id) {
      const name = id.slice(3)
      return {
        fetch: async (input, init) => {
          namespace.calls.push(name)
          if (namespace.failing) throw namespace.failing
          if (!objects.has(name)) objects.set(name, create(name))
          return objects.get(name).fetch(input instanceof Request ? input : new Request(input, init))
        },
      }
    },
  }
  return namespace
}
