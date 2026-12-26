import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { bothSides, clearOfFog, glassy, insideOut, RoomPaint } from './roomPaint'
import { oneShader } from './roomShaders'

// What three keys a program by, of all that these differ in.
const key = material => [material.side, material.fog, material.toneMapped, Boolean(material.map), !material.transparent && material.blending === THREE.NormalBlending, material.customProgramCacheKey()].join()

describe('RoomPaint', () => {
    it('is one shader however it is asked for, and still draws as asked', () => {
        const paints = [{}, { side: THREE.BackSide }, { transparent: true, blending: THREE.AdditiveBlending, fog: false }, { toneMapped: false, side: THREE.DoubleSide }].map(options => new RoomPaint(options))
        expect(new Set(paints.map(key)).size).toBe(1)
        expect(paints.map(paint => paint.look.value.toArray())).toEqual([[1, 1, 1, 1], [1, 1, -1, 1], [0, 0, 1, 1], [1, 1, 0, 0]])
        expect(paints[2].blending).toBe(THREE.AdditiveBlending)
        expect(paints[0].blending).toBe(THREE.NoBlending)
    })
    it('finds every place it writes to in three\'s own shader', () => {
        const paint = new RoomPaint()
        const shader = { uniforms: {}, fragmentShader: THREE.ShaderLib.basic.fragmentShader }
        paint.onBeforeCompile(shader)
        expect(shader.uniforms.roomLook).toBe(paint.look)
        for (const piece of ['uniform vec4 roomLook', 'discard', 'roomLook.w', 'roomLook.x', 'roomLook.y']) expect(shader.fragmentShader).toContain(piece)
    })
    it('copies its look', () => expect(new RoomPaint({ fog: false, transparent: true }).clone().look.value.toArray()).toEqual([0, 0, 1, 1]))
})

describe('shapes seen from the other side', () => {
    const facing = geometry => {
        const [a, b, c] = [0, 1, 2].map(index => new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('position'), index))
        return new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3()).dot(new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('normal'), 0))
    }
    it('turns faces and normals together', () => {
        const plane = new THREE.PlaneGeometry(1, 1)
        expect(insideOut(plane).getAttribute('normal').getZ(0)).toBe(-1)
        expect(facing(insideOut(plane))).toBeCloseTo(1)
        const both = bothSides(plane)
        expect(both.getAttribute('position').count).toBe(12)
        expect([0, 6].map(index => both.getAttribute('normal').getZ(index))).toEqual([1, -1])
    })
})

describe('clearOfFog', () => {
    it('wears the shader of what stands in the fog, and keeps the fog away whatever three sets', () => {
        const [near, far] = [new THREE.MeshStandardMaterial(), clearOfFog(new THREE.MeshStandardMaterial({ fog: false }))]
        expect(far.customProgramCacheKey()).toBe(near.customProgramCacheKey())
        expect(far.fog).toBe(true)
        const shader = { uniforms: { fogNear: { value: 1 }, fogFar: { value: 2 } } }
        far.onBeforeCompile(shader)
        shader.uniforms.fogNear.value = 5
        expect(shader.uniforms.fogNear.value).toBeGreaterThan(1e6)
    })
})

describe('glassy', () => {
    it('makes one shader of a window and a lit desk, and leaves both as they look', () => {
        const [pane, desk] = [glassy(new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.2 })), glassy(new THREE.MeshStandardMaterial({ emissiveMap: new THREE.Texture(), emissive: '#ffffff' }))]
        const kind = material => [Boolean(material.emissiveMap), !material.transparent && material.blending === THREE.NormalBlending].join()
        expect(kind(pane)).toBe(kind(desk))
        expect([pane.emissive.getHex(), pane.blending, desk.transparent]).toEqual([0, THREE.NormalBlending, false])
    })
})

describe('oneShader', () => {
    const vertex = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position, 1.0); }'
    it('is the same source for every part, each its own number', () => {
        const make = oneShader({ a: { vertex, fragment: 'uniform float time, level; varying vec2 vUv; void main() { gl_FragColor = vec4(time * level); }' }, b: { vertex, fragment: 'uniform float time; void main(){ gl_FragColor = vec4(time); }' } })
        const [a, b] = [make('a', { side: THREE.BackSide }), make('b', { transparent: true })]
        expect(a.fragmentShader).toBe(b.fragmentShader)
        expect([a.uniforms.part.value, b.uniforms.part.value, a.uniforms.seenFrom.value]).toEqual([0, 1, -1])
        expect(a.fragmentShader.match(/uniform float time;/g)).toHaveLength(1)
        expect(a.fragmentShader).toContain('uniform float level;')
        expect(a.side).toBe(b.side)
    })
    it('has every part say which picture it looks at, even none', () => {
        const vertex = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(0.0); }'
        const make = oneShader({ keys: { vertex, fragment: 'uniform sampler2D map; varying vec2 vUv; void main() { gl_FragColor = texture2D(map, vUv); }' }, glow: { vertex, fragment: 'void main() { gl_FragColor = vec4(1.0); }' } })
        const map = { value: {} }
        expect(make('keys', { uniforms: { map } }).uniforms.map).toBe(map)
        expect(make('glow').uniforms.map).toEqual({ value: null })
        expect(make('glow').uniforms.map).not.toBe(make('glow').uniforms.map)
    })

    it('will not join two that mean different things by a name', () => {
        expect(() => oneShader({ a: { vertex, fragment: 'uniform float x; void main(){}' }, b: { vertex, fragment: 'uniform vec3 x; void main(){}' } })).toThrow('x')
        expect(() => oneShader({ a: { vertex, fragment: 'float f(float x) { return x; } void main(){}' }, b: { vertex, fragment: 'float f(float x) { return 1.0; } void main(){}' } })).toThrow('f')
    })
})
