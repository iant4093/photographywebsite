import { useMemo } from 'react'
import * as THREE from 'three'
import { museumTouch } from '../../utils/museumLayers'
import { MUSEUM_DIMENSIONS } from '../../utils/museumLayout'
import { createMuseumReceptionDesk } from '../../utils/museumReceptionDesk'
import { firGeometry, leafyGeometry } from './photoRooms/themes/treeCards'
import { seeded } from './photoRooms/kit'
import { bow, compose, evergreen, garlandColours, garlandSprigs, GOLD, layeredGeometry, merged, RED, star, tinted } from './museumGarlands'
import { Hung } from './MuseumSeasonDecor'
import { GARLAND } from './museumFestiveLights'

// The lobby dressed for the season: a tree either side of the front doors
// (each stands exactly where a potted plant does, and is no wider, so nobody's
// way changes), greenery round the doors, along the walls and on the desk, and
// wreaths. A decked fir at the end of the year and a frosted one after it,
// cherry in blossom, orange trees, and a copper beech over pumpkins.
// Greenery, trimmings and lights are a draw each; seen from down the hall it
// is a plainer copy (museumGarlands.js).

const TREE = { high: 3.05, reach: 0.7, foot: 0.34 }
const Z = MUSEUM_DIMENSIONS.lobbyFrontZ
const HERE = [new THREE.Matrix4()]
const POTS = { festive: [RED, GOLD], winter: ['#5f7f9c', '#dfe6ee'], spring: ['#e8dcc4', '#c98a9c'], summer: ['#b8623a', '#8f4a2a'], autumn: ['#4a3a2c', '#c8762a'] }
// A tree's reach at a height from 0 (its lowest boughs) to 1.
const reachAt = t => TREE.reach * (0.95 * (1 - t) ** 0.86 + 0.05)

// Turns a tree's leaves (or needles) to the season's, a spray at a time; its bark keeps its own colour.
function frost(tree, tones, random, strength = 1) {
    const [colour, uv] = [tree.getAttribute('color'), tree.getAttribute('uv')]
    for (let card = 0; card < colour.count; card += 6) {
        const tone = tones[Math.floor(random() * tones.length)]
        for (let corner = card; corner < Math.min(card + 6, colour.count); corner += 1) {
            if (uv.getY(corner) > 0.14) colour.setXYZ(corner, ...tone.map((value, axis) => value * strength * colour.getComponent(corner, axis)))
        }
    }
    return tree
}

// A round-headed tree wearing the season's leaves.
function broadleaf(number, tones, plain, random) {
    const tree = leafyGeometry(520 + number, { near: !plain })
    tree.applyMatrix4(compose([0, 0, 0], [0, number * 2.2, 0], [1.42, 1.86, 1.42]))
    return frost(tree.index ? tree.toNonIndexed() : tree, tones, random, 1.35)
}

