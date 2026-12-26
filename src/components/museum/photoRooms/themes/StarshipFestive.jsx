import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { hologramMaterial } from './starshipShaders'
import { Hologram } from './RoomPieces'
import { useTime } from '../kit'

// Late December on the bridge (fetched only then): somebody on the night
// watch has reprogrammed the holotable, and the planet wears a hat.
export default function HologramHat() {
    const { cap, wool, red, white } = useMemo(() => {
        const cone = new THREE.LatheGeometry([[0.2, 0], [0.17, 0.08], [0.12, 0.17], [0.065, 0.25], [0.01, 0.32]].map(([r, y]) => new THREE.Vector2(r, y)), 28)
        const position = cone.getAttribute('position')
        for (let index = 0; index < position.count; index += 1) {
            const up = position.getY(index) / 0.32
            position.setXY(index, position.getX(index) + 0.19 * up * up, position.getY(index) - 0.12 * up ** 3)
        }
        cone.computeVertexNormals()
        const [red, white] = [hologramMaterial('#ff3428'), hologramMaterial('#eafcff')]
        // (Thin light, or the brim burns out where its near and far sides add up.)
        white.uniforms.opacity.value = 0.5
        return { cap: cone, wool: mergeGeometries([new THREE.TorusGeometry(0.2, 0.042, 10, 36).rotateX(Math.PI / 2), new THREE.SphereGeometry(0.052, 16, 10).translate(0.2, 0.2, 0)]),
            red, white }
    }, [])
    useTime([red, white])
    useEffect(() => () => { for (const item of [cap, wool, red, white]) item.dispose() }, [cap, wool, red, white])
    // Set jauntily, off the pole.
    return <group position={[0.06, 0.2, 0]} rotation={[0.1, 0, -0.22]} scale={[1.42, 1.3, 1.42]}>
        <Hologram geometry={cap} material={red} />
        <Hologram geometry={wool} material={white} />
    </group>
}
