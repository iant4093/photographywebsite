// Shared-room behaviour over a degraded network. Two tabs share the local
// room (a SharedWorker running src/multiplayer/room.js) through the network
// simulator, and the observer's wall clock is skewed to model two devices.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.MUSEUM_PREVIEW_ORIGIN || 'http://127.0.0.1:4173'
const channel = process.env.MUSEUM_PREVIEW_CHROME_CHANNEL || undefined
const network = process.env.MUSEUM_NET || 'latency:150,jitter:60,loss:0.05'
const skewMs = 2500
// MUSEUM_ROOM_URL points the check at a real room server (e.g. `wrangler dev`) instead of the in-browser room.
const roomTarget = process.env.MUSEUM_ROOM_URL ? encodeURIComponent(process.env.MUSEUM_ROOM_URL) : '1'
const path = `/explore/immersive-gallery?museum-multiplayer=${roomTarget}&museum-demo-visitors=0&museum-net=${network}`
const entryButton = /Begin walk-through|Continue exploring/
const browser = await chromium.launch({ channel, headless: true })

const report = page => page.evaluate(() => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}'))
const until = (page, predicate, argument, timeout = 30000) => page.waitForFunction(predicate, argument, { polling: 100, timeout })
const room = (page, script, argument) => page.evaluate(script, argument)

