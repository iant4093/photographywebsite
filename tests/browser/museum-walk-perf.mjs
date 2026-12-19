// Steady-state walking smoothness, against a dev server:
//   npx vite --host 127.0.0.1 --port 4341 --strictPort
//   node tests/browser/museum-walk-perf.mjs
//
// Each scene ("hall", "wing" = the archive's five-salon album wing,
// "photo:<theme>") opens a fresh page at a MacBook Air sized Retina viewport
// (1440x820 at 2x), arrives, then walks a seeded route of walkable waypoints
// (held W, Shift every other leg, mouse-drag steering) for a fixed time and
// reports frame pacing, main-thread work per frame (requestAnimationFrame
// callbacks, plus all main-thread tasks in Chrome), GPU time per frame
// (EXT_disjoint_timer_query_webgl2, Chrome only), the governed drawing-buffer
// ratio and any hitches over 50 ms with their times (to spot periodic ones).
//
// Environment:
//   MUSEUM_BROWSER=chrome|firefox   Firefox runs the installed one over WebDriver BiDi.
//   MUSEUM_HEADED=1                 Visible window. Headless Firefox composites in software,
//                                   where the HUD's backdrop blur alone holds it at 30 fps
//                                   (a real window runs 120 fps), so headless Firefox
//                                   drops the blur; Chrome is unaffected.
//   MUSEUM_MSAA=0|1                 Force the WebGL context's antialias attribute.
//   MUSEUM_WALK_SCENES=hall,wing,photo:lair,photo:reef,photo:zen
//   MUSEUM_WALK_SECONDS=60
//   MUSEUM_CPU_THROTTLE=4           Chrome only.
//   MUSEUM_GPU_STRESS=2.5           Draw k x k times the governed pixels: a weaker GPU.
//   MUSEUM_WALK_QUERY=&museum-demo-visitors=2&museum-happening=...  Extra page parameters.
//   MUSEUM_WALK_PROFILE=/path/prefix  Chrome: save a .cpuprofile per scene and print its top self time.
//   MUSEUM_WALK_BUDGET=1            Fail unless p95 <= 20 ms and no frame is over 50 ms.
import { chromium, firefox } from 'playwright'
import { build } from 'esbuild'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const base = process.env.MUSEUM_PREVIEW_ORIGIN || 'http://127.0.0.1:4341'
const browserName = process.env.MUSEUM_BROWSER || 'chrome'
const scenes = (process.env.MUSEUM_WALK_SCENES || 'hall,wing,photo:lair,photo:reef,photo:zen').split(',')
const seconds = Number(process.env.MUSEUM_WALK_SECONDS || 60)
const throttle = Number(process.env.MUSEUM_CPU_THROTTLE || 1)
const stress = Number(process.env.MUSEUM_GPU_STRESS || 1)
const extraQuery = process.env.MUSEUM_WALK_QUERY || ''
const profilePrefix = process.env.MUSEUM_WALK_PROFILE || ''
const chrome = browserName === 'chrome'
// The walkability test, bundled for the page so routes also plan against a production build.
const walkability = (await build({
    entryPoints: [fileURLToPath(new URL('../../src/utils/museumVisitorMotion.js', import.meta.url))],
    bundle: true, write: false, format: 'iife', globalName: '__museumWalkMotion', logLevel: 'error',
})).outputFiles[0].text
const headless = !process.env.MUSEUM_HEADED
const msaa = process.env.MUSEUM_MSAA
const browser = chrome
    ? await chromium.launch({ channel: process.env.MUSEUM_PREVIEW_CHROME_CHANNEL || 'chrome', headless, args: ['--use-angle=metal'] })
    : await firefox.launch({ channel: 'moz-firefox', headless })

// Installed before the app: time every requestAnimationFrame callback (the
// museum's frame driver schedules through window.requestAnimationFrame).
function instrument() {
    const request = window.requestAnimationFrame.bind(window)
    const work = { frame: null, ms: 0, frames: [] }
    window.__museumWalkWork = work
    window.requestAnimationFrame = callback => request((time) => {
        if (time !== work.frame) {
            if (work.frame !== null && work.recording) work.frames.push(work.ms)
            work.frame = time
            work.ms = 0
        }
        const start = performance.now()
        try {
            callback(time)
        } finally {
            work.ms += performance.now() - start
        }
    })
}

