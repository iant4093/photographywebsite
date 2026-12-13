// Player-versus-player contact over a laggy network. Two or three tabs share
// a room through the network simulator (one with a skewed wall clock), walk
// into each other in scripted scenarios, and every page checks every frame:
// the camera never renders inside a displayed remote body, remote bodies
// stay out of walls and furniture and do not snap during contact, everyone
// can walk away, and both pages agree on where everyone rests afterwards.
//
//   MUSEUM_PREVIEW_ORIGIN=http://127.0.0.1:4342 MUSEUM_PREVIEW_CHROME_CHANNEL=chrome \
//     node tests/browser/museum-player-collision-check.mjs
//
// MUSEUM_NETS        ';'-separated simulator profiles (default: 150±60 ms 5% loss; 300±120 ms 10% loss)
// MUSEUM_SCENARIOS   comma-separated scenario names to run (default: all)
// MUSEUM_ROOM_URL    a real room server (e.g. ws://127.0.0.1:8787/room from `wrangler dev`)
// MUSEUM_COLLISION_ENFORCE=0   report numbers without failing
// MUSEUM_COLLISION_REPORT=file write the per-scenario numbers as JSON
// MUSEUM_COLLISION_TRACE=prefix write each page's per-frame positions per scenario
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const base = process.env.MUSEUM_PREVIEW_ORIGIN || 'http://127.0.0.1:4173'
const channel = process.env.MUSEUM_PREVIEW_CHROME_CHANNEL || undefined
const nets = (process.env.MUSEUM_NETS || 'latency:150,jitter:60,loss:0.05;latency:300,jitter:120,loss:0.1').split(';')
const only = process.env.MUSEUM_SCENARIOS?.split(',').map(name => name.trim()).filter(Boolean)
const enforce = process.env.MUSEUM_COLLISION_ENFORCE !== '0'
const roomTarget = process.env.MUSEUM_ROOM_URL ? encodeURIComponent(process.env.MUSEUM_ROOM_URL) : '1'
const skewMs = 2500
const entryButton = /Begin walk-through|Continue exploring/

// Tolerances. Bodies may touch; a frame inside another body by more than
// TOUCH metres fails. A displayed remote may glide to catch up, but never
// faster than its follow speed (a jump is a snap). Pages agree on resting
// positions within AGREE metres, and everyone walks WALK_AWAY in 0.5 s.
const TOUCH = 0.05
const AGREE = 0.12
const WALK_AWAY = 0.3

const browser = await chromium.launch({ channel, headless: true,
    args: process.platform === 'darwin' ? ['--use-angle=metal'] : [] })
const results = []
const failures = []

const report = page => page.evaluate(() => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}'))
const until = (page, predicate, argument, timeout = 30000) => page.waitForFunction(predicate, argument, { polling: 50, timeout })
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

