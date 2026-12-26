import { ExtrudeGeometry, Shape } from 'three'
import { MUSEUM_DIMENSIONS, MUSEUM_PORTAL } from './museumLayout'

export function createMuseumArchBand(innerOffset, outerOffset, depth, steps = 48) {
    const radius = MUSEUM_DIMENSIONS.doorwayWidth / 2
    const shape = new Shape()
    const point = (angle, offset) => [
        Math.cos(angle) * (radius + offset),
        MUSEUM_PORTAL.springHeight + Math.sin(angle) * (MUSEUM_PORTAL.rise + offset),
    ]
    shape.moveTo(...point(Math.PI, innerOffset))
    for (let index = 1; index <= steps; index += 1) {
        shape.lineTo(...point(Math.PI * (1 - index / steps), innerOffset))
    }
    for (let index = 0; index <= steps; index += 1) {
        shape.lineTo(...point(Math.PI * index / steps, outerOffset))
    }
    shape.closePath()
    const geometry = new ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1, curveSegments: 48 })
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
}
