import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { paintedTexture, seeded, signTexture } from '../kit'
import { box, cylinder, partsBuilder, roundedBox, sphere, torus, transform } from './DriveInRooftopParts'
import { detailed } from './surfaceDetail'

// The rooms behind the Starlight's windows, seen from the lot: the snack
// bar's kitchen (a back counter with the hot-dog roller, popcorn warmer and
// soda fountain, shelves of candy, menu boards, pendant lamps) and the
// ticket booth's clutter. No lights are added: each is lit by its lamps
// baked into the vertex colours, so it draws in one or two calls.

// Bakes lamp light into a merged part set's vertex colours: a warm fill,
// each lamp's fall-off and facing, and a little darkening near the floor.
// The snack stand's serving windows, and the folks' chairs and coolers in the empty bays (placed in the lot's plan).
export const STAND_WINDOWS = [-2, 0, 2]
export { DRIVE_IN_CHAIRS as CHAIRS, DRIVE_IN_COOLERS as COOLERS } from '../../../../utils/museumDriveInLot'

// The awning's red and cream stripes (sun-faded unevenly, a little grime in
// the weave), and the black and white checker band under the roofs' eaves:
// glazed tiles, each a touch off its neighbour's tone, in grey grout.
export const awningTexture = (repeat = [3, 1]) => paintedTexture('drivein-awning-2', 256, (context, size, random) => {
    for (let index = 0; index < 8; index += 1) {
        context.fillStyle = index % 2 ? '#f4efe4' : '#c4252e'
        context.fillRect(index * 32, 0, 32, 256)
    }
    // Fading and grime, soft and wide, then the weave's fine cross lines.
    for (let index = 0; index < 26; index += 1) {
        const x = random() * size
        const y = random() * size
        const r = 20 + random() * 50
        const gradient = context.createRadialGradient(x, y, 0, x, y, r)
        gradient.addColorStop(0, random() < 0.6 ? 'rgba(255,240,226,0.16)' : 'rgba(60,40,30,0.14)')
        gradient.addColorStop(1, 'rgba(0,0,0,0)')
        context.fillStyle = gradient
        context.fillRect(x - r, y - r, r * 2, r * 2)
    }
    context.fillStyle = 'rgba(0,0,0,0.07)'
    for (let line = 0; line < size; line += 2) context.fillRect(0, line, size, 1)
    context.fillStyle = 'rgba(255,255,255,0.05)'
    for (let line = 1; line < size; line += 3) context.fillRect(line, 0, 1, size)
}, { repeat })
export const checkerTexture = () => paintedTexture('drivein-checker-2', 256, (context, size, random) => {
    context.fillStyle = '#7d7a72'
    context.fillRect(0, 0, size, size)
    const w = size / 8
    const h = size / 2
    for (let x = 0; x < 8; x += 1) for (let y = 0; y < 2; y += 1) {
        const light = (x + y) % 2
        const tone = (light ? 236 : 24) + (random() - 0.5) * (light ? 16 : 12)
        const glaze = context.createLinearGradient(0, y * h, 0, y * h + h)
        glaze.addColorStop(0, `rgb(${tone + 6},${tone + 4},${tone})`)
        glaze.addColorStop(1, `rgb(${tone - 8},${tone - 9},${tone - 12})`)
        context.fillStyle = glaze
        context.fillRect(x * w + 1.5, y * h + 1.5, w - 3, h - 3)
        // Crazing in the glaze of the pale tiles.
        if (light) {
            context.strokeStyle = 'rgba(120,112,100,0.22)'
            context.lineWidth = 0.6
            context.beginPath()
            for (let crack = 0; crack < 3; crack += 1) {
                let cx = x * w + 2 + random() * (w - 4)
                let cy = y * h + 2 + random() * (h - 4)
                context.moveTo(cx, cy)
                for (let step = 0; step < 4; step += 1) {
                    cx = Math.min(x * w + w - 2, Math.max(x * w + 2, cx + (random() - 0.5) * 12))
                    cy = Math.min(y * h + h - 2, Math.max(y * h + 2, cy + (random() - 0.5) * 16))
                    context.lineTo(cx, cy)
                }
            }
            context.stroke()
        }
    }
    // Grime settled along the bottom edge of each row.
    for (let y = 0; y < 2; y += 1) {
        const grime = context.createLinearGradient(0, y * h + h * 0.6, 0, y * h + h)
        grime.addColorStop(0, 'rgba(50,42,30,0)')
        grime.addColorStop(1, 'rgba(50,42,30,0.22)')
        context.fillStyle = grime
        context.fillRect(0, y * h + h * 0.6, size, h * 0.4)
    }
}, { repeat: [14, 1] })

