const WARMUP_MS = 2_000
const WINDOW_MS = 2_000
const MINIMUM_FRAMES = 20
const MAX_CONTINUOUS_FRAME_MS = 2_000
const RESOLUTION_STEP = 0.15
const GPU_SAMPLES = 256

// Desktop drawing buffers. A laptop GPU such as a MacBook Air's has a fifth
// of the fill rate the old 1.5 -> 2.0 policy was measured on, so start at a
// pixel budget an integrated GPU keeps at 60 fps (about 1.23 on a 1440 x 820
// Retina window, sharp with MSAA) and draw more only after the GPU has proven
// spare time for several seconds. Each change reallocates the drawing buffer,
// which is itself a hitch, so the governor changes rarely and never returns
// to a ratio that was too slow.
const DESKTOP_START_DPR = 1.25
const DESKTOP_START_PIXELS = 1_800_000
// Without MSAA (Firefox) edges need more pixels: 1.4 (2.3 MP) without MSAA
// measured cheaper on the GPU than the old 1.42 with it, and cleaner than 1.25.
const DESKTOP_NO_MSAA_START_DPR = 1.4
const DESKTOP_NO_MSAA_START_PIXELS = 2_300_000
const DESKTOP_MAX_PIXELS = 4_000_000
const DESKTOP = Object.freeze({
    // Two consecutive 2 s windows of frame time over 20 ms (under 50 fps) or frequent frames that
    // miss two 60 Hz refreshes. Absolute times: a 120 Hz display at 8.3 ms or
    // one at 16.7 ms are both healthy, so neither triggers anything.
    overloadAverageMs: 20,
    missedFrameMs: 30,
    missedFrameRatio: 0.1,
    hitchMs: 50,
    hitchesPerWindow: 3,
    // The GPU time (or, without a GPU timer, the frame time) a lowered ratio
    // aims for, leaving the main thread and compositor room on a 60 Hz frame.
    targetGpuMs: 10,
    targetFrameMs: 15,
    // Raising the ratio needs headroom in three consecutive windows: GPU time
    // at the higher ratio within 9 ms, or, without a GPU timer, frames fast
    // enough at the higher ratio to fit 11 ms (only a high-refresh display
    // running well above 60 fps shows that; a 60 Hz one never raises).
    upgradeWindows: 3,
    upgradeGpuMs: 9,
    upgradeFrameMs: 11,
})

function positiveNumber(value, fallback) {
    return Number.isFinite(value) && value > 0 ? value : fallback
}

export function museumResolutionProfile(options = {}) {
    const {
        touchMode = false,
        width,
        height,
        devicePixelRatio = 1,
        deviceMemory,
        firefox = false,
        windowsFirefox = false,
    } = options || {}
    const nativeDpr = positiveNumber(devicePixelRatio, 1)
    if (!touchMode) {
        // Firefox on Windows keeps its MSAA-free context (its D3D path is
        // untested here). Firefox on a Mac draws without MSAA too: under GPU
        // load on the walk benchmark MSAA raised its p95 frame from 10 to 17 ms
        // and made each buffer change a 60 ms hitch; it starts at a higher
        // ratio instead to keep edges clean.
        const floor = windowsFirefox ? 0.68 : 0.8
        const pixels = positiveNumber(width, 1280) * positiveNumber(height, 800)
        const budgetDpr = budget => Math.sqrt(budget / pixels)
        // Hundredths, rounded down so the budgets hold.
        const hundredths = value => Math.floor(value * 100 + 1e-9) / 100
        const maxDpr = Math.max(floor, hundredths(Math.min(nativeDpr, 2, budgetDpr(DESKTOP_MAX_PIXELS))))
        const start = windowsFirefox ? hundredths(Math.min(1, nativeDpr, budgetDpr(DESKTOP_START_PIXELS)))
            : firefox ? hundredths(Math.min(DESKTOP_NO_MSAA_START_DPR, nativeDpr, budgetDpr(DESKTOP_NO_MSAA_START_PIXELS)))
                : hundredths(Math.min(DESKTOP_START_DPR, nativeDpr, budgetDpr(DESKTOP_START_PIXELS)))
        return {
            initialDpr: Math.min(maxDpr, Math.max(floor, start)),
            minDpr: floor,
            maxDpr,
            antialias: !firefox,
            desktop: true,
        }
    }

    const memory = positiveNumber(deviceMemory, Infinity)
    const pixelBudget = memory <= 2 ? 800_000 : 1_100_000
    // Divide before multiplying to remain finite even for malformed, enormous
    // dimensions. A tablet may need a DPR below one to honor this GPU budget.
    const pixelDpr = Math.sqrt(pixelBudget / positiveNumber(width, 390))
        / Math.sqrt(positiveNumber(height, 844))
    const maximum = Math.min(nativeDpr, pixelDpr, memory <= 4 ? 1.5 : 1.75)

    return {
        initialDpr: Math.min(maximum, memory <= 4 ? 1.25 : 1.5),
        minDpr: Math.min(maximum, 1),
        maxDpr: maximum,
        antialias: !firefox,
    }
}

