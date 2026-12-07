// Things in a room a visitor can use with E (or a tap): a bell to ring, a
// fire to stoke, a button that should not be pressed. Scene components
// register them while their room is the one being walked; the player
// controller asks for the one in front of the camera, the same way it finds
// a painting to step into, and shows its label in the prompt.
//
// A prop: { id, scope, position: [x, y, z], radius, label, use() }. `scope`
// is the world object the prop belongs to (the gallery layout, an album
// wing or a photo room), so props of a hidden world are never offered.
const registry = new Set()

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
