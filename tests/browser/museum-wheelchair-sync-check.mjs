// Shared wheelchairs and the visitor count, end to end against a dev server:
//   MUSEUM_PREVIEW_ORIGIN=http://127.0.0.1:4341 node tests/browser/museum-wheelchair-sync-check.mjs
//
// 1. Alone in the shared room (nobody to send poses to), a chair ridden far
//    across an album wing stays exactly where it was left: then, after a trip
//    into a photo room and back, and for a visitor who comes in later.
// 2. Two visitors in the main hall: the other visitor sees the ride move
//    smoothly forward (never jumping back), the chair parks at the very spot
//    for both, and the rider's own chair never moves after getting up.
// 3. The count of visitors "here" is the visitors in this same world.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.MUSEUM_PREVIEW_ORIGIN || 'http://127.0.0.1:4341'
const channel = process.env.MUSEUM_PREVIEW_CHROME_CHANNEL || 'chrome'
const path = '/explore/immersive-gallery?museum-perf=1&museum-multiplayer=1&museum-demo-visitors=0&museum-fixture=archive&museum-photo-theme=zen'
const entryButton = /Begin walk-through|Continue exploring/
const browser = await chromium.launch({ channel, headless: true, args: ['--use-angle=metal'] })

const report = page => page.evaluate(() => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}'))
const until = (page, predicate, argument, timeout = 30000) => page.waitForFunction(predicate, argument, { polling: 100, timeout })
const settled = (page, prefix) => until(page, prefix => {
    const state = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
    return state.space?.startsWith(prefix) && !state.travelling
}, prefix, 60000)
const teleport = (page, x, z) => page.evaluate(([x, z]) => {
    const { camera } = window.museumPerfThree()
    camera.position.x = x
    camera.position.z = z
}, [x, z])
const chairAt = (page, id) => page.evaluate(id => {
    const chair = window.museumPerfWorld().chairs.find(item => item.id === id)
    return { x: chair.position[0], z: chair.position[2] }
}, id)
const label = page => page.locator('.museum-room-status').textContent()

async function enter(page) {
    await page.goto(new URL(path, base).href)
    await page.getByRole('button', { name: entryButton }).click({ timeout: 60000 })
    await page.locator('.museum-crosshair').waitFor({ timeout: 60000 })
    await until(page, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').connection === 'open')
    await page.waitForTimeout(800)
}

async function front(page) {
    await page.bringToFront()
    const resume = page.getByRole('button', { name: entryButton })
    if (await resume.isVisible()) await resume.click()
}

// Turn the view by dragging, as a visitor would (the controller owns the camera).
async function face(page, yaw) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
        const current = (await report(page)).cameraYaw
        if (!Number.isFinite(current)) {
            await page.waitForTimeout(200)
            continue
        }
        const turn = Math.atan2(Math.sin(current - yaw), Math.cos(current - yaw))
        if (Math.abs(turn) < 0.01) return
        const pixels = Math.max(-420, Math.min(420, turn / 0.0024))
        const start = pixels < 0 ? 760 : 340
        await page.mouse.move(start, 300)
        await page.mouse.down()
        await page.mouse.move(start + pixels, 300, { steps: 6 })
        await page.mouse.up()
        await page.waitForTimeout(120)
    }
}

async function intoAlbum(page) {
    const painting = await page.evaluate(() => {
        for (const room of window.museumPerfWorld().world.rooms) {
            const found = room.paintings.find(item => item.album.developmentImageCount === 7)
            if (found) return { position: found.position, normal: found.normal }
        }
        return null
    })
    await teleport(page, painting.position[0] + painting.normal[0] * 2.2, painting.position[2] + painting.normal[2] * 2.2)
    await face(page, Math.atan2(painting.normal[0], painting.normal[2]))
    await page.locator('.museum-interaction').waitFor({ timeout: 15000 })
    await page.keyboard.press('e')
    await settled(page, 'album:')
    await page.waitForTimeout(800)
}

