import { Color, Quaternion, SphereGeometry, MeshBasicMaterial, Mesh, Vector3 } from 'three'

const TUNED = new WeakSet()
const SKIN_SHEEN = new Color('#7a5446')
const HAIR_ANISOTROPY = .8
// Strands run down the hair texture (along v), across the tangent.
const HAIR_STRAND_ROTATION = Math.PI / 2
const GLINT = new SphereGeometry(1, 10, 8)
const GLINT_MATERIAL = new MeshBasicMaterial({ color: '#fffaf2', transparent: true, opacity: .9, depthWrite: false, toneMapped: false })

// The source materials glow with a copy of their own colour so they read in a
// dim room, which flattens every face. Trade most of that for real highlights:
// a soft sheen on skin, a tighter shine on hair and less glow on fabric.
export function tuneMuseumAvatarMaterials(scene) {
    scene.traverse(object => {
        if (!object.isMesh) return
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
            if (!material?.isMeshPhysicalMaterial || TUNED.has(material)) continue
            TUNED.add(material)
            if (/_head$/.test(material.name)) {
                material.roughness = .62
                material.specularIntensity = .55
                material.sheenColor.copy(SKIN_SHEEN)
                material.sheenRoughness = .5
                material.emissiveIntensity = .74
            } else if (/_opacity$/.test(material.name)) {
                // Hair: a highlight stretched across the strands (anisotropic,
                // as light runs along each fibre) and less of the flat glow, so
                // locks read with depth instead of as one painted sheet.
                material.roughness = .4
                material.specularIntensity = .85
                material.anisotropy = HAIR_ANISOTROPY
                material.anisotropyRotation = HAIR_STRAND_ROTATION
                material.sheenRoughness = .42
                material.emissiveIntensity = .52
            } else if (/_body$/.test(material.name)) {
                material.emissiveIntensity = .8
                material.sheenRoughness = .7
            }
            material.needsUpdate = true
        }
    })
}

// A tiny catchlight on each cornea. It rides the eye bone, so it follows
// glances, and hides while the lids are closed.
function eyeRadius(scene, eye) {
    const centre = eye.getWorldPosition(new Vector3())
    const point = new Vector3()
    let radius = 0
    scene.traverse(mesh => {
        if (!mesh.isSkinnedMesh) return
        const index = mesh.skeleton.bones.indexOf(eye)
        if (index < 0) return
        const { skinIndex, skinWeight } = mesh.geometry.attributes
        for (let vertex = 0; vertex < skinIndex.count; vertex++) {
            let weight = 0
            for (let slot = 0; slot < 4; slot++) if (skinIndex.getComponent(vertex, slot) === index) weight += skinWeight.getComponent(vertex, slot)
            if (weight > .5) radius = Math.max(radius, mesh.getVertexPosition(vertex, point).applyMatrix4(mesh.matrixWorld).distanceTo(centre))
        }
    })
    return radius || .016
}

export function addMuseumEyeGlints(bones, scene) {
    scene.updateMatrixWorld(true)
    const glints = []
    for (const eye of [bones.LeftEye, bones.RightEye]) {
        if (!eye) continue
        const toEye = eye.getWorldQuaternion(new Quaternion()).invert()
        const scale = eye.getWorldScale(new Vector3()).x || 1
        const glint = new Mesh(GLINT, GLINT_MATERIAL)
        glint.name = 'eye-glint'
        // Sit on the cornea, up and to the side where the gallery lights are.
        const surface = eyeRadius(scene, eye) + .0004
        glint.position.set(.0042, .0052, 0)
        glint.position.z = Math.sqrt(Math.max(0, surface * surface - glint.position.lengthSq()))
        glint.position.applyQuaternion(toEye).divideScalar(scale)
        glint.scale.setScalar(.0013 / scale)
        glint.renderOrder = 3
        eye.add(glint)
        glints.push(glint)
    }
    return {
        update(closed) {
            for (const glint of glints) glint.visible = closed < .35
        },
    }
}
