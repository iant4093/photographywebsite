import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { shareOneEffect } from './museumOneEffect'

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
const effect = (fragmentShader, options = {}) => new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, transparent: true, ...options })
const shape = new THREE.PlaneGeometry()

describe('one shader for small effects', () => {
    it('puts them side by side, each with its own uniforms and way of being laid over', () => {
        const time = { value: 3 }
        const lists = { shared: { time } }
        const glow = effect('uniform float time; varying vec2 vUv; float wave(float x) { return sin(x + time); } void main() { gl_FragColor = vec4(wave(vUv.x)); }', { uniforms: lists.shared, blending: THREE.AdditiveBlending })
        const veil = effect('uniform float time; uniform sampler2D picture; varying vec2 vUv; float wave(float x) { return x; } void main() { gl_FragColor = texture2D(picture, vUv) * wave(time); }', { uniforms: lists.shared })
        const scene = new THREE.Scene()
        scene.add(new THREE.Mesh(shape, glow), new THREE.Mesh(shape, veil))
        shareOneEffect(scene)
        expect(glow.fragmentShader).toBe(veil.fragmentShader)
        expect(glow.fragmentShader.match(/void effect_\d\(\)/g)).toHaveLength(2)
        // One list given to both does not make them one.
        expect([glow.uniforms.museumEffect.value, veil.uniforms.museumEffect.value]).toEqual([1, 2])
        time.value = 7
        expect(glow.uniforms.e1_time.value).toBe(7)
        // The other's picture is named, with none.
        expect(glow.uniforms.e2_picture).toEqual({ value: null })
        expect([glow.uniforms.museumBlend.value, veil.uniforms.museumBlend.value]).toEqual([2, 1])
        expect(glow.blending).toBe(veil.blending)
    })

    it('leaves one by itself, and those it does not understand', () => {
        const alone = effect('void main() { gl_FragColor = vec4(1.0); }')
        const odd = effect('struct Ray { vec3 at; }; void main() { gl_FragColor = vec4(1.0); }')
        const scene = new THREE.Scene()
        scene.add(new THREE.Mesh(shape, alone), new THREE.Mesh(shape, odd))
        const before = [alone.fragmentShader, odd.fragmentShader]
        shareOneEffect(scene)
        expect([alone.fragmentShader, odd.fragmentShader]).toEqual(before)
    })

    it('makes one that comes later wear what is there', () => {
        const [a, b] = ['0.25', '0.75'].map(value => `void main() { gl_FragColor = vec4(${value}); }`)
        const first = new THREE.Scene()
        const [one, two] = [effect(a), effect(b)]
        first.add(new THREE.Mesh(shape, one), new THREE.Mesh(shape, two))
        shareOneEffect(first)
        const later = new THREE.Scene()
        const third = effect(b)
        later.add(new THREE.Mesh(shape, third))
        shareOneEffect(later)
        expect(third.fragmentShader).toBe(one.fragmentShader)
        expect(third.uniforms.museumEffect.value).toBe(two.uniforms.museumEffect.value)
    })
})
