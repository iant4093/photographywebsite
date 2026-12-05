// Daily budget guard: the usage meter, the ledger, rooms resting together,
// the router's per-isolate resting note, and empty rooms going idle.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMuseumRoom } from '../../src/multiplayer/room.js'
import * as protocol from '../../src/multiplayer/protocol.js'
import { BILLING, MAX_ADDRESSES, STRIKE_REQUESTS, createLedger, createUsageMeter } from '../src/budget.js'
import {
  BUDGET_SAFETY, CLOSE_CODES, FREE_DAILY_LIMITS, LEDGER_PATH, LIMITED_HEADER, RESTING_HEADER, resolveBudget, roomName,
} from '../src/config.js'
import { ADDRESS_HEADER, defineMuseumRoom } from '../src/museumRoomObject.js'
import { addressPrefix, createWorker, hashAddress } from '../src/router.js'
import { FakeSocket, createNamespace, createRuntime, createState, upgradeRequest } from './fakes.js'

const DAY = 86_400_000
const START = 20 * DAY + 3_600_000
const hello = (extra = {}) => JSON.stringify({ type: 'hello', version: protocol.PROTOCOL_VERSION, ...extra })
const messages = (socket) => socket.sent.map((text) => JSON.parse(text))
const address = (index) => index.toString(16).padStart(16, '0')

afterEach(() => vi.restoreAllMocks())

// Rooms and the ledger as real adapter objects sharing one clock and namespace.
function deployment(vars = {}) {
  const runtime = createRuntime({ value: START })
  const Room = defineMuseumRoom({ createRoom: createMuseumRoom, protocol, runtime })
  const states = new Map()
  const env = { ...vars }
  env.MUSEUM_ROOM = createNamespace((name) => {
    const state = createState()
    states.set(name, state)
    return new Room(state, env)
  })
  const room = (name = 'main') => {
    if (!env.MUSEUM_ROOM.objects.has(name)) {
      const state = createState()
      states.set(name, state)
      env.MUSEUM_ROOM.objects.set(name, new Room(state, env))
    }
    return env.MUSEUM_ROOM.objects.get(name)
  }
  async function visit(name = 'main', index = 0) {
    const response = await room(name).fetch(upgradeRequest({ [ADDRESS_HEADER]: address(index) }))
    return { response, socket: runtime.pairs.at(-1)[1] }
  }
  return { runtime, env, states, room, visit, ledger: () => env.MUSEUM_ROOM.objects.get('budget') }
}

describe('budget configuration', () => {
  it('names room 1 as before and the rest main-N', () => {
    expect(roomName(1)).toBe('main')
    expect(roomName(3)).toBe('main-3')
  })

  it('rests at the safety margin of each free allowance and lets env only lower it', () => {
    const budget = resolveBudget()
    expect(budget).toEqual({
      requests: FREE_DAILY_LIMITS.requests * BUDGET_SAFETY,
      workerRequests: FREE_DAILY_LIMITS.workerRequests * BUDGET_SAFETY,
      gbSeconds: FREE_DAILY_LIMITS.gbSeconds * BUDGET_SAFETY,
      rowsRead: FREE_DAILY_LIMITS.rowsRead * BUDGET_SAFETY,
      rowsWritten: FREE_DAILY_LIMITS.rowsWritten * BUDGET_SAFETY,
      windowMs: DAY,
      addressRequests: 25_000,
    })
    expect(BUDGET_SAFETY).toBe(0.95)
    expect(resolveBudget({ ADDRESS_DAILY_REQUESTS: '30' }).addressRequests).toBe(30)
    expect(resolveBudget({ ADDRESS_DAILY_REQUESTS: '90000' }).addressRequests).toBe(25_000)
    expect(resolveBudget({ BUDGET_REQUESTS: '40', BUDGET_WINDOW_MS: '60000' })).toMatchObject({ requests: 40, windowMs: 60_000 })
    expect(resolveBudget({ BUDGET_REQUESTS: '900000', BUDGET_ROWS_WRITTEN: '-1', BUDGET_WINDOW_MS: '5' }))
      .toMatchObject({ requests: 95_000, rowsWritten: 95_000, windowMs: DAY })
  })
})