const report = page => page.evaluate(() => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}'))
const settled = (page, prefix) => page.waitForFunction((prefix) => {
    const state = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
    return state.space?.startsWith(prefix) && !state.travelling
}, prefix, { timeout: 90000 })
const teleport = (page, x, z) => page.evaluate(([x, z]) => {
    const { camera } = window.museumPerfThree()
    camera.position.x = x
    camera.position.z = z
}, [x, z])
const pose = page => page.evaluate(() => {
    const { camera } = window.museumPerfThree()
    const forward = camera.getWorldDirection(camera.position.clone())
    return { x: camera.position.x, z: camera.position.z, yaw: Math.atan2(-forward.x, -forward.z) }
})
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle))

async function turn(page, radians) {
    // MuseumDragLook: 0.0024 rad per pixel, at most 96 px per event.
    const pixels = Math.max(-600, Math.min(600, -radians / 0.0024))
    if (Math.abs(pixels) < 2) return
    const start = pixels < 0 ? 1000 : 440
    await page.mouse.move(start, 410)
    await page.mouse.down()
    await page.mouse.move(start + pixels, 410, { steps: Math.max(2, Math.ceil(Math.abs(pixels) / 60)) })
    await page.mouse.up()
}

async function face(page, yaw) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
        const error = wrap(yaw - (await pose(page)).yaw)
        if (Math.abs(error) < 0.02) return
        await turn(page, error)
        await page.waitForTimeout(140)
    }
}

async function enterAlbum(page, imageCount) {
    const painting = await page.evaluate((imageCount) => {
        for (const room of window.museumPerfWorld().world.rooms) {
            const found = room.paintings.find(item => item.album.developmentImageCount === imageCount)
            if (found) return { position: found.position, normal: found.normal }
        }
        return null
    }, imageCount)
    await teleport(page, painting.position[0] + painting.normal[0] * 2.2, painting.position[2] + painting.normal[2] * 2.2)
    await face(page, Math.atan2(painting.normal[0], painting.normal[2]))
    await page.locator('.museum-interaction').waitFor({ timeout: 20000 })
    await page.keyboard.press('e')
    await settled(page, 'album:')
}

async function arrive(page, scene) {
    if (scene === 'hall') return
    if (scene === 'wing') {
        await enterAlbum(page, 25)
        return
    }
    await enterAlbum(page, 7)
    await page.waitForTimeout(1200)
    const print = await page.evaluate(() => {
        const found = window.museumPerfWorld().world.bays[1].prints[0]
        return { position: found.position, normal: found.normal }
    })
    await teleport(page, print.position[0] + print.normal[0] * 2.0, print.position[2])
    await face(page, Math.atan2(print.normal[0], print.normal[2]))
    await page.locator('.museum-interaction', { hasText: 'Step into' }).waitFor({ timeout: 20000 })
    await page.keyboard.press('e')
    await settled(page, 'photo:')
}

// A seeded tour of walkable points 3-14 m apart, each leg clear along its length.
function planRoute(seed) {
    {
        const walkable = window.__museumWalkMotion.isMuseumVisitorPositionWalkable
        const world = window.museumPerfWorld().world
        const { camera } = window.museumPerfThree()
        let random = seed
        const next = () => {
            random = (random * 1664525 + 1013904223) % 4294967296
            return random / 4294967296
        }
        const margin = 0.5
        const clear = (a, b) => {
            const length = Math.hypot(b.x - a.x, b.z - a.z)
            for (let along = 0; along <= length; along += 0.2) {
                const t = along / length
                if (!walkable(world, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, margin)) return false
            }
            return true
        }
        const points = []
        for (let x = -60; x <= 60; x += 0.75) {
            for (let z = -90; z <= 30; z += 0.75) if (walkable(world, x, z, margin)) points.push({ x, z })
        }
        const route = []
        const visits = new Map()
        let at = { x: camera.position.x, z: camera.position.z }
        for (let leg = 0; leg < 80 && points.length; leg += 1) {
            let best = null
            for (let attempt = 0; attempt < 600; attempt += 1) {
                const candidate = points[Math.floor(next() * points.length)]
                const distance = Math.hypot(candidate.x - at.x, candidate.z - at.z)
                if (distance < 3 || distance > 14 || !clear(at, candidate)) continue
                const cell = `${Math.round(candidate.x / 4)},${Math.round(candidate.z / 4)}`
                const score = distance - (visits.get(cell) || 0) * 6
                if (!best || score > best.score) best = { ...candidate, cell, score }
            }
            if (!best) break
            visits.set(best.cell, (visits.get(best.cell) || 0) + 1)
            route.push({ x: best.x, z: best.z })
            at = best
        }
        return route
    }
}

