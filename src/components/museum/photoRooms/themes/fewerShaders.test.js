import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { fewerShaders, litBothSides, toned } from './fewerShaders'
import { fallenLeaf } from './fallenLeaf'
import { makeBatches } from './DriveInRooftopParts'
import { few, fewPieces, onePiece, placed, placeOf } from './placedCopies'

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

describe('one thing beside many copies', () => {
    const shader = () => {
        const material = new MeshStandardMaterial()
        material.onBeforeCompile = () => {}
        material.customProgramCacheKey = () => 'of-its-own'
        return material
    }

    it('is drawn as a single copy, in the same shader', () => {
        const [crowd, one, other] = [new THREE.InstancedMesh(plane(), shader(), 3), new Mesh(plane(), shader()), new Mesh(plane(), new MeshStandardMaterial())]
        const room = new THREE.Group().add(crowd, one, other)
        const leave = fewerShaders(room)
        expect([one.isInstancedMesh, one.count, other.isInstancedMesh]).toEqual([true, 1, undefined])
        // Whatever asks a crowd where its copies stand, or lets go of it, may do so here.
        expect(one.getMatrixAt(0, new THREE.Matrix4()).equals(new THREE.Matrix4())).toBe(true)
        one.computeBoundingSphere()
        expect(one.boundingSphere.radius).toBeCloseTo(Math.SQRT1_2)
        let freed = 0
        one.addEventListener('dispose', () => { freed += 1 })
        leave()
        expect(freed).toBe(1)
    })
})

describe('leaves on the ground', () => {
    it('lie face up, a unit across at most', () => {
        for (const kind of ['leaf', 'petal']) {
            const leaf = fallenLeaf(kind)
            const normal = leaf.getAttribute('normal')
            for (let index = 0; index < normal.count; index += 1) expect(normal.getZ(index)).toBeGreaterThan(0.5)
            leaf.computeBoundingBox()
            const size = leaf.boundingBox.getSize(new THREE.Vector3())
            expect(Math.max(size.x, size.y)).toBeLessThanOrEqual(1.05)
        }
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

describe('several batches in two pictures', () => {
    const box = new THREE.BoxGeometry(1, 1, 1)
    const [paint, chrome] = [new MeshStandardMaterial(), new MeshStandardMaterial()]
    const at = x => ({ geometry: box, matrix: new THREE.Matrix4().makeTranslation(x, 0, 0) })

    it('keeps each batch\'s pieces its own', () => {
        const [first, second] = makeBatches([[paint, [{ ...at(1), color: '#ff0000' }, { ...at(2), color: '#00ff00' }]], [chrome, [at(3)]]])
        expect(first._matricesTexture).toBe(second._matricesTexture)
        expect(first._colorsTexture).toBe(second._colorsTexture)
        expect([first.userData.first, second.userData.first]).toEqual([0, 2])
        const place = new THREE.Matrix4()
        expect([[first, 0], [first, 1], [second, 2]].map(([mesh, id]) => mesh.getMatrixAt(id, place).elements[12])).toEqual([1, 2, 3])
        // Never drawn by the other.
        expect([second.getVisibleAt(0), second.getVisibleAt(1), second.getVisibleAt(2)]).toEqual([false, false, true])
        expect(second.getColorAt(2, new THREE.Color()).getHexString()).toBe('ffffff')
    })

    it('makes a few plain pieces one shape', () => {
        const items = [at(0), at(4), { geometry: new THREE.ConeGeometry(1, 2, 6), position: [0, 5, 0] }]
        expect(fewPieces(paint, items)).toBe(true)
        expect(fewPieces(paint, [{ ...at(0), color: '#ff0000' }])).toBe(false)
        const shape = onePiece(items)
        shape.computeBoundingBox()
        expect([shape.boundingBox.max.x, shape.boundingBox.max.y]).toEqual([4.5, 6])
    })
})
