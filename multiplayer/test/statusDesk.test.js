import { beforeAll, describe, expect, it } from 'vitest'
import { createAdminCheck } from '../src/adminToken.js'
import { STATUS_NAME } from '../src/config.js'
import { createWorker } from '../src/router.js'
import { CODES, PLACE_HEADER, QUIET_MS, StatusDesk, cleanReport } from '../src/statusDesk.js'
import worker, { MuseumRoom } from '../src/worker.js'
import { createRuntime, createState } from './fakes.js'

const KEY = 'k'.repeat(43)
const OTHER = 'o'.repeat(43)
const START = 1_800_000_000_000
const last = (socket) => JSON.parse(socket.sent.at(-1))
const upgrade = { upgrade: 'websocket' }

function boot(state = createState(), clock = { value: START }) {
  const runtime = { ...createRuntime(clock), adminUntil: async (token) => (token === 'admin' ? clock.value + 3_600_000 : 0) }
  return { desk: new StatusDesk(state, {}, runtime), state, clock }
}

const newest = ({ state }) => state.sockets.at(-1).socket

async function server(context, key = KEY, place = 'Oracle Corporation, Phoenix') {
  const response = await context.desk.fetch(new Request('https://desk.test/status/server', { headers: { ...upgrade, authorization: `Bearer ${key}`, [PLACE_HEADER]: place } }))
  return response.webSocket && response.status === 101 ? newest(context) : response
}

async function viewer(context, token = 'admin') {
  await context.desk.fetch(new Request('https://desk.test/status', { headers: upgrade }))
  const socket = newest(context)
  await context.desk.webSocketMessage(socket, JSON.stringify({ type: 'sign-in', token }))
  return socket
}

const tell = (context, socket, message) => context.desk.webSocketMessage(socket, typeof message === 'string' ? message : JSON.stringify(message))

async function connected() {
  const context = boot()
  const onion = await server(context)
  const admin = await viewer(context)
  await tell(context, admin, { type: 'let-in', id: last(admin).waiting[0].id })
  return { ...context, onion, admin }
}