async function walk(page, route, durationMs) {
    const started = Date.now()
    let index = 0
    let sprint = false
    let lastProgress = { at: Date.now(), distance: Infinity }
    const legs = { reached: 0, skipped: 0 }
    await page.keyboard.down('w')
    try {
        while (Date.now() - started < durationMs && route.length) {
            const target = route[index % route.length]
            const here = await pose(page)
            const distance = Math.hypot(target.x - here.x, target.z - here.z)
            const stuck = Date.now() - lastProgress.at > 3500
            if (distance < 0.7 || stuck) {
                legs[stuck ? 'skipped' : 'reached'] += 1
                index += 1
                lastProgress = { at: Date.now(), distance: Infinity }
                sprint = !sprint
                if (sprint) await page.keyboard.down('Shift')
                else await page.keyboard.up('Shift')
                continue
            }
            if (distance < lastProgress.distance - 0.3) lastProgress = { at: Date.now(), distance }
            const error = wrap(Math.atan2(-(target.x - here.x), -(target.z - here.z)) - here.yaw)
            if (Math.abs(error) > 0.08) await turn(page, error * 0.8)
            await page.waitForTimeout(120)
        }
    } finally {
        await page.keyboard.up('Shift')
        await page.keyboard.up('w')
    }
    return legs
}

// GPU time of every renderer.render (shadow maps and passes included), Chrome only.
function installGpuTimer() {
    const { gl: renderer } = window.museumPerfThree()
    const context = renderer.getContext()
    const extension = context.getExtension('EXT_disjoint_timer_query_webgl2')
    const timer = { results: [], pending: [], available: Boolean(extension), recording: false }
    window.__museumGpu = timer
    if (!extension) return false
    const render = renderer.render
    let active = false
    // The gallery times its own draw for the resolution governor (one
    // TIME_ELAPSED query at a time): record its results instead.
    const own = new WeakSet()
    const getQueryParameter = context.getQueryParameter.bind(context)
    context.getQueryParameter = (query, name) => {
        const value = getQueryParameter(query, name)
        if (name === context.QUERY_RESULT && timer.recording && !own.has(query)) timer.results.push(value / 1e6)
        return value
    }
    renderer.render = function timedRender(scene, camera) {
        if (active || !timer.recording || context.getQuery(extension.TIME_ELAPSED_EXT, context.CURRENT_QUERY)) return render.call(this, scene, camera)
        const query = context.createQuery()
        own.add(query)
        context.beginQuery(extension.TIME_ELAPSED_EXT, query)
        active = true
        try {
            return render.call(this, scene, camera)
        } finally {
            context.endQuery(extension.TIME_ELAPSED_EXT)
            active = false
            timer.pending.push(query)
        }
    }
    const poll = () => {
        while (timer.pending.length && getQueryParameter(timer.pending[0], context.QUERY_RESULT_AVAILABLE)) {
            const query = timer.pending.shift()
            if (!context.getParameter(extension.GPU_DISJOINT_EXT)) timer.results.push(getQueryParameter(query, context.QUERY_RESULT) / 1e6)
            context.deleteQuery(query)
        }
        timer.poll = requestAnimationFrame(poll)
    }
    poll()
    return true
}

// Simulates a GPU k times weaker in fill rate by drawing k x k times the
// pixels the governor asks for. The governor still sees its own ratio.
function installGpuStress(k) {
    const { gl: renderer } = window.museumPerfThree()
    const setPixelRatio = renderer.setPixelRatio.bind(renderer)
    window.__museumGovernedDpr = renderer.getPixelRatio()
    renderer.setPixelRatio = (ratio) => {
        window.__museumGovernedDpr = ratio
        setPixelRatio(ratio * k)
    }
    const getPixelRatio = renderer.getPixelRatio.bind(renderer)
    renderer.getPixelRatio = () => getPixelRatio() / k
    renderer.setPixelRatio(window.__museumGovernedDpr)
}

