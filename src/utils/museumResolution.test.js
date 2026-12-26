import { describe, expect, it } from 'vitest'
import { createMuseumResolutionController, museumResolutionProfile, museumMeasuredDpr } from './museumResolution'

const phone = { touchMode: true, width: 393, height: 852, devicePixelRatio: 3 }

function simulator(profile = museumResolutionProfile(phone)) {
    const controller = createMuseumResolutionController(profile)
    let now = 0
    const changes = []
    controller.sample(now)
    return {
        controller,
        changes,
        frame(delta, enabled = true, { work = 0, gpu = null } = {}) {
            now += delta
            const dpr = controller.sample(now, enabled, work)
            if (gpu !== null) controller.recordGpu(typeof gpu === 'function' ? gpu(controller.snapshot().dpr) : gpu)
            if (dpr !== null) changes.push({ now, dpr })
            return dpr
        },
        run(duration, delta = 1000 / 60, enabled = true, load = {}) {
            for (let elapsed = 0; elapsed < duration; elapsed += delta) this.frame(delta, enabled, load)
        },
    }
}

describe('museum resolution profiles', () => {
    it('starts phones at a sharper resolution with a bounded adaptive range and antialiasing', () => {
        expect(museumResolutionProfile(phone)).toEqual({
            initialDpr: 1.5, minDpr: 1, maxDpr: 1.75, antialias: true,
        })
    })

    it.each([1, 1.25, 1.5])('never exceeds a native device pixel ratio of %s', (devicePixelRatio) => {
        const profile = museumResolutionProfile({ ...phone, devicePixelRatio })
        expect(profile.maxDpr).toBe(devicePixelRatio)
        expect(profile.initialDpr).toBeLessThanOrEqual(devicePixelRatio)
        expect(profile.minDpr).toBeLessThanOrEqual(profile.initialDpr)
    })

    it.each([
        [4, 1.25, 1.5],
        [2, 1.25, 1.5],
        [8, 1.5, 1.75],
    ])('uses a conservative starting point on a %s GB device', (deviceMemory, initialDpr, maxDpr) => {
        expect(museumResolutionProfile({ ...phone, deviceMemory })).toMatchObject({ initialDpr, maxDpr })
    })

    it.each([
        [undefined, 1_100_000],
        [4, 1_100_000],
        [2, 800_000],
    ])('bounds large tablet drawing buffers with %s GB memory', (deviceMemory, budget) => {
        const width = 1366
        const height = 1024
        const profile = museumResolutionProfile({ ...phone, width, height, deviceMemory })
        expect(profile.maxDpr).toBeLessThan(1)
        expect(profile.initialDpr).toBe(profile.maxDpr)
        expect(profile.minDpr).toBe(profile.maxDpr)
        expect(width * height * profile.maxDpr ** 2).toBeCloseTo(budget, 5)
    })

    it('applies the smaller memory budget to larger phones as well', () => {
        const width = 430
        const height = 932
        const profile = museumResolutionProfile({ ...phone, width, height, deviceMemory: 2 })
        expect(width * height * profile.maxDpr ** 2).toBeCloseTo(800_000, 5)
        expect(profile.initialDpr).toBe(1.25)
    })

    it('starts a Retina laptop at a pixel budget an integrated GPU sustains, with room to rise', () => {
        const laptop = { width: 1440, height: 800, devicePixelRatio: 2 }
        const profile = museumResolutionProfile(laptop)
        expect(profile).toMatchObject({ initialDpr: 1.25, minDpr: 0.8, maxDpr: 1.86, antialias: true, desktop: true })
        expect(1440 * 800 * profile.initialDpr ** 2).toBeLessThanOrEqual(1_800_000)
        expect(1440 * 800 * profile.maxDpr ** 2).toBeLessThanOrEqual(4_000_000)
        // A MacBook Air window starts just under 1.25 (1.8 MP).
        expect(museumResolutionProfile({ ...laptop, height: 820 })).toMatchObject({ initialDpr: 1.23 })
        // Firefox draws without MSAA on every desktop, at more pixels.
        expect(museumResolutionProfile({ ...laptop, firefox: true })).toMatchObject({ initialDpr: 1.4, antialias: false })
        expect(museumResolutionProfile({ ...laptop, height: 820, firefox: true })).toMatchObject({ initialDpr: 1.39 })
    })

    it.each([
        [1920, 960, 1, 0.98, 1],
        [3840, 2000, 1, 0.8, 0.8],
        [2560, 1300, 1.5, 0.8, 1.09],
    ])('fits a %sx%s desktop at native %s within the budgets and the old 0.8 floor', (width, height, devicePixelRatio, initialDpr, maxDpr) => {
        expect(museumResolutionProfile({ width, height, devicePixelRatio })).toMatchObject({ initialDpr, minDpr: 0.8, maxDpr })
    })

    it('keeps the Windows Firefox and touch Firefox antialiasing exceptions', () => {
        expect(museumResolutionProfile({ width: 1920, height: 960, devicePixelRatio: 1.5, firefox: true, windowsFirefox: true }))
            .toMatchObject({ initialDpr: 0.98, minDpr: 0.68, maxDpr: 1.47, antialias: false })
        expect(museumResolutionProfile({ ...phone, firefox: true }).antialias).toBe(false)
        expect(museumResolutionProfile({ ...phone, firefox: true })).not.toHaveProperty('desktop')
    })

    it.each([undefined, null, NaN, Infinity, -Infinity, 0, -20, '3'])(
        'handles invalid dimensions and device hints (%s) with finite, ordered bounds', (value) => {
            const profile = museumResolutionProfile({
                touchMode: true, width: value, height: value, devicePixelRatio: value, deviceMemory: value,
            })
            expect(Number.isFinite(profile.initialDpr)).toBe(true)
            expect(profile.minDpr).toBeGreaterThan(0)
            expect(profile.minDpr).toBeLessThanOrEqual(profile.initialDpr)
            expect(profile.initialDpr).toBeLessThanOrEqual(profile.maxDpr)
            expect(profile.maxDpr).toBeLessThanOrEqual(1)
        },
    )

    it('remains finite for extreme dimensions and omitted options', () => {
        const profile = museumResolutionProfile({ ...phone, width: Number.MAX_VALUE, height: Number.MAX_VALUE })
        expect(Number.isFinite(profile.maxDpr)).toBe(true)
        expect(profile.maxDpr).toBeGreaterThan(0)
        expect(museumResolutionProfile()).toEqual(museumResolutionProfile(null))
    })
})

