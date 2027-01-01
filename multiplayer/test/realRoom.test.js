// Integration: the Durable Object adapter driving the real shared room core
// (src/multiplayer/room.js) through hibernation-shaped fakes.
import { describe, expect, it } from 'vitest'
import { createMuseumRoom } from '../../src/multiplayer/room.js'
import * as protocol from '../../src/multiplayer/protocol.js'
import worker, { MuseumRoom as ExportedRoom } from '../src/worker.js'
import { ADDRESS_HEADER, defineMuseumRoom } from '../src/museumRoomObject.js'
import { createRuntime, createState, upgradeRequest } from './fakes.js'

const hello = (version = protocol.PROTOCOL_VERSION, extra = {}) => JSON.stringify({ type: 'hello', version, ...extra })
const messages = (socket) => socket.sent.map((text) => JSON.parse(text))

function boot(existing = [], env = {}) {
  const runtime = createRuntime({ value: 1_000_000 })
  const Room = defineMuseumRoom({ createRoom: createMuseumRoom, protocol, runtime })
  const state = createState(existing)
  return { object: new Room(state, env), state, runtime }
}

async function connect(context, address) {
  await context.object.fetch(upgradeRequest({ [ADDRESS_HEADER]: address }))
  return context.runtime.pairs.at(-1)[1]
}

// What the admin dashboard does: connect, ask once without a hello, and leave.
async function dashboardCheck(context) {
  const socket = await connect(context, '00000000000000ff')
  await context.object.webSocketMessage(socket, JSON.stringify({ type: 'ping', n: 1, t: 1 }))
  const answer = messages(socket)
  context.state.sockets.splice(context.state.sockets.findIndex((entry) => entry.socket === socket), 1)
  await context.object.webSocketClose(socket)
  return answer
}

describe('the dashboard check', () => {
  it('wakes an empty room, hears that nobody is in, and lets it sleep again', async () => {
    const context = boot()
    expect(await dashboardCheck(context)).toEqual([{ type: 'presence', here: 0 }])
    expect(context.state.storage.alarm).toBeNull()
    expect(context.object.peers.size).toBe(0)
  })

  it('wakes a room asleep with one quiet visitor, who notices nothing and stays', async () => {
    const first = boot()
    const visitor = await connect(first, '00000000000000ad')
    await first.object.webSocketMessage(visitor, hello())
    visitor.tags = [visitor.attachment.tag]
    visitor.sent = []
    const woken = boot([visitor])
    woken.runtime.clock.value += 120_000
    expect(await dashboardCheck(woken)).toEqual([{ type: 'presence', here: 1 }])
    woken.runtime.clock.value += 10_000
    await woken.object.alarm()
    expect(visitor.sent).toEqual([])
    expect(visitor.closed).toBeNull()
    expect(woken.object.room.visitorCount).toBe(1)
  })

  it('counts two visitors and tells neither about it', async () => {
    const context = boot()
    const visitors = [await connect(context, '00000000000000a1'), await connect(context, '00000000000000a2')]
    for (const visitor of visitors) await context.object.webSocketMessage(visitor, hello())
    for (const visitor of visitors) visitor.sent = []
    expect(await dashboardCheck(context)).toEqual([{ type: 'presence', here: 2 }])
    expect(visitors.map((visitor) => visitor.sent)).toEqual([[], []])
  })
})

