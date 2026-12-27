// Bakes what the museum's brass and polished wood mirror (museumReflections.js)
// into public/assets/museum/textures/salon-reflections.webp. three makes it, as
// it would on the page (makeMuseumReflections); this takes it down.
// Needed again when three changes, or the salon in that file does:
//   npx vite --host 127.0.0.1 --port 5199 &
//   node scripts/bake-museum-reflections.mjs http://127.0.0.1:5199
// Needs playwright (with Chrome) and cwebp.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const origin = process.argv[2] ?? 'http://127.0.0.1:5173'
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
await page.goto(`${origin}/robots.txt`)
const baked = await page.evaluate(async () => {
    const three = await import('/node_modules/.vite/deps/three.js').catch(() => import('three'))
    const { makeMuseumReflections, MUSEUM_REFLECTIONS_RANGE: { fine, octaves } } = await import('/src/components/museum/museumReflections.js')
    const renderer = new three.WebGLRenderer()
    const { texture } = makeMuseumReflections(renderer)
    const { width, height } = texture.image
    const gl = renderer.getContext()
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer())
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, renderer.properties.get(texture).__webglTexture, 0)
    const light = new Float32Array(width * height * 4)
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, light)
    const bytes = []
    for (let at = 0; at < light.length; at += 1) if (at % 4 < 3) bytes.push(Math.round(Math.log2(1 + fine * light[at]) / octaves * 255))
    return { width, height, bytes }
})
await browser.close()
const plain = join(mkdtempSync(join(tmpdir(), 'reflections-')), 'salon.ppm')
writeFileSync(plain, Buffer.concat([Buffer.from(`P6\n${baked.width} ${baked.height}\n255\n`), Buffer.from(baked.bytes)]))
execFileSync('cwebp', ['-quiet', '-lossless', '-z', '9', plain, '-o', 'public/assets/museum/textures/salon-reflections.webp'])