describe('status desk', () => {
  it('tells only a signed-in administrator anything', async () => {
    const context = boot()
    const stranger = await viewer(context, 'someone')
    expect(stranger.sent).toEqual([])
    expect(stranger.closed.code).toBe(CODES.signIn)
    await context.desk.fetch(new Request('https://desk.test/status', { headers: upgrade }))
    const silent = newest(context)
    await tell(context, silent, { type: 'check' })
    expect(silent.closed.code).toBe(CODES.signIn)
    const admin = await viewer(context)
    expect(last(admin)).toEqual({ type: 'status', now: START, known: false, connected: false, report: null, askedAt: null, waiting: [] })
  })

  it('takes reports from a server only after an administrator lets it in', async () => {
    const context = boot()
    const onion = await server(context)
    await tell(context, onion, { type: 'report', up: true })
    const admin = await viewer(context)
    const [waiting] = last(admin).waiting
    expect(waiting).toEqual({ id: expect.stringMatching(/^[0-9a-f]{16}$/), place: 'Oracle Corporation, Phoenix', since: START })
    expect(last(admin).report).toBeNull()
    await tell(context, admin, { type: 'let-in', id: 'nobody' })
    expect(last(admin).known).toBe(false)
    await tell(context, admin, { type: 'let-in', id: waiting.id })
    expect(last(onion)).toEqual({ type: 'check' })
    expect(last(admin)).toMatchObject({ known: true, connected: true, waiting: [], askedAt: START })
    await tell(context, onion, { type: 'report', up: true, ms: 3100, albums: 104, address: '203.0.113.7' })
    expect(last(admin)).toMatchObject({ askedAt: null, report: { at: START, up: true, reason: null, ms: 3100, albums: 104 } })
    expect(JSON.stringify([...context.state.storage.values])).not.toContain('203.0.113.7')
    expect(JSON.stringify([...context.state.storage.values])).not.toContain(KEY)
  })

  it('passes a check on at once, and not twice in a row', async () => {
    const context = await connected()
    await tell(context, context.onion, { type: 'report', up: true })
    const before = context.onion.sent.length
    await tell(context, context.admin, { type: 'check' })
    await tell(context, context.admin, { type: 'check' })
    expect(context.onion.sent.length).toBe(before + 1)
    expect(last(context.admin).askedAt).toBe(START)
    context.clock.value += 11_000
    await tell(context, context.admin, { type: 'check' })
    expect(context.onion.sent.length).toBe(before + 2)
  })

  it('knows the server again after both sides start over, and still has the last report', async () => {
    const context = await connected()
    await tell(context, context.onion, { type: 'report', up: false, reason: 'no_answer' })
    await context.desk.webSocketClose(context.onion)
    expect(last(context.admin).connected).toBe(false)
    context.clock.value += 60_000
    const woken = boot(context.state, context.clock)
    const again = await server(woken)
    expect(last(again)).toEqual({ type: 'check' })
    expect(last(context.admin)).toMatchObject({ connected: true, report: { at: START, up: false, reason: 'no_answer' } })
    const replacement = await server(woken)
    expect(again.closed.code).toBe(CODES.replaced)
    expect(replacement.closed).toBeNull()
  })

  it('turns away another server while one reports, and offers it once that one is quiet', async () => {
    const context = await connected()
    await tell(context, context.onion, { type: 'report', up: true })
    const sockets = context.state.sockets.length
    await server(context, OTHER)
    expect(context.state.sockets.length).toBe(sockets)
    context.clock.value += QUIET_MS
    const other = await server(context, OTHER)
    await tell(context, context.admin, { type: 'let-in', id: last(context.admin).waiting[0].id })
    expect(context.onion.closed.code).toBe(CODES.taken)
    expect(last(other)).toEqual({ type: 'check' })
    expect(last(context.admin).report).toBeNull()
  })

  it('bounds how many wait or watch, and ends a viewer whose sign-in ran out', async () => {
    const context = boot()
    for (const letter of 'abcd') await server(context, letter.repeat(43))
    const admin = await viewer(context)
    expect(last(admin).waiting).toHaveLength(3)
    context.clock.value += 1
    for (let index = 0; index < 20; index += 1) await viewer(context)
    expect(admin.closed.code).toBe(CODES.busy)
    const late = await viewer(context)
    context.clock.value += 3_600_001
    await tell(context, late, { type: 'check' })
    expect(late.closed.code).toBe(CODES.signIn)
    const later = await viewer(context)
    context.clock.value += 3_600_001
    await server(context, 'e'.repeat(43))
    expect(later.closed.code).toBe(CODES.signIn)
  })

  it('ignores what it does not understand and survives closed sockets', async () => {
    const context = await connected()
    for (const text of ['junk', 'null', '5', 'x'.repeat(30_000), new ArrayBuffer(4)]) await tell(context, context.onion, text)
    await tell(context, context.onion, { type: 'else' })
    expect(last(context.admin).report).toBeNull()
    context.admin.throwOnSend = true
    await tell(context, context.onion, { type: 'report', up: 'yes', reason: 'other', ms: -1, albums: 1.5 })
    expect(context.desk.desk.report).toEqual({ at: START, up: null, reason: null, ms: null, albums: null })
    context.onion.throwOnClose = true
    await context.desk.webSocketError(context.onion)
    await context.desk.webSocketClose(context.admin)
    await context.desk.alarm()
    expect(cleanReport({ up: true, reason: 'limit' }, 1).reason).toBeNull()
  })

  it('refuses plain requests and servers without a key', async () => {
    const { desk } = boot()
    expect((await desk.fetch(new Request('https://desk.test/status'))).status).toBe(426)
    for (const authorization of ['', 'Bearer short', `Basic ${KEY}`]) {
      expect((await desk.fetch(new Request('https://desk.test/status/server', { headers: { ...upgrade, authorization } }))).status).toBe(401)
    }
  })
})

describe('status routes', () => {
  const SITE = 'https://iantruongphotography.com'

  function setup(failing = false) {
    const seen = []
    const env = { ALLOWED_ORIGINS: SITE, MUSEUM_ROOM: {
      idFromName: (name) => name,
      get: (name) => ({ fetch: async (request) => {
        seen.push([name, request])
        if (failing) throw new Error('gone')
        return new Response('desk')
      } }),
    } }
    const ask = (path, headers, cf) => {
      const request = new Request(`https://museum.test${path}?token=x`, { headers })
      if (cf) Object.defineProperty(request, 'cf', { value: cf })
      return createWorker({ runtime: createRuntime() }).fetch(request, env)
    }
    return { ask, seen }
  }

  it('lets the dashboard in from the site only', async () => {
    const { ask, seen } = setup()
    expect((await ask('/status', { origin: SITE })).status).toBe(426)
    expect((await ask('/status', { ...upgrade, origin: 'https://evil.test' })).status).toBe(403)
    expect((await ask('/status', upgrade)).status).toBe(403)
    expect(seen).toEqual([])
    expect(await (await ask('/status', { ...upgrade, origin: SITE })).text()).toBe('desk')
    expect(seen[0][0]).toBe(STATUS_NAME)
  })

  it('passes on a server’s key and town, and never its address', async () => {
    const { ask, seen } = setup()
    await ask('/status/server', { ...upgrade, authorization: `Bearer ${KEY}`, 'cf-connecting-ip': '203.0.113.7', [PLACE_HEADER]: 'Claimed' },
      { asOrganization: 'Oracle Corporation', city: 'Phœnix' })
    const [, request] = seen[0]
    expect(request.url).toBe('https://museum.test/status/server')
    expect(request.headers.get(PLACE_HEADER)).toBe('Oracle Corporation, Phnix')
    expect([...request.headers.values()].join()).not.toContain('203.0.113.7')
  })

  it('closes cleanly when the desk can’t be reached', async () => {
    const { ask } = setup(true)
    expect((await ask('/status/server', { ...upgrade, authorization: `Bearer ${KEY}` })).status).toBe(101)
  })
})