// Percentiles of the first `count` values, sorted in a reused scratch array.
function percentiles(values, count, scratch, low, high) {
    const sorted = scratch.subarray(0, count)
    sorted.set(values.subarray(0, count))
    sorted.sort()
    const pick = ratio => sorted[Math.min(count - 1, Math.floor(count * ratio))]
    return [pick(low), pick(high)]
}

// How sharp to draw, from what a frame takes behind the start screen: `cost(dpr)`
// draws a few and says how long each took on the GPU. The hall is among the
// dearest views there are, so what it leaves over is for the rest of the frame
// and the few that cost more. A 120 Hz screen has half the time for each frame,
// and one that is missed now and then stutters worse there than a softer
// picture looks. (Measured with the page waiting for the answer, which a real
// frame does not: at this much one takes a third of the time there is.)
const START_BUDGET_MS = 7.8
const START_BUDGET_FAST_MS = 5.1
export const museumFrameBudget = refreshMs => (refreshMs < 12 ? START_BUDGET_FAST_MS : START_BUDGET_MS)
export function museumMeasuredDpr({ initialDpr, minDpr, maxDpr }, cost, refreshMs = 1000 / 60) {
    const budget = museumFrameBudget(refreshMs)
    const hundredths = value => Math.min(maxDpr, Math.max(minDpr, Math.floor(value * 100 + 1e-9) / 100))
    const first = cost(initialDpr)
    if (!(first > 0)) return initialDpr
    if (first > budget) return hundredths(initialDpr * Math.sqrt(budget / first))
    if (maxDpr < initialDpr + 0.05) return initialDpr
    const most = cost(maxDpr)
    if (!(most > budget)) return maxDpr
    // Part of a frame costs the same at any size: read the rest off between the two.
    const [few, many] = [initialDpr ** 2, maxDpr ** 2]
    return hundredths(Math.sqrt(few + (many - few) * Math.max(0, budget - first) / (most - first)))
}

// Tells the governor (MuseumAdaptiveResolution) what was chosen behind the start
// screen; a gallery opened again on the same page measures again.
const listeners = new Set()
export const museumSharpness = {
    measured: false,
    choose(dpr, budgetMs) {
        museumSharpness.measured = true
        listeners.forEach(listener => listener(dpr, budgetMs))
    },
    subscribe(listener) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
    },
}

