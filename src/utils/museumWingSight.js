import { ALBUM_DOOR_HALF_WIDTH, albumBayAt } from './museumAlbumWing'
import { museumEyes } from './museumEyes'

// What can be seen of an album's far rooms. They stand one behind another,
// with an arch between each and the next, so from any one of them the others
// show only as much as fits through all the arches on the way: a strip of
// floor, benches near the middle, the next arch. Everything beside that is
// behind a wall, and need not be drawn.

const ARCH_TOP = 2.95 + ALBUM_DOOR_HALF_WIDTH
// Leaning about between one look and the next, and the thickness of things.
const SLACK = 0.3
const OPEN = 1e6

export function createMuseumWingSight(wing) {
    const { bays } = wing
    // For either eye: where it stands, and per room the slopes (across and up,
    // per metre along) between which a line of sight gets through to it.
    const views = [0, 1].map(() => ({ x: NaN, y: NaN, z: NaN, home: -1, low: new Float64Array(bays.length), high: new Float64Array(bays.length), top: new Float64Array(bays.length) }))
    let count = 0

    const lookFrom = (eyes) => {
        count = Math.min(eyes.length, views.length)
        for (let index = 0; index < count; index += 1) {
            const { x, y, z } = eyes[index].position
            const view = views[index]
            if (view.x === x && view.y === y && view.z === z) continue
            Object.assign(view, { x, y, z })
            const home = albumBayAt(bays, z)
            const room = bays[home]
            // Not in any of the rooms (a passage, a tool's camera): it may see anything.
            view.home = z > bays[0].front || z < bays.at(-1).back || Math.abs(x) > room.width / 2 ? -1 : home
            for (const way of [-1, 1]) {
                let [low, high, top] = [-OPEN, OPEN, OPEN]
                for (let bay = home; bay >= 0 && bay < bays.length; bay += way) {
                    if (bay !== home) {
                        const away = Math.abs(z - (way > 0 ? bays[bay].front : bays[bay].back))
                        if (away > 0.4) {
                            low = Math.max(low, (-ALBUM_DOOR_HALF_WIDTH - SLACK - x) / away)
                            high = Math.min(high, (ALBUM_DOOR_HALF_WIDTH + SLACK - x) / away)
                            top = Math.min(top, (ARCH_TOP + SLACK - y) / away)
                        }
                    }
                    view.low[bay] = low
                    view.high[bay] = high
                    view.top[bay] = top
                }
            }
        }
    }

    // Whether anything of a box in one of the rooms (all in metres; `under`:
    // its lowest edge) can be seen.
    const sees = (bay, left, right, under, near, far) => {
        for (let index = 0; index < count; index += 1) {
            const { x, y, z, home, low, high, top } = views[index]
            if (home < 0 || bay === home) return true
            if (low[bay] >= high[bay]) continue
            const [a, b] = [Math.max(0, Math.min(Math.abs(z - near), Math.abs(z - far))), Math.max(Math.abs(z - near), Math.abs(z - far))]
            const from = x + Math.min(low[bay] * a, low[bay] * b)
            const to = x + Math.max(high[bay] * a, high[bay] * b)
            if (right < from || left > to) continue
            if (under > y + Math.max(top[bay] * a, top[bay] * b)) continue
            return true
        }
        return count === 0
    }
    // Any of a room at all: its floor in the middle.
    const reaches = bay => {
        for (let index = 0; index < count; index += 1) if (views[index].home < 0 || views[index].low[bay] < views[index].high[bay]) return true
        return count === 0
    }
    // A thing standing at x, z, reaching `rx` and `rz` about it, `under` metres up.
    const hides = place => {
        const { x, z, rx = 1, rz = 1, under = 0 } = place
        place.bay ??= albumBayAt(bays, z)
        return !sees(place.bay, x - rx, x + rx, under, z + rz, z - rz)
    }
    // Until everything has been drawn once (`shut` false) nothing is left out.
    const sight = { shut: false, look: camera => { if (sight.shut) lookFrom(museumEyes(camera)); else count = 0 }, lookFrom, sees, reaches, hides }
    return sight
}
