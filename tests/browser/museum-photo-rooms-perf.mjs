// Frame pacing for photo rooms, against a dev server:
//   npx vite --host 127.0.0.1 --port 4341 --strictPort
//   MUSEUM_PHOTO_THEMES=lair,reef node tests/browser/museum-photo-rooms-perf.mjs
//
// For each theme: step from an album print into its room, counting frames
// over 50 ms through the passage ("entry"), then look around and walk
// ("inside"), and report draw calls, triangles and programs. Production
// builds skip three's synchronous shader error check, so it is off here too.
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'

const base = process.env.MUSEUM_PREVIEW_ORIGIN || 'http://127.0.0.1:4341'
const defined = [...readFileSync(new URL('../../src/utils/museumPhotoRooms.js', import.meta.url), 'utf8').matchAll(/^ {8}id: '([a-z-]+)',$/gm)].map(match => match[1])
const themes = (process.env.MUSEUM_PHOTO_THEMES || defined.join(',')).split(',')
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
        const start = pixels < 0 ? 760 : 340
        await page.mouse.move(start, 300)
        await page.mouse.down()
        await page.mouse.move(start + pixels, 300, { steps: 6 })
        await page.mouse.up()
        await page.waitForTimeout(120)
    }
}
const record = page => page.evaluate(() => {
    window.museumFrames = []
    let last = performance.now()
    const tick = now => { window.museumFrames.push(now - last); last = now; window.museumFrameRequest = requestAnimationFrame(tick) }
    window.museumFrameRequest = requestAnimationFrame(tick)
})
async function report(page, label) {
    const frames = await page.evaluate(() => { cancelAnimationFrame(window.museumFrameRequest); return window.museumFrames })
    const long = frames.filter(frame => frame > 50).map(Math.round)
    const sorted = [...frames].sort((a, b) => a - b)
    console.log(`${label}: ${frames.length} frames, ${long.length} over 50 ms${long.length ? ` (${long.join(', ')})` : ''}, p95 ${Math.round(sorted[Math.floor(sorted.length * 0.95)])} ms`)
    return long.length
}

let failures = 0
for (const theme of themes) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 760 } })
    await context.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
    await context.addInitScript(() => { Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined }) })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) errors.push(message.text().slice(0, 300)) })
    await page.goto(new URL(`/explore/immersive-gallery?museum-perf=1&museum-multiplayer=1&museum-demo-visitors=0&museum-fixture=archive&museum-photo-theme=${theme}`, base).href)
    await page.getByRole('button', { name: /Begin walk-through|Continue exploring/ }).click({ timeout: 60000 })
    await page.locator('.museum-crosshair').waitFor({ timeout: 60000 })
    await page.waitForTimeout(2000)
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
    await page.waitForTimeout(1200)
    const print = await page.evaluate(() => { const found = window.museumPerfWorld().world.bays[1].prints[0]; return { position: found.position, normal: found.normal } })
    await teleport(page, print.position[0] + print.normal[0] * 2.0, print.position[2])
    await face(page, Math.atan2(print.normal[0], print.normal[2]))
    await page.locator('.museum-interaction', { hasText: 'Step into' }).waitFor({ timeout: 15000 })
    await page.waitForTimeout(2500)
    await page.evaluate(() => { window.museumPerfThree().gl.debug.checkShaderErrors = false })
    await record(page)
    await page.keyboard.press('e')
    await settled(page, 'photo:')
    await page.waitForTimeout(1500)
    failures += await report(page, `${theme} entry`)
    await record(page)
    for (const yaw of [0.8, 1.6, 2.6, -2.0, -0.8, 0]) await face(page, yaw)
    await page.keyboard.down('w')
    await page.waitForTimeout(1500)
    await page.keyboard.up('w')
    failures += await report(page, `${theme} inside`)
    const info = await page.evaluate(() => {
        const { gl } = window.museumPerfThree()
        return { calls: gl.info.render.calls, triangles: gl.info.render.triangles, programs: gl.info.programs.length, textures: gl.info.memory.textures }
    })
    console.log(`${theme}: ${JSON.stringify(info)}${errors.length ? `\n  errors: ${errors.join(' | ')}` : ''}`)
    failures += errors.length
    await context.close()
}
await browser.close()
process.exitCode = failures ? 1 : 0
