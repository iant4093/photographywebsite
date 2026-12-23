import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export const MUSEUM_CHANDELIER = Object.freeze({
    armCount: 6,
    armRadius: 0.92,
    shadeRadius: 0.225,
    shadeDrop: 1.47,
    lightDrop: 1.36,
    bottomDrop: 1.91,
    mountRadius: 0.25,
})

// Shared with baked illumination: the emitting bowls sit below the suspension,
// not at the former ceiling puck's location. No dynamic lights are necessary.
export function museumChandelierLightCenters(positions, ceilingY) {
    return positions.map(([x, z]) => [x, ceilingY - MUSEUM_CHANDELIER.lightDrop, z])
}

// Soft halos stand in for bloom: one broad glow around the ring of bowls and
// a tight one per bowl. Centers sit inside the warm bowl interiors so the
// halo reads as light leaving the opal, not as a disc hung in the air.
export const MUSEUM_CHANDELIER_GLOW = Object.freeze({ ringRadius: 1.45, ringStrength: 0.7, bowlRadius: 0.42, bowlStrength: 1 })

export function museumChandelierGlows(positions, ceilingY) {
    const shadeY = ceilingY - MUSEUM_CHANDELIER.shadeDrop + 0.08
    return positions.flatMap(([x, z]) => [
        { position: [x, shadeY - 0.05, z], radius: MUSEUM_CHANDELIER_GLOW.ringRadius, strength: MUSEUM_CHANDELIER_GLOW.ringStrength },
        ...Array.from({ length: MUSEUM_CHANDELIER.armCount }, (_, index) => {
            const angle = index * Math.PI * 2 / MUSEUM_CHANDELIER.armCount + Math.PI / 6
            return {
                position: [x + Math.cos(angle) * MUSEUM_CHANDELIER.armRadius, shadeY, z + Math.sin(angle) * MUSEUM_CHANDELIER.armRadius],
                radius: MUSEUM_CHANDELIER_GLOW.bowlRadius,
                strength: MUSEUM_CHANDELIER_GLOW.bowlStrength,
            }
        }),
    ])
}

function lathe(points, segments = 8) {
    return new THREE.LatheGeometry(points.map(([radius, y]) => new THREE.Vector2(radius, y)), segments)
}

function mergeParts(parts) {
    const geometry = mergeGeometries(parts, false)
    parts.forEach(part => part.dispose())
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
}

// Lathe rows run bottom to top so every turned part faces outward.
function turned(rows, segments) {
    return lathe([...rows].sort((a, b) => a[1] - b[1]), segments)
}

function chainLink(y, quarterTurn) {
    const link = new THREE.TorusGeometry(0.026, 0.0065, 4, 6).scale(1, 1.55, 1)
    if (quarterTurn) link.rotateY(Math.PI / 2)
    return link.translate(0, y, 0)
}

// Cut crystal: strands of beads swagged from bowl to bowl and from the stem
// out to each arm, with long drops at their low points and round the hub.
// Facets stay flat (no shared normals), so they flash as they swing.
function chandelierCrystal() {
    const parts = []
    const bead = (point, width, height) => parts.push(new THREE.OctahedronGeometry(1, 0).scale(width, height, width).rotateY(point[0] * 9 + point[2] * 5).translate(...point))
    const { armCount, armRadius, shadeDrop } = MUSEUM_CHANDELIER
    const rim = index => {
        const angle = index * Math.PI * 2 / armCount + Math.PI / 6
        return [Math.cos(angle) * (armRadius - 0.03), -shadeDrop - 0.07, Math.sin(angle) * (armRadius - 0.03)]
    }
    const strand = (from, to, sag, beads) => {
        for (let step = 1; step < beads; step += 1) {
            const t = step / beads
            bead([0, 1, 2].map(axis => from[axis] + (to[axis] - from[axis]) * t - (axis === 1 ? sag * 4 * t * (1 - t) : 0)), 0.021, 0.03)
        }
    }
    for (let arm = 0; arm < armCount; arm += 1) {
        const [here, next] = [rim(arm), rim(arm + 1)]
        strand(here, next, 0.2, 13)
        strand([0.04 * Math.cos(arm), -0.8, 0.04 * Math.sin(arm)], [here[0], here[1] + 0.03, here[2]], 0.2, 14)
        // Pear drops: one at each swag's low point, one under each arm.
        bead([(here[0] + next[0]) / 2, here[1] - 0.265, (here[2] + next[2]) / 2], 0.034, 0.085)
        bead([here[0] * 0.98, here[1] - 0.1, here[2] * 0.98], 0.024, 0.06)
        const angle = arm * Math.PI * 2 / armCount
        bead([Math.cos(angle) * 0.15, -1.55, Math.sin(angle) * 0.15], 0.024, 0.07)
    }
    return mergeParts(parts)
}

