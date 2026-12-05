import { describe, expect, it } from 'vitest'
import { CLOSE_CODES } from '../src/config.js'
import { ADDRESS_HEADER, addressTag, defineMuseumRoom, exceedsBytes, keyedAddress } from '../src/museumRoomObject.js'
import { FakeSocket, createFakeRoom, createRuntime, createState, upgradeRequest } from './fakes.js'

const ADDRESS = '0123456789abcdef'
const PROTOCOL = { TIMING: { idleTimeoutMs: 5_000, pendingTimeoutMs: 2_000 }, MAX_MESSAGE_BYTES: 512 }

function setup({ existing = [], env = { MAX_VISITORS: '3' }, protocol = PROTOCOL, room: configure } = {}) {
  const rooms = []
  const runtime = createRuntime()
  const MuseumRoom = defineMuseumRoom({
    createRoom: (options) => {
      const room = createFakeRoom(options)
      configure?.(room)
      rooms.push(room)
      return room
    },
    protocol,
    runtime,
  })
  const state = createState(existing)
  const object = new MuseumRoom(state, env)
  return { MuseumRoom, object, state, runtime, room: rooms[0] }
}

const join = (object, address = ADDRESS) => object.fetch(upgradeRequest({ [ADDRESS_HEADER]: address }))
const address = (index) => index.toString(16).padStart(16, '0')

describe('helpers', () => {
  it('turns an address hash into a keyed 20-bit bucket, so a stored tag cannot be traced back to it', async () => {
    const key = () => crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const [first, second] = await Promise.all([key(), key()])
    const tag = await keyedAddress(first, ADDRESS)
    expect(tag).toMatch(/^[0-9a-f]{5}$/)
    expect(tag).not.toBe(ADDRESS)
    expect(await keyedAddress(first, ADDRESS)).toBe(tag)
    expect(await keyedAddress(first, address(1))).not.toBe(tag)
    expect(await keyedAddress(second, ADDRESS)).not.toBe(tag)
    expect(await keyedAddress(first, '10.0.0.1')).toBe('unknown')
  })

  it('accepts only the hashed address shape as a tag', () => {
    expect(addressTag('0a1b2')).toBe('a:0a1b2')
    expect(addressTag(ADDRESS)).toBe('a:unknown')
    expect(addressTag('10.0.0.1')).toBe('a:unknown')
    expect(addressTag(undefined)).toBe('a:unknown')
  })

  it('measures UTF-8 bytes only when the cheap bounds are inconclusive', () => {
    expect(exceedsBytes('abc', 2)).toBe(true)
    expect(exceedsBytes('abc', 9)).toBe(false)
    expect(exceedsBytes('ééé', 5)).toBe(true)
    expect(exceedsBytes('ééé', 6)).toBe(false)
  })
})

