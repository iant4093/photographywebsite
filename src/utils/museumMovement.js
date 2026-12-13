export const MUSEUM_JUMP = Object.freeze({
    height: 0.48,
    gravity: 9.81,
    // A beat between the press and leaving the floor, for the knees to bend
    // and the arms to swing back (the avatar's wind-up). The arc after it
    // is unchanged.
    windup: 0.09,
    windupDip: 0.03,
    landingDuration: 0.26,
    landingCompression: 0.035,
})

// Crouching lowers the eyes by `eyeDrop` metres and slows walking to
// `speedScale`. `amount` eases toward the toggle at `rate` per second; the body
// footprint is unchanged, so crouching never reaches a place standing cannot.
export const MUSEUM_CROUCH = Object.freeze({
    eyeDrop: 0.42,
    speedScale: 0.45,
    rate: 9,
    footstepVolume: 0.45,
})

export function createMuseumCrouchState() {
    return { wanted: false, amount: 0 }
}

export function toggleMuseumCrouch(state) {
    state.wanted = !state.wanted
}

// Stand straight up: a jump, sprint, emote, wheelchair or portal ends a crouch.
export function standMuseumCrouch(state, immediately = false) {
    state.wanted = false
    if (immediately) state.amount = 0
}

export function advanceMuseumCrouch(state, delta) {
    if (!Number.isFinite(delta) || delta <= 0) return state.amount
    const target = state.wanted ? 1 : 0
    const next = target + (state.amount - target) * Math.exp(-MUSEUM_CROUCH.rate * delta)
    state.amount = Math.abs(target - next) < 0.001 ? target : next
    return state.amount
}

const TAKEOFF_SPEED = Math.sqrt(2 * MUSEUM_JUMP.gravity * MUSEUM_JUMP.height)
const KEYBOARD_CONTROL_SELECTOR = [
    'button', 'a', 'input', 'select', 'textarea', 'summary',
    'audio[controls]', 'video[controls]',
    '[contenteditable]:not([contenteditable="false" i])',
    ...[
        'button', 'link', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton',
        'combobox', 'textbox', 'searchbox', 'listbox', 'option', 'menuitem',
        'menuitemcheckbox', 'menuitemradio', 'tab', 'treeitem', 'gridcell', 'scrollbar',
    ].map(role => `[role~="${role}"]`),
].join(',')

export function museumKeyboardTargetsControl(event) {
    // Native and assistive controls keep their own Space, arrows and letters.
    // The composed path also covers controls nested in an open shadow root.
    const path = event.composedPath?.()
    return (path?.length ? path : [event.target]).some((target) => {
        const element = target?.closest ? target : target?.parentElement
        return Boolean(element?.closest?.(KEYBOARD_CONTROL_SELECTOR))
    })
}

export function createMuseumJumpState() {
    return {
        height: 0,
        velocity: 0,
        grounded: true,
        pressed: false,
        requested: false,
        landingTime: MUSEUM_JUMP.landingDuration,
        // Seconds into the wind-up, or null when not winding up.
        windupTime: null,
        tookOff: false,
        landed: false,
    }
}

// 0..1 through the wind-up before take-off (0 when not winding up).
export function museumJumpWindup(state) {
    return state.windupTime == null ? 0 : Math.min(1, state.windupTime / MUSEUM_JUMP.windup)
}

export function resetMuseumJump(state) {
    Object.assign(state, createMuseumJumpState())
}

export function pressMuseumJump(state) {
    if (state.pressed) return
    state.pressed = true
    // An airborne press (or one during the wind-up) is consumed immediately,
    // never buffered into an unwanted second jump on landing. A held key also
    // needs a fresh release.
    if (state.grounded && state.windupTime == null) state.requested = true
}

export function releaseMuseumJump(state) {
    state.pressed = false
}