export function createMuseumChandelierGeometry() {
    const brass = []
    const opal = []
    const light = []
    // A stepped ceiling rose seats into the curved vault by five millimetres,
    // then a collar, a short chain and a turned stem carry the body.
    brass.push(lathe([
        [0, -0.112], [0.026, -0.112], [0.034, -0.1], [0.05, -0.094], [0.075, -0.082],
        [0.13, -0.062], [0.2, -0.044], [0.236, -0.03], [0.246, -0.022], [0.25, -0.012], [0.25, 0.005], [0, 0.005],
    ], 12))
    const chainTop = -0.112
    const chainBottom = -0.6
    const links = 7
    for (let index = 0; index < links; index += 1) {
        const y = chainTop - (index + 0.5) * (chainTop - chainBottom) / links
        brass.push(chainLink(y, index % 2 === 1))
    }
    // Stem: collar, baluster knop, ring and the neck into the hub.
    brass.push(turned([
        [0, -0.62], [0.03, -0.62], [0.036, -0.6], [0.022, -0.585], [0.016, -0.585],
    ], 8))
    brass.push(turned([
        [0.016, -1.215], [0.024, -1.2], [0.03, -1.18], [0.024, -1.165], [0.017, -1.1], [0.018, -0.98], [0.034, -0.955],
        [0.05, -0.92], [0.054, -0.885], [0.044, -0.85], [0.024, -0.82], [0.018, -0.79], [0.03, -0.77], [0.032, -0.755],
        [0.018, -0.74], [0.016, -0.62],
    ], 8))
    // The hub: a gadrooned bowl with a band, ending in a ball-and-spire finial.
    brass.push(turned([
        [0, -1.91], [0.012, -1.885], [0.018, -1.86], [0.03, -1.835], [0.03, -1.815], [0.022, -1.795], [0.036, -1.76],
        [0.06, -1.7], [0.1, -1.62], [0.13, -1.56], [0.142, -1.5], [0.146, -1.475], [0.136, -1.455], [0.14, -1.43],
        [0.13, -1.38], [0.1, -1.32], [0.066, -1.26], [0.04, -1.23], [0.024, -1.215], [0, -1.215],
    ], 10))

    for (let index = 0; index < MUSEUM_CHANDELIER.armCount; index += 1) {
        const angle = index * Math.PI * 2 / MUSEUM_CHANDELIER.armCount + Math.PI / 6
        const shadeY = -MUSEUM_CHANDELIER.shadeDrop
        const radius = MUSEUM_CHANDELIER.armRadius
        const x = Math.cos(angle) * radius
        const z = Math.sin(angle) * radius
        const curve = new THREE.CubicBezierCurve3(
            new THREE.Vector3(0.1, -1.44, 0),
            new THREE.Vector3(0.4, -1.91, 0),
            new THREE.Vector3(0.92, -1.82, 0),
            new THREE.Vector3(radius, shadeY - 0.075, 0),
        )
        brass.push(new THREE.TubeGeometry(curve, 8, 0.024, 5, false).rotateY(-angle))
        // A C-scroll above each arm root ties it back into the hub.
        const scroll = new THREE.CubicBezierCurve3(
            new THREE.Vector3(0.13, -1.52, 0),
            new THREE.Vector3(0.3, -1.4, 0),
            new THREE.Vector3(0.36, -1.58, 0),
            new THREE.Vector3(0.3, -1.635, 0),
        )
        brass.push(new THREE.TubeGeometry(scroll, 8, 0.011, 5, false).rotateY(-angle))
        // Leaf-cast collar where the arm meets the drip pan, then the pan.
        brass.push(turned([
            [0.02, shadeY - 0.13], [0.034, shadeY - 0.118], [0.045, shadeY - 0.108],
            [0.088, shadeY - 0.1], [0.092, shadeY - 0.09], [0.07, shadeY - 0.082], [0.06, shadeY - 0.07], [0.05, shadeY - 0.055],
        ], 8).translate(x, 0, z))
        // An opaline drop hangs from the outer arm on a short brass hook.
        const hook = curve.getPoint(0.82)
        const hookPoint = new THREE.Vector3(hook.x, hook.y, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), -angle)
        brass.push(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 4).translate(hookPoint.x, hook.y - 0.045, hookPoint.z))
        opal.push(turned([[0, hook.y - 0.17], [0.012, hook.y - 0.15], [0.02, hook.y - 0.115], [0.013, hook.y - 0.085], [0, hook.y - 0.07]], 6)
            .translate(hookPoint.x, 0, hookPoint.z))
        // Turned opaline bowls have actual thickness and a recessed warm
        // interior. They remain opaque: no refraction, blending or sorting.
        opal.push(lathe([
            [0, -0.082], [0.105, -0.063], [0.198, 0.018],
            [0.225, 0.155], [0.207, 0.192],
        ], 12).translate(x, shadeY, z))
        brass.push(lathe([
            [0.205, 0.19], [0.218, 0.199], [0.227, 0.18],
        ], 12).translate(x, shadeY, z))
        light.push(lathe([[0.207, 0.192], [0.17, 0.1], [0, 0.077]], 12)
            .translate(x, shadeY, z))
    }

    const result = { brass: mergeParts(brass), opal: mergeParts(opal), light: mergeParts(light), crystal: chandelierCrystal() }
    for (const geometry of Object.values(result)) geometry.userData.museumFixture = 'chandelier'
    return result
}

