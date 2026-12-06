// Collision and clipping sweep for the walk-through museum. Run it against the
// Vite dev server (it uses the dev-only museum-perf hooks and serves
// tests/browser/museumCollisionProbe.js to the page):
//
//   npx vite --host 127.0.0.1 --port 4341 --strictPort
//   MUSEUM_PREVIEW_ORIGIN=http://127.0.0.1:4341 MUSEUM_PREVIEW_CHROME_CHANNEL=chrome \
//     node tests/browser/museum-collision-sweep.mjs
//
// Phases (MUSEUM_SWEEP_PHASES, comma separated, default all):
//   profiles  measure every avatar's real skinned extents: standing (relaxed
//             and compacted beside a wall), walking, seated in the chair and
//             the swept envelope of every emote
//   static    test those envelopes, the wheelchair and the first-person camera
//             against the rendered triangles wherever the colliders allow
//             them: every gallery room, the hall, the lobby and album wings
//   walk      drive the real controller with the keyboard into walls,
//             corners, doorways, gates, furniture and arches, walking,
//             sprinting, jumping and in a wheelchair, at normal and long frames
//   mobile    a joystick walk into a wall on an emulated phone
// MUSEUM_SWEEP_PROFILES=<file> reuses a saved profiles.json. The report and
// screenshots go to MUSEUM_SWEEP_OUT (default test-results/museum-collision-sweep).
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const base = process.env.MUSEUM_PREVIEW_ORIGIN || 'http://127.0.0.1:4341'
const channel = process.env.MUSEUM_PREVIEW_CHROME_CHANNEL || undefined
const out = resolve(process.env.MUSEUM_SWEEP_OUT || 'test-results/museum-collision-sweep')
const phases = new Set((process.env.MUSEUM_SWEEP_PHASES || 'profiles,static,walk,mobile').split(','))
// MUSEUM_SWEEP_WALK limits the walk phase to some of: museum, albums, slow, throttle.
const walkParts = new Set((process.env.MUSEUM_SWEEP_WALK || 'museum,albums,slow,throttle').split(','))
const avatarIds = (process.env.MUSEUM_SWEEP_AVATARS || 'aisha,andre,arjun,emma,ethan,kenji,luca,mei,olivia,priya').split(',')
// Visible overlap allowed between a body and a surface, and the camera
// clearance: how far the near plane (0.08 m) reaches sideways toward a wall
// at the widest field of view (82 degrees) on a 21:9 window.
const TOLERANCE = 0.01
const NEAR_CORNER = 0.08 * Math.hypot(1, Math.tan(41 * Math.PI / 180) * 21 / 9)
// Mirrors museumCollisionProbe.js: rugs and thresholds below 7 cm are
// stood on; envelopes are 5 cm bands.
const FLOOR_CUT = 0.07
const BAND = 0.05
const BANDS = 52
const EMOTE_KEYS = ['wave', 'laugh', 'point', 'clap', 'backflip', 'worm', 'griddy', 'renegade']
const EMOTE_SECONDS = { wave: 3.4, laugh: 3.3, point: 2.4, clap: 3.2, backflip: 1.93, worm: 5.49, griddy: 4, renegade: 5 }
const entryButton = /Begin walk-through|Continue exploring/

await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel, headless: true, args: ['--use-angle=metal'] })
const report = { nearCorner: NEAR_CORNER, tolerance: TOLERANCE }
const failures = []
const pageErrors = []

async function newContext(options = {}) {
    const context = await browser.newContext({ viewport: { width: 1200, height: 780 }, reducedMotion: 'no-preference', ...options })
    if (!options.hasTouch) {
        await context.addInitScript(() => Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined }))
    }
    await context.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
    await context.route('**/api/**', route => route.abort())
    context.on('page', page => page.on('pageerror', error => pageErrors.push(error.message)))
    return context
}

async function enter(page, query) {
    await page.goto(new URL(`/explore/immersive-gallery?museum-perf=1&museum-multiplayer=1&${query}`, base).href)
    await page.getByRole('button', { name: entryButton }).click({ timeout: 60000 })
    await page.locator('.museum-crosshair').waitFor({ timeout: 60000 })
    await page.waitForFunction(() => window.museumPerfThree && window.museumPerfWorld && document.documentElement.dataset.museumMultiplayer)
}

const state = page => page.evaluate(() => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}'))

async function teleport(page, x, z) {
    await page.evaluate(([x, z]) => {
        const { camera } = window.museumPerfThree()
        camera.position.x = x
        camera.position.z = z
    }, [x, z])
}

