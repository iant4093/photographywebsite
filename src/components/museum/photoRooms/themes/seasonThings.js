import * as THREE from 'three'
import { painted, standing } from './winterFestive'

// Things that stand about outdoors in the other seasons, painted in vertex
// colours and drawn as one with each other (snowDrifts.js mergeSnow).

// A pumpkin 0.5 m across at `scale` 1; `carved`, with a lit face toward +z.
export function pumpkin({ colour = '#e8701a', carved = false, ...place }) {
    const body = new THREE.SphereGeometry(0.25, 30, 14)
    const at = body.getAttribute('position')
    for (let index = 0; index < at.count; index += 1) {
        const [x, y, z] = [at.getX(index), at.getY(index), at.getZ(index)]
        const rib = 1 - 0.1 * (1 - Math.abs(Math.cos(Math.atan2(z, x) * 5))) ** 2
        const dent = 1 - 0.45 * Math.max(0, Math.abs(y) / 0.25 - 0.55) * (1 - Math.hypot(x, z) / 0.25)
        at.setXYZ(index, x * rib, y * 0.78 * dent, z * rib)
    }
    body.computeVertexNormals()
    const parts = [painted(body.translate(0, 0.19, 0), colour, (x, _, z) => 0.72 + 0.34 * Math.abs(Math.cos(Math.atan2(z, x) * 5)) ** 0.7),
        painted(new THREE.CylinderGeometry(0.018, 0.034, 0.11, 7).rotateZ(0.3).translate(-0.012, 0.4, 0), '#5a6a2a')]
    if (carved) {
        const cut = (points, y) => {
            const face = new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, up]) => new THREE.Vector2(x, up))))
            const spot = face.getAttribute('position')
            // Laid on the pumpkin's round front.
            for (let index = 0; index < spot.count; index += 1) {
                const [x, up] = [spot.getX(index), spot.getY(index) + y]
                spot.setXYZ(index, x, up, Math.sqrt(Math.max(0, 0.0635 - x * x - ((up - 0.19) / 0.78) ** 2)) + 0.004)
            }
            face.computeVertexNormals()
            return painted(face, '#ffd24a', () => 1)
        }
        parts.push(cut([[-0.12, 0], [-0.03, 0], [-0.075, 0.075]], 0.225), cut([[0.03, 0], [0.12, 0], [0.075, 0.075]], 0.225), cut([[-0.018, 0], [0.018, 0], [0, 0.035]], 0.19),
            cut([[-0.13, 0.05], [-0.07, 0.02], [-0.05, 0.045], [-0.02, 0.012], [0.02, 0.012], [0.05, 0.045], [0.07, 0.02], [0.13, 0.05], [0.07, -0.02], [0.03, -0.035], [-0.03, -0.035], [-0.07, -0.02]], 0.125))
    }
    return standing(parts, place)
}

// A bale of straw a metre long, tied twice.
export function hayBale(place) {
    const straw = (x, y, z) => 0.74 + 0.3 * Math.abs(Math.sin(x * 61 + y * 47) * Math.sin(z * 53 + y * 31))
    return standing([painted(new THREE.BoxGeometry(1, 0.46, 0.5, 14, 7, 7).translate(0, 0.23, 0), '#d8b050', straw),
        ...[-0.25, 0.25].map(x => painted(new THREE.BoxGeometry(0.025, 0.475, 0.515).translate(x, 0.23, 0), '#7a5a2a'))], place)
}

// A scarecrow 1.8 m tall, arms out, facing +z.
export function scarecrow(place) {
    const parts = [painted(new THREE.CylinderGeometry(0.035, 0.04, 1.6, 7).translate(0, 0.8, 0), '#6a4a2c'), painted(new THREE.CylinderGeometry(0.028, 0.028, 1.5, 6).rotateZ(Math.PI / 2).translate(0, 1.18, 0), '#6a4a2c'),
        painted(new THREE.CylinderGeometry(0.17, 0.27, 0.62, 12).translate(0, 0.98, 0), '#b8322a', (x, y) => 0.75 + 0.35 * Math.sign(Math.sin(x * 40) * Math.sin(y * 40))),
        painted(new THREE.SphereGeometry(0.15, 14, 10).scale(1, 1.12, 1).translate(0, 1.48, 0), '#d8b67a'), painted(new THREE.CylinderGeometry(0.3, 0.32, 0.025, 18).translate(0, 1.58, 0), '#c89a3a'), painted(new THREE.ConeGeometry(0.17, 0.26, 14).translate(0, 1.71, 0), '#d8aa48'),
        ...[-0.055, 0.055].map(x => painted(new THREE.IcosahedronGeometry(0.02, 1).translate(x, 1.5, 0.142), '#1c1612')), painted(new THREE.ConeGeometry(0.022, 0.07, 6).rotateX(Math.PI / 2).translate(0, 1.455, 0.17), '#e07a2a')]
    for (const side of [-1, 1]) parts.push(painted(new THREE.CylinderGeometry(0.075, 0.1, 0.5, 9).rotateZ(side * Math.PI / 2).translate(side * 0.4, 1.18, 0), '#b8322a', x => 0.8 + 0.3 * Math.sign(Math.sin(x * 44))),
        ...[-0.4, -0.15, 0.1, 0.35].map(bend => painted(new THREE.ConeGeometry(0.012, 0.22, 4).rotateZ(side * (-Math.PI / 2 + bend)).translate(side * 0.74, 1.18 + bend * 0.12, 0), '#e0bc5c')))
    return standing(parts, place)
}

