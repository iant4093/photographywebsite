import * as THREE from 'three'

// The Starlight Drive-In's plan, shared by its room definition (the solid
// obstacles in museumPhotoRooms.js) and the theme that builds it. World
// metres: the lot runs from the entrance fence (z 0) to the screen (z -42.4).
//
//   - The screen stands at the front; three rows of bays curve in shallow arcs
//     about a point behind it, so every car faces the picture.
//   - A speaker post stands between each pair of neighbouring bays.
//   - The snack bar and projection booth are one building at the back middle,
//     facing the screen: the exit portal is its door, the visitor arrives on
//     its forecourt with the screen straight ahead.
//   - The road comes in on the left, past the ticket booth and through a gap
//     in the fence; the lane runs down the left side to the rows.

const ARC_Z = -74
export const DRIVE_IN_ARC_Z = ARC_Z
export const DRIVE_IN_ROWS = [45, 53, 61]
export const DRIVE_IN_BAY_XS = [-10.5, -7, -3.5, 0, 3.5, 7, 10.5]
export const DRIVE_IN_CAR = { width: 2.1, length: 4.6 }

// A bay (or any point of a row) by its x: on the row's arc, facing the arc's centre.
export function driveInBay(row, x) {
    const radius = DRIVE_IN_ROWS[row]
    const angle = Math.asin(x / radius)
    return { x, z: ARC_Z + radius * Math.cos(angle), rotationY: angle, row }
}

// A point of an arc of `radius` about the rows' centre, by its x: [x, z, angle].
export function driveInArcPoint(radius, x) {
    const angle = Math.asin(x / radius)
    return [x, ARC_Z + radius * Math.cos(angle), angle]
}

// A point at `radius` and `angle` about the arc's centre.
const onArc = (radius, angle) => ({ x: radius * Math.sin(angle), z: ARC_Z + radius * Math.cos(angle), rotationY: angle })

// The cars parked tonight: the middle of the two back rows is left free, a
// walk straight from the forecourt to the screen.
const PARKED = [[0, -7], [0, -3.5], [0, 3.5], [0, 10.5], [1, -10.5], [1, -3.5], [1, 7], [2, -7], [2, 3.5], [2, 7]]
export const DRIVE_IN_CARS = PARKED.map(([row, x]) => driveInBay(row, x))

// The latecomer's bay: the back row's end, nearest the lane.
export const DRIVE_IN_ARRIVAL_BAY = driveInBay(2, -10.5)

// Speaker posts between neighbouring bays, a little ahead of the cars' middles (by the front doors).
export const DRIVE_IN_SPEAKERS = DRIVE_IN_ROWS.flatMap((radius, row) => DRIVE_IN_BAY_XS.slice(1).map((x, index) => {
    const a = Math.asin(DRIVE_IN_BAY_XS[index] / radius)
    const b = Math.asin(x / radius)
    return { ...onArc(radius - 0.5, (a + b) / 2), row }
}))

// The building at the back: the projection tower in the middle (the exit
// portal at its door), the snack bar to its right and the restrooms to its
// left, all fronting z 0. Frames turn half round, so their own +z faces the lot.
export const DRIVE_IN_BUILDING = {
    tower: { position: [0, 0, 2.3], rotationY: Math.PI, width: 6.2, depth: 4.6 },
    stand: { position: [6.6, 0, 2.3], rotationY: Math.PI },
    restrooms: { position: [-5.6, 0, 2.3], rotationY: Math.PI, width: 5, depth: 4.6 },
    left: -8.1,
    right: 10.1,
}
// The tower, in its frame: the ground floor (front at z 2.3, walls to 3.8,
// roof slab to 3.96) and the projection booth on it (4.4 by 3.4, its front
// at z 1.9, walls to 6.56, roof to 6.7), its port to the screen at y 5.2.
export const DRIVE_IN_TOWER = { front: 2.3, ground: 3.8, roof: 3.96, booth: { width: 4.4, depth: 3.4, front: 1.9, top: 6.56, roof: 6.7 }, port: 5.2 }

