// Photo rooms end to end, against a dev server:
//   npx vite --host 127.0.0.1 --port 4341 --strictPort
//   MUSEUM_PREVIEW_ORIGIN=http://127.0.0.1:4341 node tests/browser/museum-photo-rooms-check.mjs
//
// For every theme: jump into an album, step into a print, check the room is
// its own multiplayer space with no console errors, then walk back out and
// land in front of the same print. Then two visitors meet in one photo room,
// and a lantern one of them blows out is out for the other and for a third
// who comes in later.
// MUSEUM_PHOTO_THEMES=lair,reef limits the themes; MUSEUM_PHOTO_SHOTS=<dir>
// saves a screenshot of each room.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'

const base = process.env.MUSEUM_PREVIEW_ORIGIN || 'http://127.0.0.1:4341'
const channel = process.env.MUSEUM_PREVIEW_CHROME_CHANNEL || 'chrome'
const shots = process.env.MUSEUM_PHOTO_SHOTS || null
// Theme ids straight from the room definitions (the app's modules import without extensions).
const defined = [...readFileSync(new URL('../../src/utils/museumPhotoRooms.js', import.meta.url), 'utf8').matchAll(/^ {8}id: '([a-z-]+)',$/gm)].map(match => match[1])
const themes = (process.env.MUSEUM_PHOTO_THEMES || defined.join(',')).split(',')
assert.ok(defined.length >= 8, 'found the themes')

const browser = await chromium.launch({ channel, headless: true, args: ['--use-angle=metal'] })

async function newContext() {
    const context = await browser.newContext({ viewport: { width: 1100, height: 700 } })
    await context.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
    await context.addInitScript(() => { Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined }) })
    return context
}

function watch(page) {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) errors.push(message.text().slice(0, 400)) })
    return errors
}

const state = page => page.evaluate(() => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}'))
const settled = (page, prefix) => page.waitForFunction(prefix => {
    const report = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
    return report.space?.startsWith(prefix) && !report.travelling
}, prefix, { timeout: 60000 })
const teleport = (page, x, z) => page.evaluate(([x, z]) => { const { camera } = window.museumPerfThree(); camera.position.x = x; camera.position.z = z }, [x, z])

// Turn the view by dragging, as a visitor would (the controller owns the camera).
async function face(page, yaw) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
        const current = (await state(page)).cameraYaw
        if (!Number.isFinite(current)) { await page.waitForTimeout(200); continue }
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

async function intoPhotoRoom(page, theme) {
    await page.goto(new URL(`/explore/immersive-gallery?museum-perf=1&museum-multiplayer=1&museum-demo-visitors=0&museum-fixture=archive&museum-photo-theme=${theme}`, base).href)
    await page.getByRole('button', { name: /Begin walk-through|Continue exploring/ }).click({ timeout: 60000 })
    await page.locator('.museum-crosshair').waitFor({ timeout: 60000 })
    await page.waitForTimeout(1200)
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
    const print = await page.evaluate(() => {
        const found = window.museumPerfWorld().world.bays[1].prints[0]
        return { position: found.position, normal: found.normal }
    })
    const stand = [print.position[0] + print.normal[0] * 2.0, print.position[2]]
    await teleport(page, ...stand)
    await face(page, Math.atan2(print.normal[0], print.normal[2]))
    await page.locator('.museum-interaction', { hasText: 'Step into' }).waitFor({ timeout: 15000 })
    await page.keyboard.press('e')
    await settled(page, 'photo:')
    return { stand }
}

for (const theme of themes) {
    const context = await newContext()
    const page = await context.newPage()
    const errors = watch(page)
    const { stand } = await intoPhotoRoom(page, theme)
    await page.waitForTimeout(2500)
    const inside = await state(page)
    assert.match(inside.space, new RegExp(`^photo:museum-fixture-archive-[^:]+:0:${theme}$`), `${theme}: own space`)
    if (shots) await page.screenshot({ path: `${shots}/${theme}.png` })
    // Back out through the portal behind the spawn.
    await teleport(page, 0, -3)
    await face(page, Math.PI)
    await page.locator('.museum-interaction', { hasText: 'Back to' }).waitFor({ timeout: 15000 })
    await page.keyboard.press('e')
    await settled(page, 'album:')
    const back = await state(page)
    assert.ok(Math.hypot(back.player[0] - stand[0], back.player[2] - stand[1]) < 0.3, `${theme}: returned to the print (${back.player})`)
    assert.deepEqual(errors, [], `${theme}: no console errors`)
    console.log(`${theme}: ok`)
    await context.close()
}

// Two visitors in the same print's room see each other.
{
    const context = await newContext()
    const [first, second] = [await context.newPage(), await context.newPage()]
    const errors = [watch(first), watch(second)]
    await intoPhotoRoom(first, themes[0])
    await first.keyboard.down('a'); await first.waitForTimeout(500); await first.keyboard.up('a')
    await intoPhotoRoom(second, themes[0])
    await first.bringToFront()
    await first.waitForFunction(() => (JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').visitors ?? []).some(visitor => visitor.visible),
        null, { timeout: 20000 })
    assert.equal((await state(first)).space, (await state(second)).space)
    assert.deepEqual(errors.flat(), [])
    console.log('two visitors: ok')
    await context.close()
}

// Props are shared: what one visitor changes, the others see.
{
    const context = await newContext()
    const [first, second, third] = [await context.newPage(), await context.newPage(), await context.newPage()]
    const errors = [watch(first), watch(second), watch(third)]
    const lantern = page => page.evaluate(() => {
        const prop = [...window.__museumProps].find(item => item.id === 'prop:zen-lantern-0')
        return prop && { position: prop.position, label: prop.label }
    })
    await intoPhotoRoom(first, 'zen')
    await intoPhotoRoom(second, 'zen')
    await first.bringToFront()
    await first.waitForFunction(() => (JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}').visitors ?? []).some(visitor => visitor.visible),
        null, { timeout: 20000 })
    const { position } = await lantern(first)
    assert.equal((await lantern(second)).label, 'Blow out the lantern')
    // Stand a metre off and face it, from whichever side is open floor.
    const prompt = first.locator('.museum-interaction', { hasText: 'Blow out the lantern' })
    for (let side = 0; side < 8 && !(await prompt.isVisible()); side += 1) {
        const away = Math.atan2(-position[0], -position[2]) + side * Math.PI / 4
        await teleport(first, position[0] + Math.sin(away) * 1.1, position[2] + Math.cos(away) * 1.1)
        await first.waitForTimeout(150)
        const { player } = await state(first)
        await face(first, Math.atan2(player[0] - position[0], player[2] - position[2]))
        await first.waitForTimeout(300)
    }
    await prompt.waitFor({ timeout: 5000 })
    await first.keyboard.press('e')
    await first.waitForFunction(() => [...window.__museumProps].find(item => item.id === 'prop:zen-lantern-0')?.label === 'Light the lantern',
        null, { timeout: 5000 })
    await second.bringToFront()
    await second.waitForFunction(() => [...window.__museumProps].find(item => item.id === 'prop:zen-lantern-0')?.label === 'Light the lantern',
        null, { timeout: 10000 })
    await intoPhotoRoom(third, 'zen')
    await third.waitForFunction(() => [...window.__museumProps].find(item => item.id === 'prop:zen-lantern-0')?.label === 'Light the lantern',
        null, { timeout: 10000 })
    assert.deepEqual(errors.flat(), [])
    console.log('shared props: ok')
    await context.close()
}

await browser.close()
