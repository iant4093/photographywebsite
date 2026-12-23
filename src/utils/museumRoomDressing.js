import { albumBayDye } from './museumAlbumWing'
import { MUSEUM_DIMENSIONS } from './museumLayout'

// What hangs on the walls besides the pictures: tapestries where a wall is
// bare, lamps either side of a room's name and of its doorway, and (in season)
// garlands. Positions only, all above head height or flat to the wall, so
// nothing here stands in anyone's way. `facing` turns +z out from the wall.

const { hallHalfWidth, hallWallThickness, firstBayZ, baySpacing, lobbyFrontZ, roomWallThickness } = MUSEUM_DIMENSIONS
export const MUSEUM_TAPESTRY = Object.freeze({ width: 2.14, height: 2.62, hallTop: 5.32, roomTop: 4.3 })
const HALL_FACE = hallHalfWidth - hallWallThickness / 2 - 0.022
const ROOM_FACE = roomWallThickness / 2 + 0.02
// The doorway signs over the arches, and a hand's breadth.
const SIGN_HALF = 2.12
export const GARLAND_HEIGHT = Object.freeze({ hall: 5.8, room: 4.72 })

export function museumRoomWallDressing(room) {
    const half = room.width / 2
    const end = -room.side * Math.PI / 2
    const [outer, entrance] = [room.outerX - room.side * ROOM_FACE, room.side * (hallHalfWidth + hallWallThickness / 2 + 0.01)]
    const reach = Math.min(half - 0.95, 3.95)
    const lamp = (x, z, nx) => ({ x, z: room.centerZ + z, normal: [nx, 0] })
    const sconces = [-1, 1].flatMap(way => [lamp(outer, way * reach, -room.side), lamp(entrance, way * Math.min(half - 1.02, 3.72), room.side)])
    // A stretch of side wall that faces a picture but has none of its own.
    const bare = [-1, 1].flatMap(way => {
        const hung = room.paintings.filter(({ position }) => Math.sign(position[2] - room.centerZ) === way).map(({ position }) => position[0])
        return room.paintings.map(({ position }) => position[0]).filter(x => !hung.some(at => Math.abs(at - x) < 1)).map(x => ({ x, way }))
    })
    const seed = [...room.id].reduce((total, character) => total + character.charCodeAt(0), 0)
    const tapestries = bare.map(({ x, way }, index) => ({ position: [x, MUSEUM_TAPESTRY.roomTop, room.centerZ + way * (half - ROOM_FACE)], facing: way < 0 ? 0 : Math.PI, design: (seed + index) % 4 }))
    const inset = half - ROOM_FACE - 0.1
    const [near, far] = [room.side * (hallHalfWidth + 0.5), room.outerX - room.side * 0.42]
    const swags = [
        ...[-1, 1].map(way => ({ from: [near, GARLAND_HEIGHT.room, room.centerZ + way * inset], to: [far, 0, room.centerZ + way * inset], facing: way < 0 ? 0 : Math.PI })),
        { from: [outer - room.side * 0.02, GARLAND_HEIGHT.room, room.centerZ - half + 0.42], to: [outer - room.side * 0.02, 0, room.centerZ + half - 0.42], facing: end },
    ]
    const wreaths = [-1, 1].map(way => ({ position: [entrance, 4.86, room.centerZ + way * Math.min(half - 1.02, 3.72)], facing: -end }))
    // A painted frieze between the picture rail and the crown, round three walls.
    const [low, high] = [4.77, 5.53]
    const length = Math.abs(room.outerX - room.side * ROOM_FACE - entrance)
    const middle = (room.outerX - room.side * ROOM_FACE + entrance) / 2
    const friezes = [
        ...[-1, 1].map(way => ({ position: [middle, (low + high) / 2, room.centerZ + way * (half - ROOM_FACE - 0.006)], facing: way < 0 ? 0 : Math.PI, length, height: high - low })),
        { position: [outer - room.side * 0.006, (low + high) / 2, room.centerZ], facing: end, length: (half - ROOM_FACE) * 2, height: high - low },
    ]
    return { sconces, tapestries, swags, wreaths, friezes }
}