// Drag-look turns 0.0024 rad per pixel at the default sensitivity.
async function face(page, yaw) {
    for (let attempt = 0; attempt < 10; attempt += 1) {
        const current = (await state(page)).cameraYaw
        // The report is rewritten every 100 ms; wait for one after a reload.
        if (!Number.isFinite(current)) {
            await page.waitForTimeout(200)
            continue
        }
        const turn = Math.atan2(Math.sin(current - yaw), Math.cos(current - yaw))
        if (Math.abs(turn) < 0.01) return
        const pixels = Math.max(-500, Math.min(500, turn / 0.0024))
        const start = pixels < 0 ? 850 : 350
        await page.mouse.move(start, 300)
        await page.mouse.down()
        await page.mouse.move(start + pixels, 300, { steps: 6 })
        await page.mouse.up()
        await page.waitForTimeout(120)
    }
}

// Another edit to the checkout makes Vite reload the page mid-measurement.
// Start that step again instead of failing the sweep.
async function retry(label, run, attempts = 3) {
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await run()
        } catch (error) {
            if (attempt >= attempts || !/context was destroyed|navigation|Target .*closed|page reloaded|museumPerf\w* is not a function/i.test(error.message)) throw error
            console.log(`  ${label}: the page reloaded, retrying`)
        }
    }
}

function mergeResults(into, results, label) {
    for (const [category, result] of Object.entries(results)) {
        const merged = into[category] ??= { tested: 0, over: 0, max: -Infinity, worst: [] }
        merged.tested += result.tested
        merged.over += result.over
        merged.max = Math.max(merged.max, result.max)
        merged.worst.push(...result.worst.map(entry => ({ region: label, ...entry })))
        merged.worst.sort((a, b) => b.depth - a.depth)
        merged.worst.length = Math.min(merged.worst.length, 16)
    }
}

// ---------------------------------------------------------------- profiles

async function measureAvatar(context, avatar) {
    const page = await context.newPage()
    try {
        const result = await measureAvatarOn(page, avatar)
        Object.assign(result, await measureAvatarOn(page, avatar, true))
        return result
    } finally {
        await page.close()
    }
}

async function measureAvatarOn(page, avatar, crouched = false) {
    await enter(page, `museum-avatars=1&museum-avatar=${avatar}&museum-demo-visitors=0${crouched ? '&museum-avatar-crouch=1' : ''}`)
    await page.waitForFunction(() => window.museumPerfThree().scene.getObjectByName('avatar-preview')
        ?.getObjectByName('visitor-model')?.visible, null, { timeout: 30000 })
    const sample = (ms, expected = null) => page.evaluate(async ({ ms, expected }) => {
        const probe = await import('/tests/browser/museumCollisionProbe.js')
        const root = window.museumPerfThree().scene.getObjectByName('avatar-preview').getObjectByName('visitor-model')
        const envelope = { radii: new Array(probe.BANDS).fill(0), sectors: new Array(probe.SECTORS).fill(0), top: 0, samples: 0, played: !expected }
        const start = performance.now()
        await new Promise((done) => {
            const tick = () => {
                if (expected && root.userData.emote?.id === expected) envelope.played = true
                const profile = probe.measureSkinnedProfile(root, root.position.x, root.position.z)
                profile.radii.forEach((r, i) => { envelope.radii[i] = Math.max(envelope.radii[i], r) })
                profile.sectors.forEach((r, i) => { envelope.sectors[i] = Math.max(envelope.sectors[i], r) })
                envelope.top = Math.max(envelope.top, profile.top)
                envelope.samples += 1
                if (performance.now() - start < ms) requestAnimationFrame(tick)
                else done()
            }
            requestAnimationFrame(tick)
        })
        return envelope
    }, { ms, expected })
    const emote = async (id) => {
        await page.keyboard.down('b')
        await page.waitForTimeout(150)
        await page.keyboard.press(String(EMOTE_KEYS.indexOf(id) + 1))
        await page.keyboard.up('b')
    }
    await page.waitForTimeout(600)
    if (crouched) {
        // Crouched, relaxed and then with a wall or neighbour within reach.
        const result = { crouch: await sample(2500) }
        const preview = await page.evaluate(() => window.museumPerfThree().scene.getObjectByName('avatar-preview')
            .getObjectByName('visitor-model').position.toArray())
        const viewer = await state(page)
        const away = Math.hypot(viewer.player[0] - preview[0], viewer.player[2] - preview[2])
        await teleport(page, preview[0] + (viewer.player[0] - preview[0]) * 0.7 / away, preview[2] + (viewer.player[2] - preview[2]) * 0.7 / away)
        await page.waitForTimeout(1000)
        result.crouchCompact = await sample(2500)
        return result
    }
    const result = { idle: await sample(2500) }
    // Stand within reach of the preview, which compacts the arms just as a
    // wall or neighbour within 0.25 m of the collider does.
    const preview = await page.evaluate(() => window.museumPerfThree().scene.getObjectByName('avatar-preview')
        .getObjectByName('visitor-model').position.toArray())
    const viewer = await state(page)
    const away = Math.hypot(viewer.player[0] - preview[0], viewer.player[2] - preview[2])
    await teleport(page, preview[0] + (viewer.player[0] - preview[0]) * 0.7 / away, preview[2] + (viewer.player[2] - preview[2]) * 0.7 / away)
    await page.waitForTimeout(1000)
    result.compact = await sample(2500)
    await teleport(page, viewer.player[0], viewer.player[2])
    await page.waitForTimeout(500)
    for (const id of EMOTE_KEYS) {
        for (let attempt = 0; attempt < 3 && !result[id]?.played; attempt += 1) {
            await emote(id)
            await page.waitForTimeout(60)
            result[id] = await sample(EMOTE_SECONDS[id] * 1000 + 300, id)
            if (id === 'griddy' || id === 'renegade') await emote(id)
            await page.waitForTimeout(700)
        }
        assert.ok(result[id].played, `${avatar} played ${id}`)
    }
    await page.getByLabel('Wheelchair').check()
    await page.evaluate(() => document.activeElement?.blur())
    await page.waitForTimeout(800)
    result.seated = await sample(1500)
    for (const id of EMOTE_KEYS.slice(0, 4)) {
        const key = `seated-${id}`
        for (let attempt = 0; attempt < 3 && !result[key]?.played; attempt += 1) {
            await emote(id)
            await page.waitForTimeout(60)
            result[key] = await sample(EMOTE_SECONDS[id] * 1000 + 300, id)
            await page.waitForTimeout(500)
        }
        assert.ok(result[key].played, `${avatar} played ${id} seated`)
    }
    return result
}

