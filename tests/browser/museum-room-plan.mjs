// Top-down plans of the walkable spaces with their collision boxes drawn in,
// for checking that props and collision agree (nothing walkable through,
// nothing blocked by thin air). Against a dev server:
//   npx vite --host 127.0.0.1 --port 4341 --strictPort
//   MUSEUM_PLAN=photo:lair,photo:reef,gallery,wing MUSEUM_SHOTS=/tmp/plans node tests/browser/museum-room-plan.mjs
// The camera looks straight down from just above head height (everything
// higher is clipped away, so ceilings and canopies don't hide the floor).
// Red: obstacles. Yellow: the spawn. Cyan: walkable bounds.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const base = process.env.MUSEUM_PREVIEW_ORIGIN || 'http://127.0.0.1:4341'
const out = process.env.MUSEUM_SHOTS || 'museum-plans'
const cut = Number(process.env.MUSEUM_PLAN_CUT || 2.4)
const plans = (process.env.MUSEUM_PLAN || 'gallery,wing,photo:lair').split(',')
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
        const start = pixels < 0 ? 900 : 300
        await page.mouse.move(start, 400); await page.mouse.down()
        await page.mouse.move(start + pixels, 400, { steps: 6 }); await page.mouse.up()
        await page.waitForTimeout(120)
    }
}

async function open(theme) {
    const context = await browser.newContext({ viewport: { width: 1200, height: 1200 } })
    await context.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
    await context.addInitScript(() => { Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined }) })
    const page = await context.newPage()
    await page.goto(new URL(`/explore/immersive-gallery?museum-perf=1&museum-multiplayer=1&museum-demo-visitors=0&museum-fixture=archive${theme ? `&museum-photo-theme=${theme}` : ''}`, base).href)
    await page.getByRole('button', { name: /Begin walk-through|Continue exploring/ }).click({ timeout: 60000 })
    await page.locator('.museum-crosshair').waitFor({ timeout: 60000 })
    await page.waitForTimeout(1500)
    return { context, page }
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
    await page.waitForTimeout(1500)
}

// Render a top-down view of [minX, maxX] x [minZ, maxZ] with the world's
// obstacles outlined, straight from the page's renderer.
async function plan(page, name, region) {
    await page.waitForTimeout(1200)
    const data = await page.evaluate(async ([region, cut]) => {
        const url = performance.getEntriesByType('resource').map(entry => entry.name).find(entry => /\/deps\/three\.js/.test(entry))
        const THREE = await import(url)
        const { gl, scene } = window.museumPerfThree()
        const api = window.museumPerfWorld()
        const world = api.world
        const [minX, maxX, minZ, maxZ] = region
        const width = maxX - minX
        const depth = maxZ - minZ
        const half = Math.max(width, depth) / 2 + 0.5
        const cx = (minX + maxX) / 2
        const cz = (minZ + maxZ) / 2
        const camera = new THREE.OrthographicCamera(-half, half, half, -half, 0.01, cut + 1)
        camera.position.set(cx, cut, cz)
        camera.up.set(0, 0, -1)
        camera.lookAt(cx, 0, cz)
        camera.updateMatrixWorld()
        const overlay = new THREE.Group()
        const box = (x, z, w, d, rotationY, color) => {
            const line = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, 0.02, d)),
                new THREE.LineBasicMaterial({ color, depthTest: false, toneMapped: false }))
            line.position.set(x, 0.3, z)
            line.rotation.y = rotationY ?? 0
            line.renderOrder = 999
            overlay.add(line)
        }
        for (const obstacle of world.obstacles ?? []) box(obstacle.position[0], obstacle.position[2], obstacle.size[0], obstacle.size[2], obstacle.rotationY, obstacle.shade === false ? '#ff8800' : '#ff2020')
        for (const bay of world.bays ?? []) box(0, (bay.front + bay.back) / 2, bay.width, bay.length, 0, '#00e5ff')
        for (const room of world.rooms ?? []) box(room.centerX, room.centerZ, room.bounds.maxX - room.bounds.minX, room.bounds.maxZ - room.bounds.minZ, 0, '#00e5ff')
        if (world.spawn) box(world.spawn[0], world.spawn[2], 0.7, 0.7, 0, '#ffe100')
        scene.add(overlay)
        scene.updateMatrixWorld(true)
        const size = gl.getSize(new THREE.Vector2())
        const square = Math.min(size.x, size.y)
        gl.setViewport(0, 0, square, square)
        gl.setScissorTest(false)
        gl.render(scene, camera)
        const image = gl.domElement.toDataURL('image/png')
        scene.remove(overlay)
        gl.setViewport(0, 0, size.x, size.y)
        return image
    }, [region, cut])
    const { writeFileSync } = await import('node:fs')
    writeFileSync(`${out}/${name}.png`, Buffer.from(data.split(',')[1], 'base64'))
    console.log(`${name}.png`)
}

for (const entry of plans) {
    const [kind, theme] = entry.split(':')
    const { context, page } = await open(kind === 'photo' ? theme : null)
    if (kind === 'gallery') {
        const rooms = await page.evaluate(() => window.museumPerfWorld().world.rooms.map(room => room.bounds))
        await plan(page, 'gallery-hall-front', [-6, 6, -16, 14])
        await plan(page, 'gallery-hall-back', [-6, 6, -46, -16])
        for (const [index, bounds] of rooms.slice(0, 4).entries()) await plan(page, `gallery-room-${index + 1}`, [bounds.minX - 1, bounds.maxX + 1, bounds.minZ - 1, bounds.maxZ + 1])
    } else {
        await intoWing(page)
        if (kind === 'wing') {
            const bays = await page.evaluate(() => window.museumPerfWorld().world.bays.slice(0, 3).map(bay => [bay.width, bay.front, bay.back]))
            for (const [index, [width, front, back]] of bays.entries()) await plan(page, `wing-bay-${index}`, [-width / 2 - 0.5, width / 2 + 0.5, back - 0.5, front + 0.5])
        } else {
            const print = await page.evaluate(() => { const found = window.museumPerfWorld().world.bays[1].prints[0]; return { position: found.position, normal: found.normal } })
            await teleport(page, print.position[0] + print.normal[0] * 2.0, print.position[2])
            await face(page, Math.atan2(print.normal[0], print.normal[2]))
            await page.locator('.museum-interaction', { hasText: 'Step into' }).waitFor({ timeout: 15000 })
            await page.keyboard.press('e')
            await settled(page, 'photo:')
            await page.waitForTimeout(2500)
            const bay = await page.evaluate(() => window.museumPerfWorld().world.bays[0])
            await plan(page, `photo-${theme}`, [-bay.width / 2 - 0.5, bay.width / 2 + 0.5, bay.back - 0.5, bay.front + 0.5])
        }
    }
    await context.close()
}
await browser.close()