describe('administrator check', () => {
  const issuer = 'https://cognito-idp.us-west-2.amazonaws.com/us-west-2_TEST'
  const clock = { value: START }
  const part = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url')
  let pair
  let keys
  let loads = 0

  beforeAll(async () => {
    const algorithm = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }
    pair = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify'])
    keys = [{ ...await crypto.subtle.exportKey('jwk', pair.publicKey), kid: 'one' }]
  })

  const good = () => ({ iss: issuer, aud: 'client', token_use: 'id', exp: START / 1000 + 600, 'cognito:groups': ['Admins'], admin_mfa: 'enabled' })

  async function token(claims = {}, header = {}) {
    const signed = `${part({ alg: 'RS256', kid: 'one', ...header })}.${part({ ...good(), ...claims })}`
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, Buffer.from(signed))
    return `${signed}.${Buffer.from(signature).toString('base64url')}`
  }

  const check = (change = {}) => createAdminCheck({ issuer, clientId: 'client', now: () => clock.value, load: async () => {
    loads += 1
    return Response.json({ keys })
  }, ...change })

  it('accepts an administrator with two-factor sign-in until the token runs out', async () => {
    const admin = check()
    expect(await admin(await token())).toBe(START + 600_000)
    await admin(await token())
    expect(loads).toBe(1)
  })

  it('refuses everything else', async () => {
    const admin = check()
    const changes = [{ iss: 'https://evil.test' }, { aud: 'other' }, { token_use: 'access' }, { exp: START / 1000 }, { 'cognito:groups': ['Users'] },
      { 'cognito:groups': 'Admins' }, { admin_mfa: 'missing' }, { admin_mfa: undefined }]
    for (const change of changes) expect(await admin(await token(change)), JSON.stringify(change)).toBe(0)
    expect(await admin(await token({}, { alg: 'none' }))).toBe(0)
    expect(await admin(await token({}, { kid: 'two' }))).toBe(0)
    const [head, , signature] = (await token()).split('.')
    expect(await admin(`${head}.${part({ ...good(), sub: 'someone else' })}.${signature}`)).toBe(0)
    for (const text of [undefined, '', 'a.b.c', `${await token()}.more`, 'x'.repeat(20_000)]) expect(await admin(text)).toBe(0)
    expect(await check({ issuer: undefined })(await token())).toBe(0)
    expect(await check({ load: async () => { throw new Error('offline') } })(await token())).toBe(0)
  })
})

describe('one class, three kinds of object', () => {
  const id = (name) => ({ name, equals: (other) => other.name === name, toString: () => name })
  const env = { MUSEUM_ROOM: { idFromName: id, get: () => ({ fetch: async () => Response.json({}) }) } }

  it('makes the desk only for its own name, and passes every event on', async () => {
    const desk = new MuseumRoom({ ...createState(), id: id(STATUS_NAME) }, env)
    expect(desk.actor).toBeInstanceOf(StatusDesk)
    const room = new MuseumRoom({ ...createState(), id: id('main') }, env)
    expect(room.actor).not.toBeInstanceOf(StatusDesk)
    const calls = []
    for (const name of ['fetch', 'webSocketMessage', 'webSocketClose', 'webSocketError', 'alarm']) {
      desk.actor[name] = (...given) => calls.push([name, ...given])
      desk[name](1, 2)
    }
    expect(calls).toEqual([['fetch', 1], ['webSocketMessage', 1, 2], ['webSocketClose', 1], ['webSocketError', 1], ['alarm']])
    expect((await worker.fetch(new Request('https://museum.test/status'), {})).status).toBe(426)
  })
})
