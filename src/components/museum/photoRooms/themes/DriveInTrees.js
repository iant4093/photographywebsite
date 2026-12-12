import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seeded } from '../kit'

// The woods round the Starlight, as unit trees (1 tall) placed many times:
// spruces of drooping, ragged bough tiers, and broadleaves whose crowns are
// clusters of lumpy leaf clumps with soft, rounded shading. Vertex colours
// darken the shaded heart and lift the outer tips; `near` builds the richer
// version for the ring of trees close to the fence.

const shade = (geometry, colour) => {
    const position = geometry.getAttribute('position')
    const colours = new Float32Array(position.count * 3)
    const point = new THREE.Vector3()
    for (let index = 0; index < position.count; index += 1) {
        point.fromBufferAttribute(position, index)
        const value = colour(point)
        colours.set([value, value * 1.04, value * 0.96], index * 3)
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    return geometry
}

const finish = parts => {
    const merged = mergeGeometries(parts.map(part => {
        const flat = part.index ? part.toNonIndexed() : part
        for (const name of Object.keys(flat.attributes)) if (!['position', 'normal', 'color'].includes(name)) flat.deleteAttribute(name)
        return flat
    }))
    parts.forEach(part => part.dispose())
    return merged
}

const trunk = (radius, height, segments) => shade(new THREE.CylinderGeometry(radius * 0.6, radius, height, segments, 1, true).translate(0, height / 2, 0), () => 0.42)

// A spruce: tiers of boughs, each a skirt whose rim is cut into drooping
// points (every other rim vertex pulled in and up), turned at random.
export function spruceGeometry(near) {
    const random = seeded(near ? 61 : 62)
    const tiers = near ? 8 : 5
    const points = near ? 9 : 6
    const parts = [trunk(0.035, 0.3, 6)]
    for (let tier = 0; tier < tiers; tier += 1) {
        const f = tier / (tiers - 1)
        const radius = 0.5 * (1 - f * 0.86) * (0.92 + random() * 0.16)
        const y = 0.14 + f * 0.74
        const height = 0.2 + (1 - f) * 0.12
        const segments = points * 2
        const cone = new THREE.ConeGeometry(radius, height, segments, near ? 2 : 1, true, random() * Math.PI)
        const position = cone.getAttribute('position')
        for (let index = 0; index < position.count; index += 1) {
            const x = position.getX(index)
            const z = position.getZ(index)
            const along = 0.5 - position.getY(index) / height // 0 at the tip, 1 at the rim
            if (along < 0.01) continue
            const angle = Math.atan2(z, x)
            const step = Math.round((angle + Math.PI) / (Math.PI * 2) * segments) % segments
            // The same for both copies of the seam's vertex, so the rim stays closed.
            const hash = Math.abs(Math.sin(step * 12.9898 + tier * 78.233) * 43758.5453) % 1
            const tip = step % 2 === 0
            const notch = tip ? 1 + hash * 0.12 : 0.66 + hash * 0.1
            // Rim points droop; the skirt bellies out a little between tip and rim.
            const rim = along > 0.99
            const pull = rim ? notch : 1 + 0.08 * Math.sin(along * Math.PI)
            position.setXYZ(index, x * pull, position.getY(index) - (rim ? (tip ? 0.05 + hash * 0.03 : -0.015) : 0), z * pull)
        }
        cone.computeVertexNormals()
        cone.translate(0, y + height / 2, 0)
        parts.push(shade(cone, point => {
            const out = Math.hypot(point.x, point.z) / Math.max(0.05, radius)
            return 0.5 + 0.5 * Math.min(1, out) * (0.8 + 0.2 * f) + (random() - 0.5) * 0.12
        }))
    }
    return finish(parts)
}

// A broadleaf: a trunk forking into two limbs, under a crown of leaf clumps
// spread over an egg-shaped shell. Each clump is a lumpy ball; its normals
// lean out from the crown's centre, so the crown shades as one soft mass.
export function broadleafGeometry(near) {
    const random = seeded(near ? 71 : 72)
    const parts = [trunk(0.06, 0.55, 7)]
    for (const side of [-1, 1]) {
        const limb = new THREE.CylinderGeometry(0.022, 0.04, 0.4, 6, 1, true).translate(0, 0.2, 0)
        limb.rotateZ(side * 0.5).rotateY(random() * 3).translate(0, 0.5, 0)
        parts.push(shade(limb, () => 0.4))
    }
    const centre = new THREE.Vector3(0, 0.98, 0)
    // Near crowns: finer, bumpier clumps, so their edge against the sky is a leafy scallop, not big facets.
    const clumps = near ? 20 : 9
    const point = new THREE.Vector3()
    const out = new THREE.Vector3()
    for (let index = 0; index < clumps; index += 1) {
        // Spread over the shell by a golden-angle spiral, jittered.
        const v = 1 - (index + 0.5) / clumps * 1.7
        const ring = Math.sqrt(Math.max(0, 1 - v * v))
        const angle = index * 2.4 + random() * 0.5
        const r = (near ? 0.15 : 0.22) * (0.75 + random() * 0.5)
        const reach = near ? 0.43 + random() * 0.04 : 0.42
        const at = new THREE.Vector3(Math.cos(angle) * ring * reach, v * 0.37, Math.sin(angle) * ring * reach).add(centre)
        const solid = new THREE.IcosahedronGeometry(r, near ? 2 : 0)
        solid.deleteAttribute('normal')
        solid.deleteAttribute('uv')
        const clump = mergeVertices(solid)
        solid.dispose()
        const position = clump.getAttribute('position')
        const phase = random() * 6
        for (let vertex = 0; vertex < position.count; vertex += 1) {
            point.fromBufferAttribute(position, vertex)
            const n = point.clone().normalize()
            point.multiplyScalar(1 + 0.18 * Math.sin(n.x * 7 + phase) * Math.sin(n.z * 6 + phase * 1.3) + (near ? 0.1 * Math.sin(n.y * 13 + phase) * Math.cos(n.x * 11 - phase) : 0)
                + (random() - 0.5) * (near ? 0.26 : 0.2))
            point.y *= 0.85
            position.setXYZ(vertex, point.x, point.y, point.z)
        }
        clump.translate(at.x, at.y, at.z)
        clump.computeVertexNormals()
        const normal = clump.getAttribute('normal')
        for (let vertex = 0; vertex < position.count; vertex += 1) {
            point.fromBufferAttribute(position, vertex)
            out.subVectors(point, centre).normalize()
            normal.setXYZ(vertex, ...point.fromBufferAttribute(normal, vertex).lerp(out, 0.55).normalize().toArray())
        }
        parts.push(shade(clump, p => {
            const height = (p.y - 0.6) / 0.75
            const outer = p.clone().sub(centre).length() / 0.6
            return 0.36 + 0.42 * Math.min(1, Math.max(0, height)) + 0.3 * Math.min(1, outer) + (random() - 0.5) * 0.1
        }))
    }
    return finish(parts)
}