describe('museum adaptive resolution', () => {
    it('ignores startup work, then reduces resolution when 20 fps persists for a full window', () => {
        const sim = simulator()
        sim.run(3_900, 50)
        expect(sim.changes).toHaveLength(0)
        sim.run(200, 50)
        expect(sim.changes).toHaveLength(1)
        expect(sim.changes[0].dpr).toBeCloseTo(1.35)
        expect(sim.changes[0].now).toBeGreaterThanOrEqual(4_000)
    })

    it('waits for three healthy windows before raising resolution at 60 fps', () => {
        const sim = simulator()
        sim.run(7_900)
        expect(sim.changes).toHaveLength(0)
        sim.run(250)
        expect(sim.changes).toHaveLength(1)
        expect(sim.changes[0].dpr).toBeCloseTo(1.65)
        expect(sim.changes[0].now).toBeGreaterThanOrEqual(8_000)
    })

    it('uses real 100 ms frame times instead of the movement delta clamp', () => {
        const sim = simulator()
        sim.run(4_000, 100)
        expect(sim.changes.map(change => change.dpr)).toEqual([1.35])
        sim.run(20_000, 100)
        expect(sim.controller.snapshot().dpr).toBe(1)
        expect(sim.changes.every(change => change.dpr >= 1)).toBe(true)
        sim.changes.slice(1).forEach((change, index) => {
            expect(change.now - sim.changes[index].now).toBeGreaterThanOrEqual(4_000)
        })
    })

    it('responds to sustained 45 ms load while waiting for enough measured frames', () => {
        const sim = simulator()
        sim.run(4_200, 45)
        expect(sim.changes).toHaveLength(1)
        expect(sim.controller.snapshot().dpr).toBeCloseTo(1.35)

        const verySlow = simulator()
        verySlow.run(5_800, 200)
        expect(verySlow.changes).toHaveLength(0)
        expect(verySlow.controller.snapshot().frames).toBe(19)
        verySlow.frame(200)
        expect(verySlow.changes).toHaveLength(1)
    })

    it('lowers resolution during continuous extreme overload instead of restarting warmup forever', () => {
        const sim = simulator()
        sim.run(7_800, 300)
        expect(sim.changes).toHaveLength(0)
        expect(sim.controller.snapshot().frames).toBe(19)
        sim.frame(300)
        expect(sim.changes).toHaveLength(1)
        expect(sim.controller.snapshot().dpr).toBeCloseTo(1.35)
    })

    it('does not lower quality for isolated loading hitches, even when they raise the average', () => {
        const sim = simulator()
        for (let frame = 0; frame < 900; frame += 1) {
            sim.frame(frame % 10 === 0 ? 240 : 1000 / 60)
        }
        expect(sim.changes).toHaveLength(0)
        expect(sim.controller.snapshot().dpr).toBe(1.5)
    })

    it('keeps sparse hitches from preventing recovery on an otherwise healthy device', () => {
        const sim = simulator()
        for (let frame = 0; frame < 1200; frame += 1) {
            sim.frame(frame % 120 === 0 ? 100 : 1000 / 60)
        }
        expect(sim.controller.snapshot().dpr).toBe(1.75)
        expect(sim.changes.every(change => change.dpr >= 1.5)).toBe(true)
    })

    it('caps 120 fps upgrades at the profile maximum and waits after buffer changes', () => {
        const sim = simulator()
        sim.run(50_000, 1000 / 120)
        expect(sim.changes.map(change => change.dpr)).toEqual([1.65, 1.75])
        expect(sim.changes[1].now - sim.changes[0].now).toBeGreaterThanOrEqual(8_000)
        expect(sim.controller.snapshot().dpr).toBe(1.75)
    })

    it('discards pause and hidden-tab samples, then warms up without resetting visual quality', () => {
        const sim = simulator()
        sim.run(4_100, 50)
        expect(sim.controller.snapshot().dpr).toBeCloseTo(1.35)
        sim.run(20_000, 100, false)
        expect(sim.controller.snapshot().frames).toBe(0)
        sim.run(3_900, 50)
        expect(sim.changes).toHaveLength(1)
        sim.run(300, 50)
        expect(sim.changes).toHaveLength(2)
        expect(sim.controller.snapshot().dpr).toBeCloseTo(1.2)
    })

    it('treats a long RAF gap as a fresh window instead of GPU load', () => {
        const sim = simulator()
        sim.run(3_900, 50)
        sim.frame(15_000)
        sim.run(3_900, 50)
        expect(sim.changes).toHaveLength(0)
        sim.run(200, 50)
        expect(sim.changes).toHaveLength(1)
    })

    it('requires another healthy streak after an unsettled window', () => {
        const sim = simulator()
        sim.run(6_100)
        expect(sim.controller.snapshot().healthyWindows).toBe(2)
        sim.run(2_100, 1000 / 45)
        expect(sim.controller.snapshot().healthyWindows).toBe(0)
        sim.run(3_900)
        expect(sim.changes).toHaveLength(0)
        sim.run(2_400)
        expect(sim.changes).toHaveLength(1)
    })

    it('keeps quality unchanged while frame time stays between upgrade and downgrade thresholds', () => {
        const sim = simulator()
        sim.run(30_000, 1000 / 45)
        expect(sim.changes).toHaveLength(0)
    })

    it('preserves image clarity when a mobile power-saving mode caps RAF at 30 fps', () => {
        const sim = simulator()
        sim.run(60_000, 1000 / 30)
        expect(sim.changes).toHaveLength(0)
        expect(sim.controller.snapshot().dpr).toBe(1.5)
    })

    it('preserves pixel-limited tablet bounds under both fast and slow rendering', () => {
        const profile = museumResolutionProfile({ ...phone, width: 1366, height: 1024 })
        const sim = simulator(profile)
        sim.run(20_000, 100)
        sim.run(30_000, 1000 / 120)
        expect(sim.changes).toHaveLength(0)
        expect(sim.controller.snapshot().dpr).toBe(profile.initialDpr)
    })

    it('reset clears pending measurements but preserves the current drawing-buffer resolution', () => {
        const sim = simulator()
        sim.run(4_100, 100)
        const previousDpr = sim.controller.snapshot().dpr
        sim.controller.reset()
        expect(sim.controller.snapshot()).toEqual({
            dpr: previousDpr, frames: 0, elapsedMs: 0, healthyWindows: 0, averageMs: 0, slowFrameRatio: 0,
        })
        sim.run(3_900, 100)
        expect(sim.controller.snapshot().dpr).toBe(previousDpr)
    })

    it('ignores invalid and backwards timestamps safely and returns independent snapshots', () => {
        const controller = createMuseumResolutionController(null)
        for (const timestamp of [undefined, null, NaN, Infinity, -1, 10, 10, 9]) {
            expect(controller.sample(timestamp)).toBeNull()
        }
        const snapshot = controller.snapshot()
        snapshot.dpr = 9
        expect(controller.snapshot().dpr).toBe(0.8)
        expect(Object.values(controller.snapshot()).every(Number.isFinite)).toBe(true)
    })

    it('normalizes a malformed controller profile without allowing inverted bounds', () => {
        const controller = createMuseumResolutionController({ minDpr: 1, initialDpr: 9, maxDpr: 0.5 })
        expect(controller.snapshot().dpr).toBe(1)
    })
})

