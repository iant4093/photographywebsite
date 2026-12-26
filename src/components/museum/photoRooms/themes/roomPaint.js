import { extend } from '@react-three/fiber'
import * as THREE from 'three'
import { whiteDot } from './LairReefShapes'

// Fewer shaders for the lair, the reef and the starship. Every program a room
// needs takes tens of milliseconds to build before its first draw, and three
// builds another for each small difference between two materials: seen from
// both sides or one, see-through or solid, in the fog or out of it, with a
// picture or without. Here those are numbers, or a few more triangles.

// Anything unlit: MeshBasicMaterial, asked for in the usual way, but all of
// them one program (two with repeated pieces). `look` holds what would
// otherwise each be a program: how much fog and tone mapping it takes,
// whether it is solid, and which side is seen (1 front, -1 back, 0 both).
const AFTER_TONE = /* glsl */`
#ifdef TONE_MAPPING
gl_FragColor.rgb = mix(gl_FragColor.rgb, toneMapping(gl_FragColor.rgb), roomLook.w);
#endif`
const AFTER_FOG = /* glsl */`
vec3 clearOfFog = gl_FragColor.rgb;
#include <fog_fragment>
gl_FragColor.rgb = mix(clearOfFog, gl_FragColor.rgb, roomLook.x);`

export class RoomPaint extends THREE.MeshBasicMaterial {
    constructor(options) {
        super()
        // Drawn once, not back faces first and then front: that is two programs, and two draws.
        this.forceSinglePass = true
        this.map = whiteDot()
        if (options) this.setValues(options)
    }

    // (Made when first asked for: three's own constructor already sets some of these.)
    get look() {
        this.roomLook ??= { value: new THREE.Vector4(1, 1, 1, 1) }
        return this.roomLook
    }

    get fog() { return true }
    set fog(on) { this.look.value.x = on ? 1 : 0 }
    get toneMapped() { return true }
    set toneMapped(on) { this.look.value.w = on ? 1 : 0 }
    get side() { return THREE.DoubleSide }
    set side(side) { this.look.value.z = side === THREE.DoubleSide ? 0 : side === THREE.BackSide ? -1 : 1 }
    get transparent() { return this.look.value.y === 0 }
    set transparent(on) { this.look.value.y = on ? 0 : 1 }
    // Solid ones are written as they are, which is what three does for them anyway.
    get blending() { return this.transparent ? this.mixing : THREE.NoBlending }
    set blending(mode) { this.mixing = mode }

    onBeforeCompile(shader) {
        shader.uniforms.roomLook = this.look
        shader.fragmentShader = shader.fragmentShader
            .replace('void main() {', 'uniform vec4 roomLook;\nvoid main() {\nif (roomLook.z * (gl_FrontFacing ? 1.0 : -1.0) < 0.0) discard;')
            .replace('#include <tonemapping_fragment>', `gl_FragColor.a = max(gl_FragColor.a, roomLook.y);${AFTER_TONE}`)
            .replace('#include <fog_fragment>', AFTER_FOG)
    }

    customProgramCacheKey() { return 'room-paint' }

    copy(source) {
        super.copy(source)
        if (source.roomLook) this.look.value.copy(source.roomLook.value)
        if (source.mixing !== undefined) this.mixing = source.mixing
        return this
    }
}
// <roomPaint .../> in place of <meshBasicMaterial .../>.
extend({ RoomPaint })

// ------------------------------------------------------------------ lit things

// Out of the fog, by the same shader as what stands in it: for this one the
// fog begins further off than anything is.
const PLAIN_KEY = THREE.Material.prototype.onBeforeCompile.toString()
const never = distance => Object.defineProperty({}, 'value', { get: () => distance, set() {}, enumerable: true })
export function clearOfFog(material) {
    const before = material.onBeforeCompile
    const plain = before === THREE.Material.prototype.onBeforeCompile
    const key = plain ? PLAIN_KEY : material.customProgramCacheKey()
    material.fog = true
    material.onBeforeCompile = function (shader, renderer) {
        before.call(this, shader, renderer)
        shader.uniforms.fogNear = never(1e8)
        shader.uniforms.fogFar = never(2e8)
    }
    material.customProgramCacheKey = () => key
    // (Its shading is still three's own: sharePrograms treats it as such.)
    if (plain) material.userData.movesOnly = true
    return material
}

// What is lit and see-through, and what is lit, solid and has a picture that
// glows, by one shader: the glass has a glow of no strength, and the solid
// thing is written as it is, which is what three does for it anyway.
export function glassy(material) {
    material.emissiveMap ??= whiteDot()
    if (!material.transparent) material.blending = THREE.NoBlending
    return material
}

function turned(geometry) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry.clone()
    for (const attribute of Object.values(flat.attributes)) {
        const { array, itemSize } = attribute
        for (let at = 0; at < array.length; at += itemSize * 3) for (let k = 0; k < itemSize; k += 1) {
            [array[at + itemSize + k], array[at + 2 * itemSize + k]] = [array[at + 2 * itemSize + k], array[at + itemSize + k]]
        }
    }
    const normal = flat.getAttribute('normal')
    if (normal) for (let index = 0; index < normal.array.length; index += 1) normal.array[index] *= -1
    return flat
}

// The same shape seen from inside: for BackSide, by the shader the rest of the room wears.
export const insideOut = turned

// The same shape with a second face on its back: for DoubleSide on a thing of
// few triangles. What faces away costs nothing to fill.
export function bothSides(geometry) {
    const back = turned(geometry)
    const front = geometry.index ? geometry.toNonIndexed() : geometry
    const both = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(front.attributes)) {
        const array = new attribute.array.constructor(attribute.array.length * 2)
        array.set(attribute.array)
        array.set(back.attributes[name].array, attribute.array.length)
        both.setAttribute(name, new THREE.BufferAttribute(array, attribute.itemSize, attribute.normalized))
    }
    back.dispose()
    if (front !== geometry) front.dispose()
    return both
}
