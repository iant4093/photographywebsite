#!/usr/bin/env node
// Repeatable load test for the hosted museum room (Worker + Durable Objects)
// on `wrangler dev`. Headless bots run the real browser client
// (src/multiplayer/client.js, loaded through Vite's SSR loader so the same
// code paths decide what to send), and compute their worlds with the real
// layout code and the ?museum-fixture=archive catalog, so their space and
// layout fingerprints match what a browser builds.
//
// Each scenario starts its own `wrangler dev --local` (a fresh store, test
// vars), runs, and stops it. Nothing reaches Cloudflare.
//
//   node tests/load/museum-room-load.mjs                       # every scenario
//   node tests/load/museum-room-load.mjs --scenarios=gallery,overflow --duration=60
//   node tests/load/museum-room-load.mjs --scenarios=browsers --vite=http://127.0.0.1:4351
//   node tests/load/museum-room-load.mjs --scenarios=gallery --client=<dir>   # another src/multiplayer copy ("before")
//
// Scenarios:
//   gallery   12 bots in the main gallery walking, emoting, crouching, riding chairs
//   still     12 bots standing in the gallery looking at photographs (the quiet floor)
//   solo      1 bot walking alone in the gallery
//   split     12 bots across the gallery, a 1-photo, a 7-photo and a 25-photo wing, three travelling through portals
//   overflow  14 bots: the 13th and 14th open room 2
//   follow    a join link into a friend's 7-photo album wing in room 2
//   budget    a tiny daily budget trips mid-session: everyone rests, nobody retries early, all rejoin next window
//   idle      everyone leaves: rooms clear their alarms and receive nothing more
//   lone      one visitor alone in the room for 2+ minutes (quiet: the room should sleep), then a friend joins by link
//   abuse     one address opens sockets in every room and floods: capped, while 6 honest visitors carry on
//   cheat     a modified client teleports, speed-hacks, steals a bench seat and fakes stamps: others see it clamped
//   browsers  2 real tabs + 10 bots in each of a 25-photo wing, a 7-photo wing and the gallery (needs --vite)
//
// --report=<file> writes every number as JSON as well.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const options = Object.fromEntries(process.argv.slice(2).map(arg => {
    const [key, ...value] = arg.replace(/^--/, '').split('=')
    return [key, value.length ? value.join('=') : true]
}))
const ALL = ['gallery', 'still', 'solo', 'lone', 'split', 'overflow', 'follow', 'budget', 'idle', 'abuse', 'cheat', 'browsers']
const scenarios = options.scenarios ? String(options.scenarios).split(',') : ALL.filter(name => name !== 'browsers' || options.vite)
const DURATION_S = Number(options.duration ?? 45)
const PORT = Number(options.port ?? 8788)
const VITE = options.vite ? String(options.vite).replace(/\/$/, '') : null
const ORIGIN = VITE ?? 'http://127.0.0.1:4351'
const ROOM_URL = `ws://127.0.0.1:${PORT}/room`
const WARMUP_S = 6
const report = { startedAt: new Date().toISOString(), client: options.client ?? 'current', durationS: DURATION_S, scenarios: {} }
const errors = []
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const log = (...parts) => console.log(...parts)

// --- Real modules through Vite's SSR loader --------------------------------
const clientDir = options.client ? path.resolve(String(options.client)) : path.join(ROOT, 'src/multiplayer')
const vite = await createServer({
    root: ROOT, configFile: false, logLevel: 'error', appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [{
        // A client copy outside src/ still resolves its ../utils imports to the repository's.
        name: 'client-copy-utils',
        resolveId(source, importer) {
            if (importer?.startsWith(clientDir) && source.startsWith('../utils/')) return path.join(ROOT, 'src/utils', `${source.slice(9)}.js`)
            return null
        },
    }],
})
const load = file => vite.ssrLoadModule(path.isAbsolute(file) ? `/@fs${file}` : `/${file}`)
const { developmentMuseumFixtureAlbums } = await load('src/utils/museumFixtureAlbums.js')
const { buildMuseumCatalog, buildMuseumLayout } = await load('src/utils/museumLayout.js')
const { buildMuseumAlbumWing } = await load('src/utils/museumAlbumWing.js')
const motion = await load('src/utils/museumVisitorMotion.js')
const { createMuseumWheelchairs } = await load('src/utils/museumWheelchairs.js')
const { openMuseumRoom } = await load(path.join(clientDir, 'client.js'))
const { openMuseumConnection } = await load(path.join(clientDir, 'connection.js'))
const { createWebSocketTransport } = await load(path.join(clientDir, 'transport.js'))
const { PROTOCOL_VERSION } = await load(path.join(clientDir, 'protocol.js'))
const { MOVEMENT } = await load(path.join(clientDir, 'room.js'))
// As wrangler.toml sets it: sockets one address may hold across all rooms.
const CONNECTIONS_PER_ADDRESS = 12

// A hand-written client speaking the protocol directly, as a script or a
// modified client would: no rate limits, no backoff, any values.
function rawSocket(ip, room = 1) {
    const url = room === 1 ? ROOM_URL : `${ROOM_URL}?room=${room}`
    const state = { welcome: null, closed: null, messages: [], sent: 0, opened: false }
    const ws = new WebSocket(url, { headers: { origin: ORIGIN, 'cf-connecting-ip': ip } })
    state.ws = ws
    state.send = (message) => {
        if (ws.readyState !== 1) return
        state.sent += 1
        ws.send(JSON.stringify(message))
    }
    ws.addEventListener('open', () => {
        state.opened = true
        state.send({ type: 'hello', version: PROTOCOL_VERSION })
    })
    ws.addEventListener('message', (event) => {
        const message = JSON.parse(event.data)
        state.messages.push(message)
        if (message.type === 'welcome') state.welcome = message
    })
    ws.addEventListener('close', (event) => { state.closed = event.code })
    ws.addEventListener('error', () => {})
    return state
}

// The worlds a browser builds from ?museum-fixture=archive.
const layout = buildMuseumLayout(buildMuseumCatalog(developmentMuseumFixtureAlbums('archive')))
const paintings = layout.rooms.flatMap(room => room.paintings)
function wingFor(count) {
    const painting = paintings.find(candidate => candidate.album?.developmentImageCount === count)
    const images = Array.from({ length: painting.album.developmentImageCount ?? 2 },
        (_, index) => ['/images/heroes/photo-1280.jpg', '/images/heroes/video-1280.jpg'][index % 2])
    return { painting, world: buildMuseumAlbumWing(painting.album, images) }
}
const WORLDS = {
    gallery: { world: layout, painting: null },
    album1: wingFor(1),
    album7: wingFor(7),
    album25: wingFor(25),
}
for (const entry of Object.values(WORLDS)) {
    entry.place = { space: motion.museumVisitorSpace(entry.world), layout: motion.museumVisitorLayout(entry.world) }
    entry.chairs = createMuseumWheelchairs(entry.world).map(chair => chair.id)
}

// --- wrangler dev -----------------------------------------------------------
// Servers still running are stopped however this process ends.
const running = new Set()
process.on('exit', () => {
    for (const pid of running) {
        try {
            process.kill(-pid, 'SIGTERM')
        } catch {
            // Already gone.
        }
    }
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130))