function startRecording() {
    window.__museumWalk = { frames: [], dprs: new Map(), dprChanges: [], lastDpr: null, start: performance.now() }
    const walk = window.__museumWalk
    let last = performance.now()
    const tick = (now) => {
        walk.frames.push([now - walk.start, now - last])
        last = now
        const { gl } = window.museumPerfThree()
        const dpr = Math.round((window.__museumGovernedDpr ?? gl.getPixelRatio()) * 100) / 100
        if (dpr !== walk.lastDpr) walk.dprChanges.push(`${dpr}@${((now - walk.start) / 1000).toFixed(1)}s`)
        walk.lastDpr = dpr
        walk.dprs.set(dpr, (walk.dprs.get(dpr) || 0) + 1)
        walk.request = requestAnimationFrame(tick)
    }
    walk.request = requestAnimationFrame(tick)
    window.__museumWalkWork.recording = true
    window.__museumWalkWork.frames = []
    if (window.__museumGpu) {
        window.__museumGpu.recording = true
        window.__museumGpu.results = []
    }
}

function stopRecording() {
    const walk = window.__museumWalk
    cancelAnimationFrame(walk.request)
    window.__museumWalkWork.recording = false
    if (window.__museumGpu) window.__museumGpu.recording = false
    const { gl } = window.museumPerfThree()
    return {
        frames: walk.frames,
        dprs: [...walk.dprs].sort((a, b) => b[1] - a[1]),
        dprChanges: walk.dprChanges,
        work: window.__museumWalkWork.frames,
        gpu: window.__museumGpu?.results || [],
        info: { calls: gl.info.render.calls, triangles: gl.info.render.triangles, programs: gl.info.programs.length,
            buffer: [gl.domElement.width, gl.domElement.height], antialias: gl.getContext().getContextAttributes().antialias },
    }
}

const percentile = (values, ratio) => {
    if (!values.length) return NaN
    const sorted = [...values].sort((a, b) => a - b)
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))]
}
const mean = values => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)
const fixed = (value, digits = 1) => Number.isFinite(value) ? value.toFixed(digits) : '-'