// What stands round the foot of each tree, [x, z] from its middle.
const FOOT = {
    spring(put, random) {
        for (let stem = 0; stem < 34; stem += 1) {
            const angle = stem * 2.39996
            const away = 0.36 + 0.16 * ((stem * 0.618) % 1)
            const [x, z, tall] = [Math.cos(angle) * away, Math.sin(angle) * away, 0.24 + random() * 0.14]
            put(new THREE.CylinderGeometry(0.007, 0.009, tall, 4), '#4f8a3e', compose([x, tall / 2, z]))
            put(new THREE.ConeGeometry(0.022, 0.2, 3), '#5f9a48', compose([x + 0.02, 0.1, z], [0.2, angle, 0.25]))
            put(new THREE.SphereGeometry(0.034, 6, 5), ['#e0404c', '#f4c83c', '#f08ab0', '#fff2e0'][stem % 4], compose([x, tall + 0.03, z], [0, 0, 0], [0.9, 1.35, 0.9]))
        }
    },
    summer(put, random) {
        for (const [x, z, wide] of [[0.44, -0.3, 0.17], [-0.47, -0.22, 0.14]]) {
            put(new THREE.CylinderGeometry(wide, wide * 0.8, 0.17, 12, 1), '#a8743c', compose([x, 0.085, z]))
            put(new THREE.TorusGeometry(wide, 0.016, 5, 14), '#c8954e', compose([x, 0.17, z], [Math.PI / 2, 0, 0]))
            for (let fruit = 0; fruit < 9; fruit += 1) {
                const [angle, away] = [fruit * 2.4, wide * 0.68 * Math.sqrt(fruit / 9)]
                put(new THREE.SphereGeometry(0.045, 8, 6), fruit % 3 ? '#f08a1c' : '#f5d23c', compose([x + Math.cos(angle) * away, 0.2 + (fruit < 3 ? 0.05 : 0) + random() * 0.012, z + Math.sin(angle) * away]))
            }
        }
    },
    autumn(put) {
        for (const [x, z, r, colour] of [[0.42, -0.32, 0.2, '#e07a22'], [-0.44, -0.28, 0.17, '#d8661c'], [0.05, -0.52, 0.12, '#eda03a'], [-0.18, -0.5, 0.1, '#f2e0b8'], [0.55, 0.06, 0.1, '#f2e0b8']]) {
            for (let rib = 0; rib < 7; rib += 1) {
                const angle = rib / 7 * Math.PI * 2
                put(new THREE.SphereGeometry(r * 0.56, 7, 6), colour, compose([x + Math.cos(angle) * r * 0.5, r * 0.72, z + Math.sin(angle) * r * 0.5], [0, 0, 0], [1, 1.3, 1]))
            }
            put(new THREE.CylinderGeometry(r * 0.08, r * 0.15, r * 0.5, 5), '#6a6a34', compose([x, r * 1.55, z], [0.2, 0, 0.25]))
        }
    },
    winter(put) {
        for (const [x, z, turn] of [[0.4, -0.34, 0.5], [-0.42, -0.32, -0.4]]) for (const [dx, y] of [[-0.085, 0.07], [0.085, 0.07], [0, 0.2]]) {
            const at = compose([x, 0, z], [0, turn, 0])
            put(new THREE.CylinderGeometry(0.072, 0.072, 0.34, 9), '#5c4030', at.clone().multiply(compose([dx, y, 0], [Math.PI / 2, 0, 0])))
            put(new THREE.CylinderGeometry(0.058, 0.058, 0.344, 9), '#d8b888', at.clone().multiply(compose([dx, y, 0], [Math.PI / 2, 0, 0])))
        }
    },
    festive(put) {
        // Presents, tucked in under the boughs.
        for (const [angle, away, w, h, d, paper, ribbon] of [[2.3, 0.44, 0.3, 0.2, 0.24, '#24483e', GOLD], [3.7, 0.46, 0.24, 0.26, 0.24, '#d8cdb8', RED], [5.1, 0.43, 0.32, 0.14, 0.22, RED, '#f0e6cc'], [0.6, 0.42, 0.2, 0.16, 0.2, '#28406a', '#e8e0cc']]) {
            const at = compose([Math.cos(angle) * away, 0, Math.sin(angle) * away], [0, -angle + 0.3 * Math.sin(angle * 5), 0])
            for (const [size, colour] of [[[w, h, d], paper], [[w + 0.006, h + 0.006, 0.035], ribbon], [[0.035, h + 0.006, d + 0.006], ribbon]]) put(new THREE.BoxGeometry(...size), colour, at.clone().multiply(compose([0, h / 2, 0])))
            for (const side of [-1, 1]) put(new THREE.TorusGeometry(0.035, 0.009, 5, 12), ribbon, at.clone().multiply(compose([side * 0.03, h + 0.025, 0], [0, 0.6 * side, side * 0.7])))
        }
    },
}