async function startRoomServer(extra = {}) {
    const vars = { ...extra }
    const store = mkdtempSync(path.join(tmpdir(), 'museum-load-'))
    const args = ['dev', '--local', '--ip', '127.0.0.1', '--port', String(PORT), '--persist-to', store,
        '--var', `ALLOWED_ORIGINS:${ORIGIN}`, ...Object.entries(vars).flatMap(([key, value]) => ['--var', `${key}:${value}`])]
    const child = spawn(path.join(ROOT, 'multiplayer/node_modules/.bin/wrangler'), args,
        { cwd: path.join(ROOT, 'multiplayer'), detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } })
    running.add(child.pid)
    let output = ''
    child.stdout.on('data', chunk => { output += chunk })
    child.stderr.on('data', chunk => { output += chunk })
    for (let tries = 0; tries < 120 && !output.includes('Ready on'); tries += 1) await wait(250)
    if (!output.includes('Ready on')) throw new Error(`wrangler dev did not start:\n${output}`)
    const explorer = `http://127.0.0.1:${PORT}/cdn-cgi/local/explorer/api/local/observability`
    return {
        vars,
        get output() { return output },
        // Durable Object invocations and storage calls as workerd traced them.
        async spans(since = 0) {
            const response = await fetch(`${explorer}/query`, { method: 'POST', headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ sql: `SELECT name, kind, outcome, count(*) AS n, max(start_ms) AS last FROM spans WHERE start_ms >= ${Math.floor(since)} GROUP BY 1, 2, 3` }) })
            const { result } = await response.json()
            return Object.fromEntries((result?.rows ?? []).map(([name, kind, outcome, n, last]) => [`${kind}:${name}:${outcome}`, { n, last }]))
        },
        async stop() {
            running.delete(child.pid)
            try {
                process.kill(-child.pid, 'SIGTERM')
            } catch {
                // Already gone.
            }
            await wait(800)
            rmSync(store, { recursive: true, force: true })
        },
    }
}

// --- Bots -------------------------------------------------------------------
const EMOTES = ['wave', 'clap', 'laugh', 'point', 'griddy', 'renegade']
let botCount = 0

function randomSpot(entry, near, radius) {
    for (let tries = 0; tries < 200; tries += 1) {
        const x = near.x + (Math.random() * 2 - 1) * radius
        const z = near.z + (Math.random() * 2 - 1) * radius
        if (motion.isMuseumVisitorPositionWalkable(entry.world, x, z, motion.MUSEUM_VISITOR_RADIUS + 0.2)) return { x, z }
    }
    return { x: near.x, z: near.z }
}

function createBot({ where = 'gallery', follow = null, behaviour = {}, name } = {}) {
    botCount += 1
    const address = `198.51.100.${botCount}`
    const stats = { name: name ?? `bot-${botCount}`, upgrades: 0, out: 0, in: 0, outTypes: {}, inTypes: {}, statuses: [], follow: null }
    class CountingSocket extends WebSocket {
        constructor(url) {
            // Distinct visitors come from distinct addresses; wrangler dev passes
            // this through (Cloudflare itself always sets it), so the
            // per-address cap sees twelve households, not one.
            super(url, { headers: { origin: ORIGIN, 'cf-connecting-ip': address } })
            stats.upgrades += 1
            this.addEventListener('message', event => {
                stats.in += 1
                const type = /"type":"([a-z-]+)"/.exec(event.data)?.[1] ?? '?'
                stats.inTypes[type] = (stats.inTypes[type] ?? 0) + 1
            })
            this.addEventListener('error', () => { stats.socketErrors = (stats.socketErrors ?? 0) + 1 })
        }

        send(text) {
            stats.out += 1
            const type = /"type":"([a-z-]+)"/.exec(text)?.[1] ?? '?'
            stats.outTypes[type] = (stats.outTypes[type] ?? 0) + 1
            super.send(text)
        }
    }
    const bot = { stats, where, entry: WORLDS[where], behaviour: { walk: true, emote: true, ride: false, crouch: true, ...behaviour },
        pose: null, target: null, pauseUntil: 0, emote: null, emoteUntil: 0, crouchUntil: 0, chair: null, chairUntil: 0, wheelAngle: 0,
        passage: null, closed: false }
    bot.client = openMuseumRoom({
        url: ROOM_URL,
        avatarId: null,
        follow,
        onFollow: result => { stats.follow = result },
        onStatus: status => stats.statuses.push({ status, at: Date.now() }),
        connect: settings => openMuseumConnection({ ...settings, storage: null, events: null,
            transport: url => createWebSocketTransport(url, { WebSocketImpl: CountingSocket }) }),
        events: null,
    })
    place(bot, where)
    return bot
}

function place(bot, where, at = null) {
    bot.where = where
    bot.entry = WORLDS[where]
    const spawn = { x: bot.entry.world.spawn[0], z: bot.entry.world.spawn[2] - (where === 'gallery' ? 3 : 1) }
    const start = at ?? randomSpot(bot.entry, spawn, where === 'gallery' ? 5 : 1.6)
    bot.pose = { x: start.x, z: start.z, yaw: Math.random() * 6.28 - 3.14, height: 0, speed: 0, crouch: 0 }
    bot.target = null
}

function stepBot(bot, now, delta) {
    if (bot.closed || bot.passage) return
    const { behaviour, entry, pose } = bot
    const riding = bot.chair && bot.client.wheelchairs.status(bot.chair).state === 'granted'
    // Board or leave a chair now and then.
    const always = behaviour.ride === 'always'
    if (behaviour.ride && !bot.chair && (always || Math.random() < delta / 12)) {
        const free = entry.chairs.filter(id => !bot.client.wheelchairs.riders().has(id))
        if (free.length) {
            bot.chair = free[Math.floor(Math.random() * free.length)]
            bot.chairUntil = always ? Infinity : now + 8000 + Math.random() * 8000
            bot.client.wheelchairs.claim(bot.chair)
        }
    } else if (bot.chair && (now > bot.chairUntil || ['denied', 'revoked'].includes(bot.client.wheelchairs.status(bot.chair).state))) {
        if (riding) bot.client.wheelchairs.release(bot.chair, { x: pose.x, z: pose.z, yaw: pose.yaw, wheelAngle: bot.wheelAngle })
        else bot.client.wheelchairs.cancel(bot.chair)
        bot.chair = null
    }
    if (behaviour.emote && !bot.emote && !riding && Math.random() < delta / 9) {
        bot.emote = { id: EMOTES[Math.floor(Math.random() * EMOTES.length)], startedAt: Date.now() }
        bot.emoteUntil = now + 2500 + Math.random() * 2500
    } else if (bot.emote && now > bot.emoteUntil) bot.emote = null
    if (behaviour.crouch && !riding && Math.random() < delta / 15) bot.crouchUntil = now + 2000
    const moving = behaviour.walk && !bot.emote && now > bot.pauseUntil
    let speed = 0
    if (moving) {
        const home = { x: entry.world.spawn[0], z: entry.world.spawn[2] - (bot.where === 'gallery' ? 3 : 2) }
        bot.target ??= randomSpot(entry, home, bot.where === 'gallery' ? 7 : 2.5)
        const dx = bot.target.x - pose.x
        const dz = bot.target.z - pose.z
        const distance = Math.hypot(dx, dz)
        const cruise = riding ? 3.5 : now < bot.crouchUntil ? 1.1 : 1.9
        const stride = Math.min(distance, cruise * delta)
        const step = { x: dx / Math.max(distance, 1e-6) * stride, z: dz / Math.max(distance, 1e-6) * stride }
        const next = riding ? motion.rollMuseumWheelchair(entry.world, pose, step) : motion.moveMuseumVisitor(entry.world, pose, step)
        const travelled = Math.hypot(next.x - pose.x, next.z - pose.z)
        pose.yaw = motion.museumVisitorAngle(pose.yaw, Math.atan2(-dx, -dz), Math.min(1, delta * 6))
        pose.x = next.x
        pose.z = next.z
        speed = travelled / delta
        bot.wheelAngle += travelled / 0.3
        if (distance < 0.1 || travelled < 1e-4) {
            bot.target = null
            bot.pauseUntil = now + 600 + Math.random() * 2500
        }
    }
    pose.speed = speed
    pose.crouch = now < bot.crouchUntil ? 1 : 0
    bot.client.publish(entry.place, { ...pose, ...(bot.seat ? { seat: bot.seat, speed: 0 } : {}), emote: bot.emote,
        wheelchair: riding ? { id: bot.chair, wheelAngle: bot.wheelAngle, turnAngle: 0 } : null })
}