// The entrance: the lane's centre, the gap in the fence and the ticket booth beside it (window to the lane).
export const DRIVE_IN_GATE = { x: -15, half: 2.6, fenceZ: 0.6 }
export const DRIVE_IN_BOOTH = { position: [-18.6, 0, -2.6], rotationY: Math.PI / 2 }
// The marquee by the road, outside the fence, turned to the lot.
export const DRIVE_IN_MARQUEE = { position: [-23.6, 0, 3.4], rotationY: 2.2, posts: 3.25 }

// Lamp posts along the lanes ([x, z, the way the arm points]), the picnic
// tables ([x, z, turn]), the bins, the string-light poles, and folks' things in the empty bays.
export const DRIVE_IN_LAMPS = [[-19, -9, 0], [-19, -24, 0], [19, -12, Math.PI], [19, -26, Math.PI], [-13.5, -37, 0], [13.5, -37, Math.PI]]
export const DRIVE_IN_TABLES = [[13.6, -5.0, 0.35], [14.8, -8.6, -0.2]]
export const DRIVE_IN_BINS = [[11.6, -2.4], [17.6, -10.4], [-9.2, -1.6]]
export const DRIVE_IN_POLES = [[11.4, -8.8], [17.4, -4.4]]
export const DRIVE_IN_CHAIRS = [[-4.1, -13.3], [-2.9, -13.3], [9.9, -13.0]]
export const DRIVE_IN_COOLERS = [[-3.5, -11.7, '#c8352e'], [11.3, -12.1, '#2f6fbf']]
export const DRIVE_IN_BLANKET = { x: 10.6, z: -14.8, rotationY: driveInBay(2, 10.5).rotationY, width: 2.4, depth: 1.8 }

// The latecomer's way in: down the road, through the gate, down the lane
// and into its bay, nose first. Centre-line points ([x, z]).
export const DRIVE_IN_ARRIVAL_ROUTE = (() => {
    const bay = DRIVE_IN_ARRIVAL_BAY
    const ahead = [-Math.sin(bay.rotationY), -Math.cos(bay.rotationY)]
    const back = distance => [bay.x - ahead[0] * distance, bay.z - ahead[1] * distance]
    return [[-15, 40], [-15, 12], [-15, -1.2], [-14.5, -4.6], [-12.4, -7.6], back(4.6), back(2.4), [bay.x, bay.z]]
})()

