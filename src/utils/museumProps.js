// Things in a room a visitor can use with E (or a tap): a bell to ring, a
// fire to stoke, a button that should not be pressed. Scene components
// register them while their room is the one being walked; the player
// controller asks for the one in front of the camera, the same way it finds
// a painting to step into, and shows its label in the prompt.
//
// A prop: { id, scope, position: [x, y, z], radius, label, use(), receive(event) }.
// `scope` is the world object the prop belongs to (the gallery layout, an
// album wing or a photo room), so props of a hidden world are never offered.
//
// Shared rooms: use() tells the relay (set by the multiplayer room), and
// another visitor's use arrives through receiveMuseumProp as
// receive({ remote: true, state?, restore? }). `state` is a small integer for
// props that stay changed (a lantern out); `restore` means it is the state
// the prop was left in before this visitor arrived, to be shown quietly.
const registry = new Set()
// Browser checks find props (where they stand, what they offer) through this.
if (import.meta.env?.DEV && typeof window !== 'undefined') window.__museumProps = registry
let relay = null
// Last known state of lasting props, per world, so a prop whose scene mounts
// after the news (a photo room still loading) starts as it was left.
const remembered = new WeakMap()

function remember(scope, id, state) {
    if (!scope || !Number.isSafeInteger(state)) return
    let states = remembered.get(scope)
    if (!states) remembered.set(scope, states = new Map())
    states.set(id, state)
}

export function rememberedMuseumPropState(scope, id) {
    return scope ? remembered.get(scope)?.get(id) : undefined
}

// relay(scope, id, state?) is called whenever this visitor uses a prop.
export function setMuseumPropRelay(next) {
    relay = next
    return () => { if (relay === next) relay = null }
}

export function relayMuseumProp(scope, id, state) {
    remember(scope, id, state)
    relay?.(scope, id, Number.isSafeInteger(state) ? state : undefined)
}

export function receiveMuseumProp(scope, id, { state, restore = false } = {}) {
    remember(scope, id, state)
    for (const prop of registry) {
        if (prop.scope === scope && prop.id === id) prop.receive?.({ remote: true, ...(Number.isSafeInteger(state) ? { state } : {}), restore })
    }
}

export function registerMuseumProp(prop) {
    registry.add(prop)
    return () => { registry.delete(prop) }
}

export function museumPropsIn(scope) {
    return [...registry].filter(prop => prop.scope === scope)
}

// The prop the visitor is looking at within reach, or null. Bigger props
// can be aimed at from further off centre. The result is a fresh snapshot,
// so a prop whose label changed (Open / Close) reads as a new focus.
export function focusedMuseumProp(scope, position, direction, reach = 2.6) {
    let best = null
    let bestScore = Number.POSITIVE_INFINITY
    for (const prop of registry) {
        if (prop.scope !== scope || !prop.label) continue
        const dx = prop.position[0] - position.x
        const dy = prop.position[1] - position.y
        const dz = prop.position[2] - position.z
        const radius = prop.radius ?? 0.3
        const distance = Math.hypot(dx, dy, dz)
        if (distance > reach + radius) continue
        const alignment = distance > 1e-6 ? (direction.x * dx + direction.y * dy + direction.z * dz) / distance : 1
        const angle = Math.acos(Math.min(1, Math.max(-1, alignment)))
        const allowance = Math.atan2(radius, Math.max(distance, 0.1)) + 0.22
        if (angle > allowance) continue
        const score = distance + angle * 4
        if (score < bestScore) {
            bestScore = score
            best = prop
        }
    }
    return best ? { kind: 'prop', id: best.id, label: best.label, use: best.use } : null
}