export function museumHallWallDressing(layout) {
    const bays = Math.max(1, Math.ceil(layout.rooms.length / 2))
    const front = firstBayZ + baySpacing / 2 + 0.7
    // The lobby's long walls: a hanging by the way in, and a pair of lamps about the clock and the mirror.
    const middle = (layout.dressing?.lobbyPlants?.[0]?.position[2] ?? 11.1) - 2.25
    const tapestries = [-1, 1].map(side => ({ position: [side * HALL_FACE, MUSEUM_TAPESTRY.hallTop, 4.1], facing: -side * Math.PI / 2, design: side < 0 ? 0 : 1 }))
    const lamps = [-1, 1].flatMap(side => [-1.9, 1.9].map(way => ({ side, z: middle + way })))
    const arches = []
    const swags = []
    for (const side of [-1, 1]) {
        const facing = -side * Math.PI / 2
        const at = (y, z, out = 0) => [side * (HALL_FACE - out), y, z]
        let from = front
        for (let bay = 0; bay < bays; bay += 1) {
            const z = firstBayZ - bay * baySpacing
            // Between the doorway and the lamp at the bay's edge, on both sides of it.
            for (const way of [1, -1]) tapestries.push({ position: at(MUSEUM_TAPESTRY.hallTop, z + way * 5.05), facing, design: (bay * 2 + (way < 0 ? 1 : 0) + (side < 0 ? 2 : 0)) % 4 })
            if (!layout.rooms.some(room => room.bay === bay && room.side === side)) continue
            arches.push({ position: at(0, z, 0.33), facing })
            swags.push({ from: at(GARLAND_HEIGHT.hall, from, 0.06), to: at(0, z + SIGN_HALF, 0.06), facing })
            from = z - SIGN_HALF
        }
        swags.push({ from: at(GARLAND_HEIGHT.hall, from, 0.06), to: at(0, layout.hallBackZ + 0.45, 0.06), facing })
    }
    // Big paper stars hang down the middle, between the chandeliers.
    const stars = Array.from({ length: bays + 1 }, (_, bay) => (bay ? firstBayZ + baySpacing / 2 - bay * baySpacing : (lobbyFrontZ + firstBayZ * 3) / 4))
        .map(z => [0, 6.62, z]).filter(([, , z]) => z > layout.hallBackZ + 14)
    // And round windows in the crown of the vault, a coffer along from each star (clear of the ribs).
    const oculi = stars.map(([x, y, z], bay) => [x, y, bay ? z + 1.72 : -0.4])
    return { tapestries, lamps, arches, swags, stars, oculi }
}

// Lamps either side of every arch between an album's bays, on both faces of the wall.
export function museumWingLamps(bays, wing) {
    return bays.flatMap(bay => {
        const index = wing.bays.indexOf(bay)
        const previous = wing.bays[index - 1]
        const dye = at => albumBayDye(at, wing.bays.length)
        // Either side of the way back to the gallery, at both ends.
        const end = (z, out) => [-1, 1].map(side => ({ x: side * (bay.width / 2 - 0.72), z, normal: [0, out], spread: 0.55, dye: dye(index) }))
        const ends = [...(index ? [] : end(bay.front - 0.01, -1)), ...(index === wing.bays.length - 1 ? end(bay.back + 0.01, 1) : [])]
        if (!previous) return ends
        return [...ends, ...[[previous, 1], [bay, -1]].flatMap(([{ width }, out]) => [-1, 1].map(side => (
            { x: side * Math.min((2.3 + width / 2) / 2, 3.3), z: bay.front + out * 0.13, normal: [0, out], spread: Math.min(1, (width / 2 - 2.3) / 1.9), dye: dye(out > 0 ? index - 1 : index) })))]
    })
}
