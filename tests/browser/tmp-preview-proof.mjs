import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { chromium } from 'playwright'
const server = createServer(async (req, res) => {
  try {
    if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }).end('<p>x'); return }
    const path = resolve('.' + req.url) + (extname(req.url) ? '' : '.js')
    res.writeHead(200, { 'content-type': 'application/javascript' }).end(await readFile(path))
  } catch { res.writeHead(404).end() }
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage()
page.on('console', m => console.log(m.text()))
await page.goto(`http://127.0.0.1:${server.address().port}/`)
const result = await page.evaluate(async () => {
  const { LivePreviewRenderer } = await import('/src/editor/livePreviewRenderer.js')
  const { processImagePixels, freshAdjustments } = await import('/src/editor/adjustments.js')
  const renderer = new LivePreviewRenderer()
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 2
  const context = canvas.getContext('2d'); const data = context.createImageData(256, 2)
  for (let i = 0; i < 256; i++) { data.data.set([i, i, i, 255], i * 4); data.data.set([i, 255 - i, (i * 7) % 256, 255], (256 + i) * 4) }
  const source = { width: 256, height: 2, pixels: new Uint8Array(data.data) }
  const pick = (a, b) => Math.round(a + Math.random() * (b - a))
  const fixed = [{ exposure: 1, highlights: -100, whites: -50 }, { exposure: 1.5, highlights: -100, whites: -100 }, { exposure: 1.5, highlights: -100, shadows: -50 }, { exposure: 1, highlights: -100, blacks: 50 }, { exposure: 1.5 }]
  let worst = 0, over = 0, worstAt = null; const shown = []
  for (let n = 0; n < 1500; n++) {
    const set = fixed[n] || { exposure: pick(-20, 30) / 10, highlights: pick(-100, 100), whites: pick(-100, 100), shadows: pick(-100, 100), blacks: pick(-100, 100) }
    const all = { ...freshAdjustments(), ...set }
    const preview = renderer.renderPixels(source, all).pixels
    const file = processImagePixels(data.data, 256, 2, all)
    if (fixed[n]) shown.push([JSON.stringify(set), [100, 160, 210, 230, 255].map(i => `${preview[i * 4]}/${file[i * 4]}`).join(' ')])
    let most = 0; for (let i = 0; i < file.length; i++) most = Math.max(most, Math.abs(preview[i] - file[i]))
    if (most > 2) over++
    if (most > worst) { worst = most; worstAt = JSON.stringify(set) }
  }
  return { shown, worst, over, worstAt }
})
console.log('PROOF preview/file', JSON.stringify(result, null, 1))
await browser.close(); server.close()