// Runs in each page: samples the rendered scene once per animation frame.
function installMonitor() {
    return (async () => {
        const motion = await import('/src/utils/museumVisitorMotion.js')
        const { MUSEUM_WHEELCHAIR } = await import('/src/utils/museumWheelchairs.js')
        const { museumEmote } = await import('/src/utils/museumEmotes.js')
        const monitor = window.__bump = { on: false, stats: null, models: [], scannedAt: -Infinity, previous: new Map(), camera: null }
        const bodyRadius = wheelchair => wheelchair ? MUSEUM_WHEELCHAIR.radius : motion.MUSEUM_VISITOR_RADIUS
        monitor.reset = () => {
            monitor.previous.clear()
            monitor.camera = null
            monitor.stats = { frames: 0, overlap: -Infinity, overlapFrames: 0, footprint: -Infinity, wall: 0, wallWorst: null,
                snapFrames: 0, contactSpeed: 0, speed: 0, ownStep: 0, worst: null, contactFrames: 0 }
        }
        monitor.reset()
        function tick(time) {
            requestAnimationFrame(tick)
            if (!monitor.on) return
            const three = window.museumPerfThree?.()
            const colliders = window.__museumVisitorColliders?.current
            if (!three || !colliders) return
            if (time - monitor.scannedAt > 500) {
                monitor.models = three.scene.getObjectsByProperty('name', 'visitor-model')
                monitor.scannedAt = time
            }
            const state = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
            if (state.travelling) return monitor.previous.clear()
            const camera = three.camera.position
            // The viewer's reach this frame: its body, chair or playing emote.
            const own = window.__museumViewer?.current?.radius ?? bodyRadius(state.wheelchair)
            const stats = monitor.stats
            stats.frames += 1
            if (monitor.camera) stats.ownStep = Math.max(stats.ownStep, Math.hypot(camera.x - monitor.camera.x, camera.z - monitor.camera.z))
            monitor.camera = { x: camera.x, z: camera.z }
            if (monitor.trace) monitor.trace.push([Math.round(time), +camera.x.toFixed(3), +camera.z.toFixed(3),
                ...monitor.models.filter(model => model.userData.inSpace).flatMap(model => [+model.position.x.toFixed(3), +model.position.z.toFixed(3),
                    model.userData.wheelchair ? 1 : 0]),
                ...window.__museumRoom.visitors.flatMap(visitor => [+visitor.pose?.x.toFixed(3), +visitor.pose?.z.toFixed(3),
                    visitor.pose?.wheelchair ? 1 : 0]),
                colliders.collisionWorld.obstacles?.length ?? 0, [...colliders.riddenChairIds].join('|')])
            for (const model of monitor.models) {
                const id = model.parent?.name
                const data = model.userData
                if (!data.inSpace) {
                    monitor.previous.delete(id)
                    continue
                }
                const { x, z } = model.position
                const riding = Boolean(data.wheelchair)
                const playing = museumEmote(data.emote?.id)
                const body = Math.max(bodyRadius(riding), playing?.radius ?? 0)
                const distance = Math.hypot(x - camera.x, z - camera.z)
                // The rendered body (plus a playing emote's reach) against the viewer's.
                const overlap = own + body - distance
                if (overlap > stats.overlap) {
                    stats.overlap = overlap
                    stats.worst = { id, x, z, camera: [camera.x, camera.z], own, body, emote: data.emote?.id ?? null, riding }
                }
                if (overlap > 0.05) stats.overlapFrames += 1
                // The collider radius, which also covers an emote blending out.
                stats.footprint = Math.max(stats.footprint, own + data.radius - distance)
                const world = colliders.collisionWorld
                const clear = riding ? motion.isMuseumWheelchairPositionWalkable(world, x, z)
                    || motion.isMuseumVisitorPositionWalkable({ ...world, roundObstacleCorners: true }, x, z, bodyRadius(true) - 0.03)
                    : motion.isMuseumVisitorPositionWalkable(world, x, z, bodyRadius(false) - 0.03)
                if (!clear) {
                    // The hosted room keeps chairs where earlier scenarios parked them, so a
                    // teleported or arriving player can start on one. That player walks
                    // straight off it (museumMovementWorld); count it apart from walls.
                    const fixed = colliders.world
                    const onChair = fixed && (riding ? motion.isMuseumWheelchairPositionWalkable(fixed, x, z)
                        : motion.isMuseumVisitorPositionWalkable(fixed, x, z, bodyRadius(false) - 0.03))
                    if (onChair) stats.chairFrames = (stats.chairFrames ?? 0) + 1
                    else {
                        stats.wall += 1
                        stats.wallWorst ??= { id, x, z, riding, frame: stats.frames }
                    }
                }
                const previous = monitor.previous.get(id)
                const contact = distance < own + Math.max(body, data.radius) + 0.6
                if (contact) stats.contactFrames += 1
                if (previous && previous.riding === riding) {
                    // Speed over the frame: a glide stays under the display's
                    // follow speed (10.8 m/s walking, 21.6 m/s riding); a snap does not.
                    const speed = Math.hypot(x - previous.x, z - previous.z) / Math.max(1 / 120, (time - previous.time) / 1000)
                    stats.speed = Math.max(stats.speed, speed)
                    if (contact) stats.contactSpeed = Math.max(stats.contactSpeed, speed)
                    if (contact && speed > (riding ? 24 : 12)) stats.snapFrames += 1
                }
                monitor.previous.set(id, { x, z, riding, time })
            }
        }
        requestAnimationFrame(tick)
    })()
}