describe('MuseumRoom Durable Object', () => {
  it('passes the clock, tightened limits and a persist hook to the room core', () => {
    const { room, runtime, object } = setup({ env: { MAX_VISITORS: '2' } })
    expect(room.options.maxVisitors).toBe(2)
    expect(room.options.idleTimeoutMs).toBe(5_000)
    expect(object.limits.maxSockets).toBe(6)
    expect(typeof room.options.persist).toBe('function')
    runtime.clock.value = 42
    expect(room.options.now()).toBe(42)
  })

  it('rejects non-upgrade requests', async () => {
    const { object } = setup()
    expect((await object.fetch(new Request('https://room.test/room'))).status).toBe(426)
  })

  it('accepts with hibernation, tags the socket, records a pending attachment and arms the hello sweep', async () => {
    const { object, state, room, runtime } = setup()
    const response = await join(object)
    expect(response.status).toBe(101)
    const [client, server] = runtime.pairs[0]
    expect(response.webSocket).toBe(client)
    // The stored tag is the address hash re-keyed with this object's own
    // in-memory key, never the router's plain hash.
    const tag = state.sockets[0].tags[0]
    expect(tag).toMatch(/^a:[0-9a-f]{5}$/)
    expect(tag).not.toBe(`a:${ADDRESS}`)
    expect(state.sockets[0]).toEqual({ socket: server, tags: [tag] })
    expect(room.calls[0]).toEqual(['connect', undefined])
    expect(server.attachment).toEqual({ v: 1, tag, room: null })
    expect(state.storage.alarm).toBe(3_000)
    await join(object, address(1))
    expect(state.storage.alarm).toBe(3_000)
    state.storage.alarm = 99_000
    await join(object, address(2))
    expect(state.storage.alarm).toBe(3_000)
  })

  it('refuses with 4001 once the socket ceiling (visitors plus headroom) is reached', async () => {
    const { object, runtime } = setup()
    for (let index = 0; index < 7; index += 1) await join(object, address(index))
    expect(runtime.pairs.slice(0, 7).every(([, server]) => server.closed === null)).toBe(true)
    const response = await join(object, address(99))
    const [client, server] = runtime.pairs.at(-1)
    expect(response.webSocket).toBe(client)
    expect(server.accepted).toBe(true)
    expect(server.closed).toEqual({ code: CLOSE_CODES.full, reason: 'full' })
    expect(server.sent).toEqual([JSON.stringify({ type: 'full', maxVisitors: 3, rooms: 4 })])
    const single = setup({ env: { MAX_VISITORS: '1', MAX_ROOMS: '1' } })
    for (let index = 0; index < 6; index += 1) await join(single.object, address(index))
    expect(single.runtime.pairs.at(-1)[1].sent).toEqual([JSON.stringify({ type: 'full', maxVisitors: 1 })])
  })

  it('refuses with 4029 when one address exceeds its connection limit', async () => {
    const { object, runtime } = setup({ env: { MAX_CONNECTIONS_PER_ADDRESS: '1' } })
    await join(object)
    await join(object)
    expect(runtime.pairs.at(-1)[1].closed).toEqual({ code: CLOSE_CODES.addressLimit, reason: 'too many connections' })
    await join(object, 'not-a-hash')
    await join(object, undefined)
    expect(runtime.pairs.at(-1)[1].closed.code).toBe(CLOSE_CODES.addressLimit)
  })

  it('routes text frames to the room and stores snapshots the room persists', async () => {
    const { object, runtime, room } = setup()
    await join(object)
    const server = runtime.pairs[0][1]
    runtime.clock.value = 2_000
    await object.webSocketMessage(server, 'hello')
    expect(server.sent).toEqual([JSON.stringify({ type: 'welcome', id: 1 })])
    expect(server.attachment).toEqual({ v: 1, tag: server.attachment.tag, room: { id: 1, last: 2_000 } })
    expect(server.attachment.tag).toMatch(/^a:[0-9a-f]{5}$/)
    expect(room.calls).toContainEqual(['receive', 'hello'])
    await object.webSocketMessage(server, 'touch-stranger')
    expect(server.attachment.room.id).toBe(1)
  })

  it('closes binary and oversized frames without reaching the room', async () => {
    const { object, runtime, room } = setup()
    await join(object)
    await join(object, address(1))
    const [first, second] = runtime.pairs.map((pair) => pair[1])
    await object.webSocketMessage(first, new ArrayBuffer(4))
    expect(first.closed).toEqual({ code: CLOSE_CODES.unsupportedData, reason: 'text frames only' })
    await object.webSocketMessage(second, 'x'.repeat(513))
    expect(second.closed).toEqual({ code: CLOSE_CODES.tooLarge, reason: 'message too large' })
    expect(room.calls.filter(([name]) => name === 'receive')).toEqual([])
    expect(room.calls.filter(([name]) => name === 'disconnect')).toHaveLength(2)
  })

  it('tolerates sockets that went away mid-broadcast and room-initiated closes', async () => {
    const { object, runtime, room } = setup()
    await join(object)
    await join(object, address(1))
    const [first, second] = runtime.pairs.map((pair) => pair[1])
    second.throwOnSend = true
    await object.webSocketMessage(first, 'broadcast')
    expect(first.sent).toEqual(['echo'])
    first.throwOnClose = true
    await object.webSocketMessage(first, 'kick')
    expect(object.peers.has(first)).toBe(false)
    second.throwOnAttach = true
    await object.webSocketMessage(second, 'hello')
    expect(second.attachment.room).toBeNull()
    await object.webSocketClose(first, 1000, '', true)
    expect(room.calls.filter(([name]) => name === 'disconnect')).toHaveLength(0)
  })

  it('cleans up on close and error, acknowledging the close', async () => {
    const { object, runtime, room } = setup()
    await join(object)
    await join(object, address(1))
    const [first, second] = runtime.pairs.map((pair) => pair[1])
    await object.webSocketClose(first, 1001, 'bye', true)
    expect(first.closed).toEqual({ code: 1000, reason: 'closing' })
    await object.webSocketError(second, new Error('reset'))
    expect(room.calls.filter(([name]) => name === 'disconnect')).toHaveLength(2)
    expect(object.peers.size).toBe(0)
  })

  it('rebuilds membership from attachments after hibernation', async () => {
    const first = setup()
    await join(first.object)
    await join(first.object, address(1))
    await first.object.webSocketMessage(first.runtime.pairs[0][1], 'hello')
    const sockets = first.runtime.pairs.map(([, socket]) => Object.assign(socket, { tags: [socket.attachment.tag] }))
    const stale = Object.assign(new FakeSocket(), { attachment: { v: 0 } })
    const broken = Object.assign(new FakeSocket(), { throwOnDeserialize: true, throwOnClose: true })
    const odd = Object.assign(new FakeSocket(), { attachment: { v: 1, tag: 7, room: null } })

    const woken = setup({ existing: [...sockets, stale, broken, odd] })
    expect(woken.room.calls.filter(([name]) => name === 'restore')).toHaveLength(1)
    expect(woken.room.calls.filter(([name]) => name === 'connect')).toHaveLength(2)
    expect(woken.room.visitorCount).toBe(1)
    expect(stale.closed).toEqual({ code: CLOSE_CODES.stateLost, reason: 'session state lost' })
    await woken.object.webSocketMessage(sockets[0], 'hello')
    expect(sockets[0].sent.at(-1)).toBe(JSON.stringify({ type: 'welcome', id: 1 }))
    await woken.object.webSocketMessage(odd, 'hello')
    expect(odd.attachment.tag).toBe('a:unknown')
  })

  it('closes sockets whose snapshot the room refuses to restore', () => {
    const socket = Object.assign(new FakeSocket(), { attachment: { v: 1, tag: `a:${ADDRESS}`, room: { id: 4 } } })
    const { object } = setup({ existing: [socket], room: (room) => { room.restoreResult = false } })
    expect(socket.closed).toEqual({ code: CLOSE_CODES.stateLost, reason: 'session state lost' })
    expect(object.peers.size).toBe(0)
  })

  it('restores lazily when an unknown socket delivers a message and ignores unrecoverable ones', async () => {
    const { object, room } = setup()
    const late = Object.assign(new FakeSocket(), { attachment: { v: 1, tag: `a:${ADDRESS}`, room: { id: 9, last: 1 } } })
    await object.webSocketMessage(late, 'hello')
    expect(late.sent).toEqual([JSON.stringify({ type: 'welcome', id: 9 })])
    const lost = new FakeSocket()
    await object.webSocketMessage(lost, 'hello')
    expect(lost.closed.code).toBe(CLOSE_CODES.stateLost)
    expect(room.visitorCount).toBe(1)
    await object.webSocketClose(new FakeSocket(), 1000, '', true)
  })

  it('stores an untagged socket under the unknown address', () => {
    const { object } = setup()
    const socket = new FakeSocket()
    object.store(socket)
    expect(socket.attachment).toEqual({ v: 1, tag: 'a:unknown', room: null })
  })

  it('drops oversized room snapshots from the attachment instead of failing', async () => {
    const { object, runtime, room } = setup()
    room.pad = 'x'.repeat(2_000)
    await join(object)
    await object.webSocketMessage(runtime.pairs[0][1], 'hello')
    expect(runtime.pairs[0][1].attachment.room).toBeNull()
  })

  it('sweeps on alarm and re-arms only for a finite wake time', async () => {
    const { object, state, room, runtime } = setup()
    await join(object)
    runtime.clock.value = 7_000
    room.sweepResult = 12_000
    await object.alarm()
    expect(room.calls).toContainEqual(['sweep', 7_000])
    expect(state.storage.alarm).toBe(12_000)
    state.storage.alarm = null
    room.sweepResult = null
    await object.alarm()
    expect(state.storage.alarm).toBeNull()
  })

  it('uses the default Workers runtime bindings when none are injected', async () => {
    const created = []
    globalThis.WebSocketPair = class {
      constructor() {
        this[0] = new FakeSocket()
        this[1] = new FakeSocket()
        created.push(this)
      }
    }
    try {
      const MuseumRoom = defineMuseumRoom({ createRoom: createFakeRoom })
      const object = new MuseumRoom(createState(), {})
      expect(object.room.options.now()).toBeGreaterThan(0)
      await expect(object.fetch(upgradeRequest())).rejects.toThrow(RangeError)
      expect(created).toHaveLength(1)
    } finally {
      delete globalThis.WebSocketPair
    }
  })
})