describe('usage meter', () => {
  it('bills messages 20:1, upgrades as a Worker and an object request, and duration per event', () => {
    const meter = createUsageMeter()
    meter.upgrade(1_000)
    for (let index = 0; index < 40; index += 1) meter.message(1_000 + index * 5)
    meter.event(60_000, 0)
    meter.reads(2)
    meter.writes()
    const usage = meter.take()
    expect(usage.requests).toBeCloseTo(1 + 40 / BILLING.messagesPerRequest)
    expect(usage.workerRequests).toBe(1)
    // 25 ms for the upgrade and the late event, 5 ms for each message after a 5 ms gap.
    expect(usage.gbSeconds).toBeCloseTo((25 + 40 * 5 + 25) / 1000 * BILLING.gbPerObject)
    expect(usage).toMatchObject({ rowsRead: 2, rowsWritten: 1 })
    expect(meter.pending.requests).toBe(0)
    meter.restore(usage)
    expect(meter.pending.workerRequests).toBe(1)
  })
})

describe('ledger', () => {
  const limits = { ...resolveBudget({ BUDGET_REQUESTS: '10' }) }

  it('adds reports for the day, counting its own cost, and rests the rooms until the next UTC midnight', async () => {
    const clock = { value: START }
    const storage = createState().storage
    const ledger = createLedger({ storage, limits, now: () => clock.value })
    expect(await ledger.report({ requests: 4, workerRequests: 1, gbSeconds: 'x', rowsRead: -3 })).toMatchObject({ restingUntil: 0 })
    // A new day's first report also writes its key and schedules the key's deletion.
    expect(ledger.totals).toMatchObject({ requests: 5, workerRequests: 1, rowsRead: 1, rowsWritten: 2 })
    expect(storage.alarm).toBe(21 * DAY)
    expect(await ledger.report({ requests: 4 })).toMatchObject({ restingUntil: 21 * DAY })
    expect(await ledger.report()).toMatchObject({ restingUntil: 21 * DAY })
    expect(storage.writes).toBe(3)

    // An evicted ledger reloads the day from storage.
    const reloaded = createLedger({ storage, limits, now: () => clock.value })
    expect(await reloaded.report({})).toMatchObject({ restingUntil: 21 * DAY })
    expect(reloaded.totals.requests).toBe(12)

    clock.value = 21 * DAY + 1
    expect(await reloaded.report({ requests: 1 })).toMatchObject({ restingUntil: 0 })
    expect(reloaded.totals).toMatchObject({ window: 21, requests: 2, rowsRead: 0 })
  })

  it('starts a fresh day from unreadable or stale storage', async () => {
    const storage = createState().storage
    storage.values.set('ledger', 'corrupt')
    const ledger = createLedger({ storage, limits, now: () => START })
    await ledger.report({})
    expect(ledger.totals).toMatchObject({ window: 20, requests: 1, rowsRead: 1 })
    storage.values.set('ledger', { window: 3, requests: 99 })
    const stale = createLedger({ storage, limits, now: () => START })
    expect(await stale.report({})).toMatchObject({ restingUntil: 0 })
    expect(stale.totals.requests).toBe(1)
  })
})

