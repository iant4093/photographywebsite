import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { FILM_LOOKS, filmMaterial } from './filmLooks'
import { STAIN_LOOKS } from './groundMarks'
import { POINT_LOOKS, pointMaterial } from './pointLooks'
import { bothSides, lookMaterial, shaderFamily, trimFamilies, withNormals } from './shaderFamily'

const source = { look: 'void main() { gl_FragColor = vec4(1.0); }' }

describe('shader families', () => {
    it('gives every look its own way in, and keeps their names apart', () => {
        const family = shaderFamily({
            one: { vertex: 'uniform float time; attribute vec4 seed; varying float vAlpha; void main() { vAlpha = seed.x * time; gl_Position = vec4(0.0); }', fragment: 'varying float vAlpha; void main() { gl_FragColor = vec4(vAlpha); }' },
            two: { vertex: 'uniform float time; varying float vFade; varying vec2 vUv; void main() { vFade = time; vUv = uv; gl_Position = vec4(1.0); }', fragment: 'varying vec2 vUv; varying float vFade; void main() { gl_FragColor = vec4(vUv, vFade, 1.0); }' },
        })
        expect(family.vertexShader.match(/uniform float time;/g)).toHaveLength(1)
        // Both looks' first number travels in the same place.
        expect(family.vertexShader.match(/varying float/g)).toHaveLength(1)
        expect(family.vertexShader).toContain('v_float_0 = time')
        expect(family.fragmentShader).toContain('vec4(v_vec2_0, v_float_0, 1.0)')
        expect(family.fragmentShader).toMatch(/if \(look == 0\) look0Seen\(\);\s+else if \(look == 1\) look1Seen\(\);/)
        expect(family.vertexShader.match(/void main\(/g)).toHaveLength(1)
    })

    it('will not have one name of two types', () => {
        const wind = type => ({ vertex: `uniform ${type} wind; void main() { }`, fragment: source.look })
        expect(() => shaderFamily({ one: wind('float'), two: wind('vec2') })).toThrow(/wind/)
    })

    it('keeps within what every device can take', () => {
        for (const family of [FILM_LOOKS, POINT_LOOKS, STAIN_LOOKS]) {
            // (position, normal and uv are three's own.)
            const attributes = family.vertexShader.match(/^attribute .*;$/gm) ?? []
            expect(attributes.length + 3).toBeLessThanOrEqual(16)
            const varyings = family.vertexShader.match(/^varying .*;$/gm) ?? []
            expect(varyings.length).toBeLessThanOrEqual(15)
        }
    })

    it('makes every material of a family the same shader', () => {
        const settings = material => [material.vertexShader, material.fragmentShader, material.side, material.fog, material.toneMapped, material.vertexColors,
            // What three calls opaque is a shader of its own.
            material.transparent === false && material.blending === THREE.NormalBlending].join('|')
        const films = [filmMaterial('glows', {}, { blending: THREE.AdditiveBlending }), filmMaterial('tube', {}, { solid: true }), filmMaterial('mist', {})]
        const points = [pointMaterial('motes', {}), pointMaterial('festive', {}, { blending: THREE.CustomBlending })]
        trimFamilies(new THREE.Group().add(...[...films, ...points].map(material => new THREE.Mesh(new THREE.PlaneGeometry(), material))))()
        expect(new Set(films.map(settings)).size).toBe(1)
        expect(new Set(points.map(settings)).size).toBe(1)
        expect(films.map(material => material.uniforms.look.value)).toEqual(['glows', 'tube', 'mist'].map(name => FILM_LOOKS.names.indexOf(name)))
    })

    it('keeps only the looks a room has in the shader it wears there', () => {
        const room = new THREE.Group()
        const materials = [filmMaterial('glows', {}), filmMaterial('tube', {}, { solid: true }), filmMaterial('glows', {})]
        room.add(...materials.map(material => new THREE.Mesh(new THREE.PlaneGeometry(), material)))
        const leave = trimFamilies(room)
        expect(new Set(materials.map(({ vertexShader, fragmentShader }) => vertexShader + fragmentShader)).size).toBe(1)
        const [glows, tube, mist] = ['glows', 'tube', 'mist'].map(name => FILM_LOOKS.names.indexOf(name))
        expect(materials[0].fragmentShader).toContain(`look${glows}Seen()`)
        expect(materials[0].fragmentShader).toContain(`look${tube}Seen()`)
        expect(materials[0].fragmentShader).not.toContain(`look${mist}Seen()`)
        // Something made later wears the same, if it can.
        expect(filmMaterial('tube', {}).fragmentShader).toBe(materials[0].fragmentShader)
        expect(filmMaterial('mist', {}).fragmentShader).not.toBe(materials[0].fragmentShader)
        // Again, and nothing is built anew.
        const { version } = materials[0]
        trimFamilies(room)
        expect(materials[0].version).toBe(version)
        // The room gone, each is on its own again.
        leave()
        expect(filmMaterial('tube', {}).fragmentShader).not.toContain(`look${glows}Seen()`)
    })

    it('has the corners of every shape it draws in one way carry the same, and leaves what they say alone', () => {
        const points = (look, more) => {
            const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1], 3))
            for (const [name, size] of Object.entries(more)) geometry.setAttribute(name, new THREE.Float32BufferAttribute(Array(2 * size).fill(7), size))
            return new THREE.Points(geometry, pointMaterial(look, {}))
        }
        const [halos, snow, festive] = [points('halos', { color: 3 }), points('bough', { seed: 4 }), points('festive', { color: 3, bulb: 4 })]
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(), filmMaterial('picture', {}))
        trimFamilies(new THREE.Group().add(halos, snow, festive, plate))()
        const carried = ({ geometry }) => Object.entries(geometry.attributes).map(([name, { itemSize, count }]) => `${name}${itemSize}x${count}`).sort()
        expect(carried(halos)).toEqual(['bulb4x2', 'color3x2', 'position3x2', 'seed4x2'])
        expect([carried(snow), carried(festive)]).toEqual([carried(halos), carried(halos)])
        expect([...halos.geometry.getAttribute('color').array, ...halos.geometry.getAttribute('seed').array]).toEqual([7, 7, 7, 7, 7, 7, 0, 0, 0, 0, 0, 0, 0, 0])
        expect(carried(plate)).toEqual(['normal3x4', 'position3x4', 'uv2x4'])
        // One that says less of the same is made as wide: the fourth number was 1 before.
        const [wire, lamp] = [points('strand', { color: 4, swing: 4, hang: 3 }), points('halos', { color: 3 })]
        trimFamilies(new THREE.Group().add(wire, lamp))()
        expect([...lamp.geometry.getAttribute('color').array]).toEqual([7, 7, 7, 1, 7, 7, 7, 1])
        expect(carried(lamp)).toEqual(carried(wire))
    })

    it('always says which picture it looks at', () => {
        // Left out, the shader reads whatever was used last: with a shadow map there the draw is refused.
        for (const family of [FILM_LOOKS, STAIN_LOOKS]) {
            const samplers = family.fragmentShader.match(/uniform sampler2D \w+/g).map(line => line.split(' ').at(-1))
            for (const look of family.names) for (const name of samplers) expect(lookMaterial(family, look).uniforms).toHaveProperty(name)
        }
        expect(POINT_LOOKS.fragmentShader).not.toContain('sampler')
    })

    it('turns a shape round for its back, once, back first', () => {
        const triangle = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
        bothSides(bothSides(withNormals(triangle)))
        expect([...triangle.index.array]).toEqual([0, 2, 1, 0, 1, 2])
        expect(triangle.getAttribute('normal').count).toBe(3)
    })
})
