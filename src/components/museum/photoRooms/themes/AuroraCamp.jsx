import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { assemble, C, cylinder, rounded, unitCylinder, useDisposable } from './auroraStarshipParts'
import { piece, prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { surfaceDetail } from '../kit'

// The Aurora Tundra's lived-in odds and ends: a drying rack by the tent with
// a plaid blanket, a scarf, mittens and socks pegged on it, boots left by the
// door and a snow shovel stuck in the bank; a pack leaning on a seat log by
// the fire and a fuel can beside the woodpile. Everything is merged into two
// meshes (cloth, and wood and metal). Colliders: the theme's last obstacles.

const AT = {
    rack: [-10.72, -21.42, 1.14], shovel: [-12.41, -18.68, 0.6], boots: [-12.0, -20.41, 1.34],
    pack: [3.2, -12.35, -0.5], can: [10.35, -11.75, 0.5],
}

// A cloth sheet hung over a pole along x at height `y`: `drop` [front, back]
// metres, with folds along it. `colour(u, v)` paints it (u along, v down).
function drape(x0, x1, y, drop, colour, folds = 22) {
    const [columns, rows] = [Math.max(4, Math.round((x1 - x0) * 30)), 18]
    const positions = []
    const colours = []
    const at = (i, j) => {
        const x = x0 + (x1 - x0) * i / columns
        const s = j / rows * 2 - 1
        const side = s < 0 ? 1 : -1
        const fall = Math.max(0, Math.abs(s) - 0.12) / 0.88 * drop[s < 0 ? 0 : 1]
        const over = Math.min(1, Math.abs(s) / 0.12)
        const fold = 0.012 * Math.sin(x * folds) * Math.min(1, fall * 3) + 0.006 * Math.sin(x * folds * 2.3 + fall * 4)
        const z = side * (0.032 * Math.sin(over * Math.PI / 2) + fold + fall * 0.02)
        return [[x, y + 0.03 * Math.cos(over * Math.PI / 2) - fall, z], colour((x - x0) / (x1 - x0), s < 0 ? -fall : fall)]
    }
    for (let i = 0; i < columns; i += 1) for (let j = 0; j < rows; j += 1) {
        for (const [a, b] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]) {
            const [p, c] = at(a, b)
            positions.push(...p)
            colours.push(c.r, c.g, c.b)
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2))
    geometry.computeVertexNormals()
    return geometry
}

const place = (geometry, [x, z, yaw], y = 0) => geometry.rotateY(yaw).translate(x, y, z)

