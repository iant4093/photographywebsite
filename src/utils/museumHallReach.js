import { museumEyes } from './museumEyes'
import { museumTouch } from './museumLayers'

// How far things are drawn. The gallery's own dusk (its fog) is complete 120 m
// ahead of the eye: whatever lies wholly beyond that has exactly the colour
// behind it, so leaving it out cannot be seen, however fast someone rides
// toward it. The dusk is measured straight ahead, not round about, so what is
// left out follows the way the camera faces.
export const MUSEUM_DUSK = 120
const BEYOND = { along: 0, reach: Infinity }

// How far along an axis (0 = x, 2 = z) anything can still be seen from this
// camera, for things up to `aside` metres off the axis through `middle`.
// Returns a shared { along, reach }: hidden is |place - along| - half > reach.
export function museumDuskReach(camera, axis = 2, middle = 0, aside = 5.2) {
    const across = 2 - axis
    BEYOND.along = camera.matrixWorld.elements[12 + axis]
    BEYOND.reach = 0
    for (const eye of museumEyes(camera)) {
        const world = eye.matrixWorld.elements
        const ahead = Math.abs(world[8 + axis])
        const side = Math.abs(world[12 + across] - middle) + aside
        const reach = ahead < 0.05 ? Infinity : (MUSEUM_DUSK + 1 + side * Math.abs(world[8 + across]) + 8 * Math.abs(world[9])) / ahead
        BEYOND.reach = Math.max(BEYOND.reach, reach + Math.abs(world[12 + axis] - BEYOND.along))
    }
    return BEYOND
}

// The same for things standing about the hall (`rz`: half their length along
// it), in the shape createMuseumWingSight has for an album's rooms.
export const MUSEUM_HALL_SIGHT = {
    along: 0, reach: Infinity,
    look(camera) { ({ along: this.along, reach: this.reach } = museumDuskReach(camera)) },
    hides({ z, rz = 1 }) { return Math.abs(z - this.along) - rz > this.reach },
}

// Whether a box lies wholly behind the eye. (The frustum's own test goes by the
// ball round a thing, which for something wide and flat behind you reaches far
// in front of you.)
export function museumIsBehind(camera, { min, max }) {
    return museumEyes(camera).every(({ matrixWorld: { elements: world } }) => {
        let ahead = 0
        for (const [axis, low, high] of [[0, min.x, max.x], [1, min.y, max.y], [2, min.z, max.z]]) {
            const facing = -world[8 + axis]
            ahead += facing * ((facing > 0 ? high : low) - world[12 + axis])
        }
        return ahead < 0
    })
}

// A doorway seen along the hall from here on is a sliver a few pixels wide.
export const museumPlainDoorReach = () => (museumTouch() ? 26 : 42)

// Puts a long surface's triangles in order along one axis (0 = x, 2 = z), so
// that the stretch within reach is one run of its index. Returns a function
// that shows only what is within `reach` of a place along the axis (in the
// geometry's own frame).
export function museumStretch(geometry, axis) {
    const index = geometry.getIndex()
    const corners = index.array
    const at = geometry.getAttribute('position').array
    const count = index.count / 3
    const from = new Float32Array(count)
    let longest = 0
    let ordered = true
    for (let triangle = 0; triangle < count; triangle += 1) {
        const [a, b, c] = [at[corners[triangle * 3] * 3 + axis], at[corners[triangle * 3 + 1] * 3 + axis], at[corners[triangle * 3 + 2] * 3 + axis]]
        from[triangle] = Math.min(a, b, c)
        longest = Math.max(longest, Math.max(a, b, c) - from[triangle])
        ordered &&= triangle === 0 || from[triangle] >= from[triangle - 1]
    }
    if (!ordered) {
        const order = Uint32Array.from({ length: count }, (_, triangle) => triangle).sort((a, b) => from[a] - from[b])
        const sorted = new corners.constructor(corners.length)
        for (let place = 0; place < count; place += 1) for (let corner = 0; corner < 3; corner += 1) sorted[place * 3 + corner] = corners[order[place] * 3 + corner]
        corners.set(sorted)
        index.needsUpdate = true
    }
    const starts = from.slice().sort()
    // The first triangle that begins at or after `value`.
    const seek = (value) => {
        let [low, high] = [0, count]
        while (low < high) {
            const middle = (low + high) >> 1
            if (starts[middle] < value) low = middle + 1
            else high = middle
        }
        return low
    }
    return (place, reach) => {
        const first = seek(place - reach - longest)
        geometry.setDrawRange(first * 3, (seek(place + reach) - first) * 3)
    }
}
