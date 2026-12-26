import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MUSEUM_DIMENSIONS, MUSEUM_PORTAL, MUSEUM_PORTAL_CURTAIN, museumDoorAssemblyPose } from '../../utils/museumLayout'

// What fills a doorway as it looks from far down the hall: its brass, the
// closed curtains and the name board, in one plain draw. (Its stone and the
// panels either side are the hall's mouldings.) In the doorway's own frame (+z into the hall), like the real one's trim.
export function createMuseumFarDoorway(curtain) {
    const parts = []
    const tone = new THREE.Color()
    const add = (geometry, colour, place, scale, shaded = false, gain = 1) => {
        const part = geometry.index ? geometry.toNonIndexed() : geometry.clone()
        if (scale) part.scale(...scale)
        part.translate(...place)
        const count = part.getAttribute('position').count
        const shades = shaded ? part.getAttribute('color') : null
        const colours = new Float32Array(count * 3)
        tone.set(colour).multiplyScalar(gain)
        for (let index = 0; index < count; index += 1) {
            const shade = shades ? shades.getX(index) : 1
            colours.set([tone.r * shade, tone.g * shade, tone.b * shade], index * 3)
        }
        part.computeVertexNormals()
        for (const name of Object.keys(part.attributes)) if (name !== 'position' && name !== 'normal') part.deleteAttribute(name)
        part.setAttribute('color', new THREE.BufferAttribute(colours, 3))
        parts.push(part)
    }
    const box = new THREE.BoxGeometry()
    const radius = MUSEUM_DIMENSIONS.doorwayWidth / 2
    const { bandWidth, depth, springHeight, rise, signHeight, signRear, signSurroundWidth, signSurroundHeight } = MUSEUM_PORTAL
    // The gilt line round its opening.
    const band = (inner, outer, thick, colour, z) => {
        const at = (step, offset) => [Math.cos(Math.PI * (1 - step / 12)) * (radius + offset), springHeight + Math.sin(Math.PI * step / 12) * (rise + offset)]
        const shape = new THREE.Shape(Array.from({ length: 13 }, (_, step) => new THREE.Vector2(...at(step, inner)))
            .concat(Array.from({ length: 13 }, (_, step) => new THREE.Vector2(...at(12 - step, outer)))))
        const geometry = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, steps: 1, curveSegments: 1 })
        add(geometry, colour, [0, 0, z])
        geometry.dispose()
    }
    band(0.035, 0.08, 0.018, '#927044', depth)
    for (const side of [-1, 1]) {
        add(box, '#927044', [side * (radius + bandWidth / 2), 1.38, depth + 0.004], [0.045, 2.02, 0.012])
    }
    // The curtains, drawn, with their hem and rail, a little way into the wall.
    const pose = museumDoorAssemblyPose(1, 0)
    const cloth = pose.trim[0] - (MUSEUM_DIMENSIONS.hallHalfWidth + MUSEUM_PORTAL_CURTAIN.depth)
    const { panelWidth } = MUSEUM_PORTAL_CURTAIN
    for (const side of [-1, 1]) {
        const x = side * (panelWidth / 2 - 0.025)
        add(curtain, '#8a2436', [x, 2.075, cloth], [panelWidth, 4.16, 1], true)
        add(box, '#a87a3a', [x, 0.11, cloth + 0.05], [panelWidth, 0.19, 0.02])
        // The walnut linings of the opening.
        add(box, '#5a3420', [side * (radius + 0.02), 1.36, (cloth + 0.2) / 2], [0.1, 2.72, 0.2 - cloth])
    }
    add(box, '#765630', [0, 4.2, cloth - 0.01], [radius * 2 + 0.22, 0.16, 0.18])
    // The board with the room's name on it, unreadable from here. (The real
    // one is lit from within, so to speak: it takes no light from the hall.)
    const sign = pose.sign[0] - pose.trim[0]
    add(box, '#6b4028', [0, signHeight, -sign + signRear + 0.05], [signSurroundWidth, signSurroundHeight, 0.1])
    add(box, '#a87c43', [0, signHeight, -sign - 0.02], [3.28, 0.92, 0.1])
    add(box, '#6d6c6a', [0, signHeight, -sign + 0.05], [3.0, 0.66, 0.06], false, 3)
    // (Its lettering, a pale line; and the thin gilt one round the field.)
    add(box, '#ffffff', [0, signHeight + 0.05, -sign + 0.075], [1.5, 0.12, 0.02], false, 1.6)
    add(box, '#7d6544', [0, signHeight, -sign + 0.045], [3.12, 0.78, 0.04])
    const merged = mergeGeometries(parts, false)
    parts.forEach(part => part.dispose())
    box.dispose()
    merged.computeBoundingSphere()
    return merged
}
export const FAR_DOORWAY_MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 })
FAR_DOORWAY_MATERIAL.name = 'museum-far-doorway'