export function createMuseumResolutionController(profile = {}) {
    const minDpr = positiveNumber(profile?.minDpr, 0.8)
    const maxDpr = Math.max(minDpr, positiveNumber(profile?.maxDpr, minDpr))
    let dpr = Math.min(maxDpr, Math.max(minDpr, positiveNumber(profile?.initialDpr, minDpr)))
    const desktop = profile?.desktop === true
    // Phones keep a 30 Hz power-saving cadence sharp: only sustained work
    // below that floor lowers their resolution.
    const overloadAverageMs = positiveNumber(profile?.overloadAverageMs, 38)
    const overloadFrameMs = positiveNumber(profile?.overloadFrameMs, 38)
    const overloadRatio = positiveNumber(profile?.overloadRatio, 0.2)
    const retryWindows = positiveNumber(profile?.retryWindows, 3)
    // The lowest ratio that has been too slow. Touch retries it after a long
    // healthy streak; desktop never returns to it.
    let failedDpr = Infinity
    // Chosen from measured frames (museumMeasuredDpr): not raised step by step
    // any more, as every change makes a new drawing buffer, a hitch in the middle
    // of a walk. Once it may still go up, all the way: something else on the
    // computer can have slowed the measurement, and the visit would stay blurred.
    let measured = false
    let raiseLeft = false
    let budget = 0
    let previousTime = null
    let warmupUntil = null
    let frames = 0
    let elapsedMs = 0
    let slowFrames = 0
    let overloadedFrames = 0
    let missedFrames = 0
    let hitches = 0
    let idleFrames = 0
    let idleElapsedMs = 0
    let previousHitches = 0
    let overloadedWindows = 0
    let healthyWindows = 0
    // Without a GPU timer a step down is a guess: the first window after it
    // checks the guess, and a drop that did not speed frames up is undone
    // once and not tried again (the limit is elsewhere, e.g. compositing).
    let pendingCheck = null
    let resolutionInsensitive = false
    let gpuCount = 0
    const gpuTimes = new Float32Array(GPU_SAMPLES)
    const gpuScratch = new Float32Array(GPU_SAMPLES)

    const clearWindow = () => {
        frames = 0
        elapsedMs = 0
        slowFrames = 0
        overloadedFrames = 0
        missedFrames = 0
        hitches = 0
        idleFrames = 0
        idleElapsedMs = 0
        gpuCount = 0
    }
    const reset = () => {
        previousTime = null
        warmupUntil = null
        healthyWindows = 0
        previousHitches = 0
        overloadedWindows = 0
        clearWindow()
    }
    const restartAt = (nowMs) => {
        reset()
        previousTime = nowMs
        warmupUntil = nowMs + WARMUP_MS
    }

    function touchDecision(averageMs) {
        const slowFrameRatio = slowFrames / frames
        // A stable 30 Hz RAF cadence is common in mobile low-power modes.
        // It is playable and does not demonstrate GPU overload, so on touch
        // only sustained work below that floor sacrifices image clarity.
        if (averageMs > overloadAverageMs && overloadedFrames / frames > overloadRatio) {
            healthyWindows = 0
            failedDpr = Math.min(failedDpr, dpr)
            return Math.max(minDpr, dpr - RESOLUTION_STEP)
        }
        if (averageMs < 18.5 && slowFrameRatio <= 0.05) {
            healthyWindows += 1
            const upgrade = Math.min(maxDpr, dpr + RESOLUTION_STEP)
            if (healthyWindows >= (upgrade >= failedDpr - 1e-6 ? retryWindows : 3)) {
                healthyWindows = 0
                return upgrade
            }
            return dpr
        }
        healthyWindows = 0
        return dpr
    }

    function desktopDecision(frameMs) {
        // Judge the frames the main thread mostly waited through; a window of
        // mostly busy frames is CPU-bound, which resolution cannot fix.
        const averageMs = idleFrames * 2 >= frames ? idleElapsedMs / idleFrames : 0
        const [gpuMedian, gpuHigh] = gpuCount >= 8 ? percentiles(gpuTimes, gpuCount, gpuScratch, 0.5, 0.9) : [NaN, NaN]
        const timed = Number.isFinite(gpuMedian)
        const sustainedHitching = hitches >= DESKTOP.hitchesPerWindow && previousHitches >= DESKTOP.hitchesPerWindow
        previousHitches = hitches
        if (pendingCheck) {
            const { fromDpr, averageMs: before } = pendingCheck
            pendingCheck = null
            if (!timed && frameMs > before * 0.85) {
                resolutionInsensitive = true
                healthyWindows = 0
                return fromDpr
            }
        }
        const overloaded = averageMs > DESKTOP.overloadAverageMs
            || missedFrames / frames >= DESKTOP.missedFrameRatio
            || sustainedHitching
        // A smaller drawing buffer only helps a GPU-bound frame. Measured GPU
        // time says so directly; without it, slow frames while the main thread
        // was idle point at the GPU (or the compositor: see pendingCheck).
        const gpuBound = timed ? gpuMedian >= averageMs * 0.5 || gpuHigh >= 14 : !resolutionInsensitive
        // Two windows in a row: a room loading in (textures and programs
        // finishing in the GPU process) can look GPU-bound for a second or two.
        overloadedWindows = overloaded && gpuBound ? overloadedWindows + 1 : 0
        if (overloadedWindows >= 2 && dpr > minDpr) {
            healthyWindows = 0
            failedDpr = Math.min(failedDpr, dpr)
            if (!timed) pendingCheck = { fromDpr: dpr, averageMs: frameMs }
            // Fill cost scales with the pixel count (dpr squared).
            const estimate = timed
                ? dpr * Math.sqrt(DESKTOP.targetGpuMs / Math.max(gpuHigh, DESKTOP.targetGpuMs))
                : dpr * Math.sqrt(DESKTOP.targetFrameMs / averageMs)
            return Math.max(minDpr, Math.min(dpr - 0.1, estimate))
        }
        const upgrade = Math.min(maxDpr, dpr + RESOLUTION_STEP)
        const growth = (upgrade / dpr) ** 2
        const steady = frameMs <= 17.5 && missedFrames === 0 && hitches === 0
        const headroom = timed
            ? gpuHigh * growth <= DESKTOP.upgradeGpuMs
            : frameMs * growth <= DESKTOP.upgradeFrameMs
        if (measured) {
            if (!raiseLeft || overloaded || !timed || upgrade <= dpr + 0.01) return dpr
            healthyWindows += 1
            if (healthyWindows < DESKTOP.upgradeWindows) return dpr
            healthyWindows = 0
            const sharper = Math.min(maxDpr, failedDpr - 0.02, dpr * Math.sqrt(budget / Math.max(gpuHigh, 0.1)))
            // Not worth a new buffer for a little more.
            if (sharper < dpr * 1.12) return dpr
            raiseLeft = false
            return sharper
        }
        if (!overloaded && steady && headroom && upgrade > dpr + 0.01 && upgrade < failedDpr - 0.01) {
            healthyWindows += 1
            if (healthyWindows >= DESKTOP.upgradeWindows) {
                healthyWindows = 0
                return upgrade
            }
            return dpr
        }
        healthyWindows = 0
        return dpr
    }

    return {
        reset,
        settle(value, budgetMs = START_BUDGET_MS) {
            measured = true
            raiseLeft = true
            budget = budgetMs
            dpr = Math.min(maxDpr, Math.max(minDpr, positiveNumber(value, dpr)))
            reset()
            return dpr
        },
        // GPU milliseconds of a finished draw (museumGpuTimer), counted in
        // the current window.
        recordGpu(ms) {
            if (warmupUntil !== null || previousTime === null || !(ms >= 0) || gpuCount >= GPU_SAMPLES) return
            gpuTimes[gpuCount] = ms
            gpuCount += 1
        },
        // frameWorkMs: main-thread time of the previous frame, when known.
        sample(nowMs, enabled = true, frameWorkMs = 0) {
            if (!enabled || !Number.isFinite(nowMs) || nowMs < 0) {
                reset()
                return null
            }
            if (previousTime === null) {
                restartAt(nowMs)
                return null
            }
            const delta = nowMs - previousTime
            previousTime = nowMs
            if (delta <= 0 || delta > MAX_CONTINUOUS_FRAME_MS) {
                restartAt(nowMs)
                return null
            }
            if (warmupUntil !== null) {
                if (nowMs >= warmupUntil) warmupUntil = null
                return null
            }

            // Use raw RAF timestamps: the movement/animation delta is clamped
            // elsewhere, which would hide genuine sustained rendering load.
            elapsedMs += delta
            frames += 1
            if (delta > 24) slowFrames += 1
            if (delta > overloadFrameMs) overloadedFrames += 1
            // Long frames the main thread spent mostly idle: waiting on the
            // GPU. Loading work (uploads, compiles) shows up as busy instead.
            if (!(frameWorkMs >= delta * 0.5)) {
                idleFrames += 1
                idleElapsedMs += delta
                if (delta > DESKTOP.missedFrameMs) missedFrames += 1
                if (delta > DESKTOP.hitchMs) hitches += 1
            }
            if (elapsedMs < WINDOW_MS || frames < MINIMUM_FRAMES) return null

            const averageMs = elapsedMs / frames
            let nextDpr = desktop ? desktopDecision(averageMs) : touchDecision(averageMs)
            clearWindow()
            // Hundredths keep repeated steps from drifting (1.7999999...).
            nextDpr = Math.min(maxDpr, Math.max(minDpr, Math.round(nextDpr * 100) / 100))
            if (Math.abs(nextDpr - dpr) < 1e-10) return null
            dpr = nextDpr
            // Let the new drawing buffer settle before judging it. Keeping a
            // longer healthy streak for upgrades avoids repeated oscillation.
            restartAt(nowMs)
            return dpr
        },
        snapshot() {
            return {
                dpr,
                frames,
                elapsedMs,
                healthyWindows,
                averageMs: frames ? elapsedMs / frames : 0,
                slowFrameRatio: frames ? slowFrames / frames : 0,
            }
        },
    }
}