async function enter(context, { skew = 0 } = {}) {
    const page = await context.newPage()
    if (skew) await page.addInitScript((offset) => {
        const now = Date.now.bind(Date)
        Date.now = () => now() + offset
    }, skew)
    return page
}

async function open(page, net) {
    const path = `/explore/immersive-gallery?museum-multiplayer=${roomTarget}&museum-demo-visitors=0&museum-perf=1&museum-net=${net}`
    await page.goto(new URL(path, base).href)
    await page.getByRole('button', { name: entryButton }).click({ timeout: 60000 })
    await page.locator('.museum-crosshair').waitFor()
    await until(page, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').connection === 'open')
    await page.evaluate(installMonitor)
}

async function teleport(page, x, z) {
    await page.evaluate(([x, z]) => {
        const { camera } = window.museumPerfThree()
        camera.position.x = x
        camera.position.z = z
    }, [x, z])
}

async function dragLook(page, pixels) {
    const start = pixels < 0 ? 860 : 140
    await page.mouse.move(start, 400)
    await page.mouse.down()
    await page.mouse.move(start + pixels, 400, { steps: 8 })
    await page.mouse.up()
}

// Turns the camera to a yaw (0 faces -z; positive turns left).
async function face(page, yaw) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
        const current = (await report(page)).cameraYaw
        const error = Math.atan2(Math.sin(yaw - current), Math.cos(yaw - current))
        if (Math.abs(error) < 0.01) return
        const pixels = -error / 0.0024
        // A drag spans at most ~700 px of the viewport.
        await dragLook(page, Math.max(-700, Math.min(700, pixels)))
        await wait(150)
    }
}

async function hold(page, keys, ms) {
    for (const key of keys) await page.keyboard.down(key)
    await wait(ms)
    for (const key of [...keys].reverse()) await page.keyboard.up(key)
}

async function holdUntil(page, keys, predicate, argument, timeout = 8000) {
    for (const key of keys) await page.keyboard.down(key)
    try {
        await until(page, predicate, argument, timeout).catch(() => {})
    } finally {
        for (const key of [...keys].reverse()) await page.keyboard.up(key)
    }
}