describe('per-address share, day key and connections across rooms', () => {
  const limits = resolveBudget({ ADDRESS_DAILY_REQUESTS: '30' })

  it('caps each address tag at its share of the day, keeps a fresh random key per day, and deletes it after', async () => {
    const clock = { value: START }
    const storage = createState().storage
    const ledger = createLedger({ storage, limits, now: () => clock.value })
    const first = await ledger.report({ addresses: { 'a:0000a': 20, 'a:0000b': 5, 'a:unknown': 99, bad: 7 } })
    expect(first.key).toMatch(/^[0-9a-f]{64}$/)
    expect(first).toMatchObject({ window: 20, limited: [], limitedUntil: 21 * DAY })
    const second = await ledger.report({ addresses: { 'a:0000a': 10, 'a:0000b': -4 } })
    expect(second.key).toBe(first.key)
    expect(second.limited).toEqual(['a:0000a'])
    expect(ledger.totals.addresses).toEqual({ 'a:0000a': 30, 'a:0000b': 5 })
    // The row stays bounded: the smallest counts give way.
    const many = Object.fromEntries(Array.from({ length: MAX_ADDRESSES + 5 }, (_, index) => [`a:${index.toString(16).padStart(5, '0')}`, 1 + index / 1e6]))
    await ledger.report({ addresses: many })
    expect(Object.keys(ledger.totals.addresses)).toHaveLength(MAX_ADDRESSES)
    expect(ledger.totals.addresses['a:00000']).toBeUndefined()

    // Before the day ends the alarm only re-arms; after it, key and counts are gone.
    expect(await ledger.expire()).toBe(true)
    expect(storage.values.has('ledger')).toBe(true)
    clock.value = 21 * DAY
    const fresh = createLedger({ storage, limits, now: () => clock.value })
    expect(await fresh.expire()).toBe(true)
    expect(storage.values.has('ledger')).toBe(false)
    expect(await fresh.expire()).toBe(false)
    const next = await fresh.report({})
    expect(next.key).not.toBe(first.key)
    expect(next.limited).toEqual([])
  })

  it('adds up open sockets per tag across rooms, forgetting rooms that went quiet', async () => {
    const clock = { value: START }
    const ledger = createLedger({ storage: createState().storage, limits, now: () => clock.value })
    await ledger.report({ room: 'one', sockets: { 'a:0000a': 3, 'a:0000b': 1, nope: 2, 'a:0000c': 0 } })
    const answer = await ledger.report({ room: 'two', sockets: { 'a:0000a': 2 } })
    expect(answer.connections).toEqual({ 'a:0000a': 5, 'a:0000b': 1 })
    expect((await ledger.report({ room: 'two', sockets: {} })).connections).toEqual({ 'a:0000a': 3, 'a:0000b': 1 })
    clock.value += 181_000
    expect((await ledger.report({ room: 'three' })).connections).toEqual({})
  })

  it('meters each address, counts floods against it, and sends an address over its share solo for the day', async () => {
    const context = deployment({ ADDRESS_DAILY_REQUESTS: '3' })
    const ping = JSON.stringify({ type: 'ping', n: 1, t: 1 })
    const greedy = await context.visit('main', 1)
    const other = await context.visit('main', 2)
    for (const { socket } of [greedy, other]) await context.room().webSocketMessage(socket, hello())
    const tag = context.room().tags.get(greedy.socket)
    expect(tag).toMatch(/^a:[0-9a-f]{5}$/)
    // Tags come from the ledger's day key, so another room gives the same one.
    const elsewhere = await context.visit('main-2', 1)
    await context.room('main-2').webSocketMessage(elsewhere.socket, hello())
    expect(context.room('main-2').tags.get(elsewhere.socket)).toBe(tag)
    // Flooding: the room core closes the socket, and the address is charged a strike.
    for (let index = 0; index < 120; index += 1) await context.room().webSocketMessage(greedy.socket, ping)
    expect(greedy.socket.closed.code).toBe(protocol.CLOSE_CODES.rateLimited)
    context.runtime.clock.value += 61_000
    await context.room().webSocketMessage(other.socket, ping)
    expect(context.ledger().ledgerBook.totals.addresses[tag]).toBeGreaterThan(STRIKE_REQUESTS)
    // Over its share: this address is refused with the time, the others carry on.
    const again = await context.visit('main', 1)
    expect(again.response.headers.get(LIMITED_HEADER)).toBe(String(21 * DAY))
    expect(messages(again.socket)).toEqual([{ type: 'resting', until: 21 * DAY, reason: 'address' }])
    expect(again.socket.closed.code).toBe(CLOSE_CODES.limited)
    expect(other.socket.closed).toBeNull()
    // The other room lets go of that address's socket at its next report.
    await context.room('main-2').flush()
    expect(elsewhere.socket.closed.code).toBe(CLOSE_CODES.limited)
    expect(messages(elsewhere.socket).at(-1)).toEqual({ type: 'resting', until: 21 * DAY, reason: 'address' })
  })

  it('caps one address at MAX_CONNECTIONS_PER_ADDRESS sockets across all rooms', async () => {
    const context = deployment({ MAX_CONNECTIONS_PER_ADDRESS: '3' })
    // Room 3 hears from the ledger early, before this address opens anything.
    const bystander = await context.visit('main-3', 1)
    await context.room('main-3').webSocketMessage(bystander.socket, hello())
    const first = await context.visit('main', 7)
    const second = await context.visit('main', 7)
    for (const { socket } of [first, second]) await context.room().webSocketMessage(socket, hello())
    expect([first, second].every(({ socket }) => socket.closed === null)).toBe(true)
    // The second socket was reported at once, so room 2 knows of both before admitting.
    const third = await context.visit('main-2', 7)
    await context.room('main-2').webSocketMessage(third.socket, hello())
    expect(third.socket.closed).toBeNull()
    const fourth = await context.visit('main-2', 7)
    expect(fourth.socket.closed).toEqual({ code: CLOSE_CODES.addressLimit, reason: 'too many connections' })
    // Room 3's snapshot is stale, so one slips in there; the next reports let it go.
    const sneaky = await context.visit('main-3', 7)
    await context.room('main-3').webSocketMessage(sneaky.socket, hello())
    expect(sneaky.socket.closed).toBeNull()
    for (const name of ['main', 'main-2', 'main-3']) await context.room(name).flush()
    expect(sneaky.socket.closed).toEqual({ code: CLOSE_CODES.addressLimit, reason: 'too many connections' })
    expect([first, second, third].every(({ socket }) => socket.closed === null)).toBe(true)
    expect(bystander.socket.closed).toBeNull()
  })

  it('reports again after an in-flight report, so sockets accepted meanwhile are counted', async () => {
    const context = deployment()
    const room = context.room()
    let release
    const gate = new Promise((resolve) => { release = resolve })
    const send = room.sendUsage.bind(room)
    let calls = 0
    room.sendUsage = async () => {
      calls += 1
      if (calls === 1) await gate
      return send()
    }
    const first = room.flush()
    const second = room.flush()
    expect(second).toBe(first)
    release()
    await first
    expect(calls).toBe(2)
  })

})