function* clothGeometry() {
    const [red, black, cream] = [C('#8e1f1c'), C('#1e1a1a'), C('#e6dcc6')]
    // A red-and-black plaid wool blanket, a striped scarf.
    const plaid = (u, v) => {
        const a = Math.sin(u * 1.3 * 40) > 0.2
        const b = Math.sin(v * 40) > 0.2
        return (a && b ? black : a || b ? red.clone().lerp(black, 0.45) : red).clone()
    }
    const blanket = drape(-0.78, -0.12, 1.3, [0.62, 0.5], plaid)
    yield
    const scarf = drape(-0.02, 0.17, 1.3, [0.58, 0.66], (u, v) => {
        const stripe = Math.floor((Math.abs(v) + 0.02) * 14) % 3
        return [C('#2c6e73'), cream, C('#c9a03a')][stripe].clone().multiplyScalar(Math.abs(v) > 0.6 ? 0.7 : 1)
    }, 40)
    // Mittens and socks pegged under the pole.
    const pegged = []
    for (const [x, colour, tilt] of [[0.3, '#b8452a', 0.08], [0.44, '#b8452a', -0.06]]) {
        pegged.push([rounded(0.11, 0.17, 0.04, 0.02, 2), { p: [x, 1.15, 0], r: [0, 0, tilt], c: colour }])
        pegged.push([rounded(0.04, 0.08, 0.035, 0.016, 2), { p: [x + 0.06, 1.13, 0], r: [0, 0, 0.5 + tilt], c: colour }])
        pegged.push([rounded(0.115, 0.045, 0.045, 0.015, 1), { p: [x, 1.235, 0], r: [0, 0, tilt], c: '#efe7d6' }])
    }
    for (const [x, tilt] of [[0.62, 0.04], [0.76, -0.05]]) {
        pegged.push([rounded(0.085, 0.26, 0.05, 0.025, 2), { p: [x, 1.12, 0], r: [0, 0, tilt], c: '#8d8a84' }])
        pegged.push([rounded(0.085, 0.07, 0.17, 0.03, 2), { p: [x - tilt * 0.12, 0.99, 0.055], c: '#8d8a84' }])
        pegged.push([rounded(0.088, 0.025, 0.052, 0.01, 1), { p: [x, 1.2, 0], r: [0, 0, tilt], c: '#a0302a' }])
    }
    yield
    const rack = mergeGeometries([blanket, scarf, assemble(pegged)].map(g => (g.index ? g.toNonIndexed() : g)), false)
    // Felt-lined winter boots: rubber feet, leather shafts, a fleece cuff.
    const boot = (dx, yaw) => [
        [rounded(0.12, 0.1, 0.29, 0.04, 2), { p: [dx, 0.05, 0.03], r: [0, yaw, 0], c: '#1d1b1a' }],
        [rounded(0.125, 0.025, 0.3, 0.01, 1), { p: [dx, 0.0125, 0.03], r: [0, yaw, 0], c: '#3a2a20' }],
        [cylinder(0.062, 0.068, 0.22, 14), { p: [dx - Math.sin(yaw) * 0.07, 0.19, -0.07 * Math.cos(yaw)], c: '#5a3f2a' }],
        [new THREE.TorusGeometry(0.06, 0.02, 6, 14).rotateX(Math.PI / 2), { p: [dx - Math.sin(yaw) * 0.07, 0.3, -0.07 * Math.cos(yaw)], c: '#e2d6bf' }],
    ]
    yield
    const boots = assemble([...boot(-0.09, 0.08), ...boot(0.1, -0.15)])
    // A trekking pack: body, lid, front pocket, rolled mat, straps and buckles.
    yield
    const pack = assemble([
        [rounded(0.36, 0.5, 0.22, 0.06, 3), { p: [0, 0.26, 0], c: '#2f4a33' }],
        [rounded(0.37, 0.1, 0.24, 0.04, 2), { p: [0, 0.52, 0.01], r: [0.08, 0, 0], c: '#263c2a' }],
        [rounded(0.26, 0.2, 0.07, 0.03, 2), { p: [0, 0.18, 0.12], c: '#263c2a' }],
        [cylinder(0.07, 0.07, 0.46, 16).rotateZ(Math.PI / 2), { p: [0, 0.645, 0.0], c: '#c46a24' }],
        ...[-0.12, 0.12].flatMap(x => [
            [new THREE.TorusGeometry(0.074, 0.008, 5, 16).rotateY(Math.PI / 2), { p: [x, 0.645, 0], c: '#151515' }],
            [rounded(0.05, 0.4, 0.03, 0.012, 1), { p: [x, 0.3, -0.125], c: '#151515' }],
            [rounded(0.025, 0.14, 0.012, 0.005, 1), { p: [x * 0.6, 0.4, 0.122], c: '#151515' }],
            [rounded(0.035, 0.022, 0.014, 0.004, 1), { p: [x * 0.6, 0.33, 0.128], c: '#d8d2c4' }],
        ]),
    ])
    pack.rotateX(-0.32).translate(0, 0.03, 0)
    return lined(mergeGeometries([place(rack, AT.rack), place(boots, AT.boots), place(pack, AT.pack)], false))
}

// Every face given a back of its own, so cloth needs no two-sided shader.
function lined(geometry) {
    const back = geometry.index ? geometry.toNonIndexed() : geometry.clone()
    const front = back.clone()
    for (const [name, attribute] of Object.entries(back.attributes)) {
        const { array, itemSize } = attribute
        for (let face = 0; face < attribute.count; face += 3) for (let part = 0; part < itemSize; part += 1) {
            const [a, b] = [(face + 1) * itemSize + part, (face + 2) * itemSize + part]
            const kept = array[a]
            array[a] = array[b]
            array[b] = kept
        }
        if (name === 'normal') for (let index = 0; index < array.length; index += 1) array[index] *= -1
    }
    const both = mergeGeometries([front, back], false)
    ;[geometry, front, back].forEach(item => item.dispose())
    return both
}

