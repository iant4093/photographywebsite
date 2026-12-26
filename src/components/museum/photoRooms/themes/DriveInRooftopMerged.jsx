/* eslint-disable react-hooks/immutability -- Batched glows animate their uniforms in place every frame. */
import { useLayoutEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { makeBatches, releaseBatch, transform } from './DriveInRooftopParts'
import { haloMaterial } from './pointLooks'
import { film, filmMaterial } from './filmLooks'
import { withNormals } from './shaderFamily'
import { few, fewPieces, onePiece, placed } from './placedCopies'

// Merged part sets (see DriveInRooftopParts.js) as meshes.

// Draws merged parts: one mesh per material key present in both.
export function Merged({ parts, materials, name, position, rotation, renderOrder = 0 }) {
    useLayoutEffect(() => () => Object.values(parts).forEach(geometry => geometry.dispose()), [parts])
    return <group name={name} position={position} rotation={rotation}>
        {Object.entries(parts).map(([key, geometry]) => materials[key]
            && <mesh key={key} geometry={geometry} material={materials[key]} renderOrder={materials[key].transparent ? Math.max(renderOrder, 2) : renderOrder} />)}
    </group>
}

// A merged part set placed many times (one InstancedMesh per material key).
export function MergedInstances({ parts, materials, items, name }) {
    useLayoutEffect(() => () => Object.values(parts).forEach(geometry => geometry.dispose()), [parts])
    const matrices = useMemo(() => items.map(({ position, rotation, scale }) => transform(position, rotation, scale)), [items])
    return <group name={name}>
        {Object.entries(parts).map(([key, geometry]) => materials[key]
            && <InstancedParts key={key} geometry={geometry} material={materials[key]} matrices={matrices} />)}
    </group>
}

function InstancedParts({ geometry, material, matrices }) {
    const mesh = useMemo(() => {
        if (few(geometry, material, matrices.length)) {
            const single = new THREE.Mesh(placed(geometry, matrices, { material }), material)
            if (material.transparent) single.renderOrder = 2
            return single
        }
        const result = new THREE.InstancedMesh(geometry, material, matrices.length)
        matrices.forEach((matrix, index) => result.setMatrixAt(index, matrix))
        result.instanceMatrix.needsUpdate = true
        result.frustumCulled = false
        if (material.transparent) result.renderOrder = 2
        return result
    }, [geometry, material, matrices])
    useLayoutEffect(() => () => { if (mesh.isInstancedMesh) mesh.dispose(); else mesh.geometry.dispose() }, [mesh])
    return <primitive object={mesh} />
}

// `batches`: [material, items, options] per BatchedMesh. Made while rendering
// (a room rehearsed out of sight runs no effects), and only its GPU copies let
// go on the way out: BatchedMesh.dispose would leave it unfit to show again.
export function Batched({ batches, name }) {
    const meshes = useMemo(() => {
        const some = batches.filter(([, items]) => items.length)
        // (A few plain pieces are one shape, not a batch.)
        const light = some.filter(([material, items]) => fewPieces(material, items))
        return [...light.map(([material, items]) => new THREE.Mesh(onePiece(items), material)), ...makeBatches(some.filter(batch => !light.includes(batch)))]
    }, [batches])
    useLayoutEffect(() => () => meshes.forEach(mesh => { if (mesh.isBatchedMesh) releaseBatch(mesh); else mesh.geometry.dispose() }), [meshes])
    return <group name={name}>
        {meshes.map(mesh => <primitive key={mesh.uuid} object={mesh} dispose={null} />)}
    </group>
}

// A lamp's beam: a hollow cone of lit haze from `from` to `to`, brightest at
// the lamp and gone well before its far end, so it never shows an edge.
// `uniforms.opacity` is set every frame by its owner.
export function LampBeam({ from, to, radiusFrom = 0.1, radiusTo = 1.6, color = '#fff2d8' }) {
    const place = useMemo(() => {
        const a = new THREE.Vector3(...from)
        const direction = new THREE.Vector3(...to).sub(a)
        const length = direction.length()
        return { position: a, length, quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()) }
    }, [from, to])
    const geometry = useMemo(() => film(new THREE.CylinderGeometry(radiusTo, radiusFrom, 1, 24, 6, true).translate(0, 0.5, 0)), [radiusFrom, radiusTo])
    const material = useMemo(() => filmMaterial('lamp', { colour: { value: new THREE.Color(color) }, opacity: { value: 0 } }, { blending: THREE.AdditiveBlending }), [color])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    return <mesh geometry={geometry} material={material} position={place.position} quaternion={place.quaternion} scale={[1, place.length, 1]} renderOrder={6} />
}