// Walks through a painting into another world the way the page does.
async function travel(bot, to) {
    if (bot.passage || bot.closed) return
    const from = bot.entry
    const painting = to === 'gallery' ? from.world.portals[0] : WORLDS[to].painting
    bot.passage = true
    if (bot.chair) {
        bot.client.wheelchairs.cancel(bot.chair)
        bot.chair = null
    }
    bot.client.beginPassage(from.place, painting.id)
    await wait(1300)
    if (bot.closed) return
    const arrival = to === 'gallery' ? from.painting : WORLDS[to].world.portals[0]
    const [x, , z] = arrival.position
    const [nx, , nz] = arrival.normal
    place(bot, to, randomSpot(WORLDS[to], { x: x + nx * 1.6, z: z + nz * 1.6 }, 0.4))
    bot.client.finishPassage(WORLDS[to].place, arrival.id, { x: bot.pose.x, z: bot.pose.z, yaw: bot.pose.yaw })
    await wait(950)
    bot.passage = null
}

function runBots(bots) {
    let last = performance.now()
    const timer = setInterval(() => {
        const now = performance.now()
        const delta = Math.min(0.05, (now - last) / 1000)
        last = now
        for (const bot of bots) {
            try {
                stepBot(bot, now, delta)
            } catch (error) {
                // A throw here is a client bug: record it once per bot and keep going.
                if (!bot.crashed) errors.push(`${bot.stats.name}: ${error.stack}`)
                bot.crashed = true
            }
        }
    }, 16)
    return () => clearInterval(timer)
}

const opened = bot => bot.client.status === 'open'
async function until(predicate, timeoutMs, label) {
    const started = Date.now()
    while (!predicate()) {
        if (Date.now() - started > timeoutMs) throw new Error(`timed out: ${label}`)
        await wait(100)
    }
}

function snapshot(bots) {
    return bots.map(bot => ({ out: bot.stats.out, in: bot.stats.in, upgrades: bot.stats.upgrades, outTypes: { ...bot.stats.outTypes } }))
}

// Message rates between two snapshots, per client and per room.
function rates(bots, before, seconds) {
    const rows = bots.map((bot, index) => ({
        name: bot.stats.name, where: bot.where, room: bot.client.room,
        outPerS: (bot.stats.out - before[index].out) / seconds,
        inPerS: (bot.stats.in - before[index].in) / seconds,
        outTypes: Object.fromEntries(Object.entries(bot.stats.outTypes).map(([type, n]) => [type, (n - (before[index].outTypes[type] ?? 0)) / seconds])),
    }))
    const byRoom = {}
    for (const row of rows) {
        byRoom[row.room] ??= { clients: 0, outPerS: 0, inPerS: 0 }
        byRoom[row.room].clients += 1
        byRoom[row.room].outPerS += row.outPerS
        byRoom[row.room].inPerS += row.inPerS
    }
    const total = rows.reduce((sum, row) => sum + row.outPerS, 0)
    const types = {}
    for (const row of rows) for (const [type, value] of Object.entries(row.outTypes)) types[type] = (types[type] ?? 0) + value / rows.length
    return {
        perClient: { outPerS: total / rows.length, inPerS: rows.reduce((sum, row) => sum + row.inPerS, 0) / rows.length, outTypes: types },
        byRoom,
        // Billed Durable Object requests per hour from incoming messages (20:1),
        // plus one sweep alarm about every 30 s per room.
        billedPerHourPerRoom: Object.fromEntries(Object.entries(byRoom).map(([room, value]) => [room, value.outPerS / 20 * 3600 + 120])),
        rows,
    }
}

function closeAll(bots) {
    for (const bot of bots) {
        bot.closed = true
        bot.client.close()
    }
}

const fmt = value => Number(value).toFixed(2)
function printRates(label, result) {
    log(`  ${label}: per client out ${fmt(result.perClient.outPerS)} msg/s, in ${fmt(result.perClient.inPerS)} msg/s`
        + ` (out by type ${Object.entries(result.perClient.outTypes).filter(([, v]) => v > 0.005).map(([t, v]) => `${t} ${fmt(v)}`).join(', ')})`)
    for (const [room, value] of Object.entries(result.byRoom)) {
        log(`    room ${room}: ${value.clients} clients, in to room ${fmt(value.outPerS)} msg/s, out of room ${fmt(value.inPerS)} msg/s,`
            + ` ≈ ${Math.round(result.billedPerHourPerRoom[room])} billed DO requests/hour`)
    }
}

// --- Browser tabs ---------------------------------------------------------------
let browser = null
const tabState = page => page.evaluate(() => ({ ...JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}'),
    badge: document.querySelector('.museum-room-status')?.textContent ?? null, room: window.__museumRoom?.room ?? null }))

// A real tab on the dev server that joins `friend` through a join link, so it
// opens the friend's album wing itself and is placed beside them.
async function openTab(friend, where) {
    const { chromium } = await import('playwright')
    browser ??= await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal'] })
    const context = await browser.newContext({ viewport: { width: 1200, height: 780 } })
    await context.addInitScript(() => Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined }))
    await context.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    // A reload or a renderer restart sends the tab back to the lobby; say which.
    page.on('framenavigated', frame => { if (frame === page.mainFrame() && page.__loaded) log(`  (tab navigated: ${frame.url().slice(0, 80)}…)`) })
    // Renderer trouble, and any console error (a caught render error sends the gallery back to its start screen).
    page.on('console', message => {
        if (message.type() === 'error' || /context lost|restor|renderer/i.test(message.text())) log(`  (tab console: ${message.text().slice(0, 300)})`)
    })
    const query = new URLSearchParams({ 'museum-multiplayer': ROOM_URL, 'museum-fixture': 'archive', 'museum-demo-visitors': '0',
        'museum-perf': '1', join: `${friend.client.room}-${friend.client.invite}` })
    await page.goto(`${VITE}/explore/immersive-gallery?${query}`)
    page.__loaded = true
    await page.getByRole('button', { name: /Begin walk-through|Continue exploring/ }).click({ timeout: 60_000 })
    await page.waitForFunction(space => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').space === space,
        WORLDS[where].place.space, { timeout: 30_000 }).catch(async (error) => {
        const state = await tabState(page)
        const status = await page.locator('.museum-portal-status').allTextContents()
        throw new Error(`the tab never reached ${where}: space ${state.space}, connection ${state.connection}, status ${JSON.stringify(status)}, errors ${errors}`, { cause: error })
    })
    // Placed beside the friend once in their world (the status line says how it went).
    const said = await page.waitForFunction(() => {
        const text = document.querySelector('.museum-portal-status')?.textContent ?? ''
        return /joined your friend|Could not|has left|cannot open|room is full/.test(text) && text
    }, null, { timeout: 15_000 }).then(handle => handle.jsonValue()).catch(() => null)
    const state = await tabState(page)
    const near = Math.hypot(state.player[0] - friend.pose.x, state.player[2] - friend.pose.z)
    log(`  tab joined ${friend.stats.name} in ${where} through a join link: "${said ?? 'no message seen'}", ${fmt(near)} m from them now`)
    if (said && !/joined your friend/.test(said)) errors.push(`join link: ${said}`)
    return { page, errors, close: () => context.close() }
}

