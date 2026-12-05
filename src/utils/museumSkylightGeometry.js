import { Box3, BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, PlaneGeometry, Sphere, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MUSEUM_SKYLIGHT } from './museumSkylights'

function tint(geometry, color) {
    const value = new Color(color)
    const colors = []
    for (let index = 0; index < geometry.attributes.position.count; index += 1) colors.push(value.r, value.g, value.b)
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
    return geometry
}

function merge(parts) {
    if (!parts.length) return null
    const geometry = mergeGeometries(parts, false)
    parts.forEach(part => part.dispose())
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
}

export function createMuseumSkylightGeometry(skylights) {
    const frames = []
    const panes = []
    for (const skylight of skylights) {
        const [x, , z] = skylight.position
        const [width, depth] = skylight.size
        const trim = MUSEUM_SKYLIGHT.frameWidth
        const addBox = (size, center, color) => frames.push(tint(new BoxGeometry(...size).translate(...center), color))
        const faceHeight = 0.075
        const faceY = MUSEUM_SKYLIGHT.frameBottomY + faceHeight / 2
        // Side jambs run through the corners; cross pieces finish at their
        // inside edges. Adjacent parts share faces rather than crossing.
        for (const direction of [-1, 1]) {
            addBox([trim, faceHeight, depth + trim * 2], [x + direction * (width + trim) / 2, faceY, z], '#ddd7c8')
            addBox([width, faceHeight, trim], [x, faceY, z + direction * (depth + trim) / 2], '#e9e0cc')
        }
        const revealHeight = MUSEUM_SKYLIGHT.paneY - MUSEUM_SKYLIGHT.revealBottomY
        const revealY = MUSEUM_SKYLIGHT.revealBottomY + revealHeight / 2
        for (const direction of [-1, 1]) {
            addBox([0.025, revealHeight, depth], [x + direction * (width / 2 - 0.0125), revealY, z], '#a1afad')
            addBox([width - 0.05, revealHeight, 0.025], [x, revealY, z + direction * (depth / 2 - 0.0125)], '#b7c3bd')
        }
        // Fine glazing bars sit below the glass, safely inside the reveal.
        for (const direction of [-1, 1]) {
            addBox([0.048, 0.042, depth - 0.05], [x + direction * width / 6, MUSEUM_SKYLIGHT.paneY - 0.023, z], '#dce0d6')
        }
        const pane = new PlaneGeometry(width - 0.045, depth - 0.045, 3, 2)
            .rotateX(Math.PI / 2)
            .translate(x, MUSEUM_SKYLIGHT.paneY - 0.002, z)
        const colors = []
        for (let index = 0; index < pane.attributes.position.count; index += 1) {
            const offset = (pane.attributes.position.getZ(index) - z) / depth
            const color = new Color('#b9d2dc').lerp(new Color('#dae3df'), offset + 0.5)
            colors.push(color.r, color.g, color.b)
        }
        pane.setAttribute('color', new Float32BufferAttribute(colors, 3))
        panes.push(pane)
    }
    return { frames: merge(frames), panes: merge(panes) }
}

export const MUSEUM_SHAFT_MOTES_PER_BEAM = 70

function shaftAttributes(geometry, shaft) {
    const count = geometry.attributes.position.count
    const frame = [shaft.center[0], shaft.center[1], shaft.halfSize[0], shaft.halfSize[1]]
    const ray = [shaft.slope[0], shaft.slope[1], shaft.bottomY, shaft.topY]
    geometry.setAttribute('shaftFrame', new Float32BufferAttribute(Array.from({ length: count }, () => frame).flat(), 4))
    geometry.setAttribute('shaftRay', new Float32BufferAttribute(Array.from({ length: count }, () => ray).flat(), 4))
    geometry.setAttribute('shaftBar', new Float32BufferAttribute(new Array(count).fill(shaft.barU), 1))
    return geometry
}

// Every beam (and its motes) in a room is one draw. Positions stay in a unit
// local space (x/z -1..1, y 0..1) that the vertex shader sweeps along each
// opening's ray using the per-vertex shaft attributes, so the bounds are set
// here from the swept world-space corners for ordinary frustum culling.
export function createMuseumSkylightShaftGeometry(shafts) {
    if (!shafts.length) return { volume: null, motes: null }
    const bounds = new Box3()
    const corner = new Vector3()
    for (const shaft of shafts) {
        for (const y of [shaft.bottomY, shaft.topY]) {
            const drop = MUSEUM_SKYLIGHT.paneY - y
            for (const x of [-1, 1]) {
                for (const z of [-1, 1]) {
                    bounds.expandByPoint(corner.set(
                        shaft.center[0] + x * shaft.halfSize[0] + shaft.slope[0] * drop,
                        y,
                        shaft.center[1] + z * shaft.halfSize[1] + shaft.slope[1] * drop,
                    ))
                }
            }
        }
    }
    const sphere = bounds.getBoundingSphere(new Sphere())
    const volume = merge(shafts.map(shaft => shaftAttributes(new BoxGeometry(2, 1, 2).translate(0, 0.5, 0), shaft)))
    const motes = mergeGeometries(shafts.map((shaft) => {
        const positions = []
        for (let index = 0; index < MUSEUM_SHAFT_MOTES_PER_BEAM; index += 1) {
            // Low-discrepancy fill: stable between sessions and free of clumps.
            positions.push(((index * 0.618034) % 1) * 2 - 1, (index * 0.754878) % 1, ((index * 0.569840) % 1) * 2 - 1)
        }
        return shaftAttributes(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3)), shaft)
    }), false)
    for (const geometry of [volume, motes]) {
        geometry.boundingBox = bounds.clone()
        geometry.boundingSphere = sphere.clone()
    }
    return { volume, motes }
}