function summarizeProfile(profile) {
    const self = new Map()
    const byId = new Map(profile.nodes.map(node => [node.id, node]))
    const interval = new Map()
    for (let index = 0; index < profile.samples.length; index += 1) {
        interval.set(profile.samples[index], (interval.get(profile.samples[index]) || 0) + (profile.timeDeltas[index + 1] || 0))
    }
    for (const [id, micros] of interval) {
        const frame = byId.get(id).callFrame
        const file = frame.url.replace(/^.*\/(src|node_modules\/\.vite\/deps)\//, '').replace(/\?.*$/, '')
        const key = `${frame.functionName || '(anonymous)'} ${file}:${frame.lineNumber + 1}`
        self.set(key, (self.get(key) || 0) + micros / 1000)
    }
    return [...self].sort((a, b) => b[1] - a[1]).slice(0, 25)
}

let failures = 0
console.log(`${browserName}, CPU throttle ${throttle}x, GPU stress ${stress}x, ${seconds} s per scene${extraQuery ? `, ${extraQuery}` : ''}`)
for (const [sceneIndex, scene] of scenes.entries()) {
    const theme = scene.startsWith('photo:') ? scene.slice(6) : 'lair'
    const context = await browser.newContext({ viewport: { width: 1440, height: 820 }, deviceScaleFactor: 2 })
    await context.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
    await context.addInitScript(() => { Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined }) })
    await context.addInitScript(instrument)
    if (msaa) {
        await context.addInitScript((antialias) => {
            const getContext = HTMLCanvasElement.prototype.getContext
            HTMLCanvasElement.prototype.getContext = function (type, attributes) {
                return getContext.call(this, type, /webgl/.test(type) ? { ...attributes, antialias } : attributes)
            }
        }, msaa === '1')
    }
    if (!chrome && headless) {
        await context.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
            const style = document.createElement('style')
            style.textContent = '* { backdrop-filter: none !important; }'
            document.head.append(style)
        }))
    }
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', (message) => {
        if (message.type() === 'error' && !/Failed to load resource|WebGL|GPU stall/.test(message.text())) errors.push(message.text().slice(0, 300))
    })
    try {
        await page.goto(new URL(`/explore/immersive-gallery?museum-perf=1&museum-multiplayer=1&museum-demo-visitors=0&museum-fixture=archive&museum-photo-theme=${theme}${extraQuery}`, base).href)
        await page.getByRole('button', { name: /Begin walk-through|Continue exploring/ }).click({ timeout: 90000 })
        await page.locator('.museum-crosshair').waitFor({ timeout: 90000 })
        await page.waitForFunction(() => typeof window.museumPerfThree === 'function', null, { timeout: 30000 })
        await page.waitForTimeout(1500)
        await page.evaluate(() => { window.museumPerfThree().gl.debug.checkShaderErrors = false })
        if (stress !== 1) await page.evaluate(installGpuStress, stress)
        await arrive(page, scene)
        const timed = await page.evaluate(installGpuTimer)
        await page.waitForTimeout(2500)
        await page.addScriptTag({ content: walkability })
        const route = await page.evaluate(planRoute, 7 + sceneIndex)
        if (route.length < 2) throw new Error('no walkable route')
        let cdp = null
        if (chrome) {
            cdp = await context.newCDPSession(page)
            if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle })
            await cdp.send('Performance.enable')
            if (profilePrefix) {
                await cdp.send('Profiler.enable')
                await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
                await cdp.send('Profiler.start')
            }
        }
        const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(item => [item.name, item.value]))
        const before = cdp ? await metrics() : null
        await page.evaluate(startRecording)
        const legs = await walk(page, route, seconds * 1000)
        const result = await page.evaluate(stopRecording)
        const after = cdp ? await metrics() : null
        if (cdp && profilePrefix) {
            const { profile } = await cdp.send('Profiler.stop')
            const file = `${profilePrefix}-${browserName}-${scene.replace(':', '-')}.cpuprofile`
            writeFileSync(file, JSON.stringify(profile))
            console.log(`  profile ${file}`)
            for (const [name, ms] of summarizeProfile(profile)) console.log(`    ${fixed(ms, 0).padStart(6)} ms  ${name}`)
        }
        if (cdp && throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })

        const deltas = result.frames.slice(1).map(([, delta]) => delta)
        const long = result.frames.slice(1).filter(([, delta]) => delta > 50).map(([at, delta]) => `${Math.round(delta)}@${fixed(at / 1000)}s`)
        const over33 = deltas.filter(delta => delta > 33.4).length
        const p95 = percentile(deltas, 0.95)
        const taskMs = after ? (after.TaskDuration - before.TaskDuration) * 1000 / Math.max(1, deltas.length) : NaN
        console.log(`${scene}: ${deltas.length} frames (${fixed(deltas.length / seconds, 0)} fps), median ${fixed(percentile(deltas, 0.5))} ms, p95 ${fixed(p95)} ms, p99 ${fixed(percentile(deltas, 0.99))} ms, ${over33} over 33 ms, ${long.length} over 50 ms${long.length ? ` (${long.join(', ')})` : ''}`)
        console.log(`  main thread/frame: rAF ${fixed(mean(result.work), 2)} ms (p95 ${fixed(percentile(result.work, 0.95), 2)})${Number.isFinite(taskMs) ? `, all tasks ${fixed(taskMs, 2)} ms` : ''}`
            + `; GPU/frame: ${timed && result.gpu.length ? `${fixed(mean(result.gpu), 2)} ms (p95 ${fixed(percentile(result.gpu, 0.95), 2)})` : 'n/a'}`)
        console.log(`  dpr ${result.dprChanges.join(' ')} (frames ${result.dprs.map(([dpr, count]) => `${dpr}:${count}`).join(' ')}), buffer ${result.info.buffer.join('x')}, msaa ${result.info.antialias}, calls ${result.info.calls}, tris ${result.info.triangles}, legs ${legs.reached} reached/${legs.skipped} skipped`)
        if (errors.length) console.log(`  errors: ${errors.join(' | ')}`)
        failures += errors.length
        if (process.env.MUSEUM_WALK_BUDGET && (p95 > 20 || long.length)) failures += 1
    } catch (error) {
        console.log(`${scene}: failed: ${error.message.split('\n')[0]}`)
        failures += 1
    }
    await context.close()
}
await browser.close()
process.exitCode = failures ? 1 : 0