// Glow sprites (as kit's Glow: additive, camera-facing, unfogged) drawn in one
// call. Each item: { position, color, size, opacity, softness }, optionally
// `order` (dimmed with that circuit of `grid`), `behind` (shows only past the edge of what it stands behind) and `phase` (blinks, as the
// city's beacons do). The falloff is kit's glow texture, texel for texel;
// with `map`, that texture instead.
export function GlowSprites({ items, grid = null, map = null, renderOrder = 4 }) {
    const material = useMemo(() => filmMaterial('glows', { levels: { value: new Array(8).fill(1) }, time: { value: 0 }, map: { value: map }, useMap: { value: map ? 1 : 0 } }, { blending: THREE.AdditiveBlending }), [map])
    const geometry = useMemo(() => {
        const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]
        const position = []
        const corner = []
        const tint = []
        const shape = []
        const index = []
        const colour = new THREE.Color()
        let reach = 0
        items.forEach((item, at) => {
            colour.set(item.color ?? '#ffffff')
            const opacity = item.opacity ?? 1
            const size = item.size ?? 1
            reach = Math.max(reach, size)
            for (const point of corners) {
                position.push(...item.position)
                corner.push(...point)
                // A blinking item carries its phase where the softness would be (blinkers use `map`).
                tint.push(colour.r, colour.g, colour.b, item.phase === undefined ? opacity : -opacity)
                shape.push(item.behind ? -size : size, item.phase ?? item.softness ?? 1.6, item.order ?? -1)
            }
            index.push(at * 4, at * 4 + 1, at * 4 + 2, at * 4, at * 4 + 2, at * 4 + 3)
        })
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
        result.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2))
        result.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 4))
        result.setAttribute('shape', new THREE.Float32BufferAttribute(shape, 3))
        result.setIndex(index)
        withNormals(result)
        result.computeBoundingSphere()
        result.boundingSphere.radius += reach
        return result
    }, [items])
    useLayoutEffect(() => () => geometry.dispose(), [geometry])
    useLayoutEffect(() => () => material.dispose(), [material])
    // Circuits: each order present follows its level on the grid.
    useLayoutEffect(() => {
        if (!grid) return undefined
        const orders = [...new Set(items.map(item => item.order).filter(order => order !== undefined))]
        const channels = orders.map(order => ({ order, apply: level => { material.uniforms.levels.value[order] = level } }))
        channels.forEach(channel => grid.channels.add(channel))
        return () => channels.forEach(channel => grid.channels.delete(channel))
    }, [grid, items, material])
    const blinking = items.some(item => item.phase !== undefined)
    useFrame(({ clock }) => { if (blinking) material.uniforms.time.value = clock.elapsedTime })
    return <mesh geometry={geometry} material={material} renderOrder={renderOrder} />
}

// Many small halos (bulbs, lamps) in one draw; with a `grid`, on the breaker's circuit.
export function GlowPoints({ items, size = 0.6, opacity = 1, grid = null, order = 0, material: shared = null }) {
    const geometry = useMemo(() => {
        const result = new THREE.BufferGeometry()
        const colour = new THREE.Color()
        result.setAttribute('position', new THREE.Float32BufferAttribute(items.flatMap(item => item.position), 3))
        result.setAttribute('color', new THREE.Float32BufferAttribute(items.flatMap(item => colour.set(item.color ?? '#ffffff').toArray()), 3))
        return result
    }, [items])
    const material = useMemo(() => shared ?? haloMaterial(size, opacity), [shared, size, opacity])
    useLayoutEffect(() => () => geometry.dispose(), [geometry])
    useLayoutEffect(() => {
        if (!grid) return undefined
        const channel = { order, apply: level => { material.opacity = opacity * level } }
        grid.channels.add(channel)
        return () => { grid.channels.delete(channel) }
    }, [grid, order, material, opacity])
    return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />
}