describe('ledger alarm and sparse answers', () => {
  it('deletes the day key on the ledger instance once the day is over, and nothing else', async () => {
    const context = deployment()
    const { socket } = await context.visit()
    await context.room().webSocketMessage(socket, hello())
    const ledger = context.ledger()
    expect(ledger.ctx.storage.values.has('ledger')).toBe(true)
    expect(ledger.ctx.storage.alarm).toBe(21 * DAY)
    context.runtime.clock.value = 21 * DAY
    await ledger.alarm()
    expect(ledger.ctx.storage.values.has('ledger')).toBe(false)
    expect(ledger.ctx.storage.alarm).toBe(21 * DAY)
  })

  it('copes with a ledger answer that carries no key, list or counts', async () => {
    const runtime = createRuntime({ value: START })
    const Room = defineMuseumRoom({ createRoom: createMuseumRoom, protocol, runtime })
    const env = { MUSEUM_ROOM: { idFromName: (name) => name, get: () => ({ fetch: async () => Response.json({ restingUntil: 0, limited: 'x' }) }) } }
    const object = new Room(createState(), env)
    await object.fetch(upgradeRequest({ [ADDRESS_HEADER]: address(3) }))
    expect(runtime.pairs.at(-1)[1].closed).toBeNull()
    expect(object.dayKey).toBeNull()
    expect(object.limited.size).toBe(0)
  })
})

