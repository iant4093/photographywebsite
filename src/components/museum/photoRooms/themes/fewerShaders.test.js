import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { fewerShaders, litBothSides, toned } from './fewerShaders'
import { few, placed, placeOf } from './placedCopies'

const { BackSide, DoubleSide, FrontSide, Mesh, MeshBasicMaterial, MeshStandardMaterial, NoBlending } = THREE
const plane = () => new THREE.PlaneGeometry(1, 1)
// What three would tell their shaders apart by, for what is unlit.
const kind = ({ material, geometry }) => [material.side, Boolean(material.map), material.vertexColors, material.toneMapped, !material.transparent && material.blending === THREE.NormalBlending,
    Boolean(geometry.getAttribute('normal')), geometry.getAttribute('color')?.itemSize === 4].join('|')

describe('fewer shaders', () => {
    it('brings what is unlit down to two', () => {
        const room = new THREE.Group()
        const painted = plane()
        painted.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(12).fill(0.5), 3))
        room.add(new Mesh(plane(), new MeshBasicMaterial({ color: '#c8b98a', side: DoubleSide })), new Mesh(plane(), new MeshBasicMaterial({ map: new THREE.Texture(), toneMapped: false })),
            new Mesh(painted, new MeshBasicMaterial({ vertexColors: true, color: '#ffe2bc' })), new Mesh(painted, new MeshBasicMaterial({ transparent: true, opacity: 0.3, toneMapped: false })),
            new Mesh(plane(), new MeshBasicMaterial({ vertexColors: false, side: BackSide, toneMapped: false })),
            new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1], 3)), new THREE.LineBasicMaterial({ color: '#1a1612' })))
        fewerShaders(room, { exposure: 1.25 })
        expect(new Set(room.children.map(kind)).size).toBe(2)
        // Two-sided: twice the triangles. Seen through: colours it always left out stay out.
        expect(room.children[0].geometry.index.count).toBe(12)
        expect(room.children[3].geometry.getAttribute('color')).toBeUndefined()
        expect(room.children[2].material.blending).toBe(NoBlending)
        expect(room.children[2].material.color.getHexString()).toBe('ffffff')
    })

    it('does the same for a material that was here before, visit after visit', () => {
        const [cloth, glass, stone] = [new MeshStandardMaterial({ side: DoubleSide }), new MeshBasicMaterial({ vertexColors: true, color: '#808080' }), new MeshStandardMaterial({ flatShading: true })]
        const painted = plane()
        painted.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(12).fill(0.5), 3))
        const visits = [0, 1].map(() => {
            const room = new THREE.Group().add(new Mesh(plane(), cloth), new Mesh(painted.clone(), glass), new Mesh(new THREE.BoxGeometry(1, 1, 1), stone))
            const leave = fewerShaders(room, { exposure: 1.25 })
            const [both, tinted, facets] = room.children.map(({ geometry }) => geometry)
            leave()
            return [both.index.count, tinted.getAttribute('color').getX(0), Boolean(facets.index)]
        })
        expect(cloth.side).toBe(FrontSide)
        expect(visits[0]).toEqual([12, expect.any(Number), false])
        expect(visits[1]).toEqual(visits[0])
        expect(visits[0][1]).toBeLessThan(0.5)
    })

    it('lights the back of a two-sided shape from behind', () => {
        const both = litBothSides(plane().clone())
        const normal = both.getAttribute('normal')
        expect(normal.count).toBe(8)
        expect([normal.getZ(0), normal.getZ(4)]).toEqual([1, -1])
        // The back of each triangle is the points facing back.
        expect(Math.min(...[...both.index.array].slice(0, 6))).toBe(4)
    })

    it('leaves cut-out leaves, shaders of their own and heavy shapes alone', () => {
        const own = new MeshStandardMaterial({ side: DoubleSide })
        own.onBeforeCompile = () => {}
        own.customProgramCacheKey = () => 'pond'
        const room = new THREE.Group().add(new Mesh(plane(), new MeshStandardMaterial({ side: DoubleSide, alphaTest: 0.5 })), new Mesh(plane(), own), new Mesh(new THREE.PlaneGeometry(1, 1, 130, 130), new MeshStandardMaterial({ side: DoubleSide })))
        fewerShaders(room)
        expect(room.children.map(({ material }) => material.side)).toEqual([DoubleSide, DoubleSide, DoubleSide])
    })

    it('tone maps as the shader would', () => {
        expect(toned(new THREE.Color(0, 0, 0), 1.25).r).toBeCloseTo(0, 2)
        const grey = toned(new THREE.Color(0.18, 0.18, 0.18), 1)
        expect(grey.r).toBeCloseTo(grey.b, 2)
        expect(toned(new THREE.Color(50, 50, 50), 1).g).toBeGreaterThan(0.95)
    })
})

describe('copies as one shape', () => {
    it('puts each where it stands, with its own colour', () => {
        const material = new MeshStandardMaterial()
        const shape = placed(new THREE.BoxGeometry(1, 1, 1), [{ position: [0, 0, 0] }, { position: [5, 0, 0], rotation: [0, Math.PI / 2, 0], scale: 2 }].map(placeOf), { colours: [new THREE.Color(1, 0, 0), new THREE.Color(0, 1, 0)], material })
        shape.computeBoundingBox()
        expect(shape.boundingBox.max.x).toBeCloseTo(6)
        expect(shape.boundingBox.min.x).toBeCloseTo(-0.5)
        expect(shape.index.count).toBe(72)
        expect([shape.getAttribute('color').getX(0), shape.getAttribute('color').getY(24)]).toEqual([1, 1])
        // (The first side faced along x; turned a quarter it faces along z.)
        expect(shape.getAttribute('normal').getX(0)).toBeCloseTo(1)
        expect(Math.abs(shape.getAttribute('normal').getZ(24))).toBeCloseTo(1)
        expect(material.vertexColors).toBe(true)
    })

    it('keeps crowds, leaves and what has several materials as copies', () => {
        const box = new THREE.BoxGeometry(1, 1, 1)
        expect(few(box, new MeshStandardMaterial(), 100)).toBe(true)
        expect(few(box, new MeshStandardMaterial(), 5000)).toBe(false)
        expect(few(box, new MeshStandardMaterial({ alphaTest: 0.5 }), 3)).toBe(false)
        expect(few(box, [new MeshStandardMaterial(), new MeshStandardMaterial()], 3)).toBe(false)
    })
})