async function measureWalking(context, crouched = false) {
    // Every avatar paces in the development crowd; sample them only while moving.
    const page = await context.newPage()
    await enter(page, `museum-demo-visitors=24${crouched ? '&museum-demo-crouch=1' : ''}`)
    await page.waitForTimeout(1500)
    const walk = await page.evaluate(async () => {
        const probe = await import('/tests/browser/museumCollisionProbe.js')
        const { scene } = window.museumPerfThree()
        // Radial reach, plus reach across the body (left-right) and along it:
        // the walk cycle strides along the facing direction.
        const envelope = { radii: new Array(probe.BANDS).fill(0), lateral: new Array(probe.BANDS).fill(0), top: 0, samples: 0 }
        const previous = new Map()
        const start = performance.now()
        await new Promise((done) => {
            const tick = () => {
                scene.traverse((object) => {
                    if (object.name !== 'visitor-model' || !object.visible) return
                    const last = previous.get(object)
                    const now = performance.now()
                    previous.set(object, { x: object.position.x, z: object.position.z, now })
                    if (!last || Math.hypot(object.position.x - last.x, object.position.z - last.z) / ((now - last.now) / 1000) < 0.4) return
                    const profile = probe.measureSkinnedProfile(object, object.position.x, object.position.z)
                    profile.radii.forEach((r, i) => { envelope.radii[i] = Math.max(envelope.radii[i], r) })
                    const across = probe.measureSkinnedProfile(object, object.position.x, object.position.z, { axis: object.rotation.y })
                    across.radii.forEach((r, i) => { envelope.lateral[i] = Math.max(envelope.lateral[i], r) })
                    envelope.top = Math.max(envelope.top, profile.top)
                    envelope.samples += 1
                })
                if (performance.now() - start < 6000) requestAnimationFrame(tick)
                else done()
            }
            requestAnimationFrame(tick)
        })
        return envelope
    })
    await page.close()
    return walk
}

async function measureWheelchair(context) {
    const page = await context.newPage()
    await enter(page, 'museum-demo-visitors=0')
    const chair = await page.evaluate(async () => {
        const probe = await import('/tests/browser/museumCollisionProbe.js')
        const group = window.museumPerfThree().scene.getObjectByName('wheelchair-1')
        // Parked chair, including the rider's legs that show while it is ridden.
        group.children.forEach(child => { child.visible = true })
        group.traverse(child => { child.visible = true })
        const profile = probe.measureSkinnedProfile(group, group.position.x, group.position.z, { include: /wheelchair-1/ })
        return profile
    })
    await page.close()
    return chair
}