async function enter(page) {
    await page.goto(new URL(path, base).href)
    await page.getByRole('button', { name: entryButton }).click({ timeout: 45000 })
    await page.locator('.museum-crosshair').waitFor()
    await until(page, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').connection === 'open')
}

async function front(page) {
    await page.bringToFront()
    const resume = page.getByRole('button', { name: entryButton })
    if (await resume.isVisible()) await resume.click()
}

async function walkUntil(page, key, axis, limit) {
    const start = (await report(page)).player[axis]
    await page.keyboard.down(key)
    try {
        await until(page, ({ axis, limit, ascending }) => {
            const coordinate = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').player?.[axis]
            return ascending ? coordinate >= limit : coordinate <= limit
        }, { axis, limit, ascending: start < limit }, 25000)
    } finally {
        await page.keyboard.up(key)
    }
}

async function dragLook(page, pixels) {
    const start = pixels < 0 ? 860 : 360
    await page.mouse.move(start, 400)
    await page.mouse.down()
    await page.mouse.move(start + pixels, 400, { steps: 8 })
    await page.mouse.up()
}

try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 780 }, reducedMotion: 'reduce' })
    await context.addInitScript(() => Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined }))
    // Stay on the dev server: analytics and media hosts are never contacted.
    await context.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
    const pageErrors = []
    context.on('page', page => page.on('pageerror', error => pageErrors.push(error.message)))

    const walker = await context.newPage()
    const observer = await context.newPage()
    // A second device whose clock runs 2.5 s ahead of the first.
    await observer.addInitScript((skew) => {
        const now = Date.now.bind(Date)
        Date.now = () => now() + skew
    }, skewMs)
    await enter(walker)
    await enter(observer)
    // Step the observer out of the walker's path so no body contact bends it.
    await observer.keyboard.down('w')
    await observer.waitForTimeout(600)
    await observer.keyboard.up('w')
    await front(walker)
    await until(observer, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').visitors?.length === 1)
    const walkerId = (await report(walker)).self
    const observerView = await report(observer)
    assert.equal(observerView.visitors[0].id, walkerId)
    assert.equal(observerView.layout, (await report(walker)).layout, 'Both tabs built the same layout fingerprint')
    console.log(`Joined over ${network}; layout ${observerView.layout}`)

    // 1. Remote walking is smooth: frame-to-frame motion of the remote avatar
    // never exceeds what a walker can cover in that frame (plus slack).
    await observer.evaluate(() => { window.__museumNetTrace = [] })
    for (const [key, ms] of [['d', 900], ['a', 1700], ['d', 800], ['s', 500], ['w', 500]]) {
        await walker.keyboard.down(key)
        await walker.waitForTimeout(ms)
        await walker.keyboard.up(key)
    }
    await walker.waitForTimeout(800)
    const trace = await observer.evaluate((id) => {
        const samples = window.__museumNetTrace.filter(sample => sample.id === id)
        window.__museumNetTrace = null
        return samples
    }, walkerId)
    let worstJump = 0
    let worstSpeed = 0
    let travelled = 0
    for (let index = 1; index < trace.length; index += 1) {
        const step = Math.hypot(trace[index].x - trace[index - 1].x, trace[index].z - trace[index - 1].z)
        const seconds = (trace[index].t - trace[index - 1].t) / 1000
        travelled += step
        worstJump = Math.max(worstJump, step)
        if (seconds >= 0.008) worstSpeed = Math.max(worstSpeed, step / seconds)
    }
    const frameMs = (trace.at(-1).t - trace[0].t) / Math.max(1, trace.length - 1)
    console.log(`Remote walk: ${trace.length} frames (~${frameMs.toFixed(1)} ms), travelled ${travelled.toFixed(2)} m, `
        + `worst frame step ${worstJump.toFixed(3)} m, worst frame speed ${worstSpeed.toFixed(2)} m/s`)
    assert.ok(trace.length > 60 && travelled > 3, 'The observer rendered the remote walk')
    // Walking tops out near 3.3 m/s; a snap would show as a much faster frame.
    assert.ok(worstSpeed < 5.5, `Remote avatar moved ${worstSpeed} m/s in one frame`)
    assert.ok(worstJump < 0.15, `Remote avatar jumped ${worstJump} m in one frame`)

    // 2. A looping dance stays in phase across the skewed clocks.
    await walker.keyboard.down('b')
    await walker.keyboard.press('8')
    await walker.keyboard.up('b')
    await until(walker, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').emote === 'renegade', undefined, 8000)
        .catch(async (error) => {
            const status = await walker.evaluate(() => document.querySelector('.museum-emote-status')?.textContent)
            throw new Error(`The walker could not dance (${status}) at ${(await report(walker)).player}, `
                + `observer at ${(await report(observer)).player}`, { cause: error })
        })
    await until(observer, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').visitors?.[0]?.emote === 'renegade')
    await observer.waitForTimeout(2500)
    const dancerStart = (await report(walker)).emoteStartedAt
    const seenStart = (await report(observer)).visitors[0].emoteStartedAt
    const phaseError = Math.abs(seenStart - skewMs - dancerStart)
    console.log(`Dance phase error across devices: ${phaseError.toFixed(1)} ms (clock skew ${skewMs} ms)`)
    assert.ok(phaseError < 50, `Renegade phase differs by ${phaseError} ms`)
    await walker.keyboard.down('b')
    await walker.keyboard.press('8')
    await walker.keyboard.up('b')
    await until(walker, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').emote === null)

    // 3. A contested wheelchair: the room grants it to one visitor only.
    await walkUntil(walker, 'd', 0, 1.4)
    await walkUntil(walker, 'w', 2, 8.9)
    await walkUntil(walker, 'd', 0, 2.85)
    await walkUntil(walker, 'w', 2, 4.8)
    await walkUntil(walker, 'a', 0, 2.08)
    const [approachX, , approachZ] = (await report(walker)).player
    await dragLook(walker, -Math.atan2(approachX - 0.95, approachZ - 3.7) / 0.0024)
    await walker.locator('.museum-wheelchair-hud').getByText('Ride wheelchair').waitFor({ timeout: 12000 })
    // Both visitors go for the same chair at once; whichever claim reaches
    // the room first wins and the other is refused.
    await Promise.all([walker.keyboard.press('f'), room(observer, () => window.__museumRoom.wheelchairs.claim('wheelchair-2'))])
    await until(observer, () => ['granted', 'denied'].includes(window.__museumRoom.wheelchairs.status('wheelchair-2').state))
    const observerWon = await room(observer, () => window.__museumRoom.wheelchairs.status('wheelchair-2').state === 'granted')
    if (observerWon) {
        await walker.locator('.museum-emote-status').getByText('Someone else is riding that wheelchair.').waitFor({ timeout: 8000 })
        await walker.waitForTimeout(1000)
        assert.equal((await report(walker)).wheelchair, null, 'The refused visitor did not board')
        assert.equal(await room(walker, () => window.__museumRoom.wheelchairs.riders().size), 1)
        // The winner stands back up; the walker can now board.
        await room(observer, () => window.__museumRoom.wheelchairs.release('wheelchair-2', { x: 0.95, z: 3.7, yaw: 0 }))
        await until(walker, () => window.__museumRoom.wheelchairs.riders().size === 0)
        await front(walker)
        // The prompt comes back a frame or more after the room says the chair is free.
        await walker.locator('.museum-wheelchair-hud').getByText('Ride wheelchair').waitFor({ timeout: 12000 })
        await walker.keyboard.press('f')
    }
    await until(walker, () => Boolean(JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').wheelchair?.id))
        .catch(async (error) => {
            const state = await room(walker, () => ({ seat: window.__museumRoom.wheelchairs.status('wheelchair-2'),
                riders: [...window.__museumRoom.wheelchairs.riders()], status: document.querySelector('.museum-emote-status')?.textContent,
                hud: document.querySelector('.museum-wheelchair-hud')?.textContent, self: window.__museumRoom.id }))
            throw new Error(`The walker did not board: ${JSON.stringify({ observerWon, ...state })}`, { cause: error })
        })
    console.log(`Contested chair: the ${observerWon ? 'observer' : 'walker'} won the race and the other was refused`)
    await until(observer, () => window.__museumRoom.wheelchairs.riders().size === 1)
    const refused = await room(observer, async () => {
        const seats = window.__museumRoom.wheelchairs
        seats.cancel('wheelchair-2')
        seats.claim('wheelchair-2')
        for (let tries = 0; tries < 60 && seats.status('wheelchair-2').state === 'pending'; tries += 1) {
            await new Promise(resolve => setTimeout(resolve, 50))
        }
        return seats.status('wheelchair-2')
    })
    assert.deepEqual(refused, { state: 'denied', rider: walkerId })
    await until(observer, (id) => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        .visitors?.some(visitor => visitor.id === id && visitor.wheelchair?.id === 'wheelchair-2'), walkerId)
    console.log('The walker then rode the chair, and a second claim on it was denied')

    // 4. Reconnect: force the walker's connection closed; it resumes as the
    // same visitor and keeps its seat.
    await room(walker, () => window.__museumRoom.connection.reconnect())
    await until(walker, () => window.__museumRoom.status === 'reconnecting' || window.__museumRoom.status === 'open')
    await until(walker, () => window.__museumRoom.status === 'open')
    assert.equal((await report(walker)).self, walkerId, 'The visitor kept its id after reconnecting')
    await walker.keyboard.down('w')
    await walker.waitForTimeout(400)
    await walker.keyboard.up('w')
    await until(observer, (id) => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        .visitors?.some(visitor => visitor.id === id && visitor.wheelchair?.id === 'wheelchair-2'), walkerId)
    assert.equal(await room(walker, () => window.__museumRoom.wheelchairs.status('wheelchair-2').state), 'granted')
    console.log('After a forced disconnect the walker reconnected as the same visitor, still seated')

    // 5. Closing the rider's tab parks its chair where it stopped for others.
    await walker.waitForTimeout(1500)
    const lastSeen = (await report(walker)).player
    await walker.close()
    // The simulated link drops messages (a real WebSocket never does), so the
    // observer may still hold the park from the reconnect above if the re-grant
    // after it was lost. Wait for the park the close sends, which is newer.
    const parkedChair = () => room(observer, () => window.__museumRoom.wheelchairs.parked().find(chair => chair.id === 'wheelchair-2'))
    await until(observer, ([x, z]) => {
        const seats = window.__museumRoom.wheelchairs
        const chair = seats.parked().find(entry => entry.id === 'wheelchair-2')
        return seats.riders().size === 0 && chair && Math.hypot(chair.x - x, chair.z - z) < 0.6
    }, [lastSeen[0], lastSeen[2]], 15000).catch(async (error) => {
        const parked = await parkedChair()
        throw new Error(`Chair parked at ${parked?.x},${parked?.z}, rider last seen at ${lastSeen[0]},${lastSeen[2]}`, { cause: error })
    })
    console.log('Closing the rider’s tab released the chair where it stopped')
    assert.deepEqual(pageErrors, [])
} finally {
    await browser.close()
}
