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

function square(expressions) {
    const shape = new THREE.PlaneGeometry(0.1, 0.1)
    const { count } = shape.attributes.position
    const weights = new Float32Array(count * 4)
    for (let index = 0; index < count; index += 1) weights[index * 4] = 1
    shape.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4))
    shape.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4))
    if (!expressions) shape.setAttribute('foldAt', new THREE.BufferAttribute(new Float32Array(count * 4), 4))
    else {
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
    const wear = (name, material, expressions, more) => {
        const mesh = new THREE.SkinnedMesh(square(expressions), new THREE.MeshPhysicalMaterial({ name: material, side: THREE.DoubleSide, sheen: 1, map: picture, emissiveMap: picture, ...more }))
        mesh.name = name
        mesh.bind(skeleton, new THREE.Matrix4())
        doll.add(mesh)
    }
    const surface = { normalMap: picture, roughnessMap: picture, metalnessMap: picture }
    wear('Body', 'm008_head', true, surface)
    wear('Hair', 'm008_opacity', true, { transparent: true })
    wear('Skin', 'm008_body', false, surface)
    wear('Outfit', 'f018_body', false, surface)
    tuneMuseumAvatarMaterials(doll)
    createMuseumHairMotion(doll, bones)
    createMuseumClothMotion(doll, bones)
    return doll.children.slice()
}
