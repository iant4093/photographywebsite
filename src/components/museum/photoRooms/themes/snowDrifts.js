import * as THREE from 'three'
import { surfaceDetail } from '../kit'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Wind-packed: soft tone over it, a grainy crust and the odd glinting crystal.
export const snowMaterial = () => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#e6edf8', roughness: 0.92, emissive: '#2a3448', emissiveIntensity: 0.2 }), 'snow', { scale: 7, mottle: 0.3, bump: 0.8, sparkle: 0.5 })

// Snow lying where it settled. Each drift is a mound with soft shoulders and an
// uneven crest, thin or gone where the wind has scoured it: one mesh for all.
// `grain` is how far apart its points are, in metres.
export function snowGeometry(drifts) {
    const parts = drifts.map(({ position: [x, y, z], turn = 0, scale: [w, h, d], pool = false, grain = 0.28 }, number) => {
        const columns = Math.min(90, Math.max(7, Math.round(w / grain)))
        const rows = Math.min(90, Math.max(7, Math.round(d / grain)))
        const geometry = new THREE.PlaneGeometry(1, 1, columns, rows).rotateX(-Math.PI / 2)
        const at = geometry.getAttribute('position')
        for (let index = 0; index < at.count; index += 1) {
            const [u, v] = [at.getX(index), at.getZ(index)]
            const [px, pz] = [x + u * w, z + v * d]
            const wave = 0.5 + 0.25 * Math.sin(px * 2.9 + number * 2.1 + Math.sin(pz * 1.3)) + 0.25 * Math.sin(pz * 3.4 + number + Math.sin(px * 2.7) * 1.4)
            const [edgeU, edgeV] = [1 - (Math.abs(u) * 2) ** 5, 1 - (Math.abs(v) * 2) ** 5]
            const lift = h * (0.5 + 1.1 * wave) * Math.max(0, edgeU * edgeV) ** 0.4
            // The rims wander in and out instead of running dead straight.
            const ragged = 1 - 0.1 * (1 - wave)
            if (pool) {
                // A shallow pool of it: the square drawn into a round with a wandering shore,
                // steep at its rim so that it stands clear of the wet ground's reflections.
                const reach = Math.max(Math.abs(u), Math.abs(v)) * 2
                const way = Math.atan2(v, u)
                const shore = reach * (0.8 + 0.16 * Math.sin(way * 3 + number * 2) + 0.09 * Math.sin(way * 7 + number))
                at.setXYZ(index, Math.cos(way) * shore * w / 2, h * (1 - reach ** 7) * (0.65 + 0.7 * wave) - 0.006, Math.sin(way) * shore * d / 2)
                continue
            }
            at.setXYZ(index, u * w * (w < d ? ragged : 1), lift - 0.004, v * d * (d <= w ? ragged : 1))
        }
        geometry.computeVertexNormals()
        return geometry.rotateY(turn).translate(x, y, z).toNonIndexed()
    })
    const merged = mergeGeometries(parts)
    parts.forEach(part => part.dispose())
    return merged
}
