import * as THREE from 'three'
import { tuneMuseumAvatarMaterials } from './museumAvatarLook'
import { createMuseumClothMotion } from './museumClothMotion'
import { createMuseumHairMotion } from './museumHairMotion'

// All ten of the figures wear the same few shaders: a head, a body, hair, a skirt.
// Here they are on a doll of four squares, dressed by what dresses the real ones,
// to be built ahead (museumKindling): the first visitor to walk in, and one's own
// first look over the shoulder, held up the picture for a tenth of a second each.
const EXPRESSIONS = 7
const LEGS = ['Left', 'Right'].flatMap((side, index) => [['UpLeg', 0.9], ['Leg', 0.5], ['Foot', 0.1]].map(([joint, y]) => [side + joint, index ? -0.1 : 0.1, y]))

// Corners in the small numbers the models carry them in: laid out another way, the
// driver builds half of the shader again.
function packed(Numbers, apart, each, { itemSize, count, ...from }) {
    const numbers = new Numbers(count * apart)
    for (let index = 0; index < count; index += 1) for (let part = 0; part < itemSize; part += 1) numbers[index * apart + part] = Math.round(from.array[index * itemSize + part] * each)
    return new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(numbers, apart), itemSize, 0, each > 1)
}
// `loose`: some hair goes past the edges of its picture, which takes whole numbers.
function square(expressions, loose) {
    const shape = new THREE.PlaneGeometry(0.1, 0.1)
    const { position, normal, uv } = shape.attributes
    const { count } = position
    const weights = new Float32Array(count * 4)
    for (let index = 0; index < count; index += 1) weights[index * 4] = 1
    shape.setAttribute('position', packed(Int16Array, 4, 32767, position))
    shape.setAttribute('normal', packed(Int8Array, 4, 127, normal))
    if (!loose) shape.setAttribute('uv', packed(Uint16Array, 2, 65535, uv))
    shape.setAttribute('skinIndex', packed(Uint8Array, 4, 1, { itemSize: 4, count, array: new Float32Array(count * 4) }))
    shape.setAttribute('skinWeight', packed(Uint8Array, 4, 255, { itemSize: 4, count, array: weights }))
    if (expressions) {
        shape.morphTargetsRelative = true
        shape.morphAttributes.position = Array.from({ length: EXPRESSIONS }, () => new THREE.BufferAttribute(new Float32Array(count * 3), 3))
    }
    return shape
}

export function museumVisitorScraps() {
    const doll = new THREE.Group()
    const bones = Object.fromEntries([['Hips', 0, 1], ['Head', 0, 1.6], ...LEGS].map(([name, x, y]) => {
        const bone = new THREE.Bone()
        bone.position.set(x, y, 0)
        doll.add(bone)
        return [name, bone]
    }))
    doll.updateMatrixWorld(true)
    const skeleton = new THREE.Skeleton(Object.values(bones))
    const picture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    picture.needsUpdate = true
    const wear = (name, material, expressions, more, loose = false) => {
        const mesh = new THREE.SkinnedMesh(square(expressions, loose), new THREE.MeshPhysicalMaterial({ name: material, side: THREE.DoubleSide, sheen: 1, map: picture, emissiveMap: picture, ...more }))
        mesh.name = name
        mesh.bind(skeleton, new THREE.Matrix4())
        doll.add(mesh)
    }
    const surface = { normalMap: picture, roughnessMap: picture, metalnessMap: picture }
    wear('Body', 'm008_head', true, surface)
    wear('Hair', 'm008_opacity', true, { transparent: true })
    wear('Hair', 'm008_opacity', true, { transparent: true }, true)
    wear('Skin', 'm008_body', false, surface)
    wear('Outfit', 'f018_body', false, surface)
    tuneMuseumAvatarMaterials(doll)
    createMuseumHairMotion(doll, bones)
    createMuseumClothMotion(doll, bones)
    // Clothes get the folds for it a moment after they are first seen (museumAvatarFolds):
    // laid out another way from then on.
    for (const plain of doll.children.filter(({ name }) => name === 'Skin' || name === 'Outfit')) {
        const laced = new THREE.SkinnedMesh(plain.geometry.clone(), plain.material)
        laced.geometry.setAttribute('foldAt', new THREE.BufferAttribute(new Float32Array(plain.geometry.attributes.position.count * 4), 4))
        laced.bind(skeleton, plain.bindMatrix)
        doll.add(laced)
    }
    return doll.children.slice()
}