// Mutates one persistent controller state; no allocations or physics loop are
// needed in the render path. Exact ballistic integration keeps the arc equal
// at 30, 60 and 144 Hz, including the time left after contact with the floor.
export function advanceMuseumJump(state, delta) {
    state.tookOff = false
    state.landed = false
    if (!Number.isFinite(delta) || delta <= 0) return
    state.landingTime = Math.min(MUSEUM_JUMP.landingDuration, state.landingTime + delta)
    if (state.requested) {
        state.requested = false
        if (state.grounded && state.windupTime == null) state.windupTime = 0
    }
    if (state.windupTime != null) {
        state.windupTime += delta
        if (state.windupTime < MUSEUM_JUMP.windup) return
        // Leave the floor partway through this step: fly the rest of it.
        delta = state.windupTime - MUSEUM_JUMP.windup
        state.windupTime = null
        state.grounded = false
        state.velocity = TAKEOFF_SPEED
        state.landingTime = MUSEUM_JUMP.landingDuration
        state.tookOff = true
        if (delta <= 0) return
    }
    if (state.grounded) return
    const nextHeight = state.height + (state.velocity * delta) - (0.5 * MUSEUM_JUMP.gravity * delta * delta)
    if (nextHeight > 0) {
        state.height = nextHeight
        state.velocity -= MUSEUM_JUMP.gravity * delta
        return
    }
    const impactTime = (state.velocity + Math.sqrt(
        (state.velocity * state.velocity) + (2 * MUSEUM_JUMP.gravity * state.height),
    )) / MUSEUM_JUMP.gravity
    state.height = 0
    state.velocity = 0
    state.grounded = true
    state.landed = true
    state.landingTime = Math.min(MUSEUM_JUMP.landingDuration, Math.max(0, delta - impactTime))
}

export function museumLandingOffset(state, motionStrength = 1) {
    if (!state.grounded || motionStrength <= 0) return 0
    // The eyes sink with the wind-up and are rising again as the feet leave.
    if (state.windupTime != null) return -MUSEUM_JUMP.windupDip * Math.sin(museumJumpWindup(state) * Math.PI * 0.8) * motionStrength
    const progress = Math.min(1, state.landingTime / MUSEUM_JUMP.landingDuration)
    return -MUSEUM_JUMP.landingCompression * Math.sin(progress * Math.PI) * (1 - progress) * motionStrength
}

export const MUSEUM_JUMP_AIR_TIME = 2 * TAKEOFF_SPEED / MUSEUM_JUMP.gravity

// Another visitor's jump arrives as a few height samples a second, which
// draw a jagged arc and no wind-up. Replay it from its rising edge instead:
// the same wind-up and exact arc as the player's own, one wind-up later.
export function createMuseumJumpReplay() {
    return { height: 0, windup: 0, airborne: false, time: null, pending: false, rising: false }
}

export function advanceMuseumJumpReplay(replay, height, delta) {
    const rising = height > 0.01
    if (rising && !replay.rising) {
        if (replay.time == null) replay.time = 0
        else replay.pending = true
    }
    replay.rising = rising
    if (replay.time != null && Number.isFinite(delta) && delta > 0) {
        replay.time += delta
        if (replay.time >= MUSEUM_JUMP.windup + MUSEUM_JUMP_AIR_TIME) {
            replay.time = replay.pending ? 0 : null
            replay.pending = false
        }
    }
    const air = replay.time == null ? -1 : replay.time - MUSEUM_JUMP.windup
    replay.windup = replay.time != null && air < 0 ? replay.time / MUSEUM_JUMP.windup : 0
    replay.airborne = air > 0
    replay.height = air > 0 ? Math.max(0, air * (TAKEOFF_SPEED - 0.5 * MUSEUM_JUMP.gravity * air)) : 0
    return replay
}

// `height` is the latest sample's: a jump already under way is not replayed.
export function resetMuseumJumpReplay(replay, height = 0) {
    return Object.assign(replay, createMuseumJumpReplay(), { rising: height > 0.01 })
}