// The same fitting from far down the hall: rose, stem, hub, arms and bowls in a
// few flat sides each, no chain, scrolls or crystal.
export function createMuseumPlainChandelierGeometry() {
    const { armCount, armRadius, shadeDrop } = MUSEUM_CHANDELIER
    const brass = [new THREE.CylinderGeometry(0.25, 0.1, 0.1, 8, 1).translate(0, -0.045, 0).toNonIndexed(), new THREE.CylinderGeometry(0.02, 0.02, 1.15, 4, 1, true).translate(0, -0.65, 0).toNonIndexed(),
        new THREE.LatheGeometry([[0, -1.9], [0.146, -1.47], [0.03, -1.2]].map(([radius, y]) => new THREE.Vector2(radius, y)), 7).toNonIndexed()]
    const [opal, light] = [[], []]
    for (let index = 0; index < armCount; index += 1) {
        const angle = index * Math.PI * 2 / armCount + Math.PI / 6
        const [x, z] = [Math.cos(angle) * armRadius, Math.sin(angle) * armRadius]
        brass.push(new THREE.TubeGeometry(new THREE.CubicBezierCurve3(new THREE.Vector3(0.1, -1.44, 0), new THREE.Vector3(0.4, -1.91, 0), new THREE.Vector3(0.92, -1.82, 0), new THREE.Vector3(armRadius, -shadeDrop - 0.075, 0)), 4, 0.03, 3, false).rotateY(-angle).toNonIndexed())
        opal.push(new THREE.LatheGeometry([[0, -0.082], [0.198, 0.018], [0.225, 0.155], [0.207, 0.192]].map(([radius, y]) => new THREE.Vector2(radius, y)), 8).translate(x, -shadeDrop, z))
        light.push(new THREE.LatheGeometry([[0.207, 0.192], [0, 0.077]].map(([radius, y]) => new THREE.Vector2(radius, y)), 8).translate(x, -shadeDrop, z))
    }
    return { brass: mergeParts(brass), opal: mergeParts(opal), light: mergeParts(light) }
}

// How a chandelier hangs at `time`: slow pendulum swings about its hook, each
// on its own beat, a little wider in a gust or when someone hurries beneath.
// Radians [about x, about z] into `out`.
export function museumChandelierSway(time, index, stir, out) {
    const pace = 1.05 + 0.07 * ((index * 3) % 4)
    const reach = 0.007 + 0.03 * stir
    out[0] = reach * (Math.sin(time * pace + index * 1.9) + 0.35 * Math.sin(time * pace * 1.37 + index))
    out[1] = reach * (Math.cos(time * pace * 0.93 + index * 2.6) + 0.35 * Math.sin(time * pace * 1.61 + index * 4))
    return out
}