describe('rooms under the budget guard', () => {
  it('reports to the ledger, then tells everyone the shared room is resting and closes them with 4013', async () => {
    const context = deployment({ BUDGET_REQUESTS: '12' })
    const visitors = []
    for (let index = 0; index < 3; index += 1) {
      const { socket } = await context.visit('main', index)
      await context.room().webSocketMessage(socket, hello())
      visitors.push(socket)
    }
    const ping = JSON.stringify({ type: 'ping', n: 1, t: 1 })
    for (let round = 0; round < 200 && !visitors[0].closed; round += 1) {
      context.runtime.clock.value += 10
      await context.room().webSocketMessage(visitors[round % 3], ping)
    }
    const until = 21 * DAY
    for (const socket of visitors) {
      expect(messages(socket).at(-1)).toEqual({ type: 'resting', until })
      expect(socket.closed).toEqual({ code: CLOSE_CODES.resting, reason: 'resting' })
    }
    expect(context.room().peers.size).toBe(0)
    expect(context.ledger().ledgerBook.totals.requests).toBeGreaterThanOrEqual(12)

    // New visitors are refused at once, with the time, and a header the router caches.
    const refused = await context.visit('main', 9)
    expect(refused.response.headers.get(RESTING_HEADER)).toBe(String(until))
    expect(messages(refused.socket)).toEqual([{ type: 'resting', until }])
    expect(refused.socket.closed.code).toBe(CLOSE_CODES.resting)

    // Another room that was idle asks the ledger before admitting anyone.
    const elsewhere = await context.visit('main-2', 1)
    expect(elsewhere.socket.closed.code).toBe(CLOSE_CODES.resting)

    // The next day the rooms open again.
    context.runtime.clock.value = until + 1
    const tomorrow = await context.visit('main', 2)
    expect(tomorrow.socket.closed).toBeNull()
    await context.room().webSocketMessage(tomorrow.socket, hello())
    expect(messages(tomorrow.socket)[0].type).toBe('welcome')
  })

  it('reports at least once a minute while busy and fails open when the ledger is unreachable', async () => {
    const context = deployment()
    const { socket } = await context.visit()
    await context.room().webSocketMessage(socket, hello())
    expect(context.env.MUSEUM_ROOM.calls).toHaveLength(1)
    context.runtime.clock.value += 30_000
    await context.room().webSocketMessage(socket, hello())
    expect(context.env.MUSEUM_ROOM.calls).toHaveLength(1)
    context.env.MUSEUM_ROOM.failing = new Error('network')
    context.runtime.clock.value += 31_000
    await context.room().webSocketMessage(socket, hello())
    expect(context.env.MUSEUM_ROOM.calls).toHaveLength(2)
    // The unsent usage waits for the next report.
    const unsent = context.room().meter.pending.requests
    expect(unsent).toBeGreaterThan(0.1)
    expect(socket.closed).toBeNull()
    context.env.MUSEUM_ROOM.failing = null
    context.runtime.clock.value += 61_000
    await context.room().webSocketMessage(socket, hello())
    const { totals } = context.ledger().ledgerBook
    expect(totals.workerRequests).toBe(1)
    // Two reports billed by the ledger itself, then the upgrade and every message.
    expect(totals.requests).toBeCloseTo(2 + unsent + 0.05)
  })

  it('keeps working without a ledger binding and ignores malformed reports', async () => {
    const runtime = createRuntime({ value: START })
    const Room = defineMuseumRoom({ createRoom: createMuseumRoom, protocol, runtime })
    const object = new Room(createState(), {})
    await object.fetch(upgradeRequest({ [ADDRESS_HEADER]: address(1) }))
    const socket = runtime.pairs.at(-1)[1]
    await object.webSocketMessage(socket, hello())
    expect(messages(socket)[0].type).toBe('welcome')
    const ledger = new Room(createState(), {})
    const response = await ledger.fetch(new Request(`https://ledger.internal${LEDGER_PATH}`, { method: 'POST', body: 'nope' }))
    expect(await response.json()).toMatchObject({ restingUntil: 0 })
  })

  it('goes idle when the last visitor leaves: usage reported, sweep cleared, no timers', async () => {
    const setTimeout = vi.spyOn(globalThis, 'setTimeout')
    const setInterval = vi.spyOn(globalThis, 'setInterval')
    const context = deployment()
    const first = await context.visit('main', 1)
    const second = await context.visit('main', 2)
    const state = context.states.get('main') ?? context.room().ctx
    for (const { socket } of [first, second]) await context.room().webSocketMessage(socket, hello())
    expect(context.room().ctx.storage.alarm).not.toBeNull()
    const reports = context.env.MUSEUM_ROOM.calls.length
    await context.room().webSocketClose(first.socket, 1000, '', true)
    expect(context.room().ctx.storage.alarm).not.toBeNull()
    await context.room().webSocketError(second.socket, new Error('reset'))
    expect(context.room().ctx.storage.alarm).toBeNull()
    expect(context.env.MUSEUM_ROOM.calls).toHaveLength(reports + 1)
    expect(context.room().meter.pending.requests).toBe(0)
    // A stray alarm in an empty room neither re-arms nor reports again.
    await context.room().alarm()
    expect(context.room().ctx.storage.alarm).toBeNull()
    expect(context.env.MUSEUM_ROOM.calls).toHaveLength(reports + 1)
    expect(state).toBeDefined()
    expect(setTimeout).not.toHaveBeenCalled()
    expect(setInterval).not.toHaveBeenCalled()
  })

  it('reports from the alarm once a minute while visitors stay connected but quiet', async () => {
    const context = deployment()
    const { socket } = await context.visit()
    await context.room().webSocketMessage(socket, hello())
    const reports = context.env.MUSEUM_ROOM.calls.length
    context.runtime.clock.value += 20_000
    await context.room().webSocketMessage(socket, hello())
    context.runtime.clock.value += 25_000
    await context.room().webSocketMessage(socket, hello())
    context.runtime.clock.value += 16_000
    await context.room().alarm()
    expect(context.env.MUSEUM_ROOM.calls).toHaveLength(reports + 1)
    // Alone in the room, the visitor may go quiet: the sweep waits for loneIdleTimeoutMs.
    expect(context.room().ctx.storage.alarm).toBe(context.runtime.clock.value - 16_000 + protocol.TIMING.loneIdleTimeoutMs)
  })
})

