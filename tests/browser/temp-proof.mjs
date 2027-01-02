import { createServer } from 'node:http'
import { readFile, stat, mkdtemp } from 'node:fs/promises'
import { execSync } from 'node:child_process'
import { resolve, extname } from 'node:path'
import { chromium } from 'playwright'
const say = (...x) => console.log('PROOF', ...x.map(v => typeof v === 'string' ? v : JSON.stringify(v)))
const sh = c => execSync(c, { stdio: 'pipe' }).toString()
sh('sudo apt-get update -qq && sudo apt-get install -y -qq ffmpeg >/dev/null')
const dir = await mkdtemp('/tmp/clip-')
for (const h of [480, 240]) sh(`ffmpeg -loglevel error -y -f lavfi -i testsrc2=size=${h * 16 / 9 | 0}x${h}:rate=24:duration=6 -f lavfi -i sine=duration=6 -vf scale=trunc(iw/2)*2:${h} -c:v libx264 -pix_fmt yuv420p -g 24 -c:a aac -hls_time 2 -hls_playlist_type vod ${dir}/m_${h}p.m3u8`.replace('trunc(iw/2)*2', "'trunc(iw/2)*2'"))
const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=854x480\nm_480p.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=426x240\nm_240p.m3u8\n'
const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t', '.jpg': 'image/svg+xml' }
const id = '11111111-1111-4111-8111-000000000001', vid = '11111111-1111-4111-8111-000000000002'
let origin, other
const album = (albumId, type, n) => ({ albumId, type, visibility: 'public', title: 'Proof', description: 'x', createdAt: '2026-06-01T12:00:00Z', uploadedAt: '2026-06-02T12:00:00Z', category: 'Hikes', imageCount: n, coverImageUrl: `${origin}/fix/c.jpg`, coverThumbnailUrl: `${origin}/fix/c.jpg` })
const photos = () => Array.from({ length: 60 }, (_, i) => ({ id: String(i).padStart(24, 'a'), altText: `P${i}`, url: `${origin}/fix/${i}.jpg`, thumbnailUrl: `${origin}/fix/${i}.jpg`, downloadUrl: `${origin}/fix/${i}.jpg`, width: 1920, height: 1280, before: { status: 'unavailable' } }))
const videos = () => [{ id: 'b'.repeat(24), altText: 'clip', url: `${origin}/clip/raw.mp4`, downloadUrl: `${origin}/clip/raw.mp4`, thumbnailUrl: `${origin}/fix/v.jpg`, width: 854, height: 480, hlsUrl: `${origin}/clip/m.m3u8` }]
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), p = url.pathname
  const send = (body, type, status = 200) => { res.writeHead(status, { 'content-type': type, 'access-control-allow-origin': '*' }); res.end(body) }
  try {
    if (p === '/else') return send(`<title>else</title><a href="${origin}/album/${id}">go</a>`, 'text/html')
    if (p.startsWith('/fix/')) return send('<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1280"><rect width="100%" height="100%" fill="teal"/></svg>', 'image/svg+xml')
    if (p === '/clip/m.m3u8') return send(master, types['.m3u8'])
    if (p.startsWith('/clip/')) return send(await readFile(resolve(dir, p.slice(6))), types[extname(p)])
    if (p.startsWith('/src/')) return send(await readFile(resolve('.', `.${p}${extname(p) ? '' : '.js'}`)), types['.js'])
    let file = resolve('dist', `.${p}`)
    try { if (!(await stat(file)).isFile()) file = resolve('dist/index.html') } catch { if (extname(p)) return send('', 'text/plain', 404); file = resolve('dist/index.html') }
    send(await readFile(file), types[extname(file)] || 'application/octet-stream')
  } catch { send('', 'text/plain', 404) }
})
await new Promise(r => server.listen(0, '0.0.0.0', r))
origin = `http://localhost:${server.address().port}`; other = `http://127.0.0.1:${server.address().port}/else`
async function api(context) {
  await context.addInitScript(() => { try { localStorage.setItem('ian-photography-analytics', 'disabled') } catch { /* */ } })
  await context.route(u => /\/public\//.test(u.pathname) && !u.pathname.startsWith('/fix'), route => {
    const p = new URL(route.request().url()).pathname, v = p.endsWith(vid)
    const a = v ? album(vid, 'video', 1) : album(id, 'photo', 60), images = v ? videos() : photos()
    const body = p.endsWith('/public/albums') ? { items: [a], nextCursor: null } : /public\/albums\//.test(p) ? { album: { ...a, images }, images } : { items: [], images: [], nextCursor: null }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
  })
}
const Y = page => page.evaluate(() => Math.round(scrollY)), wait = ms => new Promise(r => setTimeout(r, ms))
async function scrolled(page) { await page.locator('[data-lightbox-item]').nth(30).waitFor(); await wait(1200); await page.mouse.move(600, 500); await page.mouse.wheel(0, 2400); await wait(900); return Y(page) }
async function part(name, run) { try { await run() } catch (e) { say(name, 'ERROR', e.message.slice(0, 700)) } }
const browser = await chromium.launch({ channel: 'chrome', headless: true })
say('chrome', browser.version())
await part('scroll', async () => {
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); await api(c)
  const page = await c.newPage(); await page.goto(other); await page.click('a')
  const y = await scrolled(page); say('scroll: left album at', y)
  await page.goto(other); await page.click('a'); await page.locator('[data-lightbox-item]').nth(30).waitFor(); await wait(2500); say('scroll: FRESH LINK again opens at', await Y(page))
  const y2 = await scrolled(page)
  await page.reload(); await page.locator('[data-lightbox-item]').nth(30).waitFor(); await wait(2500); say('scroll: RELOAD from', y2, 'to', await Y(page))
  await page.goto(other); await page.goBack(); await page.locator('[data-lightbox-item]').nth(30).waitFor(); await wait(2500); say('scroll: BACK from', y2, 'to', await Y(page), 'type', await page.evaluate(() => performance.getEntriesByType('navigation')[0].type))
  const cdp = await c.newCDPSession(page), h = await cdp.send('Page.getNavigationHistory')
  await cdp.send('Page.navigateToHistoryEntry', { entryId: h.entries[h.currentIndex].id }); await wait(4000); say('scroll: ENTRY REOPENED from', y2, 'to', await Y(page), await page.evaluate(() => [performance.getEntriesByType('navigation')[0].type, history.state]))
  await c.close()
})
await part('slept', async () => {
  const profile = await mkdtemp('/tmp/profile-')
  const open = args => chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true, viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', args })
  let c = await open([]); await api(c)
  let page = c.pages()[0]; await page.goto(`${origin}/album/${id}`); const y = await scrolled(page); await wait(6000)
  await c.close()
  c = await open(['--restore-last-session', '--hide-crash-restore-bubble']); await api(c); await wait(3000)
  say('slept: pages', c.pages().map(p => p.url()))
  page = c.pages().find(p => p.url().includes('/album/')); if (!page) return say('slept: tab was not restored here')
  const first = await page.evaluate(() => [performance.getEntriesByType('navigation')[0].type, history.state, sessionStorage.length]); await wait(4000)
  say('slept: TAB BROUGHT BACK from', y, 'to', await Y(page), first)
  await c.close()
})
await part('turn', async () => {
  for (const turn of [false, true]) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }); await api(c)
    const page = await c.newPage(); await page.goto(`${origin}/album/${id}`)
    const tile = page.locator('[data-lightbox-item]').nth(30); await tile.waitFor(); await wait(1000); await tile.scrollIntoViewIfNeeded(); await wait(800)
    const before = await Y(page); await tile.tap(); await page.getByRole('dialog').first().waitFor(); await wait(1200)
    if (turn) { await page.setViewportSize({ width: 844, height: 390 }); await wait(800) }
    await page.getByRole('button', { name: 'Close photo viewer' }).first().click(); await wait(1500)
    const box = await tile.boundingBox(), size = page.viewportSize()
    say('turn:', turn ? 'TURNED' : 'not turned', 'scroll', before, '->', await Y(page), 'photo in view', box.y + box.height > 0 && box.y < size.height, box, 'focus', await page.evaluate(() => document.activeElement?.getAttribute('data-lightbox-item') || document.activeElement?.tagName))
    await c.close()
  }
})
await part('video', async () => {
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); await api(c)
  const page = await c.newPage(); await page.goto(`${origin}/video/${vid}`); await page.locator('[data-lightbox-item]').first().click()
  const v = page.locator('[role=dialog] video').first(); await v.waitFor()
  const st = () => v.evaluate(x => ({ t: +x.currentTime.toFixed(2), ended: x.ended, paused: x.paused, rate: x.playbackRate, dur: +x.duration.toFixed(1), src: x.src.split('/').pop(), h: x.videoHeight }))
  await wait(2500); say('video: native', await v.evaluate(x => x.canPlayType('application/vnd.apple.mpegurl')), await st())
  const pick = async name => { await page.mouse.move(600, 400); await page.getByRole('combobox', { name: 'Video quality' }).click(); await page.getByRole('option', { name, exact: true }).click(); await wait(1500) }
  await v.evaluate(x => { x.muted = true; x.playbackRate = 1.5; x.currentTime = 2; return x.play() }); await wait(300)
  await pick('240p'); say('video: changed while playing', await st())
  await v.evaluate(x => { x.currentTime = x.duration - 0.6; return x.play() }); await wait(2500); say('video: at the end', await st())
  await pick('480p'); say('video: CHANGED AFTER THE END', await st())
  await page.keyboard.press('Escape').catch(() => {})
  if (await v.count()) { await v.evaluate(x => x.play()); await wait(1500); say('video: then Play', await st()) }
  await c.close()
})
await part('editor', async () => {
  const page = await browser.newPage(); await page.goto(other.replace('127.0.0.1', 'localhost'))
  say('editor', await page.evaluate(async () => {
    const { LivePreviewRenderer } = await import('/src/editor/livePreviewRenderer.js'); const { processImagePixels, freshAdjustments } = await import('/src/editor/adjustments.js'); const { BUILT_IN_PRESETS } = await import('/src/editor/presets.js')
    let s = 11; const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)
    const width = 64, height = 48, pixels = new Uint8ClampedArray(width * height * 4); for (let i = 0; i < width * height; i++) { const g = i % 256, col = i >= 1024; for (let k = 0; k < 3; k++) pixels[i * 4 + k] = col ? r() * 256 : g; pixels[i * 4 + 3] = 255 }
    const gpu = new LivePreviewRenderer(), source = { width, height, pixels }
    const worst = t => { const out = gpu.renderPixels(source, t), a = out.pixels || out, b = processImagePixels(pixels, width, height, t); let m = 0; for (let i = 0; i < b.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return [m, a[0], a[1020], b[0], b[1020]] }
    const f = freshAdjustments(), res = {}
    for (const [n, t] of Object.entries({ ends: { highlights: -100, shadows: 100 }, four: { highlights: -100, shadows: 100, whites: -50, blacks: 50 }, all: { highlights: -100, shadows: 100, whites: -100, blacks: 100 }, mild: { highlights: -80, shadows: 80 } })) res[n] = worst({ ...f, ...t })
    res.presets = Math.max(...Object.values(BUILT_IN_PRESETS).filter(p => !p.grain).map(p => worst(p)[0]), 0)
    let m = 0, above = 0; for (let i = 0; i < 1500; i++) { const v = () => Math.round(r() * 200 - 100), t = { ...f, highlights: v(), shadows: v(), whites: v(), blacks: v(), exposure: +(r() * 2 - 1).toFixed(2) }; if ((t.shadows - t.highlights) * 1.25 + (t.blacks - t.whites) * 0.65 > 205) above++; m = Math.max(m, worst(t)[0]) }
    return { ...res, random1500: m, above }
  }))
})
await browser.close(); server.close()