async function measureProfiles() {
    const context = await newContext()
    const avatars = {}
    // Two at a time: a page starved of frames measures a stale pose.
    for (let i = 0; i < avatarIds.length; i += 2) {
        const batch = avatarIds.slice(i, i + 2)
        const results = await Promise.all(batch.map(id => retry(id, () => measureAvatar(context, id))))
        batch.forEach((id, index) => { avatars[id] = results[index] })
        console.log(`Measured ${batch.join(', ')}`)
    }
    const walk = await retry('walking', () => measureWalking(context))
    const crouchWalk = await retry('crouched walking', () => measureWalking(context, true))
    const chair = await retry('wheelchair', () => measureWheelchair(context))
    await context.close()
    return { avatars, walk, crouchWalk, chair }
}

// Envelope over every avatar: per 10 cm band, the farthest reach from the
// collider centre at any yaw.
function envelope(measured, key) {
    const radii = new Array(BANDS).fill(0)
    let top = 0
    for (const result of Object.values(measured.avatars)) {
        result[key]?.radii.forEach((r, i) => { radii[i] = Math.max(radii[i], r) })
        top = Math.max(top, result[key]?.top ?? 0)
    }
    return { radii, top }
}

function bands({ radii }) {
    return radii.map((r, band) => ({ y0: Math.max(FLOOR_CUT, band * BAND), y1: (band + 1) * BAND, r }))
        .filter(band => band.r > 0 && band.y1 > FLOOR_CUT)
}

function sweepProfiles(measured) {
    const standing = envelope(measured, 'compact')
    const seated = envelope(measured, 'seated')
    measured.chair.radii.forEach((r, i) => { seated.radii[i] = Math.max(seated.radii[i], r) })
    // The bare walk collider up to head height: geometry poking past it is a
    // layout bug whatever the avatar.
    const collider = { radii: Array.from({ length: Math.round(2.1 / BAND) }, () => 0.35) }
    // Like standing, a crouch tucks in within reach of a wall, so only the
    // tucked crouch can meet one.
    const crouch = envelope(measured, 'crouchCompact')
    const profiles = { standing: bands(standing), seated: bands(seated), collider: bands(collider), crouch: bands(crouch) }
    for (const id of EMOTE_KEYS) profiles[id] = bands(envelope(measured, id))
    // Directional reach per emote over every avatar, as museumEmotes.js stores it.
    profiles.sectors = Object.fromEntries(EMOTE_KEYS.map(id => [id, Object.values(measured.avatars)
        .reduce((most, result) => most.map((r, i) => Math.max(r, result[id]?.sectors?.[i] ?? 0)), new Array(16).fill(0))]))
    for (const id of EMOTE_KEYS.slice(0, 4)) {
        const emote = envelope(measured, `seated-${id}`)
        measured.chair.radii.forEach((r, i) => { emote.radii[i] = Math.max(emote.radii[i], r) })
        profiles[`seated-${id}`] = bands(emote)
    }
    return profiles
}

// ---------------------------------------------------------------- static

async function sweepHere(page, label, region, profiles, into) {
    const results = await page.evaluate(async ({ region, profiles, near }) => {
        const probe = await import('/tests/browser/museumCollisionProbe.js')
        const index = probe.indexScene(window.museumPerfThree().scene)
        return probe.sweepRegion(index, window.museumPerfWorld(), region, profiles, { camera: { near } })
    }, { region, profiles, near: NEAR_CORNER })
    mergeResults(into, results, label)
    const over = Object.entries(results).filter(([, result]) => result.over).map(([category, result]) => `${category} ${result.over}`)
    console.log(`  ${label}: ${over.length ? over.join(', ') : 'clear'}`)
}

async function roomsReady(page, ids) {
    await page.waitForFunction((ids) => {
        const rooms = JSON.parse(document.documentElement.dataset.museumRooms || '{}')
        return ids.every(id => rooms[id]?.interiorVisible && rooms[id]?.gateOpen)
    }, ids, { timeout: 30000, polling: 200 })
    // Let the curtains finish gathering.
    await page.waitForTimeout(1500)
}

// Retries a step after a reload, entering the gallery again first.
const again = (page, query, label, run) => retry(label, async () => {
    const walking = () => Boolean(window.museumPerfWorld) && !document.querySelector('.museum-entry-panel')
    if (!await page.evaluate(walking).catch(() => false)) await enter(page, query)
    return run()
})