describe('worker entry with the real room core', () => {
  it('exports the Durable Object class and reports the protocol version on /health', async () => {
    expect(typeof ExportedRoom).toBe('function')
    const response = await worker.fetch(new Request('https://museum.test/health'), {})
    expect(await response.json()).toMatchObject({ ok: true, protocol: protocol.PROTOCOL_VERSION })
  })

  it('welcomes a hello and persists a restorable attachment', async () => {
    const context = boot()
    const socket = await connect(context, '00000000000000aa')
    await context.object.webSocketMessage(socket, hello())
    const [welcome] = messages(socket)
    expect(welcome).toMatchObject({ type: 'welcome', version: protocol.PROTOCOL_VERSION, maxVisitors: 12 })
    expect(socket.attachment.room).toMatchObject({ id: welcome.id, token: welcome.token })
    expect(JSON.stringify(socket.attachment).length).toBeLessThan(2048)
  })

  it('accepts the previous protocol version and closes incompatible clients with 4002', async () => {
    const context = boot()
    const previous = await connect(context, '00000000000000ab')
    await context.object.webSocketMessage(previous, hello(protocol.MIN_PROTOCOL_VERSION))
    expect(messages(previous)[0].type).toBe('welcome')
    const future = await connect(context, '00000000000000ac')
    await context.object.webSocketMessage(future, hello(protocol.PROTOCOL_VERSION + 1))
    expect(messages(future)[0].type).toBe('incompatible')
    expect(future.closed.code).toBe(protocol.CLOSE_CODES.incompatible)
    expect(context.object.peers.has(future)).toBe(false)
  })

  it('answers the thirteenth visitor with full/4001 from the room core', async () => {
    const context = boot()
    for (let index = 0; index < 12; index += 1) {
      const socket = await connect(context, index.toString(16).padStart(16, '0'))
      await context.object.webSocketMessage(socket, hello())
    }
    const extra = await connect(context, 'ffffffffffffffff')
    await context.object.webSocketMessage(extra, hello())
    expect(messages(extra)[0]).toMatchObject({ type: 'full', maxVisitors: 12 })
    expect(extra.closed.code).toBe(protocol.CLOSE_CODES.full)
  })

  it('rebuilds visitors from attachments after eviction so they keep their identity', async () => {
    const first = boot()
    const socket = await connect(first, '00000000000000ad')
    await first.object.webSocketMessage(socket, hello())
    const { id } = messages(socket)[0]
    socket.tags = [socket.attachment.tag]
    socket.sent = []

    const woken = boot([socket])
    expect(woken.object.room.visitorCount).toBe(1)
    const newcomer = await connect(woken, '00000000000000ae')
    await woken.object.webSocketMessage(newcomer, hello())
    expect(messages(newcomer)[0].type).toBe('welcome')
    expect(messages(newcomer)[0].id).not.toBe(id)
    await woken.object.webSocketMessage(socket, JSON.stringify({ type: 'ping', n: 1, t: 5 }))
    expect(messages(socket).some((message) => message.type === 'pong')).toBe(true)
  })

  it('tells visitors how many rooms exist and where a followed visitor stands', async () => {
    const context = boot()
    const friend = await connect(context, '00000000000000c1')
    await context.object.webSocketMessage(friend, hello())
    const { id } = messages(friend)[0]
    expect(messages(friend)[0].rooms).toBe(protocol.LIMITS.maxRooms)
    const pose = { space: 'album:a1:7', layout: 'abc', x: 1.25, z: -3, yaw: 0.5, height: 0, speed: 0 }
    await context.object.webSocketMessage(friend, JSON.stringify({ type: 'pose', t: 1_000_000, pose }))
    const joiner = await connect(context, '00000000000000c2')
    await context.object.webSocketMessage(joiner, hello(protocol.PROTOCOL_VERSION, { follow: messages(friend)[0].invite }))
    expect(messages(joiner)[0].follow).toEqual({ id, space: 'album:a1:7', layout: 'abc', x: 1.25, z: -3, yaw: 0.5 })
    const late = await connect(context, '00000000000000c3')
    await context.object.webSocketMessage(late, hello(protocol.PROTOCOL_VERSION, { follow: 'gone00000000' }))
    expect(messages(late)[0].follow).toEqual({})

    const single = boot([], { MAX_ROOMS: '1', MAX_VISITORS: '1' })
    const only = await connect(single, '00000000000000c4')
    await single.object.webSocketMessage(only, hello())
    expect(messages(only)[0].rooms).toBeUndefined()
    const extra = await connect(single, '00000000000000c5')
    await single.object.webSocketMessage(extra, hello())
    expect(messages(extra)[0]).toEqual({ type: 'full', maxVisitors: 1 })
  })

  it('sweeps unanswered hellos on the alarm and returns the next wake time', async () => {
    const context = boot()
    const silent = await connect(context, '00000000000000af')
    const active = await connect(context, '00000000000000b0')
    await context.object.webSocketMessage(active, hello())
    expect(context.state.storage.alarm).toBe(1_000_000 + protocol.TIMING.pendingTimeoutMs)
    context.runtime.clock.value += protocol.TIMING.pendingTimeoutMs
    await context.object.alarm()
    expect(silent.closed.code).toBe(protocol.CLOSE_CODES.invalid)
    // Alone in the room, the visitor may go quiet, so the next sweep is far off.
    expect(context.state.storage.alarm).toBe(1_000_000 + protocol.TIMING.loneIdleTimeoutMs)
    context.runtime.clock.value = 1_000_000 + protocol.TIMING.loneIdleTimeoutMs
    await context.object.alarm()
    expect(active.closed.code).toBe(protocol.CLOSE_CODES.idle)
    expect(context.object.peers.size).toBe(0)
  })

  it('answers a quiet visitor\'s keep-alive without waking, and counts it as activity', async () => {
    const pairs = []
    const answered = new Map()
    const runtime = { ...createRuntime({ value: 1_000_000 }), autoRespond: (ctx, text) => pairs.push(text) }
    const Room = defineMuseumRoom({ createRoom: createMuseumRoom, protocol, runtime })
    const state = createState()
    state.getWebSocketAutoResponseTimestamp = (socket) => answered.get(socket) ?? null
    const object = new Room(state, {})
    expect(pairs).toEqual([protocol.ALIVE_TEXT])
    await object.fetch(upgradeRequest({ [ADDRESS_HEADER]: '00000000000000c9' }))
    const socket = runtime.pairs.at(-1)[1]
    await object.webSocketMessage(socket, hello())
    // The runtime answered keep-alives for nine minutes while the object slept.
    runtime.clock.value += protocol.TIMING.loneIdleTimeoutMs
    answered.set(socket, new Date(runtime.clock.value - 60_000))
    await object.alarm()
    expect(socket.closed).toBeNull()
    expect(state.storage.alarm).toBe(runtime.clock.value - 60_000 + protocol.TIMING.loneIdleTimeoutMs)
    // Without the runtime's auto-response (local dev), the room core answers.
    await object.webSocketMessage(socket, protocol.ALIVE_TEXT)
    expect(socket.sent.at(-1)).toBe(protocol.ALIVE_TEXT)
  })

  it('sets up the keep-alive auto-response with the Workers runtime when there is one', () => {
    const calls = []
    globalThis.WebSocketRequestResponsePair = class {
      constructor(request, response) {
        this.request = request
        this.response = response
      }
    }
    try {
      const Room = defineMuseumRoom({ createRoom: createMuseumRoom, protocol, runtime: { now: () => 1 } })
      new Room({ ...createState(), setWebSocketAutoResponse: (pair) => calls.push(pair) }, {})
      expect(calls).toEqual([{ request: protocol.ALIVE_TEXT, response: protocol.ALIVE_TEXT }])
    } finally {
      delete globalThis.WebSocketRequestResponsePair
    }
    const Room = defineMuseumRoom({ createRoom: createMuseumRoom, protocol, runtime: { now: () => 1 } })
    expect(() => new Room(createState(), {})).not.toThrow()
  })
})