describe('desktop resolution governor', () => {
    const laptop = () => museumResolutionProfile({ width: 1440, height: 800, devicePixelRatio: 2 })
    const idle = { work: 2 }

    it('holds its starting ratio at 60 Hz without a GPU timer: a capped frame rate proves no headroom', () => {
        const sim = simulator(laptop())
        sim.run(60_000, 1000 / 60, true, idle)
        expect(sim.changes).toHaveLength(0)
    })

    it('rises on a 120 Hz display only after three windows of spare frame time', () => {
        const sim = simulator(laptop())
        sim.run(7_900, 1000 / 120, true, idle)
        expect(sim.changes).toHaveLength(0)
        sim.run(300, 1000 / 120, true, idle)
        expect(sim.changes.map(change => change.dpr)).toEqual([1.4])
        // A 120 Hz display falling to 60 Hz at a higher ratio is healthy: no
        // drop, and no further rise.
        sim.run(30_000, 1000 / 60, true, idle)
        expect(sim.changes.map(change => change.dpr)).toEqual([1.4])
    })

    it('rises with measured GPU headroom and stops where the GPU would exceed 9 ms', () => {
        const sim = simulator(laptop())
        // GPU time scales with pixels: 5 ms at 1.25.
        const gpu = dpr => 5 * (dpr / 1.25) ** 2
        sim.run(60_000, 1000 / 60, true, { work: 2, gpu })
        expect(sim.changes.map(change => change.dpr)).toEqual([1.4, 1.55])
        expect(gpu(1.7)).toBeGreaterThan(9)
    })

    it('drops a GPU-bound desktop in one step to the ratio its GPU sustains', () => {
        const sim = simulator(laptop())
        // 24 ms frames, 22 ms of them on the GPU at 1.25, for two windows.
        sim.run(4_100, 24, true, { work: 3, gpu: 22 })
        expect(sim.changes).toHaveLength(0)
        sim.run(2_000, 24, true, { work: 3, gpu: 22 })
        expect(sim.changes).toHaveLength(1)
        expect(sim.changes[0].dpr).toBeCloseTo(1.25 * Math.sqrt(10 / 22), 2)
    })

    it('steps down for frequent missed frames and for sustained hitching on the GPU', () => {
        const missed = simulator(laptop())
        for (let frame = 0; frame < 400; frame += 1) missed.frame(frame % 6 ? 1000 / 60 : 1000 / 30, true, { work: 2, gpu: 15 })
        expect(missed.changes).toHaveLength(1)

        const hitching = simulator(laptop())
        for (let frame = 0; frame < 500; frame += 1) hitching.frame(frame % 30 ? 1000 / 60 : 70, true, idle)
        expect(hitching.changes).toHaveLength(1)
        expect(hitching.changes[0].now).toBeGreaterThan(5_900)
    })

    it('waits out a second of loading that looks GPU-bound', () => {
        const sim = simulator(laptop())
        sim.run(2_500, 1000 / 60, true, idle)
        sim.run(1_500, 40, true, idle)
        sim.run(30_000, 1000 / 60, true, idle)
        expect(sim.changes).toHaveLength(0)
    })

    it('leaves the ratio alone when the main thread, not the GPU, is slow', () => {
        const busy = simulator(laptop())
        busy.run(30_000, 30, true, { work: 28 })
        expect(busy.changes).toHaveLength(0)
        const timed = simulator(laptop())
        timed.run(30_000, 30, true, { work: 4, gpu: 5 })
        expect(timed.changes).toHaveLength(0)
        // Loading hitches happen on the main thread too.
        const loading = simulator(laptop())
        for (let frame = 0; frame < 3000; frame += 1) {
            const hitch = frame % 20 === 0
            loading.frame(hitch ? 120 : 1000 / 60, true, { work: hitch ? 115 : 3 })
        }
        expect(loading.changes).toHaveLength(0)
    })

    it('undoes a drop that did not speed frames up and does not guess again', () => {
        const sim = simulator(laptop())
        // 30 fps whatever the ratio (a compositor limit), main thread idle.
        sim.run(60_000, 1000 / 30, true, idle)
        expect(sim.changes.map(change => change.dpr)).toEqual([0.84, 1.25])
    })

    it('never returns to a ratio that was too slow, so it cannot oscillate', () => {
        const sim = simulator(laptop())
        // The GPU needs 13 ms at 1.25 and frames suffer above 11 ms of GPU.
        const gpu = dpr => 13 * (dpr / 1.25) ** 2
        const frame = dpr => (gpu(dpr) > 11 ? 24 : 1000 / 60)
        for (let elapsed = 0; elapsed < 120_000;) {
            const delta = frame(sim.controller.snapshot().dpr)
            sim.frame(delta, true, { work: 2, gpu })
            elapsed += delta
        }
        const ratios = sim.changes.map(change => change.dpr)
        expect(ratios[0]).toBeLessThan(1.25)
        expect(ratios.length).toBeLessThanOrEqual(3)
        expect(Math.max(...ratios.slice(1), 0)).toBeLessThan(1.25)
    })

    it('never drops below the desktop floor', () => {
        const slow = simulator(museumResolutionProfile({ width: 1920, height: 960, devicePixelRatio: 1 }))
        slow.run(60_000, 100, true, { work: 2, gpu: 95 })
        expect(slow.changes.map(change => change.dpr)).toEqual([0.8])
    })
})