describe('router with several rooms and the resting note', () => {
  const SITE = 'https://iantruongphotography.com'
  const upgrade = (query = '') => new Request(`https://museum.example.workers.dev/room${query}`, { headers: { upgrade: 'websocket', origin: SITE } })

  function routed(answer) {
    const runtime = createRuntime({ value: START })
    const calls = []
    const env = {
      ALLOWED_ORIGINS: SITE,
      MUSEUM_ROOM: {
        idFromName: (name) => name,
        get: (name) => ({ fetch: async () => {
          calls.push(name)
          return answer(name)
        } }),
      },
    }
    return { worker: createWorker({ protocol, runtime }), runtime, env, calls }
  }

  it('maps ?room=N to main, main-2 … and refuses unknown rooms', async () => {
    const { worker, env, calls } = routed(() => new Response('ok'))
    for (const query of ['', '?room=1', '?room=2', '?room=4']) expect((await worker.fetch(upgrade(query), env)).status).toBe(200)
    expect(calls).toEqual(['main', 'main', 'main-2', 'main-4'])
    for (const query of ['?room=0', '?room=5', '?room=01', '?room=x', '?room=']) {
      expect((await worker.fetch(upgrade(query), env)).status).toBe(400)
    }
    expect((await worker.fetch(upgrade('?room=2'), { ...env, MAX_ROOMS: '1' })).status).toBe(400)
    expect(calls).toHaveLength(4)
  })

  it('refuses upgrades itself while the rooms rest, then forwards again', async () => {
    const until = START + 60_000
    let resting = true
    const { worker, runtime, env, calls } = routed(() => new Response(null, { headers: resting ? { [RESTING_HEADER]: String(until) } : {} }))
    await worker.fetch(upgrade(), env)
    const refused = await worker.fetch(upgrade('?room=3'), env)
    expect(refused.status).toBe(101)
    const server = runtime.pairs.at(-1)[1]
    expect(messages(server)).toEqual([{ type: 'resting', until }])
    expect(server.closed).toEqual({ code: CLOSE_CODES.resting, reason: 'resting' })
    expect(calls).toEqual(['main'])
    resting = false
    runtime.clock.value = until
    await worker.fetch(upgrade(), env)
    expect(calls).toEqual(['main', 'main'])
  })

  it('treats a Durable Object over-limit error as resting until 00:00 UTC and other failures as try-again-later', async () => {
    let failure = new Error('Exceeded allowed volume of requests in Durable Objects free tier.')
    const { worker, runtime, env, calls } = routed(() => {
      throw failure
    })
    await worker.fetch(upgrade(), env)
    expect(messages(runtime.pairs.at(-1)[1])).toEqual([{ type: 'resting', until: 21 * DAY }])
    await worker.fetch(upgrade(), env)
    expect(calls).toHaveLength(1)
    runtime.clock.value = 21 * DAY
    failure = new Error('network connection lost')
    await worker.fetch(upgrade(), env)
    expect(runtime.pairs.at(-1)[1].closed).toEqual({ code: CLOSE_CODES.tryAgainLater, reason: 'unavailable' })
    expect(runtime.pairs.at(-1)[1].sent).toEqual([])
    failure = 'odd'
    await worker.fetch(upgrade(), env)
    expect(runtime.pairs.at(-1)[1].closed.code).toBe(CLOSE_CODES.tryAgainLater)
  })

  it('counts an IPv6 /64 as one address and refuses an address over its share without waking a room', async () => {
    expect(addressPrefix('203.0.113.7')).toBe('203.0.113.7')
    expect(addressPrefix('2001:DB8:0:12:aaaa::1')).toBe('2001:db8:0:12::/64')
    expect(addressPrefix('2001:db8::1')).toBe('2001:db8:0:0::/64')
    expect(addressPrefix('::1')).toBe('0:0:0:0::/64')
    expect(addressPrefix('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64')
    expect(addressPrefix(null)).toBe('')
    expect(await hashAddress('2001:db8:0:12::1')).toBe(await hashAddress('2001:db8:0:12:ffff::9'))

    const until = START + 60_000
    const { worker, runtime, env, calls } = routed(() => new Response(null, { headers: { [LIMITED_HEADER]: String(until) } }))
    const from = (ip) => new Request('https://museum.example.workers.dev/room', { headers: { upgrade: 'websocket', origin: SITE, 'cf-connecting-ip': ip } })
    await worker.fetch(from('198.51.100.1'), env)
    await worker.fetch(from('198.51.100.1'), env)
    expect(calls).toHaveLength(1)
    expect(messages(runtime.pairs.at(-1)[1])).toEqual([{ type: 'resting', until, reason: 'address' }])
    expect(runtime.pairs.at(-1)[1].closed.code).toBe(CLOSE_CODES.limited)
    // Other addresses are untouched, and the note is bounded.
    for (let index = 2; index < 1_003; index += 1) await worker.fetch(from(`10.0.${index >> 8}.${index & 255}`), env)
    expect(calls).toHaveLength(1_002)
    runtime.clock.value = until
    await worker.fetch(from('198.51.100.1'), env)
    expect(calls).toHaveLength(1_003)
  })

  it('uses the Workers WebSocketPair when no runtime is injected', async () => {
    globalThis.WebSocketPair = class {
      constructor() {
        this[0] = new FakeSocket()
        this[1] = new FakeSocket()
      }
    }
    try {
      const env = { ALLOWED_ORIGINS: SITE, MUSEUM_ROOM: { idFromName: (name) => name, get: () => ({ fetch: async () => {
        throw new Error('boom')
      } }) } }
      await expect(createWorker({ protocol }).fetch(upgrade(), env)).rejects.toThrow(RangeError)
    } finally {
      delete globalThis.WebSocketPair
    }
  })
})
