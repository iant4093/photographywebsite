import * as THREE from 'three'
import { glowTexture } from '../kit'

// A soft glow sprite whose opacity the caller animates (see setFlare in
// roomAmbience.js): hidden until it is given some.
export function Flare({ ref, position, color, size = 1, softness = 1.6, additive = true, renderOrder = 6 }) {
    return <sprite ref={ref} position={position} scale={[size, size, 1]} renderOrder={renderOrder} visible={false}>
        <spriteMaterial map={glowTexture(softness)} color={color} transparent opacity={0} depthWrite={false}
            blending={additive ? THREE.AdditiveBlending : THREE.NormalBlending} toneMapped={false} fog={false} />
    </sprite>
}
