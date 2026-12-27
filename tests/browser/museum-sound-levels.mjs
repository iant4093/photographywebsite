// Loudness of every generated room sound, rendered offline. Against a dev server:
//   npx vite --host 127.0.0.1 --port 4341 --strictPort
//   MUSEUM_PREVIEW_ORIGIN=http://127.0.0.1:4341 node tests/browser/museum-sound-levels.mjs
// Fails on a NaN or a peak loud enough to clip once a few sounds overlap.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.MUSEUM_PREVIEW_ORIGIN || 'http://127.0.0.1:4341'
const browser = await chromium.launch({ channel: process.env.MUSEUM_PREVIEW_CHROME_CHANNEL || 'chrome', headless: true })
const page = await browser.newPage()
await page.goto(new URL('/explore', base).href)
const result = await page.evaluate(async () => {
  const { museumSoundInternals: I } = await import('/src/components/museum/museumSound.js')
  const rate = 44100
  const measure = (buffer, from = 0) => {
    let peak = 0, sum = 0, n = 0
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const d = buffer.getChannelData(c)
      for (let i = Math.floor(from * rate); i < d.length; i++) { const v = Math.abs(d[i]); if (!Number.isFinite(v)) return { nan: true }; peak = Math.max(peak, v); sum += v * v; n++ }
    }
    return { peak: +peak.toFixed(3), rms: +Math.sqrt(sum / n).toFixed(4) }
  }
  const out = {}
  for (const name of Object.keys(I.RECIPES)) {
    const ctx = new OfflineAudioContext(2, rate * 7, rate)
    const bus = I.busFor(ctx); bus.master.gain.value = 1
    const o = I.output(bus, { gain: 1, wet: 0.32, seconds: 8 })
    I.RECIPES[name](o, bus, 0.01)
    out['sfx:' + name] = measure(await ctx.startRendering())
  }
  for (const kind of Object.keys(I.BEDS)) {
    const ctx = new OfflineAudioContext(2, rate * 6, rate)
    const bus = I.busFor(ctx); bus.master.gain.value = 1
    const gain = ctx.createGain(); gain.connect(bus.master)
    const bed = { kind, bus, gain, stopped: false }
    const parts = I.BEDS[kind](bus, bed)
    const buffer = await ctx.startRendering()
    bed.stopped = true; parts.timers?.forEach(clearTimeout)
    out['bed:' + kind] = measure(buffer, 2)
  }
  for (const kind of Object.keys(I.EMITTERS)) {
    const ctx = new OfflineAudioContext(2, rate * 5, rate)
    const bus = I.busFor(ctx); bus.master.gain.value = 1
    const gain = ctx.createGain(); gain.connect(bus.master)
    const parts = I.EMITTERS[kind](bus, gain)
    const buffer = await ctx.startRendering()
    if (parts.bed) parts.bed.stopped = true; parts.timers?.forEach(clearTimeout)
    out['emit:' + kind] = measure(buffer, 1)
  }
  return out
})
// Rain on the gallery's roof is not to be heard until it rains.
const QUIET_AT_FIRST = new Set(['emit:gallery-rain'])
for (const [name, level] of Object.entries(result)) {
    console.log(name.padEnd(20), JSON.stringify(level))
    assert.ok(!level.nan, `${name}: NaN in the output`)
    assert.ok(level.peak < 0.35, `${name}: peak ${level.peak}`)
    assert.ok(level.peak > 0.005 || QUIET_AT_FIRST.has(name), `${name}: silent`)
}
await browser.close()