// Glazed tile: glossy, with a few scuffs in the shine (a fresh material per
// use, so a room's disposing it leaves the others alone).
export const tileMaterial = () => detailed('plastic', { map: checkerTexture(), roughness: 0.3 }, { tile: 0.5 })
// Awning canvas: the weave's grain, a little more grime than cloth indoors.
export const CANVAS = { tile: 0.2, stain: ['#3a2a22', 0.25] }

export function bake(geometry, lamps, { ambient = 0.42, floor = 0.3, warm = [1, 0.86, 0.66] } = {}) {
    const position = geometry.getAttribute('position')
    const normal = geometry.getAttribute('normal')
    const colour = geometry.getAttribute('color')
    const p = new THREE.Vector3()
    const n = new THREE.Vector3()
    const l = new THREE.Vector3()
    for (let index = 0; index < position.count; index += 1) {
        p.fromBufferAttribute(position, index)
        n.fromBufferAttribute(normal, index)
        let light = ambient * (0.75 + 0.25 * Math.max(0, n.y)) * THREE.MathUtils.smoothstep(p.y, floor, floor + 1.1) * 0.6 + ambient * 0.4
        for (const [x, y, z, power] of lamps) {
            l.set(x - p.x, y - p.y, z - p.z)
            const distance = l.length()
            light += power * (0.3 + 0.7 * Math.max(0, n.dot(l.normalize()))) / (1 + distance * distance * 1.4)
        }
        for (let axis = 0; axis < 3; axis += 1) colour.setComponent(index, axis, colour.getComponent(index, axis) * Math.min(1.6, light * warm[axis]))
    }
    colour.needsUpdate = true
    return geometry
}

// ------------------------------------------------------------ snack bar

// A box cut into ~20 cm cells, so the baked lamp light can fall off across it.
const slab = (width, height, depth) => new THREE.BoxGeometry(width, height, depth, Math.ceil(width / 0.2), Math.ceil(height / 0.2), Math.ceil(depth / 0.2))

// The stand's stucco shell, open at the serving windows: its box without the
// front face, and a front wall with the three openings cut through it.
// In the stand's frame (7 by 3.4 by 4.6, the front at z 2.3).
export function standShell(windows) {
    const body = new THREE.BoxGeometry(7, 3.4, 4.6).translate(0, 1.7, 0)
    const index = Array.from(body.index.array)
    const front = body.groups[4]
    index.splice(front.start, front.count)
    body.setIndex(index)
    body.clearGroups()
    const shape = new THREE.Shape([[-3.5, 0], [3.5, 0], [3.5, 3.4], [-3.5, 3.4]].map(([x, y]) => new THREE.Vector2(x, y)))
    for (const x of windows) shape.holes.push(new THREE.Path([[x - 0.75, 1.0], [x - 0.75, 2.1], [x + 0.75, 2.1], [x + 0.75, 1.0]].map(([px, py]) => new THREE.Vector2(px, py))))
    const wall = new THREE.ExtrudeGeometry(shape, { depth: 0.15, bevelEnabled: false }).translate(0, 0, 2.15)
    const uv = wall.getAttribute('uv')
    const at = wall.getAttribute('position')
    for (let vertex = 0; vertex < at.count; vertex += 1) uv.setXY(vertex, (at.getX(vertex) + 3.5) / 7 + (2.3 - at.getZ(vertex)) * 0.2, at.getY(vertex) / 3.4)
    const merged = mergeGeometries([body.toNonIndexed(), wall])
    body.dispose()
    wall.dispose()
    return merged
}

