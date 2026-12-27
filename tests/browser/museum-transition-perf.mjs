// Frame pacing through every museum transition, against a dev server:
//   npx vite --host 127.0.0.1 --port 4341 --strictPort
//   node tests/browser/museum-transition-perf.mjs
//
// One visit: hall -> album wing (portal), a walk down the wing, a few
// seconds looking at a print (its room builds behind the wall), wing -> photo
// room (print), photo room -> wing, wing -> hall. For each step it counts
// frames over 33/50/100 ms from the key press until 1.5 s after arrival, the
// worst frame and the transition time, and names what the main thread did in
// each long frame: WebGL calls over 2 ms (texture uploads with their size,
// program links) and, in Chrome, the app's functions from a CPU profile.
//
// MUSEUM_TRANSITION_BROWSER=chrome|firefox (default chrome). Chrome runs at a
// 4x CPU throttle (MUSEUM_TRANSITION_THROTTLE). Firefox is the installed one,
// headless through WebDriver BiDi, with a fresh profile per run (cold shader
// cache) unless MUSEUM_TRANSITION_PROFILE_DIR names one to reuse (warm).
// MUSEUM_TRANSITION_THEMES=lair,reef picks the photo rooms (one visit each),
// MUSEUM_TRANSITION_FIXTURE=archive|default the catalog, and
// MUSEUM_TRANSITION_DETAIL=1 prints the long frames. For a closer look,
// MUSEUM_TRANSITION_DUMP=<dir> writes each step's frames, WebGL calls and
// (Chrome) CPU profile as JSON, MUSEUM_TRANSITION_TRACE=1 adds the renderer's
// trace events to it, and MUSEUM_TRANSITION_FF_PROFILE=<file> has Firefox
// write a Gecko profile of the run as it quits. Point MUSEUM_PREVIEW_ORIGIN at
// a production build (with the development hooks on) to leave out React's
// development-mode cost.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const base = process.env.MUSEUM_PREVIEW_ORIGIN || 'http://127.0.0.1:4341'
const browserName = process.env.MUSEUM_TRANSITION_BROWSER || 'chrome'
const throttle = Number(process.env.MUSEUM_TRANSITION_THROTTLE ?? (browserName === 'chrome' ? 4 : 1))
const themes = (process.env.MUSEUM_TRANSITION_THEMES || 'lair').split(',')
const fixture = process.env.MUSEUM_TRANSITION_FIXTURE || 'archive'
const detail = process.env.MUSEUM_TRANSITION_DETAIL === '1'
const shots = process.env.MUSEUM_TRANSITION_SHOTS || null
const viewport = { width: 1280, height: 760 }

// Installed before the page's scripts: frame times, long WebGL calls, and
// (Chrome) long animation frames with their scripts.
const instrument = () => {
    if (window.__museumTransition) return
    const record = window.__museumTransition = { frames: [], gl: [], loaf: [], store: [], errors: [] }
    let last = 0
    let state = null
    const tick = now => {
        // Each change to the renderer's store re-renders its subscribers (and
        // makes React redo an interrupted concurrent render synchronously).
        const current = window.museumPerfThree?.()
        if (current && state && current !== state) {
            const changed = Object.keys(current).filter(key => current[key] !== state[key])
            record.store.push([now, changed.join(',')])
        }
        state = current
        if (last) record.frames.push([last, now - last])
        last = now
        requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    const size = args => {
        const source = args.find(arg => arg && typeof arg === 'object' && 'width' in arg && !(arg instanceof ArrayBuffer) && !ArrayBuffer.isView(arg))
        if (source) return `${source.constructor?.name} ${source.width}x${source.height}`
        const numbers = args.filter(arg => typeof arg === 'number')
        return numbers.length >= 5 ? `${numbers[3]}x${numbers[4]}` : ''
    }
    for (const Context of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
        if (!Context) continue
        for (const name of ['texImage2D', 'texSubImage2D', 'texStorage2D', 'texImage3D', 'generateMipmap', 'compileShader', 'linkProgram',
            'getProgramParameter', 'getShaderParameter', 'bufferData', 'bufferSubData', 'drawElements', 'drawArrays', 'drawElementsInstanced',
            'drawArraysInstanced', 'readPixels', 'copyTexSubImage2D', 'getUniformLocation', 'getActiveUniform', 'getExtension', 'clear', 'useProgram']) {
            const original = Context.prototype[name]
            if (!original) continue
            Context.prototype[name] = function (...args) {
                const start = performance.now()
                const result = original.apply(this, args)
                const duration = performance.now() - start
                if (duration > 2) record.gl.push([start, duration, name, /tex/.test(name) ? size(args) : ''])
                return result
            }
        }
    }
    try {
        new PerformanceObserver(list => {
            for (const entry of list.getEntries()) {
                if (entry.duration < 33) continue
                record.loaf.push([entry.startTime, entry.duration, entry.renderStart ? entry.renderStart - entry.startTime : 0,
                    entry.styleAndLayoutStart ? entry.styleAndLayoutStart - entry.startTime : 0,
                    (entry.scripts ?? []).map(script => `${script.invoker} ${Math.round(script.duration)}ms ${(script.sourceURL ?? '').split('/').pop().split('?')[0]}:${script.sourceFunctionName}`)])
            }
        }).observe({ type: 'long-animation-frame', buffered: false })
    } catch { /* Firefox has no long animation frames */ }
    Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined })
    const error = console.error
    console.error = (...args) => { record.errors.push([performance.now(), String(args[0]).slice(0, 200)]); error.apply(console, args) }
    window.addEventListener('error', event => record.errors.push([performance.now(), String(event.message).slice(0, 200)]))
}

