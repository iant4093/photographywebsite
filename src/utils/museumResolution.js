const WARMUP_MS = 2_000
const WINDOW_MS = 2_000
const MINIMUM_FRAMES = 20
const MAX_CONTINUOUS_FRAME_MS = 2_000
const RESOLUTION_STEP = 0.15

// Desktop drawing buffers: start near native (1.5 on a Retina display, with
// MSAA) within a pixel budget a laptop GPU sustains at 60 fps, climb toward
// native when frames stay healthy, and fall back toward the old fixed 0.8
// floor only under sustained overload.
const DESKTOP_START_PIXELS = 2_400_000
const DESKTOP_MAX_PIXELS = 4_000_000
const DESKTOP_GOVERNOR = Object.freeze({
    // Below ~45 fps for a whole window on a 60 Hz display; desktop browsers
    // do not cap RAF at 30 Hz to save power the way phones do.
    overloadAverageMs: 22,
    overloadFrameMs: 24,
    overloadRatio: 0.25,
    // Step straight to the estimated sustainable ratio instead of 0.15 at a
    // time, and wait longer before retrying a ratio that has failed.
    proportionalStep: true,
    retryWindows: 10,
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
        // untested here); elsewhere Firefox now pays no measurable hitch for
        // MSAA, and without it the 0.8 buffer showed hard stair-steps.
        const floor = windowsFirefox ? 0.68 : 0.8
        const pixels = positiveNumber(width, 1280) * positiveNumber(height, 800)
        const budgetDpr = budget => Math.sqrt(budget / pixels)
        // Hundredths, rounded down so the budgets hold.
        const hundredths = value => Math.floor(value * 100 + 1e-9) / 100
        const maxDpr = Math.max(floor, hundredths(Math.min(nativeDpr, 2, budgetDpr(DESKTOP_MAX_PIXELS))))
        const start = hundredths(Math.min(windowsFirefox ? 1 : 1.5, nativeDpr, budgetDpr(DESKTOP_START_PIXELS)))
        return {
            initialDpr: Math.min(maxDpr, Math.max(floor, start)),
            minDpr: floor,
            maxDpr,
            antialias: !windowsFirefox,
            ...DESKTOP_GOVERNOR,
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

export function createMuseumResolutionController(profile = {}) {
    const minDpr = positiveNumber(profile?.minDpr, 0.8)
    const maxDpr = Math.max(minDpr, positiveNumber(profile?.maxDpr, minDpr))
    let dpr = Math.min(maxDpr, Math.max(minDpr, positiveNumber(profile?.initialDpr, minDpr)))
    // Phones keep a 30 Hz power-saving cadence sharp; desktop profiles pass
    // stricter thresholds (see DESKTOP_GOVERNOR).
    const overloadAverageMs = positiveNumber(profile?.overloadAverageMs, 38)
    const overloadFrameMs = positiveNumber(profile?.overloadFrameMs, 38)
    const overloadRatio = positiveNumber(profile?.overloadRatio, 0.2)
    const retryWindows = positiveNumber(profile?.retryWindows, 3)
    const proportionalStep = profile?.proportionalStep === true
    // The lowest ratio that has been too slow; returning to it takes longer.
    let failedDpr = Infinity
    let previousTime = null
    let warmupUntil = null
    let frames = 0
    let elapsedMs = 0
    let slowFrames = 0
    let overloadedFrames = 0
    let healthyWindows = 0

    const clearWindow = () => {
        frames = 0
        elapsedMs = 0
        slowFrames = 0
        overloadedFrames = 0
    }
    const reset = () => {
        previousTime = null
        warmupUntil = null
        healthyWindows = 0
        clearWindow()
    }
    const restartAt = (nowMs) => {
        reset()
        previousTime = nowMs
        warmupUntil = nowMs + WARMUP_MS
    }

    return {
        reset,
        sample(nowMs, enabled = true) {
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
            if (elapsedMs < WINDOW_MS || frames < MINIMUM_FRAMES) return null

            const averageMs = elapsedMs / frames
            const slowFrameRatio = slowFrames / frames
            let nextDpr = dpr
            // A stable 30 Hz RAF cadence is common in mobile low-power modes.
            // It is playable and does not demonstrate GPU overload, so on touch
            // only sustained work below that floor sacrifices image clarity.
            if (averageMs > overloadAverageMs && overloadedFrames / frames > overloadRatio) {
                healthyWindows = 0
                failedDpr = Math.min(failedDpr, dpr)
                // Fill cost scales with the pixel count (dpr squared).
                const estimate = proportionalStep ? dpr * Math.sqrt(16.7 / averageMs) : dpr
                nextDpr = Math.max(minDpr, Math.min(dpr - RESOLUTION_STEP, estimate))
            } else if (averageMs < 18.5 && slowFrameRatio <= 0.05) {
                healthyWindows += 1
                const upgrade = Math.min(maxDpr, dpr + RESOLUTION_STEP)
                if (healthyWindows >= (upgrade >= failedDpr - 1e-6 ? retryWindows : 3)) {
                    nextDpr = upgrade
                    healthyWindows = 0
                }
            } else {
                healthyWindows = 0
            }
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