// A garden umbrella in bands of two colours, `reach` across half of it, on a
// wooden pole `height` tall in a heavy foot (pale, it blazed under a lamp).
export function parasol({ reach = 1.45, height = 2.45, colours = ['#e8483a', '#fff4e0'], ...place }) {
    const canopy = new THREE.ConeGeometry(reach, 0.5, 40, 3, true).toNonIndexed()
    const at = canopy.getAttribute('position')
    const tones = colours.map(colour => new THREE.Color(colour))
    const paint = new Float32Array(at.count * 3)
    for (let index = 0; index < at.count; index += 1) {
        const face = index - index % 3
        const middle = [0, 1, 2].reduce((sum, corner) => { sum.x += at.getX(face + corner); sum.z += at.getZ(face + corner); return sum }, { x: 0, z: 0 })
        const angle = (Math.atan2(middle.z, middle.x) + Math.PI) / (Math.PI * 2)
        tones[Math.floor(angle * 10 + 1e-4) % 2].toArray(paint, index * 3)
    }
    // Sagging a little between its ribs.
    for (let index = 0; index < at.count; index += 1) {
        const [x, z] = [at.getX(index), at.getZ(index)]
        at.setY(index, at.getY(index) - 0.07 * (Math.hypot(x, z) / reach) ** 2 * Math.abs(Math.sin(Math.atan2(z, x) * 5)))
    }
    canopy.computeVertexNormals()
    canopy.setAttribute('color', new THREE.BufferAttribute(paint, 3))
    // (Its underside, the same cloth in shade.)
    const under = canopy.clone()
    const turned = under.getAttribute('position')
    const shade = under.getAttribute('color')
    for (let face = 0; face < turned.count; face += 3) for (const values of [turned, shade]) for (let part = 0; part < 3; part += 1) {
        const keep = values.array[(face + 1) * 3 + part]
        values.array[(face + 1) * 3 + part] = values.array[(face + 2) * 3 + part]
        values.array[(face + 2) * 3 + part] = keep
    }
    for (let index = 0; index < shade.array.length; index += 1) shade.array[index] *= 0.6
    under.computeVertexNormals()
    return standing([canopy.translate(0, height, 0), under.translate(0, height - 0.012, 0), painted(new THREE.CylinderGeometry(0.024, 0.028, height + 0.25, 9).translate(0, (height + 0.25) / 2, 0), '#5a3a22'), painted(new THREE.CylinderGeometry(0.17, 0.2, 0.07, 18).translate(0, 0.035, 0), '#4a4c50'),
        painted(new THREE.SphereGeometry(0.05, 10, 8).translate(0, height + 0.29, 0), colours[0])], place)
}

// Tall flowers standing in a bed: { at: [x, y, z], height, colour }.
export function sunflowers(items) {
    // Seen from behind too, over a fence: petals and leaves have backs, and a green cup holds the head.
    const petals = (height, back) => {
        const face = new THREE.CircleGeometry(0.18, 32)
        const at = face.getAttribute('position')
        // Sixteen of them, pointed, tipped a little forward.
        for (let index = 1; index < at.count; index += 1) at.setXYZ(index, ...[at.getX(index), at.getY(index)].map(value => value * (index % 2 ? 1 : 0.72)), index % 2 ? 0.03 : 0.014)
        if (back) face.scale(1, 1, -1).rotateY(Math.PI)
        face.computeVertexNormals()
        return face.translate(0, height, back ? 0.026 : 0.028)
    }
    const leaf = (up, side, back) => new THREE.CircleGeometry(0.11, 6).rotateY(back ? Math.PI : 0).scale(1, 0.6, 1).rotateX(-0.9).translate(side * 0.1, up, 0.02)
    const tone = height => (px, py) => 0.72 + 0.34 * Math.min(1, Math.hypot(px, py - height) / 0.17)
    return items.flatMap(({ at: [x, y, z], height, turn, colour = '#ffc21a' }) => standing([
        painted(new THREE.CylinderGeometry(0.012, 0.018, height, 5).translate(0, height / 2, 0), '#4a7a2a'),
        ...[[0.4, -1], [0.62, 1]].flatMap(([up, side]) => [painted(leaf(height * up, side, false), '#5a8a32'), painted(leaf(height * up, side, true), '#4a7228')]),
        painted(petals(height, false), colour, tone(height)), painted(petals(height, true), colour, (px, py) => 0.8 * tone(height)(px, py)),
        painted(new THREE.SphereGeometry(0.078, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.45).translate(0, height, 0.028), '#5a3416'),
        painted(new THREE.ConeGeometry(0.075, 0.05, 9, 1, true).rotateX(-Math.PI / 2).translate(0, height, 0.003), '#4a7a2a'),
    ], { position: [x, y, z], turn }))
}