// --- Scenarios ----------------------------------------------------------------
async function measured(name, bots, { seconds = DURATION_S, during } = {}) {
    const stop = runBots(bots)
    try {
        await until(() => bots.every(bot => opened(bot) || bot.client.status === 'full'), 20_000, `${name}: everyone connected`)
        await wait(WARMUP_S * 1000)
        const before = snapshot(bots)
        const started = Date.now()
        const running = { on: true }
        const extra = during?.(running)
        await wait(seconds * 1000)
        running.on = false
        await extra
        const result = rates(bots, before, (Date.now() - started) / 1000)
        printRates(name, result)
        return result
    } finally {
        stop()
    }
}

const SCENARIOS = {
    async gallery() {
        const server = await startRoomServer()
        try {
            const bots = Array.from({ length: 12 }, (_, index) => createBot({ behaviour: { ride: index < 4 } }))
            const result = await measured('12 in the gallery', bots)
            const spans = await server.spans()
            if (options.debug) for (const bot of bots) log(bot.stats.name, bot.stats.upgrades, JSON.stringify(bot.stats.outTypes), bot.stats.statuses.map(entry => entry.status).join('>'))
            closeAll(bots)
            return { ...result, rows: undefined, spans }
        } finally {
            await server.stop()
        }
    },

    async still() {
        const server = await startRoomServer()
        try {
            const bots = Array.from({ length: 12 }, () => createBot({ behaviour: { walk: false, emote: false, crouch: false } }))
            const result = await measured('12 standing in the gallery', bots)
            closeAll(bots)
            return { ...result, rows: undefined }
        } finally {
            await server.stop()
        }
    },

    async solo() {
        const server = await startRoomServer()
        try {
            const bots = [createBot({ behaviour: { emote: false } })]
            const result = await measured('1 walking alone', bots)
            closeAll(bots)
            return { ...result, rows: undefined }
        } finally {
            await server.stop()
        }
    },

    async split() {
        const server = await startRoomServer()
        try {
            const layoutOf = ['gallery', 'gallery', 'gallery', 'gallery', 'album1', 'album7', 'album7', 'album7', 'album25', 'album25', 'album25', 'album25']
            const bots = layoutOf.map((where, index) => createBot({ where, behaviour: { ride: index % 4 === 0 } }))
            // Three travellers keep moving between worlds through portals.
            const travellers = [bots[1], bots[5], bots[9]]
            const result = await measured('12 split over gallery and wings', bots, {
                during: async (running) => {
                    const routes = [['album25', 'gallery'], ['gallery', 'album7'], ['gallery', 'album1']]
                    let leg = 0
                    while (running.on) {
                        await Promise.all(travellers.map((bot, index) => travel(bot, routes[index][leg % 2])))
                        leg += 1
                        await wait(5000)
                    }
                },
            })
            // Everyone sees exactly the visitors in their own world.
            await wait(2500)
            const mismatched = bots.filter(bot => !bot.passage).map(bot => {
                const expected = bots.filter(other => other !== bot && !other.passage && other.where === bot.where).length
                const seen = bot.client.visitors.filter(visitor => visitor.fadingSince == null).length
                return { name: bot.stats.name, where: bot.where, expected, seen }
            }).filter(row => Math.abs(row.expected - row.seen) > 1)
            if (mismatched.length) errors.push(`split: rosters disagree ${JSON.stringify(mismatched)}`)
            log(`  rosters match their worlds: ${mismatched.length ? 'NO' : 'yes'}; travellers ended in ${travellers.map(bot => bot.where).join(', ')}`)
            closeAll(bots)
            return { ...result, rows: undefined, rostersMatch: !mismatched.length }
        } finally {
            await server.stop()
        }
    },

    async overflow() {
        const server = await startRoomServer()
        try {
            const bots = []
            for (let index = 0; index < 14; index += 1) {
                bots.push(createBot({ behaviour: { ride: false } }))
                // Arrive one by one, like people do; walking past full room 1 costs one refused hello.
                await until(() => opened(bots.at(-1)), 10_000, `bot ${index + 1} joined`)
            }
            const rooms = bots.map(bot => bot.client.room)
            log(`  rooms: ${rooms.join(' ')}`)
            const ok = rooms.slice(0, 12).every(room => room === 1) && rooms.slice(12).every(room => room === 2)
            if (!ok) errors.push(`overflow: unexpected rooms ${rooms.join(',')}`)
            const result = await measured('14 visitors over two rooms', bots, { seconds: Math.min(20, DURATION_S) })
            // Room 2 visitors only see each other.
            const seen = bots.slice(12).map(bot => bot.client.visitors.length)
            log(`  room 2 visitors each see ${seen.join(', ')} other(s)`)
            if (seen.some(count => count !== 1)) errors.push(`overflow: room 2 rosters ${seen}`)
            closeAll(bots)
            return { rooms, upgrades: bots.map(bot => bot.stats.upgrades), roomTwoRosters: seen, ...result, rows: undefined }
        } finally {
            await server.stop()
        }
    },

    async follow() {
        const server = await startRoomServer({ MAX_VISITORS: '2' })
        try {
            // Room 1 holds two; the friend lands in room 2 and walks into the 7-photo wing.
            const crowd = [createBot(), createBot()]
            await until(() => crowd.every(opened), 10_000, 'room 1 filled')
            const friend = createBot({ where: 'gallery', behaviour: { emote: false } })
            const stop = runBots([...crowd, friend])
            await until(() => opened(friend), 10_000, 'friend joined')
            await travel(friend, 'album7')
            await wait(1500)
            const link = { room: friend.client.room, invite: friend.client.invite }
            const joiner = createBot({ follow: link, behaviour: { walk: false } })
            await until(() => joiner.stats.follow, 10_000, 'join link answered')
            const answer = joiner.stats.follow
            if (options.debug) log(JSON.stringify({ answer, joiner: joiner.stats.statuses, friend: friend.stats.statuses, friendId: friend.client.id }))
            log(`  friend in room ${link.room} at ${friend.where}; joiner landed in room ${joiner.client.room}, told`
                + ` ${answer.found ? `${answer.space} (${fmt(answer.x)}, ${fmt(answer.z)})` : 'not found'}`)
            if (!answer.found || answer.space !== WORLDS.album7.place.space || joiner.client.room !== link.room) {
                errors.push(`follow: ${JSON.stringify(answer)}`)
            }
            // The friend leaves; a second link finds nobody and says so.
            friend.closed = true
            friend.client.close()
            await wait(500)
            const late = createBot({ follow: link, behaviour: { walk: false } })
            await until(() => late.stats.follow, 10_000, 'second link answered')
            log(`  after the friend left: found=${late.stats.follow.found}`)
            if (late.stats.follow.found) errors.push('follow: a departed friend was still found')
            stop()
            closeAll([...crowd, joiner, late])
            return { answer, afterLeaving: late.stats.follow }
        } finally {
            await server.stop()
        }
    },

    async budget() {
        // ~12 bots send about 50 messages/s, 2.5 billed requests/s: 400 requests
        // trips the guard after two to three minutes. The window is 7 minutes,
        // so the next one opens with room to spare: rejoins spread over up to 2
        // minutes must not use the new window up before the last one is back.
        const windowMs = 420_000
        const server = await startRoomServer({ BUDGET_REQUESTS: '400', BUDGET_WINDOW_MS: String(windowMs) })
        try {
            // Two keep riding the whole time, so the switch to solo always has seats to keep.
            // With --vite, a real tab takes the twelfth place and dances in a 7-photo wing beside two bots.
            const bots = Array.from({ length: VITE ? 11 : 12 }, (_, index) => createBot({ where: VITE && index >= 9 ? 'album7' : 'gallery',
                behaviour: { ride: index < 2 ? 'always' : false, ...(VITE && index >= 9 ? { walk: false, emote: false } : {}) } }))
            const stop = runBots(bots)
            await until(() => bots.every(opened), 15_000, 'everyone connected')
            const tab = VITE ? await openTab(bots[9], 'album7') : null
            if (tab) {
                // The join can place the tab between its friend and a bench in a narrow
                // bay, where the Renegade (1.2 m of room) correctly will not fit. Move to
                // the nearest spot in this wing where it does, then dance.
                const moved = await tab.page.evaluate(async () => {
                    const motion = await import('/src/utils/museumVisitorMotion.js')
                    const { museumEmote } = await import('/src/utils/museumEmotes.js')
                    const { camera } = window.museumPerfThree()
                    const { world } = window.museumPerfWorld()
                    const others = window.__museumRoom.visitors.filter(visitor => visitor.pose).map(visitor => ({ x: visitor.pose.x, z: visitor.pose.z }))
                    const renegade = museumEmote('renegade')
                    let best = null
                    for (let z = camera.position.z - 12; z <= camera.position.z + 12; z += 0.25) {
                        for (let x = -4; x <= 4; x += 0.25) {
                            const distance = Math.hypot(x - camera.position.x, z - camera.position.z)
                            if ((!best || distance < best.distance) && motion.museumEmoteFits(world, { x, z }, renegade, others)) best = { x, z, distance }
                        }
                    }
                    if (best) {
                        camera.position.x = best.x
                        camera.position.z = best.z
                    }
                    return best && { x: +best.x.toFixed(2), z: +best.z.toFixed(2), from: +best.distance.toFixed(2), others: others.length }
                }).catch(error => `could not move: ${error.message}`)
                log(`  tab moved to open floor for the Renegade: ${JSON.stringify(moved)}`)
                await wait(600)
                for (let attempt = 0; attempt < 4 && (await tabState(tab.page)).emote !== 'renegade'; attempt += 1) {
                    // Dance where it was placed; if someone walked up meanwhile, step aside.
                    if (attempt > 0) {
                        const key = ['s', 'a', 'd'][attempt - 1]
                        await tab.page.keyboard.down(key)
                        await wait(450)
                        await tab.page.keyboard.up(key)
                        await wait(600)
                    }
                    await tab.page.keyboard.down('b')
                    await tab.page.keyboard.press('8')
                    await tab.page.keyboard.up('b')
                    await wait(1500)
                }
                tab.before = await tabState(tab.page)
                if (tab.before.space !== WORLDS.album7.place.space) log(`  (the tab is back in ${tab.before.space}, recovering: ${await tab.page.locator('.museum-renderer-recovery').count()})`)
                if (tab.before.emote !== 'renegade') errors.push(`budget: the tab could not dance (${await tab.page.locator('.museum-emote-status').textContent().catch(() => '')})`)
            }
            const startedAt = Date.now()
            const riding = () => bots.filter(bot => bot.chair && bot.client.wheelchairs.status(bot.chair).state === 'granted')
            let ridersBefore = []
            await until(() => {
                if (bots.some(bot => bot.client.status === 'resting')) return true
                ridersBefore = riding().map(bot => bot.stats.name)
                return false
            }, windowMs * 2, 'the guard tripped')
            const trippedAt = Date.now()
            await until(() => bots.every(bot => bot.client.status === 'resting'), 10_000, 'everyone resting')
            const restingUntil = Math.max(...bots.map(bot => bot.client.restingUntil))
            log(`  guard tripped after ${fmt((trippedAt - startedAt) / 1000)} s; all ${bots.length} resting until window end (+${fmt((restingUntil - Date.now()) / 1000)} s)`)
            // Solo: own chairs kept, nobody moved by the switch, others faded away.
            await wait(1000)
            const keptSeats = ridersBefore.filter(name => {
                const bot = bots.find(candidate => candidate.stats.name === name)
                return bot.client.wheelchairs.status(bot.chair).state === 'granted'
            })
            const rostersEmpty = bots.every(bot => bot.client.visitors.length === 0)
            log(`  riders before ${ridersBefore.length}, still seated alone ${keptSeats.length}; rosters emptied: ${rostersEmpty}`)
            if (!ridersBefore.length || keptSeats.length !== ridersBefore.length || !rostersEmpty) {
                errors.push('budget: solo switch lost a seat or kept ghosts')
            }
            if (tab) {
                // The tab stays exactly where and how it was: same wing, same spot, still dancing; others gone; badge says why.
                const after = await tabState(tab.page)
                const moved = Math.hypot(after.player[0] - tab.before.player[0], after.player[2] - tab.before.player[2])
                log(`  tab: ${after.connection}, ${after.space === tab.before.space ? 'same wing' : 'MOVED WING'}, moved ${fmt(moved)} m,`
                    + ` emote ${after.emote}, remote avatars ${after.visitors.length}, badge "${after.badge}"`)
                if (after.connection !== 'resting' || after.space !== tab.before.space || moved > 0.05 || after.emote !== 'renegade'
                    || after.visitors.length || !/resting/.test(after.badge ?? '')) errors.push(`budget: the tab did not switch to solo cleanly ${JSON.stringify(after)}`)
                if (tab.errors.length) errors.push(`budget: tab errors ${tab.errors.join(' | ')}`)
            }

            // No retry storm: no upgrades until the window ends.
            const upgradesAtRest = bots.reduce((sum, bot) => sum + bot.stats.upgrades, 0)
            await wait(Math.max(0, restingUntil - Date.now() - 2000))
            const early = bots.reduce((sum, bot) => sum + bot.stats.upgrades, 0) - upgradesAtRest
            log(`  upgrades attempted while resting: ${early}`)
            if (early) errors.push(`budget: ${early} reconnects while resting`)
            // The new window: everyone comes back within the jitter (up to 2 minutes).
            await until(() => bots.every(opened), 150_000, 'everyone rejoined')
            const backAt = Date.now()
            await wait(3000)
            const seats = keptSeats.filter(name => {
                const bot = bots.find(candidate => candidate.stats.name === name)
                return bot.chair && bot.client.wheelchairs.status(bot.chair).state === 'granted'
            })
            const seen = bots.map(bot => bot.client.visitors.length)
            log(`  all rejoined ${fmt((backAt - restingUntil) / 1000)} s after the window opened; rosters ${Math.min(...seen)}–${Math.max(...seen)}; seats kept ${seats.length}`)
            if (seats.length !== keptSeats.length) errors.push('budget: a seat was lost on rejoin')
            if (tab) {
                await tab.page.waitForFunction(() => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').connection === 'open', null, { timeout: 150_000 })
                    .catch(async (error) => {
                        const state = await tab.page.evaluate(() => ({ status: window.__museumRoom?.status, until: window.__museumRoom?.restingUntil,
                            now: Date.now(), hidden: document.hidden, connection: JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').connection }))
                        throw new Error(`the tab did not rejoin: ${JSON.stringify(state)}`, { cause: error })
                    })
                await wait(3000)
                const back = await tabState(tab.page)
                log(`  tab rejoined: ${back.connection} in room ${back.room}, ${back.visitors.length} remote avatars again, still ${back.emote ?? 'not dancing'};`
                    + ` bots in rooms ${bots.map(bot => bot.client.room).join(' ')}`)
                if (back.visitors.length !== 2) errors.push(`budget: the tab sees ${back.visitors.length} visitors after rejoining`)
                await tab.close()
            }
            stop()
            closeAll(bots)
            return { trippedAfterS: (trippedAt - startedAt) / 1000, ridersBefore: ridersBefore.length, keptSeats: keptSeats.length,
                upgradesWhileResting: early, rejoinedAfterS: (backAt - restingUntil) / 1000, rosters: seen }
        } finally {
            await server.stop()
        }
    },

    async idle() {
        const server = await startRoomServer()
        try {
            const bots = Array.from({ length: 6 }, () => createBot())
            const stop = runBots(bots)
            await until(() => bots.every(opened), 10_000, 'everyone connected')
            await wait(8000)
            stop()
            closeAll(bots)
            const leftAt = Date.now()
            await wait(3000)
            const settled = await server.spans(leftAt - 500)
            // Give any stray alarm time to fire: the hello sweep is 10 s, the idle sweep 30 s.
            await wait(35_000)
            const later = await server.spans(leftAt + 3000)
            const describe = spans => Object.entries(spans).map(([key, { n }]) => `${key}×${n}`).join(', ') || 'nothing'
            log(`  as everyone left: ${describe(settled)}`)
            log(`  in the 35 s after: ${describe(later)}`)
            const deleted = Object.keys(settled).some(key => key.includes('deleteAlarm'))
            if (!deleted || Object.keys(later).length) errors.push(`idle: rooms were not idle (${describe(later)})`)
            return { onLeave: settled, afterwards: later }
        } finally {
            await server.stop()
        }
    },

    async lone() {
        const server = await startRoomServer()
        try {
            const alone = createBot({ behaviour: { emote: false, crouch: false } })
            const stop = runBots([alone])
            await until(() => opened(alone), 10_000, 'the lone visitor connected')
            // Past the opening clock sync and the room's first hello sweep (10 s).
            await wait(15_000)
            const quietFrom = Date.now()
            const before = snapshot([alone])
            const quietSeconds = Math.max(130, DURATION_S)
            await wait(quietSeconds * 1000)
            const sent = { ...alone.stats.outTypes }
            for (const [type, n] of Object.entries(before[0].outTypes)) sent[type] -= n
            const roomWork = await server.spans(quietFrom)
            const described = Object.entries(roomWork).map(([key, { n }]) => `${key}×${n}`).join(', ') || 'nothing'
            const messages = Object.values(sent).reduce((sum, n) => sum + n, 0)
            // Billed at most: every message (alive included, if Cloudflare bills auto-responses),
            // plus the lone sweep alarm and its ledger report every loneIdleTimeoutMs.
            const perHour = messages / 20 * 3600 / quietSeconds + 2 * 3_600_000 / 600_000
            log(`  alone, walking for ${quietSeconds} s: sent ${JSON.stringify(sent)}; room work ${described};`
                + ` ≈ ${fmt(perHour)} billed requests/hour at most`)
            if (Object.keys(roomWork).some(key => /websocket|alarm|do:/.test(key))) errors.push(`lone: the room woke while the visitor was alone (${described})`)
            if ((sent.pose ?? 0) + (sent.ping ?? 0) > 0) errors.push(`lone: a lone visitor sent ${JSON.stringify(sent)}`)
            if (alone.client.status !== 'open') errors.push(`lone: the link dropped (${alone.client.status})`)

            // A friend opens a join link: the answer is where the lone visitor is now,
            // though the room last heard from them over two minutes ago.
            const joinedAt = Date.now()
            const friend = createBot({ follow: { room: alone.client.room, invite: alone.client.invite }, behaviour: { walk: false } })
            stop()
            const both = runBots([alone, friend])
            await until(() => friend.stats.follow, 10_000, 'the join link was answered')
            const answeredAfter = Date.now() - joinedAt
            const answer = friend.stats.follow
            const off = Math.hypot(answer.x - alone.pose.x, answer.z - alone.pose.z)
            // Put the friend beside them, then time how soon each sees the other.
            friend.pose.x = answer.x + 1
            friend.pose.z = answer.z
            const seen = { friend: null, alone: null }
            await until(() => {
                if (seen.friend == null && friend.client.visitors.some(visitor => visitor.id === alone.client.id)) seen.friend = Date.now() - joinedAt
                if (seen.alone == null && alone.client.visitors.some(visitor => visitor.id === friend.client.id)) seen.alone = Date.now() - joinedAt
                return seen.friend != null && seen.alone != null
            }, 10_000, 'both see each other')
            log(`  join link answered ${answeredAfter} ms after the friend connected, ${fmt(off)} m from where the lone visitor`
                + ` really was (fresh: ${answer.fresh !== false}); the friend saw them after ${seen.friend} ms, they saw the friend after ${seen.alone} ms`)
            if (off > 2) errors.push(`lone: the join link pointed ${fmt(off)} m away`)
            both()
            closeAll([alone, friend])
            return { quietSeconds, sent, roomWork, billedPerHourAtMost: perHour, followAnsweredMs: answeredAfter, followOffM: off,
                friendSawMs: seen.friend, loneSawMs: seen.alone }
        } finally {
            await server.stop()
        }
    },

    async abuse() {
        // A test-only share of 200 billed requests per address (25,000 in production)
        // so the cap trips within the run; the rate limit and socket cap are the real ones.
        const server = await startRoomServer({ ADDRESS_DAILY_REQUESTS: '200', MAX_CONNECTIONS_PER_ADDRESS: String(CONNECTIONS_PER_ADDRESS) })
        try {
            const honest = Array.from({ length: 6 }, () => createBot())
            const stop = runBots(honest)
            await until(() => honest.every(opened), 10_000, 'honest visitors connected')
            const before = snapshot(honest)
            const startedAt = Date.now()
            const attacker = '203.0.113.66'
            const sockets = []
            const codes = {}
            const tally = () => {
                for (let index = sockets.length - 1; index >= 0; index -= 1) {
                    const socket = sockets[index]
                    if (socket.closed == null) continue
                    codes[socket.closed] = (codes[socket.closed] ?? 0) + 1
                    sockets.splice(index, 1)
                }
                return sockets.filter(socket => socket.welcome).length
            }
            // 1. Squat: fifteen sockets in each of the four rooms at once, then hold them quietly.
            for (let room = 1; room <= 4; room += 1) {
                for (let index = 0; index < 15; index += 1) sockets.push(Object.assign(rawSocket(attacker, room), { room }))
            }
            const squatting = []
            for (let tick = 0; tick < 50; tick += 1) {
                await wait(100)
                squatting.push(tally())
            }
            const held = tally()
            log(`  squatting: 60 sockets tried across 4 rooms; ${Math.max(...squatting)} open at the peak, ${held} held after 5 s;`
                + ` closes ${JSON.stringify(codes)}`)
            if (held > CONNECTIONS_PER_ADDRESS) errors.push(`abuse: one address held ${held} sockets`)
            // 2. Flood: every socket pings 50 times a second and anything closed is reopened 100 ms later.
            let limitedAt = null
            const floodStarted = Date.now()
            const flood = setInterval(() => {
                for (const socket of sockets) if (socket.welcome) socket.send({ type: 'ping', n: socket.sent, t: 0 })
            }, 20)
            const keepOpen = setInterval(() => {
                const closes = { ...codes }
                tally()
                if (limitedAt == null && (codes[4014] ?? 0) > (closes[4014] ?? 0)) limitedAt = Date.now()
                for (let room = 1; room <= 4; room += 1) {
                    const mine = sockets.filter(socket => socket.room === room).length
                    for (let extra = mine; extra < 15; extra += 1) sockets.push(Object.assign(rawSocket(attacker, room), { room }))
                }
            }, 100)
            await wait(Math.max(20, DURATION_S - 5) * 1000)
            clearInterval(flood)
            clearInterval(keepOpen)
            const openAtEnd = tally()
            for (const socket of sockets) socket.ws.close()
            const seconds = (Date.now() - startedAt) / 1000
            const result = rates(honest, before, seconds)
            const statuses = honest.map(bot => bot.stats.statuses.at(-1)?.status)
            const disturbed = honest.filter(bot => bot.stats.statuses.some(entry => entry.at >= startedAt && entry.status !== 'open'))
            const upgrades = honest.reduce((sum, bot) => sum + bot.stats.upgrades, 0)
            log(`  flooding: limited ${limitedAt ? `${fmt((limitedAt - floodStarted) / 1000)} s` : 'never'} after it began;`
                + ` ${openAtEnd} attacker sockets open at the end; closes ${JSON.stringify(codes)}`)
            log(`  honest visitors: ${statuses.join(', ')}; ${disturbed.length} disturbed, ${upgrades - honest.length} reconnects;`
                + ` each still sends ${fmt(result.perClient.outPerS)} msg/s and receives ${fmt(result.perClient.inPerS)} msg/s`)
            if (!limitedAt) errors.push('abuse: the flooding address was never limited')
            if (openAtEnd) errors.push(`abuse: ${openAtEnd} attacker sockets still open`)
            if (disturbed.length || upgrades !== honest.length) errors.push(`abuse: honest visitors were disturbed (${statuses})`)
            stop()
            closeAll(honest)
            return { squatPeak: Math.max(...squatting), squatHeld: held, closes: codes,
                limitedAfterFloodS: limitedAt ? (limitedAt - floodStarted) / 1000 : null, honest: statuses, honestRates: result.perClient }
        } finally {
            await server.stop()
        }
    },

    async cheat() {
        const server = await startRoomServer()
        try {
            const watchers = [createBot({ behaviour: { walk: false, emote: false, crouch: false } }),
                createBot({ behaviour: { walk: false, emote: false, crouch: false } })]
            const stop = runBots(watchers)
            await until(() => watchers.every(opened), 10_000, 'watchers connected')
            const cheat = rawSocket('203.0.113.77')
            await until(() => cheat.welcome, 10_000, 'cheater welcomed')
            const place = WORLDS.gallery.place
            const start = { x: layout.spawn[0], z: layout.spawn[2] - 2 }
            let stamp = cheat.welcome.now
            const poseAt = (x, z, extra = {}) => ({ ...place, x, z, yaw: 0, height: 0, speed: 3, ...extra })
            cheat.send({ type: 'pose', t: stamp, pose: poseAt(start.x, start.z) })
            await wait(MOVEMENT.settleMs + 500)
            const trace = []
            const sampler = setInterval(() => {
                const seen = watchers[0].client.visitors.find(visitor => visitor.id === cheat.welcome.id)
                if (seen?.pose) trace.push({ at: Date.now(), x: seen.pose.x, z: seen.pose.z, seat: seen.pose.seat ?? null })
            }, 20)
            // 1. Teleport 30 m in one message, right after an ordinary pose (after a
            // silence the room allows what the visitor could have walked meanwhile).
            stamp = Math.max(stamp + 100, Date.now())
            cheat.send({ type: 'pose', t: stamp, pose: poseAt(start.x, start.z) })
            await wait(100)
            stamp += 100
            cheat.send({ type: 'pose', t: stamp, pose: poseAt(start.x, start.z - 30) })
            await wait(300)
            const afterTeleport = trace.at(-1)
            // 2. Speed hack: claims 30 m/s for 3 s.
            let z = start.z - 30
            for (let step = 0; step < 30; step += 1) {
                stamp += 100
                z -= 3
                cheat.send({ type: 'pose', t: stamp, pose: poseAt(start.x, z, { speed: 8 }) })
                await wait(100)
            }
            await wait(500)
            const samples = watchers[0].client.visitors.find(visitor => visitor.id === cheat.welcome.id).timeline.samples
            let fastest = 0
            for (let index = 1; index < samples.length; index += 1) {
                const seconds = (samples[index].t - samples[index - 1].t) / 1000
                if (seconds > 0) fastest = Math.max(fastest, Math.hypot(samples[index].pose.x - samples[index - 1].pose.x,
                    samples[index].pose.z - samples[index - 1].pose.z) / seconds)
            }
            const travelled = Math.hypot(trace.at(-1).x - start.x, trace.at(-1).z - start.z)
            // 3. A stamp an hour ahead, then one from the past.
            const relayed = []
            const listen = setInterval(() => {
                const seen = watchers[1].client.visitors.find(visitor => visitor.id === cheat.welcome.id)
                const newest = seen?.timeline.samples.at(-1)
                if (newest && relayed.at(-1)?.t !== newest.t) relayed.push({ t: newest.t, at: Date.now() })
            }, 10)
            cheat.send({ type: 'pose', t: stamp + 3_600_000, pose: poseAt(trace.at(-1).x, trace.at(-1).z) })
            await wait(300)
            cheat.send({ type: 'pose', t: stamp - 5_000, pose: poseAt(trace.at(-1).x, trace.at(-1).z + 0.1) })
            await wait(300)
            clearInterval(listen)
            const ahead = Math.max(...relayed.map(entry => entry.t - entry.at))
            // 4. A seat someone already holds.
            const seat = 'room-1-bench-1:l1'
            watchers[1].seat = seat
            await wait(500)
            stamp = Date.now()
            cheat.send({ type: 'pose', t: stamp, pose: poseAt(trace.at(-1).x, trace.at(-1).z, { speed: 0, seat }) })
            await wait(500)
            clearInterval(sampler)
            const stolen = watchers[0].client.visitors.find(visitor => visitor.id === cheat.welcome.id)?.pose.seat ?? null
            const honestSeat = watchers[0].client.visitors.find(visitor => visitor.id === watchers[1].client.id)?.pose.seat ?? null
            log(`  teleport of 30 m shown as ${fmt(Math.hypot(afterTeleport.x - start.x, afterTeleport.z - start.z))} m;`
                + ` 90 m claimed in 3 s at 30 m/s shown as ${fmt(travelled)} m, fastest ${fmt(fastest)} m/s between samples`)
            log(`  a stamp an hour ahead was relayed at most ${fmt(ahead / 1000)} s ahead of the watcher's clock;`
                + ` bench seat kept by the first sitter: ${honestSeat === seat && stolen == null}`)
            const allowance = MOVEMENT.walkSpeed * 3.5 + MOVEMENT.slack + MOVEMENT.walkSpeed * MOVEMENT.burstSeconds + 1
            if (travelled > allowance) errors.push(`cheat: the speed hack covered ${fmt(travelled)} m`)
            if (Math.hypot(afterTeleport.x - start.x, afterTeleport.z - start.z) > MOVEMENT.slack + MOVEMENT.walkSpeed * MOVEMENT.burstSeconds + 1) {
                errors.push('cheat: the teleport went through')
            }
            if (ahead > 5_000) errors.push(`cheat: a future stamp was relayed ${ahead} ms ahead`)
            if (stolen != null || honestSeat !== seat) errors.push(`cheat: bench seat stolen (${stolen}, ${honestSeat})`)
            cheat.ws.close()
            stop()
            closeAll(watchers)
            return { teleportShownM: Math.hypot(afterTeleport.x - start.x, afterTeleport.z - start.z), speedHackTravelledM: travelled,
                fastestMps: fastest, futureStampAheadMs: ahead, seatKept: honestSeat === seat && stolen == null }
        } finally {
            await server.stop()
        }
    },

    async browsers() {
        if (!VITE) throw new Error('browsers needs --vite=<dev server origin>')
        const server = await startRoomServer()
        const results = {}
        try {
            for (const where of ['album25', 'album7', 'gallery']) {
                // Gallery riders board before the measurement: boarding itself is a deliberate snap to the seat.
                // The two the tabs join stand still; bots do not collide with the tabs'
                // players, so one walking straight through a tab would not be a real case.
                const bots = Array.from({ length: 10 }, (_, index) => createBot({ where,
                    behaviour: { ride: where === 'gallery' && index >= 8 ? 'always' : false, ...(index < 2 ? { walk: false } : {}) } }))
                const stop = runBots(bots)
                await until(() => bots.every(opened), 10_000, `${where} bots connected`)
                const tabs = [await openTab(bots[0], where), await openTab(bots[1], where)]
                const fingerprint = (await tabState(tabs[0].page)).layout
                if (fingerprint !== WORLDS[where].place.layout) errors.push(`browsers: ${where} layout ${fingerprint} differs from the bots' ${WORLDS[where].place.layout}`)
                await wait(4000)
                // Frame times, and the remote avatars' frame-to-frame motion.
                const samples = await Promise.all(tabs.map(({ page }) => page.evaluate(async () => {
                    window.__museumNetTrace = []
                    const frames = []
                    let last = performance.now()
                    await new Promise(resolve => {
                        const tick = (now) => {
                            frames.push(now - last)
                            last = now
                            if (frames.length < 600) requestAnimationFrame(tick)
                            else resolve()
                        }
                        requestAnimationFrame(tick)
                    })
                    const trace = window.__museumNetTrace
                    window.__museumNetTrace = null
                    const byId = new Map()
                    for (const sample of trace) {
                        if (!byId.has(sample.id)) byId.set(sample.id, [])
                        byId.get(sample.id).push(sample)
                    }
                    let worstSpeed = 0
                    let worstStep = 0
                    for (const list of byId.values()) {
                        for (let index = 1; index < list.length; index += 1) {
                            const step = Math.hypot(list[index].x - list[index - 1].x, list[index].z - list[index - 1].z)
                            const seconds = (list[index].t - list[index - 1].t) / 1000
                            worstStep = Math.max(worstStep, step)
                            if (seconds >= 0.008) worstSpeed = Math.max(worstSpeed, step / seconds)
                        }
                    }
                    const sorted = frames.slice(5).sort((a, b) => a - b)
                    const scene = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
                    return { medianFrameMs: sorted[Math.floor(sorted.length / 2)], p95FrameMs: sorted[Math.floor(sorted.length * 0.95)],
                        remoteVisible: scene.visitors?.filter(visitor => visitor.visible).length ?? 0, remoteTotal: scene.visitors?.length ?? 0,
                        worstSpeed, worstStep, connection: scene.connection }
                })))
                const pageErrors = tabs.flatMap(tab => tab.errors)
                results[where] = { tabs: samples, pageErrors }
                for (const [index, sample] of samples.entries()) {
                    log(`  ${where} tab ${index + 1}: ${sample.remoteTotal} remote avatars (${sample.remoteVisible} on screen), frame median ${fmt(sample.medianFrameMs)} ms,`
                        + ` p95 ${fmt(sample.p95FrameMs)} ms, worst remote speed ${fmt(sample.worstSpeed)} m/s, worst step ${fmt(sample.worstStep)} m`)
                    if (sample.remoteTotal !== 11) errors.push(`browsers: ${where} tab saw ${sample.remoteTotal} remote avatars`)
                    // Bots walk under 2 m/s and ride 3.5 m/s; a snap would be far faster.
                    if (sample.worstSpeed > 9 || sample.worstStep > 0.3) errors.push(`browsers: ${where} remote motion snapped (${fmt(sample.worstSpeed)} m/s)`)
                }
                if (pageErrors.length) errors.push(`browsers: ${where} page errors ${pageErrors.join(' | ')}`)
                await Promise.all(tabs.map(tab => tab.close()))
                stop()
                closeAll(bots)
                await wait(1500)
            }
            return results
        } finally {
            await server.stop()
        }
    },
}

try {
    for (const name of scenarios) {
        log(`\n# ${name}`)
        try {
            report.scenarios[name] = await SCENARIOS[name]()
        } catch (error) {
            errors.push(`${name}: ${error.message}`)
            log(`  failed: ${error.stack}`)
        }
    }
} finally {
    await browser?.close()
    await vite.close()
}
report.errors = errors
if (options.report) writeFileSync(String(options.report), `${JSON.stringify(report, null, 2)}\n`)
log(errors.length ? `\n${errors.length} problem(s):\n- ${errors.join('\n- ')}` : '\nNo errors.')
process.exit(errors.length ? 1 : 0)