function hardGeometry() {
    const wood = '#6b4f36'
    // The drying rack: two lashed A-frames and a cross pole.
    const rack = []
    for (const x of [-0.88, 0.88]) {
        rack.push([unitCylinder(0.022, 7), { from: [x, -0.05, -0.36], to: [x, 1.44, 0.07], c: wood }])
        rack.push([unitCylinder(0.022, 7), { from: [x, -0.05, 0.36], to: [x, 1.44, -0.07], c: '#5e4430' }])
        rack.push([new THREE.TorusGeometry(0.03, 0.008, 5, 10), { p: [x, 1.28, 0], r: [0, Math.PI / 2, 0], s: [1, 1.4, 1], c: '#a69476' }])
        for (const z of [-0.36, 0.36]) rack.push([cylinder(0.02, 0.1, 0.06, 9), { p: [x, 0.02, z], c: '#e4ebf4' }])
    }
    rack.push([unitCylinder(0.025, 8), { from: [-1.0, 1.3, 0], to: [1.0, 1.3, 0], c: '#735539' }])
    // Clothes pegs over the mittens and socks.
    for (const x of [0.3, 0.44, 0.62, 0.76]) rack.push([rounded(0.014, 0.07, 0.022, 0.005, 1), { p: [x, 1.29, 0], c: '#c9b28a' }])
    // A snow shovel: aluminium blade in the bank, ash shaft, D grip.
    const shovel = assemble([
        [rounded(0.34, 0.36, 0.012, 0.01, 1), { p: [0, 0.08, 0], r: [-0.12, 0, 0], c: '#9aa3ad' }],
        [rounded(0.35, 0.03, 0.04, 0.01, 1), { p: [0, 0.27, -0.02], c: '#7d868f' }],
        [unitCylinder(0.017, 8), { from: [0, 0.26, -0.02], to: [0, 1.08, -0.1], c: '#b08a5c' }],
        [new THREE.TorusGeometry(0.06, 0.012, 6, 14, Math.PI), { p: [0, 1.1, -0.1], c: '#1d1d1f' }],
        [unitCylinder(0.014, 6), { from: [-0.06, 1.1, -0.1], to: [0.06, 1.1, -0.1], c: '#1d1d1f' }],
        [cylinder(0.05, 0.22, 0.1, 12), { p: [0, 0.02, 0], s: [1, 1, 0.7], c: '#e4ebf4' }],
    ])
    shovel.rotateZ(0.12)
    // A steel fuel can: pressed X ribs, three-bar handle, spout cap, snow on top.
    const ribs = []
    for (const side of [-1, 1]) for (const tilt of [0.62, -0.62]) ribs.push([rounded(0.4, 0.025, 0.012, 0.006, 1), { p: [0, 0.22, side * 0.087], r: [0, 0, tilt], c: '#7c1712' }])
    const can = assemble([
        [rounded(0.33, 0.44, 0.165, 0.025, 2), { p: [0, 0.22, 0], c: '#8f1d16' }],
        ...ribs,
        ...[-0.08, 0, 0.08].map(x => [unitCylinder(0.011, 6), { from: [x, 0.44, -0.03], to: [x, 0.5, -0.03], c: '#6d1410' }]),
        [unitCylinder(0.012, 6), { from: [-0.1, 0.5, -0.03], to: [0.1, 0.5, -0.03], c: '#6d1410' }],
        [cylinder(0.024, 0.03, 0.05, 10), { p: [0.12, 0.465, 0.03], c: '#4a4d52' }],
        [rounded(0.2, 0.025, 0.12, 0.012, 1), { p: [-0.04, 0.452, 0.01], c: '#eef3fa' }],
        [cylinder(0.12, 0.26, 0.08, 12), { p: [0, 0.01, 0], s: [1.3, 1, 0.8], c: '#e4ebf4' }],
    ])
    return mergeGeometries([place(assemble(rack), AT.rack), place(shovel, AT.shovel), place(can, AT.can)], false)
}

// Built ahead in idle time and kept for later visits.
prebuildWhenIdle([piece('tundra-camp-cloth', clothGeometry), () => prebuilt('tundra-camp-hard', hardGeometry)])

export default function CampClutter() {
    const [cloth, hard] = [prebuilt('tundra-camp-cloth', clothGeometry), prebuilt('tundra-camp-hard', hardGeometry)]
    const parts = useMemo(() => ({
        // Wool blankets, sacks and canvas bags; moulded and painted camp gear.
        clothMaterial: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, emissive: '#101c2c', emissiveIntensity: 0.35 }), 'canvas'),
        hardMaterial: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.25, emissive: '#101c2c', emissiveIntensity: 0.3 }), 'plastic', { scale: 10 }),
    }), [])
    useDisposable(useMemo(() => Object.values(parts), [parts]))
    return <group name="asset:camp-clutter">
        <mesh geometry={cloth} material={parts.clothMaterial} />
        <mesh geometry={hard} material={parts.hardMaterial} />
    </group>
}