// ---- Drivers: the same few verbs for Playwright Chrome and BiDi Firefox. ----

async function chromeDriver() {
    const { chromium } = await import('playwright')
    const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal'] })
    const context = await browser.newContext({ viewport })
    await context.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
    await context.addInitScript(instrument)
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const cdp = await context.newCDPSession(page)
    let profiling = false
    let tracing = null
    return {
        errors,
        goto: url => page.goto(url),
        eval: (fn, arg) => page.evaluate(fn, arg),
        key: key => page.keyboard.press(key),
        keyDown: key => page.keyboard.down(key),
        keyUp: key => page.keyboard.up(key),
        drag: async (start, pixels) => {
            await page.mouse.move(start, 300)
            await page.mouse.down()
            await page.mouse.move(start + pixels, 300, { steps: 6 })
            await page.mouse.up()
        },
        screenshot: path => page.screenshot({ path }),
        throttle: rate => cdp.send('Emulation.setCPUThrottlingRate', { rate }),
        startProfile: async () => {
            if (process.env.MUSEUM_TRANSITION_TRACE) {
                // Raw trace events (what the renderer's main thread did natively), for a closer look.
                tracing = []
                cdp.on('Tracing.dataCollected', ({ value }) => tracing?.push(...value))
                await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,blink,cc,gpu,v8,toplevel,disabled-by-default-v8.gc', transferMode: 'ReportEvents' })
            }
            await cdp.send('Profiler.enable')
            await cdp.send('Profiler.setSamplingInterval', { interval: 250 })
            await cdp.send('Profiler.start')
            profiling = true
            // A recognisable few milliseconds of work ties the profile's clock to the page's.
            return page.evaluate(() => {
                const museumProfileAnchor = () => { const start = performance.now(); console.timeStamp('museum-anchor'); while (performance.now() - start < 4); return start }
                return museumProfileAnchor()
            })
        },
        stopProfile: async () => {
            if (!profiling) return null
            profiling = false
            const { profile } = await cdp.send('Profiler.stop')
            if (tracing) {
                const done = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve))
                await cdp.send('Tracing.end')
                await done
                profile.trace = tracing
                tracing = null
            }
            const anchor = new Set(profile.nodes.filter(node => node.callFrame.functionName === 'museumProfileAnchor').map(node => node.id))
            let time = 0
            for (let index = 0; index < profile.samples.length; index += 1) {
                time += profile.timeDeltas[index] / 1000
                if (anchor.has(profile.samples[index])) { profile.anchorTime = time; break }
            }
            return profile
        },
        close: () => browser.close(),
    }
}