async function sweepMuseum(context, fixture, profiles, into) {
    const page = await context.newPage()
    const query = `museum-demo-visitors=0&museum-fixture=${fixture}`
    await enter(page, query)
    const world = await page.evaluate(() => {
        const { world } = window.museumPerfWorld()
        return { hallBackZ: world.hallBackZ, rooms: world.rooms.map(room => ({ id: room.id, side: room.side, bay: room.bay,
            centerX: room.centerX, centerZ: room.centerZ, innerX: room.innerX, bounds: room.bounds })) }
    })
    for (const room of world.rooms) {
        await again(page, query, room.id, async () => {
            await teleport(page, room.centerX, room.centerZ)
            await roomsReady(page, [room.id])
            const { minX, maxX, minZ, maxZ } = room.bounds
            await sweepHere(page, `${fixture}:${room.id}`, {
                minX: room.side < 0 ? minX : room.innerX - 0.8, maxX: room.side < 0 ? room.innerX + 0.8 : maxX, minZ, maxZ,
            }, profiles, into)
        })
    }
    const bays = Math.max(...world.rooms.map(room => room.bay)) + 1
    for (let bay = -1; bay < bays; bay += 1) {
        const centerZ = -7 - bay * 16.5
        const minZ = bay === bays - 1 ? world.hallBackZ : centerZ - 8.25
        const maxZ = bay < 0 ? 14 : centerZ + 8.25
        await again(page, query, `hall ${bay}`, async () => {
            await teleport(page, 0, bay < 0 ? 9 : centerZ)
            await page.waitForTimeout(1500)
            await sweepHere(page, `${fixture}:hall-${bay < 0 ? 'lobby' : bay}`, { minX: -5.6, maxX: 5.6, minZ, maxZ }, profiles, into)
        })
    }
    await page.close()
}

async function enterAlbum(page, imageCount) {
    const painting = await page.evaluate((count) => {
        const { world } = window.museumPerfWorld()
        for (const room of world.rooms) {
            const painting = room.paintings.find(item => item.album.developmentImageCount === count)
            if (painting) return { position: painting.position, normal: painting.normal, room: room.id }
        }
        return null
    }, imageCount)
    assert.ok(painting, `The archive fixture has an album with ${imageCount} photographs`)
    const [x, , z] = painting.position
    const [nx, , nz] = painting.normal
    await teleport(page, x + nx * 2.25, z + nz * 2.25)
    await roomsReady(page, [painting.room])
    await face(page, Math.atan2(nx, nz))
    await page.locator('.museum-interaction').getByText('Jump into', { exact: false }).waitFor({ timeout: 20000 })
    await page.keyboard.press('e')
    await page.waitForFunction(() => {
        const state = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        return state.space?.startsWith('album:') && !state.travelling
    }, null, { timeout: 30000 })
    await page.waitForTimeout(800)
}

async function sweepAlbums(context, counts, profiles, into) {
    for (const count of counts) {
        const page = await context.newPage()
        await retry(`album ${count}`, async () => {
            await enter(page, 'museum-demo-visitors=0&museum-fixture=archive')
            await enterAlbum(page, count)
            const bays = await page.evaluate(() => window.museumPerfWorld().world.bays.map(bay => ({ front: bay.front, back: bay.back, width: bay.width })))
            const results = {}
            for (const [index, bay] of bays.entries()) {
                await teleport(page, 0, (bay.front + bay.back) / 2)
                await page.waitForTimeout(700)
                await sweepHere(page, `album-${count}:bay-${index}`, { minX: -bay.width / 2 - 0.2, maxX: bay.width / 2 + 0.2,
                    minZ: bay.back - 0.4, maxZ: bay.front + 0.4 }, profiles, results)
            }
            for (const [category, result] of Object.entries(results)) mergeResults(into, { [category]: result }, `album-${count}`)
        })
        await page.close()
    }
}


// ---------------------------------------------------------------- walk

const probe = (page, call, argument) => page.evaluate(async ({ call, argument }) => {
    const module = await import('/tests/browser/museumCollisionProbe.js')
    return module[call](argument)
}, { call, argument })

function tally(into, label, result) {
    into.scenarios += 1
    if (into.scenarios % 25 === 0) console.log(`  ${into.scenarios} scenarios (${label})`)
    if (result.inside || result.tunnels || result.gateBreaches || result.jitter || result.stuck) {
        console.log(`  problem: ${label} ${JSON.stringify({ ...result, path: undefined })}`)
    }
    into.frames += result.frames
    into.inside += result.inside
    into.tunnels += result.tunnels
    into.gateBreaches += result.gateBreaches
    into.jitter += result.jitter
    into.maxInside = Math.max(into.maxInside, result.maxInside)
    into.maxFrameMs = Math.max(into.maxFrameMs, result.maxFrameMs)
    if (result.stuck) into.stuck.push(label)
    if (result.inside || result.tunnels || result.gateBreaches || result.jitter || result.stuck) {
        into.problems.push({ label, ...result, path: undefined })
    }
}

