import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.MUSEUM_PREVIEW_ORIGIN || 'http://127.0.0.1:4173'
const channel = process.env.MUSEUM_PREVIEW_CHROME_CHANNEL || undefined
const browser = await chromium.launch({ channel, headless: true })
const preview = '/explore/immersive-gallery?museum-multiplayer=1'
const noDemos = `${preview}&museum-demo-visitors=0`
const entryButton = /Begin walk-through|Continue exploring/

async function enter(page, path) {
    await page.goto(new URL(path, base).href)
    await page.getByRole('button', { name: entryButton }).click({ timeout: 45000 })
    await page.locator('.museum-crosshair').waitFor()
}

async function report(page) {
    return page.evaluate(() => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}'))
}

async function until(page, predicate, argument) {
    await page.waitForFunction(predicate, argument, { polling: 100, timeout: 25000 })
}

async function hold(page, key, ms) {
    await page.keyboard.down(key)
    await page.waitForTimeout(ms)
    await page.keyboard.up(key)
}

async function walkUntil(page, key, axis, limit) {
    const start = (await report(page)).player[axis]
    await page.keyboard.down(key)
    try {
        await until(page, ({ axis, limit, ascending }) => {
            const coordinate = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').player?.[axis]
            return ascending ? coordinate >= limit : coordinate <= limit
        }, { axis, limit, ascending: start < limit })
    } catch (error) {
        throw new Error(`Key ${key} did not reach ${limit} on axis ${axis} from ${start}. Current player: ${(await report(page)).player}`, { cause: error })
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

async function enterPainting(page) {
    await enter(page, `${noDemos}&museum-start=painting`)
    await page.locator('.museum-interaction').getByText('Jump into', { exact: false }).waitFor({ timeout: 20000 })
    await page.keyboard.press('e')
    await until(page, () => {
        const state = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        return state.space?.startsWith('album:') && !state.travelling
    })
}

try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 780 }, reducedMotion: 'reduce' })
    // Use the existing drag-look path so focus can move between test tabs.
    await context.addInitScript(() => Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined }))
    // Stay on the dev server: analytics and media hosts are never contacted.
    await context.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
    await context.route('**/api/**', route => route.abort())
    const pageErrors = []
    context.on('page', page => page.on('pageerror', error => pageErrors.push(error.message)))

    const host = await context.newPage()
    await enter(host, preview)
    await until(host, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        .visitors?.filter(visitor => visitor.visible).length === 2)
    const lobby = await report(host)
    assert.ok(lobby.visitors.every(visitor => Math.abs(visitor.eyeHeight - lobby.player[1]) < 0.01),
        'Standing demo visitors match the first-person eye height')
    await hold(host, 'w', 1700)
    const atDesk = (await report(host)).player
    assert.ok(atDesk[2] > 7.39 && atDesk[2] < 7.65, `Reception desk stopped the visitor at ${atDesk[2]}`)
    console.log('Demo visitors rendered and the reception desk stopped movement')

    const guest = await context.newPage()
    // Both arrive at one spot, and stay unseen while they stand in each other.
    // Now and then they bump apart before the guest's tab goes to the back, and
    // see each other at once: then they meet anew.
    const overlapping = () => host.waitForFunction(() => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        .visitors?.some(visitor => !visitor.visible), undefined, { polling: 100, timeout: 8000 }).then(() => true, () => false)
    for (let meeting = 1; ; meeting += 1) {
        await host.bringToFront()
        await enter(host, noDemos)
        await guest.bringToFront()
        await enter(guest, noDemos)
        await host.bringToFront()
        if (await overlapping()) break
        assert.ok(meeting < 5, 'An overlapping visitor is hidden')
    }
    await guest.bringToFront()
    const resume = guest.getByRole('button', { name: entryButton })
    if (await resume.isVisible()) await resume.click()
    await hold(guest, 'd', 600)
    await until(guest, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').player?.[0] > 0.95)
    await host.bringToFront()
    await until(host, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        .visitors?.some(visitor => visitor.visible && visitor.x > 0.85))
    const hostPeer = (await report(host)).visitors.find(visitor => visitor.visible)
    assert.ok(hostPeer.x > 0.85, 'The other tab shows the updated avatar after it leaves the near-camera zone')
    console.log('A second tab joined, hid an overlapping avatar, and rendered it again as it moved away')

    await guest.bringToFront()
    if (await resume.isVisible()) await resume.click()
    await hold(guest, 'a', 1400)
    const contact = await report(guest)
    const stationary = contact.visitors.find(visitor => visitor.visible)
    assert.ok(stationary, 'Other players stay visible at body contact')
    const gap = Math.hypot(contact.player[0] - stationary.x, contact.player[2] - stationary.z)
    assert.ok(contact.player[0] > stationary.x && gap >= 0.699 && gap < 0.82,
        `A stationary visitor stopped movement from passing through it at a gap of ${gap}`)
    await hold(guest, 's', 1600)
    const atWall = (await report(guest)).player
    // The entrance wall's inset panels and skirting reach z 13.74.
    assert.ok(atWall[2] > 13.3 && atWall[2] <= 13.391, `Lobby back wall stopped the visitor at ${atWall[2]}`)
    await guest.keyboard.press('Space')
    await until(guest, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').height > 0.12)
    await until(guest, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').height === 0)
    console.log('A stationary visitor stopped sustained movement and remained visible; the player could walk away and jump')

    await walkUntil(guest, 'd', 0, 1.4)
    // On a busy machine the key can lift late; past x 1.9 the walk north runs
    // into a lobby fixture at z 11.9, so step back onto the clear line first.
    await guest.waitForTimeout(500)
    if ((await report(guest)).player[0] > 1.9) {
        await walkUntil(guest, 'a', 0, 1.6)
        await guest.waitForTimeout(500)
    }
    await walkUntil(guest, 'w', 2, 8.9)
    await walkUntil(guest, 'd', 0, 2.85)
    await walkUntil(guest, 'w', 2, 4.8)
    await walkUntil(guest, 'a', 0, 2.08)
    const [approachX, , approachZ] = (await report(guest)).player
    await dragLook(guest, -Math.atan2(approachX - 0.95, approachZ - 3.7) / 0.0024)
    await guest.locator('.museum-wheelchair-hud').getByText('Ride wheelchair').waitFor({ timeout: 12000 })
    await guest.keyboard.press('f')
    await until(guest, () => Boolean(JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').wheelchair?.id))
    await host.bringToFront()
    await until(host, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        .visitors?.some(visitor => visitor.visible && Boolean(visitor.wheelchair)))
    const seated = (await report(host)).visitors.find(visitor => visitor.wheelchair)
    assert.ok(seated.eyeHeight < 1.6, `Seated avatar eye height was ${seated.eyeHeight}`)

    await guest.bringToFront()
    if (await resume.isVisible()) await resume.click()
    const beforeDrag = (await report(guest)).cameraYaw
    await guest.mouse.move(360, 400)
    await guest.mouse.down()
    await guest.evaluate((initialYaw) => {
        const root = document.documentElement
        const observer = new MutationObserver(() => {
            const yaw = JSON.parse(root.dataset.museumMultiplayer).cameraYaw
            if (Math.abs(yaw - initialYaw) < 0.015) return
            window.firstRidingDragYaw = yaw
            observer.disconnect()
        })
        observer.observe(root, { attributeFilter: ['data-museum-multiplayer'] })
    }, beforeDrag)
    await guest.mouse.move(448, 400)
    await guest.mouse.up()
    await until(guest, () => Number.isFinite(window.firstRidingDragYaw))
    const firstTurn = await guest.evaluate(() => window.firstRidingDragYaw)
    assert.ok(Math.abs(firstTurn - (beforeDrag - 88 * 0.0024)) < 0.02,
        `The first rendered heading followed the full mouse turn: ${beforeDrag} to ${firstTurn}`)
    await dragLook(guest, -88)
    await until(guest, yaw => Math.abs(JSON.parse(document.documentElement.dataset.museumMultiplayer).cameraYaw - yaw) < 0.02, beforeDrag)
    await hold(guest, 'd', 145)
    await until(guest, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').wheelchair?.turnAngle < -0.15)
    const pivot = await report(guest)
    assert.ok(Math.hypot(pivot.player[0] - seated.x, pivot.player[2] - seated.z) < 0.05, 'Steering turns the chair in place')
    await hold(guest, 'w', 630)
    await host.bringToFront()
    await until(host, ({ id, angle, yaw, z }) => {
        const scene = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        const model = scene.visitors?.find(visitor => visitor.id === id)
        return model?.wheelchair && model.z < z - 1 && model.yaw < yaw - 0.14 && model.wheelchair.wheelAngle < angle - 1
            && scene.parkedChairs?.every(chair => chair.id !== model.wheelchair.id)
    }, { id: seated.id, angle: seated.wheelchair.wheelAngle, yaw: seated.yaw, z: seated.z })

    await guest.bringToFront()
    if (await resume.isVisible()) await resume.click()
    await guest.keyboard.press('f')
    await until(guest, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').wheelchair === null)
    const parked = (await report(guest)).parkedChairs.find(chair => chair.id === seated.wheelchair.id)
    await host.bringToFront()
    await until(host, (id) => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        .visitors?.some(visitor => visitor.id === id && visitor.visible && !visitor.wheelchair && visitor.eyeHeight > 1.9), seated.id)
    await until(host, expected => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        .parkedChairs?.some(chair => chair.id === expected.id && Math.hypot(chair.x - expected.x, chair.z - expected.z) < 0.02), parked)
    console.log('Mouse turns took effect immediately, and the chair rolled and parked in both tabs')

    await enterPainting(guest)
    await host.bringToFront()
    await until(host, () => {
        const state = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        return state.space?.startsWith('museum:') && state.visitors?.every(visitor => !visitor.visible)
    })
    await enterPainting(host)
    await hold(host, 'd', 550)
    await until(host, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        .visitors?.some(visitor => visitor.visible))
    assert.equal((await report(host)).space, (await report(guest)).space)
    await guest.close()
    await until(host, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').visitors?.length === 0)
    console.log('Painting portals isolated different spaces, reunited visitors in the same album, and cleared closed tabs')

    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })
    await mobile.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
    await mobile.route('**/api/**', route => route.abort())
    const phone = await mobile.newPage()
    phone.on('pageerror', error => pageErrors.push(error.message))
    await enter(phone, `${preview}&museum-touch=1`)
    await until(phone, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        .visitors?.filter(visitor => visitor.visible).length === 2)
    await phone.getByRole('button', { name: 'Jump' }).tap()
    await until(phone, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').height > 0.12)
    await until(phone, () => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').height === 0)
    assert.deepEqual(pageErrors, [])
    console.log('Demo visitors and touch jumping worked in a mobile viewport')
} finally {
    await browser.close()
}