export const menuBoards = () => signTexture('drivein-kitchen-wall', 1024, 512, (context, width, height) => {
    // Cream wall above, a band of red and cream tiles below.
    context.fillStyle = '#efe3c8'
    context.fillRect(0, 0, width, height)
    const tile = 18
    for (let y = height * 0.52; y < height; y += tile) for (let x = 0; x < width; x += tile) {
        context.fillStyle = (Math.floor(x / tile) + Math.floor(y / tile)) % 2 ? '#f3ead6' : '#b8322c'
        context.fillRect(x + 1, y + 1, tile - 2, tile - 2)
    }
    context.fillStyle = '#2e6f73'
    context.fillRect(0, height * 0.5, width, 10)
    // A menu board over each window: dark boards, bright lettering.
    const menus = [
        ['HOT DOGS', [['FRANK', '35¢'], ['CHILI DOG', '45¢'], ['KRAUT', '5¢']]],
        ['POPCORN', [['SMALL', '15¢'], ['LARGE', '25¢'], ['BUTTER', '5¢']]],
        ['DRINKS', [['SODA', '10¢'], ['ROOT BEER', '10¢'], ['MALT', '30¢']]],
    ]
    menus.forEach(([title, items], index) => {
        const cx = width * (0.5 + (index - 1) * 2 / 6.7)
        const w = 200
        context.fillStyle = '#5a3a24'
        context.fillRect(cx - w / 2 - 8, 26, w + 16, 196)
        context.fillStyle = '#1d1c1a'
        context.fillRect(cx - w / 2, 34, w, 180)
        context.fillStyle = '#ffb35c'
        context.font = 'bold 30px "Trebuchet MS", sans-serif'
        context.textAlign = 'center'
        context.fillText(title, cx, 70)
        context.fillRect(cx - w / 2 + 16, 80, w - 32, 2)
        context.font = 'bold 21px "Trebuchet MS", sans-serif'
        items.forEach(([item, price], row) => {
            context.textAlign = 'left'
            context.fillStyle = '#f6ead0'
            context.fillText(item, cx - w / 2 + 16, 116 + row * 34)
            context.textAlign = 'right'
            context.fillStyle = '#ffb35c'
            context.fillText(price, cx + w / 2 - 16, 116 + row * 34)
        })
    })
    // A wall clock between the boards, and a calendar.
    for (const cx of [width * 0.355, width * 0.645]) {
        context.fillStyle = '#2a2a2a'
        context.beginPath(); context.arc(cx, 110, 34, 0, Math.PI * 2); context.fill()
        context.fillStyle = '#fbf6ea'
        context.beginPath(); context.arc(cx, 110, 29, 0, Math.PI * 2); context.fill()
        context.strokeStyle = '#222'
        context.lineWidth = 3
        context.beginPath(); context.moveTo(cx, 110); context.lineTo(cx + 10, 96); context.moveTo(cx, 110); context.lineTo(cx - 3, 132); context.stroke()
    }
    // Grease and age.
    const random = seeded(8)
    for (let index = 0; index < 60; index += 1) {
        context.fillStyle = `rgba(90,60,30,${0.02 + random() * 0.05})`
        context.beginPath(); context.arc(random() * width, random() * height, 10 + random() * 40, 0, Math.PI * 2); context.fill()
    }
})

// A cut slab coloured cell by cell (each triangle by its centre, in the slab's
// own frame): `colourAt(x, y, z)` gives [colour, brightness].
function tiled(geometry, colourAt) {
    const flat = geometry.toNonIndexed()
    geometry.dispose()
    const position = flat.getAttribute('position')
    const colours = new Float32Array(position.count * 3)
    const colour = new THREE.Color()
    for (let index = 0; index < position.count; index += 3) {
        const centre = [0, 1, 2].map(axis => (position.getComponent(index, axis) + position.getComponent(index + 1, axis) + position.getComponent(index + 2, axis)) / 3)
        const [value, brightness] = colourAt(...centre)
        colour.set(value).multiplyScalar(brightness)
        for (let corner = 0; corner < 3; corner += 1) colour.toArray(colours, (index + corner) * 3)
    }
    flat.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    return flat
}

