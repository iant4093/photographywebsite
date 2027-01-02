// Walks through a build of the 3D gallery by itself (?speed-test) and fails where it
// freezes, takes too long or builds more shaders than it used to. Every one of those
// has come back unnoticed at some time. Run it before a release, on a computer with a
// real graphics chip and with nothing else going on:
//   npm run build && npm run check:gallery
//
// Made-up albums and pictures; nothing reaches the network. The shaders are made new
// at every run, as on a first visit: a driver remembers those it has built before.
//
//   MUSEUM_BUILD_ROOT=dist   the build to walk through
//   MUSEUM_ROUNDS=2          how often; the best of them counts (something else may have been going on)
//   MUSEUM_CPU_THROTTLE=4    a slower computer. Nothing fails then, it only reports.
import { readFile, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

// With room for a busy moment: about a third above what the gallery does today.
const LIMITS = {
    ready: 4000, // ms until somebody can enter
    worst: 100, // the longest frame while anything moves
    hitches: 12, // over 34 ms, on the whole walk
    album: 2600, // ms from E to walking about in an album
    room: 3200, // and in a photo room, the first time in each kind
    shadersToEnter: 75,
    shaders: 260, // after all eight kinds of room
}

const root = resolve(process.env.MUSEUM_BUILD_ROOT || 'dist')
const rounds = Number(process.env.MUSEUM_ROUNDS || 2)
const throttle = Number(process.env.MUSEUM_CPU_THROTTLE || 1)
const origin = 'https://gallery.invalid'
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm' }

const albums = Array.from({ length: 12 }, (_, index) => ({
    albumId: `33333333-3333-4333-8333-${String(index + 1).padStart(12, '0')}`, type: 'photo', visibility: 'public', title: `Album ${index + 1}`,
    category: `Category ${index % 4}`, createdAt: '2026-06-01T12:00:00Z', imageCount: 36, galleryCategoryOrder: index % 4,
    coverImageUrl: `${origin}/picture/cover-${index}.jpg`, coverThumbnailUrl: `${origin}/picture/cover-${index}-small.jpg`, coverBlurhash: 'LEHV6nWB2yk8pyo0adR*.7kCMdnj',
}))
const photos = Array.from({ length: 36 }, (_, index) => ({ id: `photo-${index}`, url: `${origin}/picture/${index}.jpg`, thumbnailUrl: `${origin}/picture/${index}-small.jpg`, width: 1920, height: 1280 }))

const exists = path => stat(path).then(found => found.isFile(), () => false)
async function answer(route) {
    const url = new URL(route.request().url())
    if (/\/public\/albums\/?$/.test(url.pathname)) return route.fulfill({ json: { items: albums } })
    const album = albums.find(({ albumId }) => url.pathname.endsWith(`/public/albums/${albumId}`))
    if (album) return route.fulfill({ json: { album, images: photos } })
    if (/\.(jpe?g|webp|avif|png)$/.test(url.pathname) && !(url.origin === origin && await exists(resolve(root, `.${url.pathname}`)))) {
        return route.fulfill({ path: resolve(root, `images/heroes/photo-${/small|thumb/.test(url.pathname) ? 640 : 1920}.jpg`), contentType: 'image/jpeg', headers: { 'access-control-allow-origin': '*' } })
    }
    if (url.origin !== origin) return route.abort()
    const path = resolve(root, `.${decodeURIComponent(url.pathname)}`)
    if (path !== root && !path.startsWith(root + sep)) return route.abort()
    if (extname(path) && !await exists(path)) return route.fulfill({ status: 404 })
    const file = extname(path) ? path : resolve(root, 'index.html')
    return route.fulfill({ body: await readFile(file), contentType: TYPES[extname(file)] ?? 'application/octet-stream' })
}

// A line of its own in every shader, that does nothing.
function newShaders() {
    const salt = `${Math.round(1e9 + Math.random() * 8e9)}.0`
    const { createShader, shaderSource } = WebGL2RenderingContext.prototype
    const drawsPixels = new WeakSet()
    WebGL2RenderingContext.prototype.createShader = function (type) {
        const shader = createShader.call(this, type)
        if (shader && type === this.FRAGMENT_SHADER) drawsPixels.add(shader)
        return shader
    }
    WebGL2RenderingContext.prototype.shaderSource = function (shader, text) {
        return shaderSource.call(this, shader, drawsPixels.has(shader)
            ? text.replace(/void\s+main\s*\(\s*(void)?\s*\)\s*\{/, start => `${start}\n if (gl_FragCoord.x < -${salt}) discard;\n`) : text)
    }
}

async function walk() {
    const browser = await chromium.launch({ channel: process.env.MUSEUM_CHANNEL || 'chrome', headless: true, args: process.platform === 'darwin' ? ['--use-angle=metal'] : [] })
    try {
        const context = await browser.newContext({ viewport: { width: 1728, height: 1000 }, deviceScaleFactor: 2, serviceWorkers: 'block' })
        await context.route('**/*', answer)
        await context.routeWebSocket(/.*/, socket => socket.close())
        const page = await context.newPage()
        const errors = []
        page.on('pageerror', error => errors.push(error.message))
        await page.addInitScript(newShaders)
        if (throttle > 1) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: throttle })
        await page.goto(`${origin}/explore/immersive-gallery?speed-test=8`, { waitUntil: 'commit' })
        await page.locator('#museum-speed-start').click({ timeout: 60_000 })
        const ended = await page.waitForFunction(() => {
            const panel = document.querySelector('.museum-speed-panel')
            return panel && (panel.dataset.speedResult ?? JSON.stringify({ failed: panel.textContent }))
        }, null, { timeout: 240_000 })
        return { ...JSON.parse(await ended.jsonValue()), errors }
    } finally {
        await browser.close()
    }
}

