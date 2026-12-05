// Regenerates public/assets/museum/avatars/thumbnails/*.webp from the avatar
// models. Run against the dev server after changing an avatar:
//   npx vite --host 127.0.0.1 --port 4333 --strictPort
//   MUSEUM_PREVIEW_ORIGIN=http://127.0.0.1:4333 node scripts/render-museum-avatar-thumbnails.mjs
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const origin = process.env.MUSEUM_PREVIEW_ORIGIN || 'http://127.0.0.1:4333'
const output = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/assets/museum/avatars/thumbnails')
const browser = await chromium.launch({ channel: process.env.MUSEUM_PREVIEW_CHROME_CHANNEL || undefined, headless: true })
try {
    const page = await browser.newPage()
    // A plain same-origin document: the app shell registers a service worker.
    await page.goto(new URL('/licenses/THIRD_PARTY_NOTICES.txt', origin).href)
    const thumbnails = await page.evaluate(async () => {
        const { renderMuseumAvatarThumbnails } = await import('/scripts/museum-avatar-thumbnails.browser.js')
        return renderMuseumAvatarThumbnails()
    })
    await fs.mkdir(output, { recursive: true })
    for (const [id, url] of Object.entries(thumbnails)) {
        if (!url.startsWith('data:image/webp;base64,')) throw new Error(`${id} did not render as WebP`)
        const bytes = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
        await fs.writeFile(path.join(output, `${id}.webp`), bytes)
        console.log(`${id}.webp ${bytes.length} bytes`)
    }
} finally {
    await browser.close()
}