async function hold(page, keys, ms) {
    for (const key of keys) await page.keyboard.down(key)
    await page.waitForTimeout(ms)
    for (const key of [...keys].reverse()) await page.keyboard.up(key)
}

// Walk (or drive) from `from` at heading `yaw` into whatever is ahead, then
// reverse out. The recorder checks every frame against the live collider.
async function push(page, into, label, { from, yaw, keys = ['w'], ms = 1600, back = ['s'], slow = 1 }) {
    if (from) await teleport(page, ...from)
    await face(page, yaw)
    await page.waitForTimeout(80)
    await probe(page, 'startRecorder')
    await hold(page, keys, ms * slow)
    await page.waitForTimeout(150 * slow)
    const pressed = (await state(page)).player
    await hold(page, back, 600 * slow)
    await page.waitForTimeout(150 * slow)
    const result = await probe(page, 'stopRecorder')
    const freed = (await state(page)).player
    result.stuck = Math.hypot(freed[0] - pressed[0], freed[2] - pressed[2]) < 0.2
    result.pressed = pressed.map(value => Math.round(value * 1000) / 1000)
    tally(into, label, result)
    return result
}

async function randomWalk(page, into, label, seconds, { riding = false, slow = 1, seed = 1 } = {}) {
    let state = seed
    const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296)
    const combos = riding
        ? [['w'], ['w', 'Shift'], ['w', 'a', 'Shift'], ['w', 'd', 'Shift'], ['s'], ['w', 'a'], ['w', 'd']]
        : [['w'], ['w', 'a'], ['w', 'd'], ['s'], ['a'], ['d'], ['w', 'Shift'], ['w', 'a', 'Shift'], ['s', 'd']]
    await probe(page, 'startRecorder')
    const end = Date.now() + seconds * 1000
    while (Date.now() < end) {
        const keys = combos[Math.floor(random() * combos.length)]
        for (const key of keys) await page.keyboard.down(key)
        if (random() < 0.5) {
            const pixels = (random() - 0.5) * 700
            await page.mouse.move(600, 300)
            await page.mouse.down()
            await page.mouse.move(600 + pixels, 300, { steps: 5 })
            await page.mouse.up()
        }
        if (!riding && random() < 0.3) await page.keyboard.press('Space')
        await page.waitForTimeout((250 + random() * 600) * slow)
        for (const key of [...keys].reverse()) await page.keyboard.up(key)
    }
    await page.waitForTimeout(200)
    tally(into, label, await probe(page, 'stopRecorder'))
}

async function slowFrames(page, ms) {
    await page.evaluate((ms) => {
        const running = window.__sweepSlowFrames
        window.__sweepSlowFrames = ms
        if (running) return
        const block = () => {
            if (!window.__sweepSlowFrames) return
            const end = performance.now() + window.__sweepSlowFrames
            while (performance.now() < end) { /* a long frame */ }
            requestAnimationFrame(block)
        }
        requestAnimationFrame(block)
    }, ms)
}

async function walkMuseum(context, into, slow = 1) {
    const page = await context.newPage()
    const query = 'museum-demo-visitors=0&museum-fixture=archive'
    await enter(page, query)
    if (slow > 1) await slowFrames(page, 90)
    const all = await probe(page, 'walkTargets', { slow: slow > 1 })
    // Long frames repeat a third of the approaches.
    const targets = slow > 1 ? all.filter((_, index) => index % 3 === 0) : all
    for (const target of targets) {
        await again(page, query, target.label, async () => {
            if (slow > 1) await slowFrames(page, 90)
            if (target.room) {
                await teleport(page, ...target.from)
                if (target.waitRoom) await roomsReady(page, [target.room]).catch(() => {})
            }
            await push(page, into, `${slow > 1 ? 'slow ' : ''}${target.label}`, { ...target, slow })
        })
    }
    for (const [index, from] of (await probe(page, 'randomStarts', { count: slow > 1 ? 2 : 5 })).entries()) {
        await again(page, query, 'random walk', async () => {
            await teleport(page, ...from)
            await randomWalk(page, into, `${slow > 1 ? 'slow ' : ''}random museum walk ${index + 1}`, 12, { slow, seed: index + 7 })
        })
    }
    await page.close()
}

const rideMuseum = (context, into, slow = 1) => retry('chair ride', () => rideMuseumOnce(context, into, slow))
const walkAlbum = (context, into, count, slow = 1) => retry(`album ${count}`, () => walkAlbumOnce(context, into, count, slow))