async function firefoxDriver() {
    const port = 9300 + Math.floor(Math.random() * 500)
    const reuse = process.env.MUSEUM_TRANSITION_PROFILE_DIR
    const profile = reuse || mkdtempSync(join(tmpdir(), 'museum-ff-'))
    if (reuse && !existsSync(reuse)) mkdirSync(reuse, { recursive: true })
    writeFileSync(join(profile, 'user.js'), [
        'user_pref("browser.shell.checkDefaultBrowser", false);',
        'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
        'user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);',
        'user_pref("browser.startup.homepage_override.mstone", "ignore");',
        'user_pref("dom.disable_open_during_load", false);',
        'user_pref("network.proxy.type", 0);',
        'user_pref("app.update.disabledForTesting", true);',
    ].join('\n'))
    const firefox = spawn('/Applications/Firefox.app/Contents/MacOS/firefox', ['--headless', '--no-remote', '--profile', profile,
        `--remote-debugging-port=${port}`, `--width=${viewport.width}`, `--height=${viewport.height}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'],
        // MUSEUM_TRANSITION_FF_PROFILE=<file>: a Gecko profile of the whole run, written as Firefox quits.
        env: process.env.MUSEUM_TRANSITION_FF_PROFILE ? { ...process.env, MOZ_PROFILER_STARTUP: '1', MOZ_PROFILER_STARTUP_INTERVAL: '1',
            MOZ_PROFILER_STARTUP_ENTRIES: '64000000', MOZ_PROFILER_STARTUP_FEATURES: 'js,stackwalk,cpu', MOZ_PROFILER_STARTUP_FILTERS: 'GeckoMain,Renderer,Compositor,CanvasRenderer',
            MOZ_PROFILER_SHUTDOWN: process.env.MUSEUM_TRANSITION_FF_PROFILE } : process.env })
    const ready = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Firefox did not start')), 30000)
        firefox.stderr.on('data', chunk => {
            const match = /WebDriver BiDi listening on (ws:\/\/\S+)/.exec(String(chunk))
            if (match) { clearTimeout(timer); resolve(match[1]) }
        })
    })
    const socket = new WebSocket(`${ready}/session`)
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
    let id = 0
    const pending = new Map()
    const errors = []
    socket.onmessage = message => {
        const data = JSON.parse(message.data)
        if (data.id && pending.has(data.id)) {
            const { resolve, reject } = pending.get(data.id)
            pending.delete(data.id)
            if (data.type === 'error') reject(new Error(`${data.error}: ${data.message}`))
            else resolve(data.result)
        } else if (data.method === 'log.entryAdded' && data.params.level === 'error' && data.params.type === 'javascript') {
            errors.push(data.params.text)
        }
    }
    const send = (method, params = {}) => new Promise((resolve, reject) => {
        id += 1
        pending.set(id, { resolve, reject })
        socket.send(JSON.stringify({ id, method, params }))
    })
    await send('session.new', { capabilities: { alwaysMatch: { acceptInsecureCerts: true, unhandledPromptBehavior: { default: 'ignore' } } } })
    await send('session.subscribe', { events: ['log.entryAdded'] })
    const { contexts } = await send('browsingContext.getTree')
    const context = contexts[0].context
    await send('browsingContext.setViewport', { context, viewport })
    await send('script.addPreloadScript', { functionDeclaration: instrument.toString() })
    const evaluate = async (fn, arg) => {
        const result = await send('script.callFunction', {
            functionDeclaration: `async (arg) => JSON.stringify(await (${fn.toString()})(arg))`,
            arguments: arg === undefined ? [] : [serialize(arg)],
            target: { context }, awaitPromise: true, resultOwnership: 'none',
        })
        if (result.type === 'exception') throw new Error(result.exceptionDetails.text)
        const value = result.result.value
        return value === undefined ? undefined : JSON.parse(value)
    }
    const keys = { w: 'w', a: 'a', s: 's', d: 'd', e: 'e' }
    const keyAction = (type, key) => send('input.performActions', { context, actions: [{ type: 'key', id: 'keyboard', actions: [{ type, value: keys[key] ?? key }] }] })
    return {
        errors,
        goto: url => send('browsingContext.navigate', { context, url, wait: 'complete' }),
        eval: evaluate,
        key: async key => { await keyAction('keyDown', key); await new Promise(resolve => setTimeout(resolve, 40)); await keyAction('keyUp', key) },
        keyDown: key => keyAction('keyDown', key),
        keyUp: key => keyAction('keyUp', key),
        drag: (start, pixels) => send('input.performActions', { context, actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [
            { type: 'pointerMove', x: start, y: 300 }, { type: 'pointerDown', button: 0 },
            ...Array.from({ length: 6 }, (_, step) => ({ type: 'pointerMove', x: Math.round(start + pixels * (step + 1) / 6), y: 300, duration: 16 })),
            { type: 'pointerUp', button: 0 }] }] }),
        screenshot: async path => {
            const { data } = await send('browsingContext.captureScreenshot', { context })
            writeFileSync(path, Buffer.from(data, 'base64'))
        },
        throttle: async () => {},
        startProfile: async () => null,
        stopProfile: async () => null,
        close: async () => {
            const exited = new Promise(resolve => firefox.once('exit', resolve))
            try { await Promise.race([send('browser.close'), new Promise(resolve => setTimeout(resolve, 5000))]) } catch { /* closing anyway */ }
            socket.close()
            await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 60000))])
            firefox.kill()
            if (!reuse) rmSync(profile, { recursive: true, force: true })
        },
    }
}

function serialize(value) {
    if (value === null) return { type: 'null' }
    if (Array.isArray(value)) return { type: 'array', value: value.map(serialize) }
    if (typeof value === 'number') return { type: 'number', value }
    if (typeof value === 'string') return { type: 'string', value }
    if (typeof value === 'boolean') return { type: 'boolean', value }
    return { type: 'object', value: Object.entries(value).map(([key, item]) => [key, serialize(item)]) }
}

// ---- The visit. ----

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until(driver, fn, arg, timeout = 60000) {
    const start = Date.now()
    for (;;) {
        try { if (await driver.eval(fn, arg)) return } catch { /* reloading */ }
        if (Date.now() - start > timeout) throw new Error(`timed out waiting for ${fn.toString().slice(0, 120)}`)
        await sleep(100)
    }
}
const state = driver => driver.eval(() => JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}'))
const settled = (driver, prefix) => until(driver, prefix => {
    const report = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
    return report.space?.startsWith(prefix) && !report.travelling ? performance.now() : 0
}, prefix)
const prompt = (driver, text) => until(driver, text => document.querySelector('.museum-interaction')?.textContent.includes(text), text, 15000)
const teleport = (driver, x, z) => driver.eval(([x, z]) => { const { camera } = window.museumPerfThree(); camera.position.x = x; camera.position.z = z }, [x, z])
async function face(driver, yaw) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
        const current = (await state(driver)).cameraYaw
        if (!Number.isFinite(current)) { await sleep(200); continue }
        const turn = Math.atan2(Math.sin(current - yaw), Math.cos(current - yaw))
        if (Math.abs(turn) < 0.01) return
        const pixels = Math.max(-420, Math.min(420, turn / 0.0024))
        await driver.drag(pixels < 0 ? 760 : 340, pixels)
        await sleep(120)
    }
}
const now = driver => driver.eval(() => performance.now())

async function measure(driver, label, act, arrive) {
    const profileStart = await driver.startProfile()
    const start = await now(driver)
    await act()
    await arrive()
    const arrived = await now(driver)
    await sleep(1500)
    const end = await now(driver)
    const profile = await driver.stopProfile()
    if (end < start || arrived < start) throw new Error('reloaded')
    const record = await driver.eval(([start, end]) => {
        const { frames, gl, loaf } = window.__museumTransition
        const within = ([time]) => time >= start - 5 && time <= end
        const { store, errors } = window.__museumTransition
        return { frames: frames.filter(within), gl: gl.filter(within), loaf: loaf.filter(within), store: store.filter(within), errors: errors.filter(within) }
    }, [start, end])
    if (process.env.MUSEUM_TRANSITION_DUMP && profile) {
        writeFileSync(join(process.env.MUSEUM_TRANSITION_DUMP, `${label.replace(/\W+/g, '-')}.json`), JSON.stringify({ start, profile, anchor: profileStart, record }))
    }
    if (process.env.MUSEUM_TRANSITION_DUMP && !profile) {
        const origin = await driver.eval(() => performance.timeOrigin)
        writeFileSync(join(process.env.MUSEUM_TRANSITION_DUMP, `${label.replace(/\W+/g, '-')}.json`), JSON.stringify({ start, origin, record }))
    }
    const durations = record.frames.map(([, duration]) => duration)
    const over = limit => durations.filter(duration => duration > limit).length
    const worst = Math.max(0, ...durations)
    const result = { label, frames: durations.length, over33: over(33), over50: over(50), over100: over(100), worst: Math.round(worst),
        time: Math.round(arrived - start) }
    console.log(`${label.padEnd(26)} ${String(result.frames).padStart(4)} frames  >33: ${String(result.over33).padStart(2)}  >50: ${String(result.over50).padStart(2)}  >100: ${String(result.over100).padStart(2)}  worst ${String(result.worst).padStart(4)} ms  arrive ${result.time} ms`)
    if (detail) {
        if (record.store.length) console.log(`    renderer store changes: ${record.store.map(([time, keys]) => `+${Math.round(time - start)} ${keys}`).join('; ')}`)
        if (record.errors.length) console.log(`    console errors: ${record.errors.map(([time, text]) => `+${Math.round(time - start)} ${text}`).join('; ')}`)
        for (const [frameStart, duration] of record.frames) {
            if (duration <= 33) continue
            const from = frameStart, to = frameStart + duration
            const calls = record.gl.filter(([time, length]) => time + length >= from - 1 && time <= to + 1)
            const summary = new Map()
            for (const [, length, name, info] of calls) {
                const key = `${name}${info ? ` ${info}` : ''}`
                const entry = summary.get(key) ?? [0, 0]
                summary.set(key, [entry[0] + 1, entry[1] + length])
            }
            const gl = [...summary].sort((a, b) => b[1][1] - a[1][1]).slice(0, 6).map(([key, [count, total]]) => `${key} x${count} ${Math.round(total)}ms`)
            const loaf = record.loaf.find(([time, length]) => Math.abs(time + length - to) < 20)
            console.log(`    +${Math.round(from - start)} ms: ${Math.round(duration)} ms${gl.length ? `\n      gl: ${gl.join('; ')}` : ''}${loaf ? `\n      loaf: render +${Math.round(loaf[2])} ${loaf[4].slice(0, 4).join(' | ')}` : ''}${profile ? `\n      cpu: ${profileWindow(profile, profileStart, from, to)}` : ''}`)
        }
    }
    return result
}

// Self time per app function (the nearest frame from src/), and the top library functions, in a window.
function profileWindow(profile, anchor, from, to) {
    const offset = anchor - (profile.anchorTime ?? 0)
    const nodes = new Map(profile.nodes.map(node => [node.id, node]))
    const parent = new Map()
    for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id)
    let time = 0
    const app = new Map()
    const self = new Map()
    const label = frame => `${frame.functionName || '(anon)'}@${frame.url.split('/').pop().split('?')[0]}:${frame.lineNumber + 1}`
    for (let index = 0; index < profile.samples.length; index += 1) {
        time += profile.timeDeltas[index] / 1000
        const at = offset + time
        if (at < from || at > to) continue
        const node = nodes.get(profile.samples[index])
        const name = node.callFrame.functionName
        if (name === '(idle)') continue
        const key = label(node.callFrame)
        self.set(key, (self.get(key) ?? 0) + 0.25)
        let cursor = node
        while (cursor && !/\/src\//.test(cursor.callFrame.url)) cursor = nodes.get(parent.get(cursor.id))
        const owner = cursor ? label(cursor.callFrame) : '(no app frame)'
        app.set(owner, (app.get(owner) ?? 0) + 0.25)
    }
    const top = map => [...map].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([key, ms]) => `${key} ${Math.round(ms)}`).join(', ')
    return `app[${top(app)}]\n           self[${top(self)}]`
}

async function visit(driver, theme) {
    const query = `museum-perf=1&museum-multiplayer=1&museum-demo-visitors=0&museum-fixture=${fixture === 'default' ? '1' : 'archive'}&museum-photo-theme=${theme}`
    await driver.goto(new URL(`/explore/immersive-gallery?${query}`, base).href)
    await until(driver, () => {
        const button = [...document.querySelectorAll('button')].find(item => !item.disabled && /Begin walk-through|Continue exploring/.test(item.textContent))
        button?.click()
        return Boolean(button)
    })
    await until(driver, () => Boolean(document.querySelector('.museum-crosshair')))
    await sleep(3000)
    await driver.eval(() => { window.museumPerfThree().gl.debug.checkShaderErrors = false })
    const painting = await driver.eval(fixtureName => {
        const paintings = window.museumPerfWorld().world.rooms.flatMap(room => room.paintings)
        const found = fixtureName === 'default' ? paintings.find(item => item.album) : paintings.reduce((best, item) => (item.album?.developmentImageCount ?? 0) > (best?.album?.developmentImageCount ?? 0) ? item : best, null)
        return { position: found.position, normal: found.normal }
    }, fixture)
    await teleport(driver, painting.position[0] + painting.normal[0] * 2.2, painting.position[2] + painting.normal[2] * 2.2)
    await face(driver, Math.atan2(painting.normal[0], painting.normal[2]))
    await until(driver, () => Boolean(document.querySelector('.museum-interaction')), undefined, 15000)
    await sleep(1500)
    await driver.throttle(throttle)
    const results = []
    results.push(await measure(driver, 'hall -> wing', () => driver.key('e'), () => settled(driver, 'album:')))
    if (shots) await driver.screenshot(`${shots}/wing.png`)
    // Walk down the wing: further bays build and their prints load.
    results.push(await measure(driver, 'walk the wing', async () => {
        await driver.keyDown('w')
        await sleep(5000)
        await driver.keyUp('w')
    }, async () => {}))
    await driver.throttle(1)
    const print = await driver.eval(() => {
        const found = window.museumPerfWorld().world.bays[1].prints[0]
        return { position: found.position, normal: found.normal }
    })
    const stand = [print.position[0] + print.normal[0] * 2.0, print.position[2]]
    await teleport(driver, ...stand)
    await face(driver, Math.atan2(print.normal[0], print.normal[2]))
    // Looking at the print: its room is built, hidden, in idle time (useMuseumRoomRehearsal).
    await driver.throttle(throttle)
    results.push(await measure(driver, 'look at a print', () => prompt(driver, 'Step into'), () => sleep(2500)))
    results.push(await measure(driver, `wing -> ${theme} room`, () => driver.key('e'), () => settled(driver, 'photo:')))
    if (shots) await driver.screenshot(`${shots}/${theme}.png`)
    await driver.throttle(1)
    await teleport(driver, 0, -3)
    await face(driver, Math.PI)
    await prompt(driver, 'Back to')
    await sleep(800)
    await driver.throttle(throttle)
    results.push(await measure(driver, `${theme} room -> wing`, () => driver.key('e'), () => settled(driver, 'album:')))
    await driver.throttle(1)
    const exit = await driver.eval(() => {
        const found = window.museumPerfWorld().world.portals[0]
        return { position: found.position, normal: found.normal }
    })
    await teleport(driver, exit.position[0] + exit.normal[0] * 2.0, exit.position[2] + exit.normal[2] * 2.0)
    await face(driver, Math.atan2(exit.normal[0], exit.normal[2]))
    await prompt(driver, 'Return')
    await sleep(1500)
    await driver.throttle(throttle)
    results.push(await measure(driver, 'wing -> hall', () => driver.key('e'), () => until(driver, () => {
        const report = JSON.parse(document.documentElement.dataset.museumMultiplayer || '{}')
        return report.space && !report.space.startsWith('album:') && !report.travelling
    })))
    await driver.throttle(1)
    return results
}

const label = `${browserName}${throttle > 1 ? ` ${throttle}x CPU` : ''}, ${fixture} fixture`
console.log(label)
let failures = 0
for (const theme of themes) {
    const driver = browserName === 'firefox' ? await firefoxDriver() : await chromeDriver()
    try {
        let results
        for (let attempt = 0; !results; attempt += 1) {
            try {
                results = await visit(driver, theme)
            } catch (error) {
                // The dev server reloads the page as files change: start the visit again.
                if (attempt >= 3) throw error
                console.log(`  (${error.message.slice(0, 80)}; again)`)
            }
        }
        failures += results.reduce((sum, result) => sum + result.over50, 0)
        if (driver.errors.length) console.log(`  errors: ${driver.errors.slice(0, 5).join(' | ')}`)
    } finally {
        await driver.close()
    }
}
process.exitCode = process.env.MUSEUM_TRANSITION_STRICT === '1' && failures ? 1 : 0
