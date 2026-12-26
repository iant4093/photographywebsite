import * as THREE from 'three'
import { wearOneShader } from './museumOneShader'

// The soft dark patches under everybody: one beneath the body, and one under
// each shoe, hand, hip, chest and head that is near the floor. Up to eight a
// person, each once a draw of its own, they are all one shape now, written
// afresh every frame: a draw for the whole room.
const RIM = 10
const POINTS = RIM + 1
const COLOUR = '#16110d'
const SWATCH = new THREE.PlaneGeometry(0.01, 0.01)

// Across, from the middle of a patch to its rim; up, how dark it is.
function makeFalloff() {
    const size = 32
    const pixels = new Uint8Array(size * size * 4).fill(255)
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
        const falloff = 1 - THREE.MathUtils.smoothstep(x / (size - 1), 0.12, 0.97)
        pixels[(y * size + x) * 4 + 3] = Math.round(255 * falloff * falloff * y / (size - 1))
    }
    const texture = new THREE.DataTexture(pixels, size, size)
    texture.magFilter = THREE.LinearFilter
    texture.minFilter = THREE.LinearFilter
    texture.needsUpdate = true
    return texture
}

let material = null
// A picture laid over what is there, looking at no lamps: the same shader for the
// cat's shadow and its moth.
export const museumLaidOver = finish => wearOneShader(finish, 'museum-laid-over')
const around = Array.from({ length: RIM }, (_, index) => [Math.cos(index / RIM * Math.PI * 2), Math.sin(index / RIM * Math.PI * 2)])

function shade() {
    material ??= museumLaidOver(new THREE.MeshBasicMaterial({ color: COLOUR, map: makeFalloff(), transparent: true, depthWrite: false }))
    return material
}

// A scrap of it, never seen: every visitor carries one, so that a room made
// ready for them (museumVisitorPrograms) has the shader for what lies beneath them too.
export function museumGroundShadowSwatch() {
    const swatch = new THREE.Mesh(SWATCH, shade())
    swatch.name = 'ground-shadow-swatch'
    swatch.visible = false
    return swatch
}

export function createMuseumGroundShadows(people = 24) {
    const most = people * 8
    const geometry = new THREE.BufferGeometry()
    const position = new THREE.BufferAttribute(new Float32Array(most * POINTS * 3), 3).setUsage(THREE.DynamicDrawUsage)
    const uv = new THREE.BufferAttribute(new Float32Array(most * POINTS * 2), 2).setUsage(THREE.DynamicDrawUsage)
    const index = new Uint16Array(most * RIM * 3)
    for (let patch = 0; patch < most; patch += 1) for (let side = 0; side < RIM; side += 1) {
        index.set([patch * POINTS, patch * POINTS + 1 + (side + 1) % RIM, patch * POINTS + 1 + side], (patch * RIM + side) * 3)
    }
    geometry.setAttribute('position', position)
    geometry.setAttribute('uv', uv)
    // Nothing here is lit, but a shape without normals gets a shader of its own.
    geometry.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from({ length: most * POINTS * 3 }, (_, slot) => (slot % 3 === 1 ? 127 : 0)), 3, true))
    geometry.setIndex(new THREE.BufferAttribute(index, 1))
    const mesh = new THREE.Mesh(geometry, shade())
    mesh.name = 'ground-shadows'
    mesh.frustumCulled = false
    mesh.raycast = () => {}
    mesh.visible = false
    let count = 0
    return {
        mesh,
        get count() { return count },
        // A patch at (x, y, z), `width` by `depth` (m) and turned by `yaw`, `dark` 0..1.
        add(x, y, z, width, depth, yaw, dark) {
            if (count >= most || !(dark > 0.004)) return
            // The first of them says how far off the whole of it is, for the drawing order.
            if (!count) mesh.position.set(x, 0, z)
            const at = count * POINTS
            const cos = Math.cos(yaw)
            const sin = Math.sin(yaw)
            const v = Math.min(1, dark) * 31 / 32 + 0.5 / 32
            const { x: fromX, z: fromZ } = mesh.position
            position.setXYZ(at, x - fromX, y, z - fromZ)
            uv.setXY(at, 0.5 / 32, v)
            for (let side = 0; side < RIM; side += 1) {
                const across = around[side][0] * width / 2
                const along = around[side][1] * depth / 2
                position.setXYZ(at + 1 + side, x + across * cos + along * sin - fromX, y, z - across * sin + along * cos - fromZ)
                uv.setXY(at + 1 + side, 1 - 0.5 / 32, v)
            }
            count += 1
        },
        // Once everybody has laid theirs down for this frame.
        finish() {
            mesh.visible = count > 0
            if (count) {
                geometry.setDrawRange(0, count * RIM * 3)
                for (const attribute of [position, uv]) {
                    attribute.clearUpdateRanges()
                    attribute.addUpdateRange(0, count * POINTS * attribute.itemSize)
                    attribute.needsUpdate = true
                }
            }
            count = 0
        },
        dispose() {
            mesh.removeFromParent()
            geometry.dispose()
        },
    }
}