async function rideMuseumOnce(context, into, slow = 1) {
    const page = await context.newPage()
    await enter(page, 'museum-demo-visitors=0&museum-fixture=archive')
    if (slow > 1) await slowFrames(page, 90)
    await board(page)
    const targets = await probe(page, 'rideTargets', {})
    for (const target of targets) {
        if (target.from) await probe(page, 'placeRider', target.from)
        await push(page, into, `${slow > 1 ? 'slow ' : ''}chair ${target.label}`, { ...target, from: null, keys: ['w', 'Shift'], ms: 1300, slow })
    }
    await probe(page, 'placeRider', [0, -7])
    await randomWalk(page, into, `${slow > 1 ? 'slow ' : ''}random chair drive`, 15, { riding: true, slow, seed: 3 })
    await page.close()
}

async function board(page) {
    const chair = await page.evaluate(() => window.museumPerfWorld().chairs[0].position)
    await teleport(page, chair[0], chair[2] + 1.4)
    await face(page, 0)
    await page.locator('.museum-wheelchair-hud').getByText('Ride wheelchair').waitFor({ timeout: 12000 })
    // F is ignored mid-jump (a random walk may end in one); press until seated.
    for (let attempt = 0; attempt < 5; attempt += 1) {
        await page.waitForTimeout(700)
        await page.keyboard.press('f')
        if (await page.waitForFunction(() => Boolean(window.museumPerfWorld().ride), null, { timeout: 3000 }).then(() => true, () => false)) return
    }
    throw new Error('Could not board the wheelchair')
}

async function walkAlbumOnce(context, into, count, slow = 1) {
    const page = await context.newPage()
    await enter(page, 'museum-demo-visitors=0&museum-fixture=archive')
    await enterAlbum(page, count)
    if (slow > 1) await slowFrames(page, 90)
    for (const target of await probe(page, 'walkTargets', { slow: slow > 1 })) {
        await push(page, into, `${slow > 1 ? 'slow ' : ''}album-${count} ${target.label}`, { ...target, slow })
    }
    await teleport(page, 0, -4)
    await randomWalk(page, into, `${slow > 1 ? 'slow ' : ''}random album-${count} walk`, 12, { slow, seed: count + 1 })
    await board(page)
    for (const target of await probe(page, 'rideTargets', {})) {
        if (target.from) await probe(page, 'placeRider', target.from)
        await push(page, into, `${slow > 1 ? 'slow ' : ''}album-${count} chair ${target.label}`, { ...target, from: null, keys: ['w', 'Shift'], ms: 1300, slow })
    }
    await page.close()
}

async function walkPhone(into) {
    const context = await newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    const page = await context.newPage()
    await enter(page, 'museum-demo-visitors=0&museum-fixture=archive&museum-touch=1')
    const cdp = await context.newCDPSession(page)
    const stick = await page.locator('.museum-joystick').boundingBox()
    const cx = stick.x + stick.width / 2
    const cy = stick.y + stick.height / 2
    const drive = async (dx, dy, ms) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }] })
        for (let step = 1; step <= 5; step += 1) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx + dx * step / 5, y: cy + dy * step / 5, id: 1 }] })
        }
        await page.waitForTimeout(ms)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    // The visitor starts facing the reception desk: walk into it, slide
    // along it, then into the lobby wall, and back out.
    await probe(page, 'startRecorder')
    await drive(0, -60, 2200)
    const desk = (await state(page)).player
    await drive(60, -30, 2500)
    const wall = (await state(page)).player
    await drive(-40, 50, 900)
    const back = (await state(page)).player
    const result = await probe(page, 'stopRecorder')
    result.stuck = Math.hypot(back[0] - wall[0], back[2] - wall[2]) < 0.2
    tally(into, 'phone joystick: desk, slide, lobby wall', result)
    assert.ok(desk[2] > 7.39 && desk[2] < 7.7, `The joystick walk stopped at the desk (z ${desk[2]})`)
    assert.ok(wall[0] > 4.1, `The joystick slide reached the lobby wall (x ${wall[0]})`)
    await context.close()
}

// ---------------------------------------------------------------- run

