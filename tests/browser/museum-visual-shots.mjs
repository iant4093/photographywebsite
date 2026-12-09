// Screenshots of the gallery, an album wing and every photo room, for eyeballing
// visual changes. Against a dev server:
//   npx vite --host 127.0.0.1 --port 4341 --strictPort
//   MUSEUM_SHOTS=/tmp/shots node tests/browser/museum-visual-shots.mjs
// MUSEUM_SHOTS_ONLY=gallery,wing,photo,exhibits limits what is captured (exhibits: close views of free-standing exhibits); MUSEUM_PHOTO_THEMES=lair,reef the rooms.
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'

const base = process.env.MUSEUM_PREVIEW_ORIGIN || 'http://127.0.0.1:4341'
const out = process.env.MUSEUM_SHOTS || 'museum-shots'
const only = (process.env.MUSEUM_SHOTS_ONLY || 'gallery,wing,photo').split(',')
const defined = [...readFileSync(new URL('../../src/utils/museumPhotoRooms.js', import.meta.url), 'utf8').matchAll(/^ {8}id: '([a-z-]+)',$/gm)].map(match => match[1])
const themes = (process.env.MUSEUM_PHOTO_THEMES || defined.join(',')).split(',')
const width = Number(process.env.MUSEUM_SHOTS_WIDTH || 1600)
const height = Number(process.env.MUSEUM_SHOTS_HEIGHT || 900)
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal'] })

const state = page => page.evaluate(() => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}'))
const settled = (page, prefix) => page.waitForFunction(prefix => {
    const report = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
    return report.space?.startsWith(prefix) && !report.travelling
}, prefix, { timeout: 60000 })
const teleport = (page, x, z) => page.evaluate(([x, z]) => { const { camera } = window.museumPerfThree(); camera.position.x = x; camera.position.z = z }, [x, z])

async function face(page, yaw) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
        const current = (await state(page)).cameraYaw
        if (!Number.isFinite(current)) { await page.waitForTimeout(200); continue }
        const turn = Math.atan2(Math.sin(current - yaw), Math.cos(current - yaw))
        if (Math.abs(turn) < 0.01) return
        const pixels = Math.max(-420, Math.min(420, turn / 0.0024))
        const start = pixels < 0 ? width * 0.7 : width * 0.3
        await page.mouse.move(start, height / 2)
        await page.mouse.down()
        await page.mouse.move(start + pixels, height / 2, { steps: 6 })
        await page.mouse.up()
        await page.waitForTimeout(120)
    }
}

async function open(theme) {
    const context = await browser.newContext({ viewport: { width, height } })
    await context.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
    await context.addInitScript(() => { Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined }) })
    const page = await context.newPage()
    page.on('pageerror', error => console.error('pageerror', error.message))
    await page.goto(new URL(`/explore/immersive-gallery?museum-perf=1&museum-multiplayer=1&museum-demo-visitors=0&museum-fixture=archive${theme ? `&museum-photo-theme=${theme}` : ''}`, base).href)
    await page.getByRole('button', { name: /Begin walk-through|Continue exploring/ }).click({ timeout: 60000 })
    await page.locator('.museum-crosshair').waitFor({ timeout: 60000 })
    await page.waitForTimeout(1500)
    return { context, page }
}

async function shot(page, name, wait = 1500) {
    await page.waitForTimeout(wait)
    await page.screenshot({ path: `${out}/${name}.png` })
    console.log(`${name}.png`)
}

async function intoWing(page) {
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
    await page.waitForTimeout(1000)
}

if (only.includes('gallery') || only.includes('wing')) {
    const { context, page } = await open()
    if (only.includes('gallery')) {
        await shot(page, 'gallery-1-spawn')
        // From each room's doorway, looking in, and close to a painting.
        const rooms = await page.evaluate(() => window.museumPerfWorld().world.rooms.slice(0, 3).map(room => ({
            entrance: room.entrance, side: room.side,
            painting: room.paintings[0] && { position: room.paintings[0].position, normal: room.paintings[0].normal },
        })))
        for (const [index, room] of rooms.entries()) {
            const inward = room.side
            await teleport(page, room.entrance[0] - inward * 0.8, room.entrance[2] + 1.2)
            await face(page, Math.atan2(-inward, 0) + 0.15)
            await shot(page, `gallery-${index + 2}-room`, 2500)
            if (!room.painting || index) continue
            const { position, normal } = room.painting
            await teleport(page, position[0] + normal[0] * 3.6 + 1.4, position[2] + normal[2] * 3.6)
            await face(page, Math.atan2(normal[0], normal[2]) + 0.3)
            await shot(page, 'gallery-5-painting', 2500)
        }
    }
    if (only.includes('wing')) {
        await intoWing(page)
        await shot(page, 'wing-1-entry')
        const bay = await page.evaluate(() => { const print = window.museumPerfWorld().world.bays[1].prints[0]; return { position: print.position, normal: print.normal } })
        await teleport(page, bay.position[0] + bay.normal[0] * 3.2, bay.position[2] + 1.6)
        await face(page, Math.atan2(bay.normal[0], bay.normal[2]) + 0.5)
        await shot(page, 'wing-2-print')
    }
    await context.close()
}

if (only.includes('exhibits')) {
    const { context, page } = await open()
    const roomDisplays = await page.evaluate(() => window.museumPerfWorld().world.rooms.slice(0, 4)
        .flatMap(room => (room.displays ?? []).filter(item => item.kind !== 'console' && item.kind !== 'reading-stand').map(item => ({ position: item.position, rotationY: item.rotationY ?? 0, kind: item.kind }))))
    for (const [index, item] of roomDisplays.slice(0, 4).entries()) {
        const yaw = item.rotationY
        const front = [Math.sin(yaw), Math.cos(yaw)]
        await teleport(page, item.position[0] + front[0] * 2.2, item.position[2] + front[1] * 2.2)
        await face(page, Math.atan2(front[0], front[1]))
        await shot(page, `exhibit-${index + 1}-${item.kind}`, 3000)
    }
    await intoWing(page)
    const bayDisplays = await page.evaluate(() => window.museumPerfWorld().world.bays.slice(1, 3).flatMap(bay => (bay.displays ?? []).map(item => ({ position: item.position, rotationY: item.rotationY ?? 0, kind: item.kind }))))
    for (const [index, item] of bayDisplays.slice(0, 3).entries()) {
        const yaw = item.rotationY
        const front = [Math.sin(yaw), Math.cos(yaw)]
        await teleport(page, item.position[0] + front[0] * 2.0, item.position[2] + front[1] * 2.0)
        await face(page, Math.atan2(front[0], front[1]))
        await shot(page, `wing-exhibit-${index + 1}-${item.kind}`, 2000)
    }
    await context.close()
}

if (only.includes('photo')) {
    for (const theme of themes) {
        const { context, page } = await open(theme)
        await intoWing(page)
        const print = await page.evaluate(() => { const found = window.museumPerfWorld().world.bays[1].prints[0]; return { position: found.position, normal: found.normal } })
        await teleport(page, print.position[0] + print.normal[0] * 2.0, print.position[2])
        await face(page, Math.atan2(print.normal[0], print.normal[2]))
        await page.locator('.museum-interaction', { hasText: 'Step into' }).waitFor({ timeout: 15000 })
        await page.keyboard.press('e')
        await settled(page, 'photo:')
        await shot(page, `photo-${theme}`, 3000)
        await context.close()
    }
}
await browser.close()