// Boards `id` from behind, drives the legs ([heading, ms] with W held), stops, gets up.
async function ride(page, id, legs, boarded = async () => {}) {
    const chair = await page.evaluate(id => {
        const found = window.museumPerfWorld().chairs.find(item => item.id === id)
        return { x: found.position[0], z: found.position[2], yaw: found.rotationY }
    }, id)
    await teleport(page, chair.x + Math.sin(chair.yaw) * 1.4, chair.z + Math.cos(chair.yaw) * 1.4)
    await face(page, chair.yaw)
    await page.locator('.museum-wheelchair-hud').getByText('Ride wheelchair').waitFor({ timeout: 12000 })
    await page.keyboard.press('f')
    await until(page, () => Boolean(JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').wheelchair?.id))
    await boarded()
    for (const [heading, ms] of legs) {
        await face(page, heading)
        await page.keyboard.down('w')
        await page.waitForTimeout(ms)
        await page.keyboard.up('w')
    }
    await page.waitForTimeout(700)
    await page.keyboard.press('f')
    await until(page, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').wheelchair === null)
    const parked = await chairAt(page, id)
    return { start: chair, parked }
}

// The chair's spot, sampled every frame for `ms`: the farthest it strayed from `spot`.
async function drift(page, id, spot, ms) {
    return page.evaluate(async ({ id, spot, ms }) => {
        let worst = 0
        const end = performance.now() + ms
        while (performance.now() < end) {
            const chair = window.museumPerfWorld().chairs.find(item => item.id === id)
            if (chair) worst = Math.max(worst, Math.hypot(chair.position[0] - spot.x, chair.position[2] - spot.z))
            await new Promise(resolve => requestAnimationFrame(resolve))
        }
        return worst
    }, { id, spot, ms })
}

try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 700 } })
    await context.addInitScript(() => Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined }))
    await context.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
    const pageErrors = []
    context.on('page', page => page.on('pageerror', error => pageErrors.push(error.message)))

    // 1. Alone in the shared room, in an album wing.
    const rider = await context.newPage()
    await enter(rider)
    assert.equal(await label(rider), 'Just you here')
    await intoAlbum(rider)
    const album = await ride(rider, 'wheelchair-1', [[-1.2, 250], [0, 1500]])
    const travelled = Math.hypot(album.parked.x - album.start.x, album.parked.z - album.start.z)
    assert.ok(travelled > 10, `The ride crossed the wing (${travelled.toFixed(1)} m)`)
    const albumDrift = await drift(rider, 'wheelchair-1', album.parked, 2500)
    console.log(`Album wing, alone: rode ${travelled.toFixed(1)} m; the parked chair then strayed ${albumDrift.toFixed(3)} m`)
    assert.ok(albumDrift < 0.001, `The parked chair moved ${albumDrift} m after the rider got up`)

    // Into a print's photo room and back out: the wing is built again, with the chair where it was left.
    const print = await rider.evaluate(() => {
        const found = window.museumPerfWorld().world.bays[1].prints[0]
        return { position: found.position, normal: found.normal }
    })
    await teleport(rider, print.position[0] + print.normal[0] * 2.0, print.position[2])
    await face(rider, Math.atan2(print.normal[0], print.normal[2]))
    await rider.locator('.museum-interaction', { hasText: 'Step into' }).waitFor({ timeout: 15000 })
    await rider.keyboard.press('e')
    await settled(rider, 'photo:').catch(async (error) => {
        await rider.screenshot({ path: '/private/tmp/claude-501/s/908579987999/scratchpad/polish/sync/fail-photo.png' })
        const state = await report(rider)
        throw new Error(`Did not reach the photo room: ${JSON.stringify({ space: state.space, travelling: state.travelling, player: state.player })}`, { cause: error })
    })
    await rider.waitForTimeout(1000)
    await teleport(rider, 0, -3)
    await face(rider, Math.PI)
    await rider.locator('.museum-interaction', { hasText: 'Back to' }).waitFor({ timeout: 15000 })
    await rider.keyboard.press('e')
    await settled(rider, 'album:')
    const returnDrift = await drift(rider, 'wheelchair-1', album.parked, 2000)
    console.log(`Back from a photo room, the chair was ${returnDrift.toFixed(3)} m from where it was left`)
    assert.ok(returnDrift < 0.001, `After the photo room the chair was ${returnDrift} m off`)

    // A visitor who comes in later finds it there too; the rider sees them here.
    const later = await context.newPage()
    await enter(later)
    await intoAlbum(later)
    await until(later, ({ x, z }) => {
        const chair = window.museumPerfWorld().chairs.find(item => item.id === 'wheelchair-1')
        return Math.hypot(chair.position[0] - x, chair.position[2] - z) < 0.01
    }, album.parked, 10000)
    await until(rider, () => document.querySelector('.museum-room-status')?.textContent === '2 visitors here', undefined, 15000)
    console.log('A later visitor found the chair where it was left, and both count two visitors here')

    // 2. Two visitors in the main hall: the later one goes back and watches the rider.
    await front(later)
    await later.goto(new URL(path, base).href)
    await later.getByRole('button', { name: entryButton }).click({ timeout: 60000 })
    await later.locator('.museum-crosshair').waitFor({ timeout: 60000 })
    await until(later, () => document.querySelector('.museum-room-status')?.textContent === 'Just you here · 1 elsewhere', undefined, 20000)
    // A reload took the old page's place: still two visitors, not three.
    assert.equal(await later.locator('.museum-room-status').textContent(), 'Just you here · 1 elsewhere')
    console.log('After a reload the count still says one other visitor, elsewhere')
    await front(rider)
    await rider.goto(new URL(path, base).href)
    await rider.getByRole('button', { name: entryButton }).click({ timeout: 60000 })
    await rider.locator('.museum-crosshair').waitFor({ timeout: 60000 })
    await until(rider, () => document.querySelector('.museum-room-status')?.textContent === '2 visitors here', undefined, 20000)
    // The watcher stands back in the lobby, out of the ride's way, facing up the hall.
    await teleport(later, 3.2, 10)
    await face(later, 0.2)
    const riderId = (await report(rider)).self
    // Watched from the moment the rider sits down (stepping onto the seat is a deliberate snap).
    const hall = await ride(rider, 'wheelchair-1', [[0, 1200]], async () => {
        await until(later, id => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
            .visitors?.some(visitor => visitor.id === id && visitor.wheelchair), riderId)
        await later.waitForTimeout(300)
        await later.evaluate(() => { window.__museumNetTrace = [] })
    })
    const ownDrift = await drift(rider, 'wheelchair-1', hall.parked, 2000)
    await until(later, ({ x, z }) => {
        const chair = window.museumPerfWorld().chairs.find(item => item.id === 'wheelchair-1')
        return Math.hypot(chair.position[0] - x, chair.position[2] - z) < 0.01
    }, hall.parked, 10000)
    const trace = await later.evaluate(id => {
        const samples = window.__museumNetTrace.filter(sample => sample.id === id)
        window.__museumNetTrace = null
        return samples
    }, riderId)
    // Driving toward -z: any frame that goes back (+z) by more than a hair is a
    // snap, and so is one faster than a chair drives. (Getting up steps the
    // rider sideways, off the seat, as boarding steps them onto it.)
    let back = 0
    let fastest = 0
    for (let index = 1; index < trace.length; index += 1) {
        const step = trace[index].z - trace[index - 1].z
        back = Math.max(back, step)
        const seconds = (trace[index].t - trace[index - 1].t) / 1000
        if (seconds >= 0.008) fastest = Math.max(fastest, Math.abs(step) / seconds)
    }
    const watcherDrift = await drift(later, 'wheelchair-1', hall.parked, 1500)
    console.log(`Main hall, watched: the rider's own chair strayed ${ownDrift.toFixed(3)} m after parking; the watcher drew `
        + `${trace.length} frames of the ride, worst step back ${back.toFixed(3)} m, fastest ${fastest.toFixed(1)} m/s; `
        + `its parked chair strayed ${watcherDrift.toFixed(3)} m`)
    assert.ok(ownDrift < 0.001, `The rider's parked chair moved ${ownDrift} m`)
    assert.ok(trace.length > 30, 'The watcher drew the ride')
    assert.ok(back < 0.02, `The ride jumped back ${back} m for the watcher`)
    assert.ok(fastest < 19, `The ride snapped forward at ${fastest} m/s for the watcher`)
    assert.ok(watcherDrift < 0.001, `The watcher's parked chair moved ${watcherDrift} m`)

    // 3. The rider steps into an album: here for neither, elsewhere for both.
    await intoAlbum(rider)
    await until(later, () => document.querySelector('.museum-room-status')?.textContent === 'Just you here · 1 elsewhere', undefined, 15000)
    await until(rider, () => document.querySelector('.museum-room-status')?.textContent === 'Just you here · 1 elsewhere', undefined, 15000)
    console.log('Visitors in another world count as elsewhere, not here')
    assert.deepEqual(pageErrors, [])
} finally {
    await browser.close()
}
