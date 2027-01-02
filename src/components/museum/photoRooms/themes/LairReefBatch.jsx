import { useLayoutEffect, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { glowTexture } from '../kit'

// Static batching for the Lair and the Reef: once its children have mounted,
// <StaticBatch> merges every plain mesh under it that shares a material into
// one mesh (transforms baked in), and every kit Glow sprite into one
// instanced billboard, so a room of small bolted-together parts costs a few
// draw calls rather than hundreds. Instanced meshes, points, lines, large
// meshes (they keep their own frustum culling) and anything under an object
// with userData.dynamic (animated, or coloured by the photo) are left alone,
// as are see-through meshes that need sorting.

const SOFTNESS = new Map([1.2, 1.3, 1.4, 1.6, 2.4].map(softness => [glowTexture(softness), softness]))
const KEEP = ['position', 'normal', 'uv', 'color']

const GLOW_VERTEX = /* glsl */`
attribute vec2 glow; varying vec2 vGlowUv; varying vec3 vGlowColour; varying vec2 vGlow;
void main() {
vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
mv.xy += position.xy * length(instanceMatrix[0].xyz);
vGlowUv = uv; vGlowColour = instanceColor; vGlow = glow;
gl_Position = projectionMatrix * mv;
}`
const GLOW_FRAGMENT = /* glsl */`
varying vec2 vGlowUv; varying vec3 vGlowColour; varying vec2 vGlow;
void main() {
float r = length(vGlowUv - 0.5) * 2.0;
gl_FragColor = vec4(vGlowColour, vGlow.x * pow(max(0.0, 1.0 - r), vGlow.y));
#include <colorspace_fragment>
}`

function glowBatch(glows) {
    const geometry = new THREE.PlaneGeometry(1, 1)
    geometry.setAttribute('glow', new THREE.InstancedBufferAttribute(new Float32Array(glows.flatMap(glow => [glow.opacity, glow.softness])), 2))
    const material = new THREE.ShaderMaterial({ vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: false, toneMapped: false })
    const mesh = new THREE.InstancedMesh(geometry, material, glows.length)
    glows.forEach((glow, index) => { mesh.setMatrixAt(index, glow.matrix); mesh.setColorAt(index, glow.color) })
    mesh.frustumCulled = false
    mesh.renderOrder = 4
    return mesh
}

// A copy of the mesh's geometry in the batch root's space, indexed, with only the shared attributes.
function placed(mesh, toRoot) {
    const source = mesh.geometry
    const geometry = new THREE.BufferGeometry()
    for (const name of KEEP) if (source.getAttribute(name)) geometry.setAttribute(name, source.getAttribute(name).clone())
    const count = source.getAttribute('position').count
    const index = source.index ? Array.from(source.index.array) : Array.from({ length: count }, (_, i) => i)
    const matrix = toRoot.clone().multiply(mesh.matrixWorld)
    // Mirrored: turn the faces back round.
    if (matrix.determinant() < 0) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]]
    geometry.setIndex(index)
    return geometry.applyMatrix4(matrix)
}

function batch(root, maxVertices) {
    root.updateWorldMatrix(true, true)
    const toRoot = root.matrixWorld.clone().invert()
    const meshes = new Map()
    const glows = []
    const sources = []
    const visit = object => {
        if (object.userData.dynamic || !object.visible) return
        const material = object.material
        if (object.isMesh && !object.isInstancedMesh && !Array.isArray(material) && (!material.isShaderMaterial || material.userData.batch)
            && (!material.transparent || material.userData.batch || material.blending === THREE.AdditiveBlending)
            && object.geometry.getAttribute('position').count <= maxVertices) {
            const attributes = KEEP.filter(name => object.geometry.getAttribute(name)).map(name => `${name}${object.geometry.getAttribute(name).itemSize}`)
            const key = `${material.uuid}|${object.renderOrder}|${attributes}`
            if (!meshes.has(key)) meshes.set(key, { material, renderOrder: object.renderOrder, parts: [] })
            meshes.get(key).parts.push(placed(object, toRoot))
            sources.push(object)
        } else if (object.isSprite && SOFTNESS.has(material.map) && material.blending === THREE.AdditiveBlending) {
            glows.push({ matrix: toRoot.clone().multiply(object.matrixWorld), color: material.color.clone(), opacity: material.opacity, softness: SOFTNESS.get(material.map) })
            sources.push(object)
        }
        for (const child of [...object.children]) visit(child)
    }
    for (const child of [...root.children]) visit(child)
    const made = [...meshes.values()].map(({ material, renderOrder, parts }) => {
        const mesh = new THREE.Mesh(mergeGeometries(parts, false), material)
        parts.forEach(part => part.dispose())
        mesh.renderOrder = renderOrder
        return mesh
    })
    if (glows.length) made.push(glowBatch(glows))
    const parents = sources.map(source => source.parent)
    for (const source of sources) source.removeFromParent()
    for (const mesh of made) {
        mesh.matrixAutoUpdate = false
        root.add(mesh)
    }
    // Undone as it was done (React may run the effect twice).
    return () => {
        sources.forEach((source, index) => parents[index].add(source))
        made.forEach(mesh => {
            mesh.removeFromParent()
            mesh.geometry.dispose()
            if (mesh.isInstancedMesh) mesh.material.dispose()
        })
    }
}

export function StaticBatch({ children, maxVertices = 800 }) {
    const root = useRef(null)
    useLayoutEffect(() => batch(root.current, maxVertices), [maxVertices])
    return <group ref={root}>{children}</group>
}