async function emote(page, digit, id) {
    await page.keyboard.down('b')
    await page.keyboard.press(String(digit))
    await page.keyboard.up('b')
    await until(page, id => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').emote === id, id, 5000)
}

async function standUp(page) {
    if ((await report(page)).wheelchair) {
        await page.keyboard.press('f')
        await until(page, () => !JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').wheelchair, null, 8000)
    }
}

// Walks up behind a parked chair (facing -z, about 1.3 m away) and boards it.
// The spot right behind wheelchair-2 is inside the reception desk chair, where
// no visitor can stand (nor board from): step aside to the nearest open spot
// with a clear way to the seat, as a visitor would.
async function board(page, chairId) {
    await standUp(page)
    const chair = (await report(page)).parkedChairs.find(entry => entry.id === chairId)
    const spot = await page.evaluate(async ({ id, x, z }) => {
        const { isMuseumVisitorPositionWalkable, MUSEUM_VISITOR_RADIUS } = await import('/src/utils/museumVisitorMotion.js')
        const { museumWheelchairPathClear } = await import('/src/utils/museumWheelchairs.js')
        const { world, chairs } = window.museumPerfWorld()
        const { collisionWorld } = window.__museumVisitorColliders.current
        const seat = chairs.find(item => item.id === id)
        const spots = [1.3, 1.15, 1.45].flatMap(back => [0, 0.3, -0.3, 0.5, -0.5, 0.7, -0.7].map(side => ({ x: x + side, z: z + back })))
        return spots.find(at => isMuseumVisitorPositionWalkable(collisionWorld, at.x, at.z, MUSEUM_VISITOR_RADIUS)
            && museumWheelchairPathClear(world, chairs, seat, at, { x, z })) ?? { x, z: z + 1.3 }
    }, { id: chairId, x: chair.x, z: chair.z })
    await teleport(page, spot.x, spot.z)
    await face(page, 0)
    await wait(300)
    await page.locator('.museum-wheelchair-hud').getByText('Ride wheelchair').waitFor({ timeout: 8000 })
    await page.keyboard.press('f')
    await until(page, () => Boolean(JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').wheelchair?.id), null, 10000)
    await face(page, 0)
}

async function driveTo(page, z) {
    const at = (await report(page)).player[2]
    await holdUntil(page, [at > z ? 'w' : 's'], ({ z, down }) => {
        const current = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').player[2]
        return down ? current <= z : current >= z
    }, { z, down: at > z })
    await wait(700)
}

async function monitors(pages, on) {
    await Promise.all(pages.map(page => page.evaluate((on) => {
        if (on) window.__bump.reset()
        window.__bump.trace = on ? [] : window.__bump.trace
        window.__bump.on = on
        return window.__bump.stats
    }, on)))
}

const stats = page => page.evaluate(() => window.__bump.stats)

// Each page's own position against what the other pages render for it.
async function agreement(pages) {
    const views = await Promise.all(pages.map(report))
    let worst = 0
    let separation = Infinity
    const bodies = views.map(view => view.wheelchair ? 0.9 : 0.35)
    views.forEach((view, index) => {
        views.forEach((other, otherIndex) => {
            if (otherIndex === index) return
            const seen = other.visitors.find(visitor => visitor.id === view.self)
            if (!seen) {
                worst = Infinity
                return
            }
            worst = Math.max(worst, Math.hypot(seen.x - view.player[0], seen.z - view.player[2]))
            if (otherIndex > index) separation = Math.min(separation,
                Math.hypot(view.player[0] - other.player[0], view.player[2] - other.player[2]) - bodies[index] - bodies[otherIndex])
        })
    })
    return { disagreement: worst, separation }
}

// Each player in turn tries to leave for half a second: directly away from
// the nearest other player first, then the next best key (a player pinned
// against a wall walks along it). Records the farthest each one got.
async function walkAway(pages) {
    const moved = []
    for (const page of pages) {
        const view = await report(page)
        const [x, , z] = view.player
        const others = await Promise.all(pages.filter(other => other !== page).map(report))
        const nearest = others.map(other => other.player).sort((p, q) => Math.hypot(p[0] - x, p[2] - z) - Math.hypot(q[0] - x, q[2] - z))[0]
        const awayX = x - nearest[0]
        const awayZ = z - nearest[2]
        const forward = [-Math.sin(view.cameraYaw), -Math.cos(view.cameraYaw)]
        const keys = { w: forward, s: [-forward[0], -forward[1]], d: [-forward[1], forward[0]], a: [forward[1], -forward[0]] }
        // A rider can only roll forward or back.
        const order = (view.wheelchair ? ['w', 's'] : ['w', 's', 'a', 'd'])
            .sort((p, q) => (keys[q][0] * awayX + keys[q][1] * awayZ) - (keys[p][0] * awayX + keys[p][1] * awayZ))
        let best = 0
        for (const key of order.slice(0, 3)) {
            const before = (await report(page)).player
            await hold(page, [key], 500)
            const after = (await report(page)).player
            best = Math.max(best, Math.hypot(after[0] - before[0], after[2] - before[2]))
            if (best >= WALK_AWAY) break
        }
        moved.push(best)
    }
    return moved
}

// Scenarios. Players spawn facing -z: W walks -z, S +z, A -x, D +x.
const HALL_Z = -10.5
const scenarios = [
    { name: 'head-on', async setup([a, b]) {
        await teleport(a, -2, HALL_Z)
        await teleport(b, 2, HALL_Z)
    }, async run([a, b]) {
        await Promise.all([hold(a, ['d'], 1600), hold(b, ['a'], 1600)])
    } },
    { name: 'sideways-pass', async setup([a, b]) {
        await teleport(a, -0.25, HALL_Z + 2.5)
        await teleport(b, 0.25, HALL_Z - 2.5)
    }, async run([a, b]) {
        await Promise.all([hold(a, ['w'], 1900), hold(b, ['s'], 1900)])
    } },
    { name: 'walk-into-standing', async setup([a, b]) {
        await teleport(a, -2.3, HALL_Z)
        await teleport(b, 0.5, HALL_Z)
    }, async run([a]) {
        await hold(a, ['d'], 1800)
    } },
    { name: 'both-sprinting', async setup([a, b]) {
        await teleport(a, -2.4, HALL_Z - 1)
        await teleport(b, 2.4, HALL_Z - 1)
    }, async run([a, b]) {
        await Promise.all([hold(a, ['Shift', 'd'], 1400), hold(b, ['Shift', 'a'], 1400)])
    } },
    { name: 'emote-griddy', async setup([a, b]) {
        await teleport(a, -2.4, HALL_Z)
        await teleport(b, 1.2, HALL_Z)
    }, async run([a, b]) {
        await emote(b, 7, 'griddy')
        await Promise.all([hold(b, ['a'], 1800), (async () => { await wait(300); await hold(a, ['d'], 1200) })()])
        // Stop the dance unless contact already ended it.
        if ((await report(b)).emote === 'griddy') await emote(b, 7, null)
    } },
    { name: 'emote-worm', async setup([a, b]) {
        await teleport(a, -2.5, HALL_Z)
        await teleport(b, 0.9, HALL_Z)
    }, async run([a, b]) {
        await emote(b, 6, 'worm')
        await wait(500)
        await hold(a, ['d'], 2000)
    } },
    { name: 'emote-backflip', async setup([a, b]) {
        await teleport(a, -2.5, HALL_Z)
        await teleport(b, 0.9, HALL_Z)
    }, async run([a, b]) {
        await emote(b, 5, 'backflip')
        await hold(a, ['d'], 1800)
    } },
    { name: 'wall-push', async setup([a, b]) {
        // A stands against the hall's east wall; B walks into A toward it.
        await teleport(a, 2.6, HALL_Z)
        await hold(a, ['d'], 500)
        await teleport(b, -0.8, HALL_Z)
    }, async run([a, b]) {
        await hold(b, ['d'], 2200)
    } },
    { name: 'doorway-three', players: 3, async setup([a, b, c]) {
        // The archway into the west gallery at x = -4.8, z = -7.
        await teleport(a, -2.2, -7.4)
        await teleport(b, -2.2, -6.6)
        await teleport(c, -7.4, -7)
    }, async run([a, b, c]) {
        await Promise.all([hold(a, ['a'], 1700), hold(b, ['a'], 1700), hold(c, ['d'], 1700)])
    } },
    { name: 'walk-into-rider', async setup([a, b]) {
        await board(a, 'wheelchair-2')
        await driveTo(a, HALL_Z + 1)
        await face(a, 0)
        const [x, , z] = (await report(a)).player
        await teleport(b, x, z - 3.5)
    }, async run([, b]) {
        // The walker comes at the chair's front.
        await hold(b, ['s'], 1900)
    } },
    { name: 'rider-into-walker', async setup([a, b]) {
        await board(a, 'wheelchair-2')
        await driveTo(a, -2)
        await face(a, 0)
        await teleport(b, (await report(a)).player[0], HALL_Z - 1.5)
    }, async run([a]) {
        await hold(a, ['w'], 1800)
    } },
    { name: 'riders-bump', async setup([a, b]) {
        await board(a, 'wheelchair-2')
        await driveTo(a, -2)
        await board(b, 'wheelchair-1')
        await driveTo(b, HALL_Z - 3)
        // Aim the chairs straight at each other.
        const [ax, , az] = (await report(a)).player
        const [bx, , bz] = (await report(b)).player
        await face(a, Math.atan2(ax - bx, az - bz))
        await face(b, Math.atan2(bx - ax, bz - az))
    }, async run([a, b]) {
        await Promise.all([hold(a, ['w'], 1500), hold(b, ['w'], 1500)])
    } },
    { name: 'portal-crossing', async setup([a, b]) {
        // Side by side in front of the first gallery painting, 1.2 m apart.
        const painting = await a.evaluate(async () => {
            const { firstMuseumPainting } = await import('/src/utils/museumVisitorPassage.js')
            const { position, normal } = firstMuseumPainting(window.__museumVisitorColliders.current.world)
            return { x: position[0], z: position[2], nx: normal[0], nz: normal[2] }
        })
        const { x, z, nx, nz } = painting
        await teleport(b, x + nx * 2, z + nz * 2)
        await teleport(a, x + nx * 2 - nz * 1.2, z + nz * 2 + nx * 1.2)
        // Look straight at the painting (0.8 alignment is needed to focus it).
        await face(a, Math.atan2(nx * 2 - nz * 1.2, nz * 2 + nx * 1.2))
        await face(b, Math.atan2(nx, nz))
    }, async run([a, b]) {
        const space = prefix => until(a, prefix => {
            const state = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
            return state.space?.startsWith(prefix) && !state.travelling
        }, prefix, 20000)
        const home = (await report(a)).player
        await a.locator('.museum-interaction').getByText('Jump into').waitFor({ timeout: 10000 })
        await a.keyboard.press('e')
        await space('album:')
        // B steps into the spot A jumped from, which is where A will come back.
        await holdUntil(b, ['a'], ([x, z]) => {
            const [px, , pz] = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').player
            return Math.hypot(px - x, pz - z) < 0.15
        }, [home[0], home[2]], 3000)
        const exit = await a.evaluate(() => {
            const { portals } = window.__museumVisitorColliders.current.world
            const camera = window.museumPerfThree().camera.position
            const nearest = portals.filter(portal => portal.isExit)
                .sort((p, q) => Math.hypot(p.position[0] - camera.x, p.position[2] - camera.z) - Math.hypot(q.position[0] - camera.x, q.position[2] - camera.z))[0]
            return { x: nearest.position[0], z: nearest.position[2], nx: nearest.normal[0], nz: nearest.normal[2] }
        })
        await teleport(a, exit.x + exit.nx * 1.6, exit.z + exit.nz * 1.6)
        await face(a, Math.atan2(exit.nx, exit.nz))
        await a.locator('.museum-interaction').getByText('Return to gallery').waitFor({ timeout: 10000 })
        await a.keyboard.press('e')
        await space('museum:')
    } },
]

async function runScenario(scenario, pages, net) {
    const players = pages.slice(0, scenario.players ?? 2)
    for (const page of players) {
        await standUp(page)
        await face(page, 0)
    }
    await scenario.setup(players)
    // Let the teleports reach every page before measuring. The room clamps a
    // jump within one world to the game's top speed (it cannot tell a test
    // teleport from a cheat), so a long one glides into place for a while.
    await wait(1800)
    for (let tries = 0; tries < 40 && players.length > 1 && (await agreement(players)).disagreement > 0.2; tries += 1) await wait(250)
    await monitors(players, true)
    await scenario.run(players)
    await wait(2200)
    const settled = await agreement(players)
    if (process.env.MUSEUM_COLLISION_TRACE) console.log(JSON.stringify(await Promise.all(players.map(async page => {
        const view = await report(page)
        return { self: view.self, connection: view.connection, player: view.player, visitors: view.visitors.map(v => [v.id, v.x, v.z, v.visible]) }
    }))))
    const walked = await walkAway(players)
    await wait(400)
    const measured = await Promise.all(players.map(stats))
    if (process.env.MUSEUM_COLLISION_TRACE) writeFileSync(`${process.env.MUSEUM_COLLISION_TRACE}-${scenario.name}.json`,
        JSON.stringify(await Promise.all(players.map(page => page.evaluate(() => window.__bump.trace)))))
    await monitors(players, false)
    const row = { net, scenario: scenario.name, settled, walked,
        pages: measured.map((entry, index) => ({ page: 'ABC'[index], ...entry })) }
    results.push(row)
    const worst = Math.max(...measured.map(entry => entry.overlap))
    const snap = Math.max(...measured.map(entry => entry.contactSpeed))
    const wall = measured.reduce((sum, entry) => sum + entry.wall, 0)
    console.log(`${scenario.name.padEnd(20)} overlap ${worst.toFixed(3)} m (${measured.map(entry => entry.overlapFrames).join('/')} frames)`
        + ` footprint ${Math.max(...measured.map(entry => entry.footprint)).toFixed(3)}`
        + ` contact speed ${snap.toFixed(1)} m/s, wall frames ${wall}, chair frames ${measured.map(entry => entry.chairFrames ?? 0).join("/")}, rest disagreement ${settled.disagreement.toFixed(3)} m,`
        + ` rest gap ${settled.separation.toFixed(3)} m, walk-away ${walked.map(value => value.toFixed(2)).join('/')} m,`
        + ` frames ${measured.map(entry => entry.frames).join('/')}`)
    const check = (ok, message) => {
        if (!ok) failures.push(`[${net}] ${scenario.name}: ${message}`)
    }
    check(worst <= TOUCH, `camera rendered ${worst.toFixed(3)} m inside a remote body ${JSON.stringify(measured.map(entry => entry.worst))}`)
    check(wall === 0, `a remote body rendered inside the world ${JSON.stringify(measured.map(entry => entry.wallWorst))}`)
    // About three seconds at 60 fps per page to step off a chair left parked on a start spot.
    const chairFrames = Math.max(...measured.map(entry => entry.chairFrames ?? 0))
    check(chairFrames <= 180, `a remote body stayed on a parked wheelchair for ${chairFrames} frames`)
    check(measured.every(entry => entry.snapFrames === 0), `a remote body snapped during contact (${snap.toFixed(1)} m/s)`)
    check(settled.disagreement <= AGREE, `pages disagree by ${settled.disagreement.toFixed(3)} m after settling`)
    check(settled.separation >= -TOUCH, `players rest ${(-settled.separation).toFixed(3)} m inside each other`)
    check(walked.every(distance => distance >= WALK_AWAY), `a player could not walk away (${walked.join(', ')} m)`)
}

try {
    for (const net of nets) {
        console.log(`\nNetwork ${net}${process.env.MUSEUM_ROOM_URL ? ` via ${process.env.MUSEUM_ROOM_URL}` : ''}`)
        const context = await browser.newContext({ viewport: { width: 1000, height: 650 } })
        await context.addInitScript(() => Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined }))
        // Stay on the dev server: analytics and media hosts are never contacted.
        await context.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
        const pageErrors = []
        context.on('page', page => page.on('pageerror', error => pageErrors.push(error.message)))
        const a = await enter(context)
        const b = await enter(context, { skew: skewMs })
        await open(a, net)
        await open(b, net)
        const pages = [a, b]
        await until(a, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').visitors?.length === 1)
        for (const scenario of scenarios) {
            if (only && !only.includes(scenario.name)) continue
            if ((scenario.players ?? 2) > pages.length) {
                const c = await enter(context)
                await open(c, net)
                pages.push(c)
                await Promise.all(pages.map(page => until(page, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
                    .visitors?.length === 2)))
            }
            await runScenario(scenario, pages, net)
        }
        if (pageErrors.length) failures.push(`[${net}] page errors: ${pageErrors.join(' | ')}`)
        await context.close()
    }
    if (process.env.MUSEUM_COLLISION_REPORT) writeFileSync(process.env.MUSEUM_COLLISION_REPORT, JSON.stringify(results, null, 1))
    if (failures.length) console.log(`\n${failures.join('\n')}`)
    if (enforce) assert.deepEqual(failures, [])
} finally {
    await browser.close()
}