export function standKitchen(windows) {
    const add = partsBuilder()
    const glass = partsBuilder()
    const random = seeded(31)
    const [left, right, back, front, floor, ceiling] = [-3.35, 3.35, 0.4, 2.15, 0.3, 3.1]
    // The room's shell, facing in: a red and cream checker floor, walls tiled
    // teal to the dado and cream above (each tile a shade off), the ceiling.
    const shade = () => 0.93 + random() * 0.1
    add.add('room', tiled(slab(right - left, 0.02, front - back), (x, y, z) => (Math.floor((x + 3.35) / (6.7 / 34)) + Math.floor((z + 0.875) / (1.75 / 9))) % 2 ? ['#7a3a2c', shade()] : ['#ded2b6', shade()]),
        [0, floor, (back + front) / 2])
    add.add('room', slab(right - left, 0.02, front - back), [0, ceiling, (back + front) / 2], [0, 0, 0], 1, '#e8dcc2')
    for (const x of [left, right]) {
        add.add('room', tiled(slab(0.02, ceiling - floor, front - back), (px, y) => [['#4f8a86', '#4f8a86', '#4f8a86', '#4f8a86', '#2e5a57'][Math.floor((y + 1.4) / 0.2)] ?? '#e6d6b4', shade()]),
            [x, (floor + ceiling) / 2, (back + front) / 2])
    }
    // Back counter with its cupboard doors and a steel top, up to the cooler.
    const end = right - 0.66
    add.add('room', slab(end - left, 0.92, 0.55), [(left + end) / 2, floor + 0.46, back + 0.275], [0, 0, 0], 1, '#2e6f73')
    // Its cupboard doors spaced evenly along it, the last stopping short of the counter's end (the cooler stands beyond).
    const doors = Math.floor((end - left) / 0.9)
    const pitch = (end - left) / doors
    for (let door = 0; door < doors; door += 1) {
        const x = left + pitch * (door + 0.5)
        add.add('room', roundedBox(pitch - 0.1, 0.7, 0.025, 0.01), [x, floor + 0.42, back + 0.56], [0, 0, 0], 1, '#3a8085')
        add.add('room', roundedBox(0.16, 0.02, 0.03, 0.008), [x, floor + 0.7, back + 0.585], [0, 0, 0], 1, '#c9ccce')
    }
    // The kick plate, just proud of the cupboards' face (flush, it would flicker against it).
    add.add('room', box(end - left, 0.08, 0.04), [(left + end) / 2, floor + 0.04, back + 0.535], [0, 0, 0], 1, '#1e3e40')
    add.add('room', slab(end - left, 0.04, 0.6), [(left + end) / 2, floor + 0.94, back + 0.3], [0, 0, 0], 1, '#c9ccce')
    // A steel backsplash and a shelf of sauce bottles and cups above the counter.
    add.add('room', slab(end - left, 0.3, 0.01), [(left + end) / 2, floor + 1.11, back + 0.012], [0, 0, 0], 1, '#b4b8bc')
    const top = floor + 0.96
    // The front counter inside each window, at the sill.
    for (const x of windows) {
        add.add('room', slab(1.6, 0.68, 0.5), [x, floor + 0.34, front - 0.25], [0, 0, 0], 1, '#d9cfb8')
        add.add('room', roundedBox(1.62, 0.04, 0.52, 0.012), [x, floor + 0.7, front - 0.26], [0, 0, 0], 1, '#c9ccce')
    }
    // A two-tier candy rack on the back counter, its boxes in every colour.
    const rack = windows[1] + 0.8
    for (const [y, z] of [[top + 0.02, back + 0.3], [top + 0.24, back + 0.16]]) {
        add.add('room', box(0.46, 0.02, 0.2), [rack, y, z], [0, 0, 0], 1, '#c9ccce')
        for (let x = rack - 0.18; x <= rack + 0.19; x += 0.09) {
            const h = 0.08 + random() * 0.08
            add.add('room', box(0.07, h, 0.12), [x, y + 0.01 + h / 2, z], [0, (random() - 0.5) * 0.3, 0], 1,
                ['#d23a2f', '#f2c94c', '#2f7fd2', '#f4efe2', '#3aa05a', '#8a3a9a'][Math.floor(random() * 6)])
        }
    }
    add.add('room', box(0.02, 0.24, 0.02), [rack - 0.22, top + 0.13, back + 0.08], [0, 0, 0], 1, '#c9ccce')
    add.add('room', box(0.02, 0.24, 0.02), [rack + 0.22, top + 0.13, back + 0.08], [0, 0, 0], 1, '#c9ccce')
    const [hot, corn, drink] = windows
    // Hot dogs: a roller grill with its franks, a bun warmer, condiments.
    add.add('room', roundedBox(0.7, 0.1, 0.42, 0.02), [hot - 0.2, top + 0.05, back + 0.3], [0, 0, 0], 1, '#b8bcc0')
    for (let row = 0; row < 7; row += 1) {
        add.add('room', cylinder(0.018, 0.018, 0.62, 8), [hot - 0.2, top + 0.12, back + 0.14 + row * 0.052], [0, 0, Math.PI / 2], 1, '#9a9ea2')
        if (row % 2 === 0) add.add('room', cylinder(0.022, 0.022, 0.2, 8), [hot - 0.2 + (random() - 0.5) * 0.3, top + 0.15, back + 0.14 + row * 0.052], [0, 0, Math.PI / 2], 1, '#a8442e')
    }
    for (const side of [-1, 1]) add.add('room', roundedBox(0.03, 0.12, 0.42, 0.01), [hot - 0.2 + side * 0.34, top + 0.11, back + 0.3], [0, 0, 0], 1, '#8a8e92')
    glass.add('glass', box(0.72, 0.18, 0.006), [hot - 0.2, top + 0.27, back + 0.53], [-0.35, 0, 0])
    for (const side of [-1, 1]) glass.add('glass', box(0.006, 0.2, 0.24), [hot - 0.2 + side * 0.36, top + 0.2, back + 0.41])
    add.add('room', roundedBox(0.5, 0.38, 0.4, 0.02), [hot + 0.45, top + 0.19, back + 0.28], [0, 0, 0], 1, '#c9ccce')
    for (const y of [0.13, 0.27]) add.add('room', roundedBox(0.1, 0.02, 0.03, 0.008), [hot + 0.45, top + y, back + 0.5], [0, 0, 0], 1, '#3a3a3a')
    add.add('room', box(0.44, 0.26, 0.01), [hot + 0.45, top + 0.2, back + 0.485], [0, 0, 0], 1, '#f2d7a2')
    for (const [dx, tint] of [[-0.55, '#e3b81e'], [-0.47, '#c4261e'], [-0.39, '#e3b81e']]) {
        add.add('room', cylinder(0.03, 0.032, 0.18, 10), [hot + dx, floor + 0.81, front - 0.2], [0, 0, 0], 1, tint)
        add.add('room', cylinder(0.006, 0.02, 0.05, 6), [hot + dx, floor + 0.925, front - 0.2], [0, 0, 0], 1, tint)
    }
    // Popcorn: a lit warmer bin full of corn, striped boxes stacked by it.
    // Popcorn: a lit glass warmer cabinet on a red base, heaped with corn.
    const [px, pz] = [corn - 0.35, back + 0.27]
    add.add('room', roundedBox(0.64, 0.14, 0.44, 0.02), [px, top + 0.07, pz], [0, 0, 0], 1, '#b8261f')
    add.add('room', roundedBox(0.64, 0.08, 0.44, 0.02), [px, top + 0.58, pz], [0, 0, 0], 1, '#b8261f')
    add.add('room', box(0.5, 0.05, 0.012), [px, top + 0.58, pz + 0.222], [0, 0, 0], 1, '#ffd24a')
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add.add('room', box(0.02, 0.4, 0.02), [px + sx * 0.3, top + 0.34, pz + sz * 0.2], [0, 0, 0], 1, '#d8dcdf')
    glass.add('glass', box(0.58, 0.4, 0.006), [px, top + 0.34, pz + 0.205])
    for (const sx of [-1, 1]) glass.add('glass', box(0.006, 0.4, 0.38), [px + sx * 0.305, top + 0.34, pz])
    add.add('room', box(0.58, 0.01, 0.38), [px, top + 0.145, pz], [0, 0, 0], 1, '#fff6d8')
    add.add('room', box(0.56, 0.01, 0.36), [px, top + 0.53, pz], [0, 0, 0], 1, '#fff2c0')
    for (let index = 0; index < 46; index += 1) {
        const u = (random() - 0.5) * 0.52
        const w = (random() - 0.5) * 0.34
        const heap = 0.03 + 0.1 * (1 - Math.abs(u) * 2.2) * (1 - Math.abs(w) * 2.4)
        add.add('room', sphere(0.022 + random() * 0.01, 6, 5), [px + u, top + 0.155 + random() * Math.max(0.01, heap), pz + w], [random(), random(), 0], 1, random() < 0.2 ? '#f6dc8a' : '#fff4d0')
    }
    add.add('room', box(0.1, 0.07, 0.04), [px + 0.15, top + 0.2, pz + 0.12], [0.4, 0.3, 0], 1, '#c9ccce')
    for (let stack = 0; stack < 3; stack += 1) for (let layer = 0; layer < 3 - (stack % 2); layer += 1) {
        add.add('room', box(0.14, 0.2, 0.1), [corn + 0.12 + stack * 0.17, top + 0.1 + layer * 0.2, back + 0.25], [0, (random() - 0.5) * 0.2, 0], 1, layer % 2 ? '#f4efe2' : '#d23a2f')
    }
    add.add('room', box(0.24, 0.3, 0.2), [corn + 0.4, floor + 0.87, front - 0.3], [0, 0.1, 0], 1, '#e8e4dc')
    // Drinks: a soda fountain with its taps and lit labels, cup stacks, a cooler.
    // The fountain's face is at back + 0.4: the lit strip lies on it, each
    // tap's flavour label on the strip, the drip tray out in front of it.
    add.add('room', roundedBox(0.7, 0.55, 0.36, 0.03), [drink - 0.25, top + 0.275, back + 0.22], [0, 0, 0], 1, '#c9ccce')
    for (let tap = 0; tap < 4; tap += 1) {
        const x = drink - 0.5 + tap * 0.165
        add.add('room', box(0.1, 0.08, 0.004), [x, top + 0.48, back + 0.4125], [0, 0, 0], 1, ['#d23a2f', '#4a2a1a', '#f2c94c', '#3aa05a'][tap])
        add.add('room', roundedBox(0.05, 0.05, 0.06, 0.012), [x, top + 0.34, back + 0.42], [0, 0, 0], 1, '#d8dcdf')
        add.add('room', cylinder(0.012, 0.016, 0.07, 8), [x, top + 0.29, back + 0.43], [0, 0, 0], 1, '#8a8e92')
        add.add('room', box(0.012, 0.06, 0.012), [x, top + 0.39, back + 0.455], [0.4, 0, 0], 1, '#2a2a2a')
    }
    add.add('room', box(0.7, 0.03, 0.18), [drink - 0.25, top + 0.04, back + 0.49], [0, 0, 0], 1, '#5a5e62')
    for (let bar = 0; bar < 9; bar += 1) add.add('room', box(0.006, 0.006, 0.17), [drink - 0.57 + bar * 0.08, top + 0.058, back + 0.49], [0, 0, 0], 1, '#c9ccce')
    add.add('room', box(0.6, 0.12, 0.01), [drink - 0.25, top + 0.48, back + 0.405], [0, 0, 0], 1, '#fff0d8')
    for (let stack = 0; stack < 3; stack += 1) add.add('room', cylinder(0.045, 0.034, 0.3 + stack * 0.05, 10), [drink + 0.28 + stack * 0.11, top + 0.15 + stack * 0.025, back + 0.3], [0, 0, 0], 1, '#f6f1e6')
    // The bottle cooler in the corner, its glass door lit, bottles on its shelves.
    const cooler = right - 0.33
    add.add('room', box(0.62, 1.7, 0.34), [cooler, floor + 0.85, back + 0.18], [0, 0, 0], 1, '#c42a2a')
    for (const side of [-1, 1]) add.add('room', box(0.06, 1.7, 0.18), [cooler + side * 0.28, floor + 0.85, back + 0.42], [0, 0, 0], 1, '#c42a2a')
    for (const y of [floor + 0.15, floor + 1.62]) add.add('room', box(0.62, y > 1 ? 0.16 : 0.3, 0.18), [cooler, y, back + 0.42], [0, 0, 0], 1, '#b0262a')
    for (let shelf = 0; shelf < 4; shelf += 1) {
        add.add('room', box(0.5, 0.015, 0.16), [cooler, floor + 0.33 + shelf * 0.3, back + 0.42], [0, 0, 0], 1, '#e8eef0')
        for (let bottle = 0; bottle < 5; bottle += 1) {
            add.add('room', cylinder(0.022, 0.026, 0.2, 6), [cooler - 0.18 + bottle * 0.09, floor + 0.44 + shelf * 0.3, back + 0.42], [0, 0, 0], 1, ['#3a1a10', '#2f7f3a', '#c4261e', '#e8a020'][(shelf + bottle) % 4])
        }
    }
    add.add('room', roundedBox(0.03, 0.5, 0.04, 0.01), [cooler + 0.22, floor + 0.95, back + 0.56], [0, 0, 0], 1, '#c9ccce')
    glass.add('glass', box(0.5, 1.3, 0.006), [cooler, floor + 0.92, back + 0.52])
    for (const y of [floor + 0.27, floor + 1.57]) add.add('room', box(0.52, 0.03, 0.03), [cooler, y, back + 0.52], [0, 0, 0], 1, '#d8dcdf')
    add.add('room', box(0.44, 0.08, 0.005), [cooler, floor + 1.62, back + 0.513], [0, 0, 0], 1, '#fbf3e0')
    // The register on the drinks counter, a napkin box and a straw jar on each sill.
    // The register: a chrome-trimmed body, a drawer, rows of keys on its slope and the sale flags up top.
    const till = transform([drink + 0.35, floor + 0.72, front - 0.3], [0, -0.2, 0])
    const at = add.within(till)
    at.add('room', roundedBox(0.34, 0.12, 0.3, 0.02), [0, 0.06, 0], [0, 0, 0], 1, '#3a3d40')
    at.add('room', roundedBox(0.3, 0.05, 0.01, 0.005), [0, 0.04, 0.152], [0, 0, 0], 1, '#2a2c2e')
    at.add('room', roundedBox(0.32, 0.1, 0.16, 0.02), [0, 0.15, -0.04], [0.45, 0, 0], 1, '#c9ccce')
    for (let row = 0; row < 3; row += 1) for (let key = 0; key < 5; key += 1) {
        at.add('room', cylinder(0.012, 0.012, 0.012, 8), [-0.1 + key * 0.05, 0.18 + row * 0.022, 0.01 - row * 0.045], [0.45, 0, 0], 1, row === 0 && key > 2 ? '#c4252e' : '#efe8d8')
    }
    at.add('room', roundedBox(0.18, 0.08, 0.06, 0.01), [0, 0.25, -0.1], [0, 0, 0], 1, '#3a3d40')
    at.add('room', box(0.14, 0.04, 0.005), [0, 0.255, -0.068], [0, 0, 0], 1, '#f4e6b0')
    for (const x of windows) {
        add.add('room', roundedBox(0.13, 0.12, 0.08, 0.015), [x - 0.55, floor + 0.78, front - 0.12], [0, 0.2, 0], 1, '#c9ccce')
        add.add('room', box(0.09, 0.035, 0.012), [x - 0.542, floor + 0.8, front - 0.08], [0, 0.2, 0], 1, '#fbf8f0')
        add.add('room', cylinder(0.04, 0.035, 0.14, 10), [x + 0.62, floor + 0.79, front - 0.12], [0, 0, 0], 1, '#dfe8ec')
        for (let straw = 0; straw < 5; straw += 1) add.add('room', cylinder(0.004, 0.004, 0.22, 4), [x + 0.62 + (random() - 0.5) * 0.04, floor + 0.88, front - 0.12 + (random() - 0.5) * 0.04], [(random() - 0.5) * 0.3, 0, (random() - 0.5) * 0.3], 1, random() < 0.5 ? '#d23a2f' : '#f4efe2')
    }
    // Pendant lamps over the counters: cord, enamel shade, glowing bulb.
    for (const x of windows) {
        add.add('room', cylinder(0.006, 0.006, 0.45, 4), [x, ceiling - 0.225, 1.3], [0, 0, 0], 1, '#222222')
        add.add('room', cylinder(0.05, 0.2, 0.16, 16, true), [x, ceiling - 0.52, 1.3], [0, 0, 0], 1, '#2e6f73')
        add.add('room', sphere(0.06, 10, 8), [x, ceiling - 0.6, 1.3], [0, 0, 0], 1, '#ffffff')
    }
    return { room: add.build().room, glass: glass.build().glass }
}