export function driveInArrivalCurve() {
    return new THREE.CatmullRomCurve3(DRIVE_IN_ARRIVAL_ROUTE.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal')
}

// The arriving car's footprint (a little longer than the parked ones' boxes: bumpers and overriders).
export const DRIVE_IN_MOVING = { width: 2.1, length: 4.9 }

// Obstacle boxes, as museumPhotoRooms' `box` makes them.
const solid = (x, z, width, depth, rotationY = 0, height = 1.2, extra = {}) => ({ position: [x, height / 2, z], size: [width, height, depth], rotationY, ...extra })

export function driveInObstacles() {
    const [boothX, , boothZ] = DRIVE_IN_BOOTH.position
    return [
        // Parked cars (the theme builds one at each), their speaker posts, the screen's legs.
        ...DRIVE_IN_CARS.map(car => solid(car.x, car.z, DRIVE_IN_CAR.width, DRIVE_IN_CAR.length, car.rotationY, 1.2, { car: true })),
        ...DRIVE_IN_SPEAKERS.map(post => solid(post.x, post.z, 0.7, 0.3, post.rotationY, 1.2, { speaker: true })),
        ...[-7.5, 7.5].map(x => solid(x, -42.4, 1.2, 1.4)),
        // Lamp posts, picnic tables, bins and the string-light poles.
        ...DRIVE_IN_LAMPS.map(([x, z]) => solid(x, z, 0.5, 0.5, 0, 6)),
        ...DRIVE_IN_TABLES.map(([x, z, turn]) => solid(x, z, 2, 1.7, turn)),
        ...DRIVE_IN_BINS.map(([x, z]) => solid(x, z, 0.6, 0.6)),
        ...DRIVE_IN_POLES.map(([x, z]) => solid(x, z, 0.4, 0.4, 0, 4.4)),
        // The ticket booth (its pay ledge and awning reach out to the lane).
        solid(boothX + 0.1, boothZ, 2.2, 2.1, 0, 2.6),
        // The building's front: counters, sills and the fountain stand out from its walls.
        solid((DRIVE_IN_BUILDING.left + DRIVE_IN_BUILDING.right) / 2, -0.25, DRIVE_IN_BUILDING.right - DRIVE_IN_BUILDING.left, 0.5, 0, 3),
        // Camp chairs and coolers in the empty bays.
        ...DRIVE_IN_CHAIRS.map(([x, z]) => solid(x, z, 0.6, 0.6, 0, 0.9)),
        ...DRIVE_IN_COOLERS.map(([x, z]) => solid(x, z, 0.7, 0.5, 0, 0.45)),
        // The latecomer, while it drives in and once it has parked. Until then
        // it waits, no size at all, inside a leg of the screen (the theme moves it).
        solid(-7.5, -42.4, 0, 0, 0, 1.4, { moving: 'drive-in-arrival' }),
    ]
}

// Things outside the walkable lot the latecomer must also miss ([x, z, width, depth, rotationY]).
export function driveInScenery() {
    const { x, half, fenceZ } = DRIVE_IN_GATE
    const [mx, , mz] = DRIVE_IN_MARQUEE.position
    const along = [Math.cos(DRIVE_IN_MARQUEE.rotationY), -Math.sin(DRIVE_IN_MARQUEE.rotationY)]
    return [
        // The fence either side of the gap (to the building and the corner), and the gate's posts.
        [(-20.4 + x - half) / 2, fenceZ, x - half + 20.4, 0.12, 0],
        [(x + half + DRIVE_IN_BUILDING.left) / 2, fenceZ, DRIVE_IN_BUILDING.left - x - half, 0.12, 0],
        [x - 2.4, fenceZ, 0.5, 0.5, 0], [x + 2.4, fenceZ, 0.5, 0.5, 0],
        // The building.
        [(DRIVE_IN_BUILDING.left + DRIVE_IN_BUILDING.right) / 2, 2.3, DRIVE_IN_BUILDING.right - DRIVE_IN_BUILDING.left, 4.6, 0],
        // The marquee's posts.
        ...[-1, 1].map(side => [mx + along[0] * side * DRIVE_IN_MARQUEE.posts, mz + along[1] * side * DRIVE_IN_MARQUEE.posts, 0.8, 0.8, DRIVE_IN_MARQUEE.rotationY]),
    ]
}

// Do two turned boxes ({ x, z, width, depth, rotationY }) overlap, with `margin` round the first?
// Separating axes: each box's two edge directions.
export function driveInBoxesOverlap(a, b, margin = 0) {
    const axes = [a.rotationY, b.rotationY].flatMap(angle => [[Math.cos(angle), -Math.sin(angle)], [Math.sin(angle), Math.cos(angle)]])
    const half = (box, extra) => [box.width / 2 + extra, box.depth / 2 + extra]
    const reach = (box, [ax, az], extra) => {
        const [hw, hd] = half(box, extra)
        const ux = [Math.cos(box.rotationY), -Math.sin(box.rotationY)]
        const uz = [Math.sin(box.rotationY), Math.cos(box.rotationY)]
        return hw * Math.abs(ux[0] * ax + ux[1] * az) + hd * Math.abs(uz[0] * ax + uz[1] * az)
    }
    return axes.every(axis => {
        const gap = Math.abs((b.x - a.x) * axis[0] + (b.z - a.z) * axis[1])
        return gap < reach(a, axis, margin) + reach(b, axis, 0)
    })
}

// A one-line sign's text, fitted: the largest size up to `size` that fits
// `width`, never below `min`; past that it is squeezed across (`squeeze` < 1).
// `measure(size)` is the text's width at that size.
export function fitSignLine(measure, width, size, min) {
    let at = size
    while (at > min && measure(at) > width) at = Math.max(min, at - 2)
    const wide = measure(at)
    return { size: at, squeeze: wide > width ? width / wide : 1 }
}