function dress(plants, look, plain, phone = false) {
    const random = seeded(1225)
    // In four lots (each tree, round the doors, and along the walls), so that whatever is behind you is not drawn.
    const lots = { left: [[], []], right: [[], []], doors: [[], []], walls: [[], []] }
    let [green, trim] = lots.doors
    const lights = []
    const light = (x, y, z) => lights.push(x, y, z)
    const { ribbon, berries, fruit } = garlandColours(look)
    const sprigs = garlandSprigs(look)
    const decked = berries.length ? berries : ['#fff4f8', '#f6b8cc']
    const ball = (r, ...detail) => new THREE.SphereGeometry(r, ...(plain ? [5, 3] : phone ? [6, 4] : detail))
    const sides = plain ? [3, 3] : phone ? [4, 7] : [6, 16]
    // Sprigs along a line, thinned out for the copy seen from afar.
    const along = (line, options) => evergreen(green, line, random, { tones: sprigs.tones, ...options, each: options.each * (plain ? 2.4 : phone ? 1.5 : 1), size: options.size * (plain ? 1.5 : phone ? 1.2 : 1), cards: plain || phone ? 2 : 3, segments: 1 })
    const [pot, band] = POTS[look]
    const needles = look === 'festive' || look === 'winter'
    plants.forEach(({ position: [px, , pz] }, number) => {
        ;[green, trim] = px < 0 ? lots.left : lots.right
        const put = (geometry, colour, matrix) => trim.push(tinted(geometry, colour, compose([px, 0, pz]).multiply(matrix)))
        put(new THREE.CylinderGeometry(0.27, 0.2, 0.4, plain ? 8 : 24), pot, compose([0, 0.2, 0]))
        put(new THREE.CylinderGeometry(0.262, 0.262, 0.05, plain ? 8 : 24), band, compose([0, 0.33, 0]))
        if (needles) {
            const fir = firGeometry(400 + number, { near: !plain, spread: 0.3 })
            if (sprigs.tones) frost(fir, sprigs.tones, random)
            green.push(fir.applyMatrix4(compose([px, TREE.foot - 0.12, pz], [0, number * 2.2, 0], [2.2, TREE.high - TREE.foot, 2.2])))
        } else {
            green.push(broadleaf(number, sprigs.tones, plain, random).applyMatrix4(compose([px, TREE.foot - 0.02, pz])))
            put(new THREE.SphereGeometry(0.235, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), look === 'autumn' ? '#3a2a1c' : '#4b6a3a', compose([0, 0.37, 0], [0, 0, 0], [1, 0.3, 1]))
        }
        if (!plain) FOOT[look](put, random)
        const low = TREE.foot + 0.16
        const tall = TREE.high - low - 0.16
        // Baubles hung over a fir on the golden angle, bigger low down; fruit in an orange tree.
        if (needles) for (let index = 0; index < 62; index += plain ? 3 : 1) {
            const t = (index + 0.5) / 62 * 0.93
            const angle = index * 2.39996 + number
            const r = reachAt(t) * (0.78 + random() * 0.14)
            const size = (0.052 - 0.02 * t + random() * 0.008) * (plain ? 1.4 : 1)
            const at = [Math.cos(angle) * r, low + t * tall - 0.03, Math.sin(angle) * r]
            put(ball(size, 10, 7), look === 'festive' ? [RED, GOLD, '#e9e2d2', RED, '#2c6a50'][index % 5] : berries[index % 3], compose(at))
            if (!plain && !phone) put(new THREE.CylinderGeometry(size * 0.2, size * 0.2, size * 0.4, 5, 1, true), GOLD, compose([at[0], at[1] + size * 1.1, at[2]]))
        } else if (look === 'summer') for (let index = 0; index < 34; index += 1) {
            const v = 1 - (index + 0.5) / 34 * 1.8
            const angle = index * 2.39996
            const ring = Math.sqrt(1 - v * v) * 0.62
            put(ball(0.056, 8, 6), berries[index % 3], compose([Math.cos(angle) * ring, TREE.foot + 1.82 + v * 0.72, Math.sin(angle) * ring]))
        }
        if (look === 'festive') {
            // Lights wound up it, and two stars crossed, one of them square to the middle of the lobby.
            for (let index = 0; index < 190; index += 1) {
                const t = index / 190 * 0.96
                const angle = index * 0.31 + number * 2
                const r = reachAt(t) * (0.84 + 0.12 * Math.sin(index * 2.3))
                light(px + Math.cos(angle) * r, low + t * tall, pz + Math.sin(angle) * r)
            }
            for (let index = 0; index < 5; index += 1) light(px, TREE.high + 0.09, pz - 0.03)
        }
        if (needles) for (const cross of [0, Math.PI / 2]) put(star().translate(0, 0, -0.006), look === 'festive' ? '#ffd566' : '#e6eef6', compose([0, TREE.high + 0.09, 0], [0, Math.atan2(-px, -6) + cross, 0]))
    })
    ;[green, trim] = lots.doors
    // Round the front doors, looped over their head.
    const door = [[-2.46, 0.5, 0], [-2.46, 1.8, 0], [-2.45, 3.2, 0], [-2.42, 4.45, 0], [-2.3, 4.72, 0], [-1.6, 4.5, 0], [-0.8, 4.5, 0], [0, 4.74, 0], [0.8, 4.5, 0], [1.6, 4.5, 0], [2.3, 4.72, 0], [2.42, 4.45, 0], [2.45, 3.2, 0], [2.46, 1.8, 0], [2.46, 0.5, 0]]
        .map(([x, y]) => [x, y, Z - 0.23])
    const round = along(door, { size: sprigs.size, each: 0.09 })
    const spots = Math.round(round.getLength() / 0.09)
    for (let index = 0; index < spots; index += 1) {
        const at = round.getPointAt(index / spots)
        light(at.x + (random() - 0.5) * 0.12, at.y + (random() - 0.5) * 0.12, at.z - 0.08)
        if (index % 6 === 3 && !plain) trim.push(tinted(ball(0.042 * (fruit ?? 1), 8, 6), decked[Math.floor(index / 6) % decked.length], compose([at.x + (random() - 0.5) * 0.08, at.y - 0.03, at.z - 0.09])))
    }
    bow(trim, [0, 4.74, Z - 0.36], 0.17, Math.PI, ribbon, sides)
    for (const side of [-1, 1]) bow(trim, [side * 2.32, 4.72, Z - 0.36], 0.13, Math.PI, ribbon, sides)
    ;[green, trim] = lots.walls
    // In swags along the front of the reception desk, under its cornice.
    const desk = createMuseumReceptionDesk()
    const front = desk.position[2] + 0.64
    const counter = desk.position[1] + desk.cornice.bottomY + 0.02
    for (let swag = 0; swag < 4; swag += 1) {
        const line = Array.from({ length: 9 }, (_, step) => [(swag + step / 8 - 2) * 1.04, counter - 0.11 * Math.sin(Math.PI * step / 8), front])
        const curve = along(line, { size: 0.15, each: 0.05, outward: new THREE.Vector3(0, 0, 1) })
        for (let index = 0; index < 15; index += 1) {
            const at = curve.getPointAt((index + 0.5) / 15)
            if (index % 3) light(at.x, at.y + (random() - 0.5) * 0.05, at.z + 0.07)
            else if (!plain) trim.push(tinted(ball(0.022, 8, 6), decked[(index / 3) % decked.length], compose([at.x, at.y - 0.03, at.z + 0.06])))
        }
    }
    for (let end = 0; end <= 4; end += 1) bow(trim, [(end - 2) * 1.04, counter + 0.02, front + 0.07], 0.085, 0, ribbon, sides)
    ;[green, trim] = lots.doors
    // A wreath over each notice board.
    for (const side of [-1, 1]) {
        const [x, y, z] = [side * 3.65, 3.42, Z - 0.21]
        const ring = Array.from({ length: 13 }, (_, step) => [x + Math.cos(step / 12 * Math.PI * 2) * 0.34, y + Math.sin(step / 12 * Math.PI * 2) * 0.34, z])
        along(ring, { size: 0.24, each: 0.06 })
        for (let berry = 0; berry < 26; berry += 1) {
            const a = berry * 2.39996
            const r = 0.34 + (random() - 0.5) * 0.16
            if (berry % 3 === 0) light(x + Math.cos(a) * r, y + Math.sin(a) * r, z - 0.1)
            else if (!plain) trim.push(tinted(ball(look === 'festive' ? 0.02 : 0.03, 6, 4), look === 'festive' ? RED : decked[berry % decked.length], compose([x + Math.cos(a) * r, y + Math.sin(a) * r, z - 0.09])))
        }
        bow(trim, [x, y - 0.36, z - 0.1], 0.14, Math.PI, ribbon, sides)
    }
    ;[green, trim] = lots.walls
    // Greenery along the walls under the cornice (over the strings of lights, garlandPositions), a bow where the swags meet.
    const wallX = MUSEUM_DIMENSIONS.hallHalfWidth - MUSEUM_DIMENSIONS.hallWallThickness / 2 - GARLAND.inset + 0.02
    const lobbyFront = Z - 0.7
    const back = MUSEUM_DIMENSIONS.firstBayZ + MUSEUM_DIMENSIONS.baySpacing / 2 + 0.75
    const length = (lobbyFront - back) / GARLAND.swags
    for (const side of [-1, 1]) for (let swag = 0; swag < GARLAND.swags; swag += 1) {
        const line = Array.from({ length: 9 }, (_, step) => [side * wallX, GARLAND.top - GARLAND.sag * Math.sin(Math.PI * step / 8), lobbyFront - (swag + step / 8) * length])
        along(line, { size: sprigs.size * 0.9, each: 0.11, outward: new THREE.Vector3(-side, 0, 0) })
        bow(trim, [side * (wallX - 0.1), GARLAND.top - 0.02, lobbyFront - swag * length], 0.12, -side * Math.PI / 2, ribbon, sides)
    }
    const glow = new THREE.BufferGeometry()
    glow.setAttribute('position', new THREE.Float32BufferAttribute(lights, 3))
    glow.computeBoundingSphere()
    return { ...Object.fromEntries(Object.entries(lots).map(([name, lot]) => [name, lot.map(merged)])), glow }
}

export default function MuseumFestiveDecor({ plants, look }) {
    const lots = useMemo(() => {
        // (Phones keep the plain copy until they are nearly among it.)
        const [near, far] = [dress(plants, look, false, museumTouch()), dress(plants, look, true)]
        const none = new THREE.BufferGeometry()
        const lot = (name, x, z, glow = none) => {
            const [green, trim] = [0, 1].map(part => {
                const layered = layeredGeometry([{ x, z, near: [[near[name][part], HERE]], far: [[far[name][part], HERE]] }], museumTouch() ? 8 : 15)
                near[name][part].dispose()
                far[name][part].dispose()
                return layered
            })
            return [name, () => ({ green, trim, glow })]
        }
        far.glow.dispose()
        return [lot('doors', 0, 13, near.glow), lot('walls', 0, 8), lot('left', -3.6, 11.1), lot('right', 3.6, 11.1)]
    }, [look, plants])
    return lots.map(([name, build]) => <Hung key={name} name={`museum-festive-${name}`} look={look} build={build} lit={name === 'doors'} />)
}