// ---------------------------------------------------------- ticket booth

// Inside the ticket booth (its frame: walls 1.76 across, the room inside
// 1.59 across from the counter at y 1.1 up to 2.06, the service window
// facing +z): on the counter a ticket machine with its rolls, a cash box and
// a coin changer, and a desk fan in the corner; a shelf on the solid back
// wall with a radio, a mug and spare rolls; a calendar and a clipboard on the
// side walls beside their windows; and the bulb in its shade. Everything
// rests on the counter, the shelf or the walls, inside the room.
export function boothClutter() {
    const add = partsBuilder()
    const top = 1.1
    // Ticket issuer: a squat machine with three rolls seated on top, a ticket curling out toward the window.
    add.add('in', roundedBox(0.3, 0.12, 0.22, 0.02), [0.3, top + 0.06, 0.5], [0, 0, 0], 1, '#7a2a24')
    for (const [index, dx] of [-0.08, 0, 0.08].entries()) add.add('in', cylinder(0.04, 0.04, 0.05, 12), [0.3 + dx, top + 0.155, 0.48], [Math.PI / 2, 0, 0], 1, ['#e34b3a', '#e8c23a', '#4a8ad8'][index])
    add.add('in', box(0.05, 0.004, 0.1), [0.22, top + 0.06, 0.65], [0.45, 0, 0], 1, '#e34b3a')
    // Cash box with a stack of bills, and a coin changer with its tubes.
    add.add('in', roundedBox(0.26, 0.08, 0.18, 0.01), [-0.15, top + 0.04, 0.55], [0, 0.15, 0], 1, '#3e5a46')
    add.add('in', box(0.14, 0.012, 0.07), [-0.15, top + 0.086, 0.55], [0, 0.4, 0], 1, '#a8c49a')
    add.add('in', roundedBox(0.14, 0.12, 0.06, 0.015), [-0.5, top + 0.06, 0.52], [0, 0.3, 0], 1, '#b8bcc0')
    for (const dx of [-0.04, 0, 0.04]) add.add('in', cylinder(0.014, 0.014, 0.1, 8), [-0.5 + dx * Math.cos(0.3), top + 0.17, 0.52 - dx * Math.sin(0.3)], [0, 0, 0], 1, '#d9b548')
    // A desk fan on the counter's corner.
    add.add('in', cylinder(0.06, 0.07, 0.02, 12), [0.6, top + 0.01, 0.42], [0, 0, 0], 1, '#2e6f73')
    add.add('in', cylinder(0.01, 0.01, 0.14, 6), [0.6, top + 0.09, 0.42], [0, 0, 0], 1, '#2e6f73')
    add.add('in', torus(0.09, 0.008, 4, 16), [0.6, top + 0.24, 0.42], [0, -0.6, 0], 1, '#2e6f73')
    add.add('in', cylinder(0.03, 0.03, 0.05, 8), [0.6, top + 0.24, 0.42], [Math.PI / 2, -0.6, 0, 'YXZ'], 1, '#2e6f73')
    // The back shelf on its brackets: radio, mug, a stack of ticket rolls.
    const shelf = 1.62
    add.add('in', box(1.3, 0.03, 0.2), [0, shelf, -0.69], [0, 0, 0], 1, '#6a4a30')
    for (const x of [-0.55, 0.55]) add.add('in', box(0.02, 0.1, 0.15), [x, shelf - 0.065, -0.715], [0, 0, 0], 1, '#4a3424')
    const on = shelf + 0.015
    add.add('in', roundedBox(0.28, 0.16, 0.12, 0.03), [-0.3, on + 0.08, -0.69], [0, 0.2, 0], 1, '#b0402c')
    add.add('in', box(0.12, 0.08, 0.01), [-0.3 + Math.sin(0.2) * 0.065, on + 0.085, -0.69 + Math.cos(0.2) * 0.065], [0, 0.2, 0], 1, '#e8dcb0')
    add.add('in', cylinder(0.035, 0.032, 0.09, 10), [0.05, on + 0.045, -0.68], [0, 0, 0], 1, '#f4efe2')
    add.add('in', torus(0.025, 0.007, 4, 10), [0.09, on + 0.045, -0.68], [0, 0, 0], 1, '#f4efe2')
    for (let roll = 0; roll < 3; roll += 1) add.add('in', cylinder(0.05, 0.05, 0.05, 12), [0.38, on + 0.025 + roll * 0.052, -0.68], [0, 0, 0], 1, ['#e34b3a', '#e8c23a', '#4a8ad8'][roll])
    // A calendar and a clipboard on the side walls, behind their windows.
    add.add('in', box(0.26, 0.34, 0.005), [-0.791, 1.55, -0.6], [0, Math.PI / 2, 0], 1, '#f4efe2')
    add.add('in', box(0.26, 0.12, 0.006), [-0.79, 1.66, -0.6], [0, Math.PI / 2, 0], 1, '#c4252e')
    add.add('in', box(0.2, 0.28, 0.015), [0.786, 1.55, -0.6], [0, -Math.PI / 2, 0], 1, '#8a6a44')
    add.add('in', box(0.17, 0.22, 0.004), [0.776, 1.53, -0.6], [0, -Math.PI / 2, 0], 1, '#f4f0e6')
    // The bulb in its shade, on a short cord from the ceiling.
    add.add('in', cylinder(0.006, 0.006, 0.08, 4), [0, 2.015, 0.1], [0, 0, 0], 1, '#222222')
    add.add('in', cylinder(0.05, 0.13, 0.1, 14, true), [0, 1.925, 0.1], [0, 0, 0], 1, '#2e6f73')
    add.add('in', sphere(0.04, 8, 6), [0, 1.88, 0.1], [0, 0, 0], 1, '#ffffff')
    return bake(add.build().in, [[0, 1.85, 0.1, 0.5]], { ambient: 0.6, floor: 1.1 })
}