function judge({ loading, parts, entries, errors, failed }) {
    if (failed) return [`The walk did not finish: ${failed}`]
    const found = errors.map(error => `Error on the page: ${error}`)
    const over = (what, value, limit, unit = ' ms') => { if (value > limit) found.push(`${what}: ${Math.round(value)}${unit}, no more than ${limit}${unit} before`) }
    over('Ready to enter', loading, LIMITS.ready)
    for (const part of parts) over(`Longest frame, ${part.name}`, part.worst, LIMITS.worst)
    over('Small hitches', parts.reduce((sum, part) => sum + part.hitches, 0), LIMITS.hitches, '')
    for (const { name, ms, there } of entries) {
        if (there === false) found.push(`${name}: never got there`)
        else if (name === 'The album') over(name, ms, LIMITS.album)
        else if (name.startsWith('Photo room')) over(name, ms, LIMITS.room)
    }
    over('Shaders at the entrance', parts[0].shaders, LIMITS.shadersToEnter, '')
    over('Shaders in all', Math.max(...parts.map(part => part.shaders)), LIMITS.shaders, '')
    return found
}

let best = null
for (let round = 1; round <= rounds && best?.length !== 0; round += 1) {
    const result = await walk()
    const found = judge(result)
    console.log(`\nWalk ${round}${result.device ? `: ${result.device.graphics}, ${result.device.browser}, ready after ${(result.loading / 1000).toFixed(2)} s` : ''}`)
    for (const part of result.parts ?? []) console.log(`  ${part.name.padEnd(28)} ${part.fps.toFixed(0).padStart(4)} fps, freezes ${part.freezes}, hitches ${String(part.hitches).padStart(2)}, longest ${part.worst.toFixed(0).padStart(4)} ms, at rest ${part.resting.toFixed(0).padStart(4)} ms, shaders ${part.shaders}`)
    if (result.entries) console.log(`  ${result.entries.map(entry => `${entry.name} ${(entry.ms / 1000).toFixed(2)} s`).join(', ')}`)
    for (const line of found) console.log(`  ! ${line}`)
    if (!best || found.length < best.length) best = found
}
if (best.length && throttle <= 1) {
    console.error(`\nThe gallery is not as fast as it was:\n${best.map(line => `  ${line}`).join('\n')}`)
    process.exit(1)
}
console.log('\nThe gallery is as fast as it should be.')