describe('museumMeasuredDpr', () => {
    const profile = { initialDpr: 1, minDpr: 0.8, maxDpr: 1.5 }
    // A frame costs `fixed` at any size, and `each` for every native pixel.
    const cost = (fixed, each) => dpr => fixed + each * dpr ** 2

    it('draws as sharply as the screen can show where the GPU has time', () => {
        expect(museumMeasuredDpr(profile, cost(2.6, 0.9))).toBe(1.5)
        expect(museumMeasuredDpr(profile, cost(2.6, 0.9), 1000 / 120)).toBe(1.5)
    })

    it('settles between the two for what fits in a frame, sooner on a fast screen', () => {
        const steady = museumMeasuredDpr(profile, cost(1, 4))
        const fast = museumMeasuredDpr(profile, cost(1, 3), 1000 / 120)
        expect(cost(1, 4)(steady)).toBeCloseTo(7.5, 0)
        expect(cost(1, 3)(fast)).toBeCloseTo(4.8, 0)
    })

    it('starts below its usual ratio on a slow GPU, without trying a sharper one', () => {
        const tried = []
        expect(museumMeasuredDpr(profile, dpr => { tried.push(dpr); return 10 })).toBe(0.86)
        expect(tried).toEqual([1])
        expect(museumMeasuredDpr(profile, () => 60)).toBe(0.8)
    })

    const visit = (controller, gpuMs, frames = 6000) => {
        const changes = []
        for (let index = 0, now = 0; index < frames; index += 1) {
            now += 1000 / 120
            controller.recordGpu(gpuMs(changes.at(-1)))
            const changed = controller.sample(now)
            if (changed !== null) changes.push(changed)
        }
        return changes
    }

    it('is not raised for a little more during the visit', () => {
        const controller = createMuseumResolutionController({ ...profile, desktop: true })
        expect(controller.settle(1.4, 4.8)).toBe(1.4)
        expect(visit(controller, () => 1)).toEqual([])
        expect(controller.settle(1.2, 4.8)).toBe(1.2)
        expect(visit(controller, () => 4.6)).toEqual([])
    })

    it('goes up once, and all the way, where a busy moment spoilt the measurement', () => {
        const controller = createMuseumResolutionController({ ...profile, desktop: true })
        expect(controller.settle(0.8, 4.8)).toBe(0.8)
        expect(visit(controller, () => 1.2)).toEqual([1.5])
        const slower = createMuseumResolutionController({ ...profile, desktop: true })
        slower.settle(0.8, 4.8)
        const changes = visit(slower, () => 2.4)
        expect(changes).toHaveLength(1)
        expect(changes[0]).toBeCloseTo(0.8 * Math.sqrt(2), 1)
    })
})