try {
    let measured
    if (process.env.MUSEUM_SWEEP_PROFILES) measured = JSON.parse(await readFile(process.env.MUSEUM_SWEEP_PROFILES, 'utf8'))
    else if (phases.has('profiles') || phases.has('static')) {
        console.log('Measuring avatar, emote and wheelchair extents')
        measured = await measureProfiles()
        await writeFile(resolve(out, 'profiles.json'), JSON.stringify(measured, null, 1))
    }
    if (measured) {
        const summary = Object.fromEntries(Object.entries(measured.avatars).map(([id, result]) => [id,
            Object.fromEntries(Object.entries(result).map(([key, value]) => [key, Math.round(Math.max(...value.radii) * 1000) / 1000]))]))
        report.profiles = { maxRadius: summary, walk: Math.max(...measured.walk.radii), chair: Math.max(...measured.chair.radii),
            crouchWalk: measured.crouchWalk ? Math.max(...measured.crouchWalk.radii) : null }
        console.log(JSON.stringify(report.profiles))
    }

    if (phases.has('static')) {
        const profiles = sweepProfiles(measured)
        report.static = {}
        const context = await newContext()
        console.log('Static sweep: archive fixture')
        await sweepMuseum(context, 'archive', profiles, report.static)
        console.log('Static sweep: default fixture')
        await sweepMuseum(context, '1', profiles, report.static)
        console.log('Static sweep: album wings')
        await sweepAlbums(context, [0, 1, 7, 25], profiles, report.static)
        await context.close()
        for (const [category, result] of Object.entries(report.static)) {
            console.log(`${category.padEnd(22)} tested ${String(result.tested).padStart(7)}  over ${String(result.over).padStart(5)}  max ${(result.max * 100).toFixed(1)} cm`)
            if (result.over) failures.push(`${category}: ${result.over} positions over ${TOLERANCE * 100} cm (max ${(result.max * 100).toFixed(1)} cm)`)
        }
    }

    if (phases.has('walk')) {
        report.walk = { scenarios: 0, frames: 0, inside: 0, maxInside: 0, tunnels: 0, gateBreaches: 0, jitter: 0, maxFrameMs: 0, stuck: [], problems: [] }
        const context = await newContext()
        if (walkParts.has('museum')) {
            console.log('Controller walk: museum')
            await walkMuseum(context, report.walk)
            await rideMuseum(context, report.walk)
        }
        if (walkParts.has('albums')) {
            console.log('Controller walk: album wings')
            for (const count of [1, 25]) await walkAlbum(context, report.walk, count)
        }
        if (walkParts.has('slow')) {
            console.log('Controller walk: long frames')
            await walkMuseum(context, report.walk, 2)
            await rideMuseum(context, report.walk, 2)
            await walkAlbum(context, report.walk, 7, 2)
        }
        if (walkParts.has('throttle')) {
            console.log('Controller walk: 6x CPU throttle')
            const throttled = await context.newPage()
            await enter(throttled, 'museum-demo-visitors=0&museum-fixture=archive')
            const cdp = await context.newCDPSession(throttled)
            await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
            await teleport(throttled, 0, 9)
            await randomWalk(throttled, report.walk, 'random walk at 6x CPU throttle', 15, { seed: 99 })
            await board(throttled)
            await randomWalk(throttled, report.walk, 'random chair drive at 6x CPU throttle', 15, { riding: true, seed: 98 })
        }
        await context.close()
        const walk = report.walk
        console.log(`${walk.scenarios} scenarios, ${walk.frames} frames: inside ${walk.inside} (max ${(walk.maxInside * 100).toFixed(1)} cm), tunnels ${walk.tunnels}, gate breaches ${walk.gateBreaches}, jitter ${walk.jitter}, stuck ${walk.stuck.length}, longest frame ${Math.round(walk.maxFrameMs)} ms`)
        for (const problem of walk.problems) console.log(`  ${JSON.stringify(problem)}`)
        if (walk.inside || walk.tunnels || walk.gateBreaches || walk.jitter || walk.stuck.length) failures.push('Controller walk found problems')
    }
    if (phases.has('mobile')) {
        report.mobile = { scenarios: 0, frames: 0, inside: 0, maxInside: 0, tunnels: 0, gateBreaches: 0, jitter: 0, maxFrameMs: 0, stuck: [], problems: [] }
        console.log('Phone joystick walk')
        await walkPhone(report.mobile)
        const mobile = report.mobile
        console.log(`phone: inside ${mobile.inside}, tunnels ${mobile.tunnels}, jitter ${mobile.jitter}, stuck ${mobile.stuck.length}`)
        if (mobile.inside || mobile.tunnels || mobile.jitter || mobile.stuck.length) failures.push('Phone walk found problems')
    }
} finally {
    report.failures = failures
    report.pageErrors = pageErrors
    await writeFile(resolve(out, 'report.json'), JSON.stringify(report, null, 1))
    await browser.close()
}
console.log(`Report: ${resolve(out, 'report.json')}`)
assert.deepEqual(pageErrors, [], 'No page errors')
assert.deepEqual(failures, [], 'Collision sweep found overlaps')
