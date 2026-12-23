/* eslint-disable react-hooks/immutability -- Batched glows animate their uniforms in place every frame. */
import { useLayoutEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { glowPointsMaterial, makeBatch, releaseBatch, transform } from './DriveInRooftopParts'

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
        const result = new THREE.InstancedMesh(geometry, material, matrices.length)
        matrices.forEach((matrix, index) => result.setMatrixAt(index, matrix))
        result.instanceMatrix.needsUpdate = true
        result.frustumCulled = false
        if (material.transparent) result.renderOrder = 2
        return result
    }, [geometry, material, matrices])
    useLayoutEffect(() => () => mesh.dispose(), [mesh])
    return <primitive object={mesh} />
}

// `batches`: [material, items, options] per BatchedMesh. Made while rendering
// (a room rehearsed out of sight runs no effects), and only its GPU copies let
// go on the way out: BatchedMesh.dispose would leave it unfit to show again.
export function Batched({ batches, name }) {
    const meshes = useMemo(() => batches.filter(([, items]) => items.length)
        .map(([material, items, options]) => makeBatch(material, items, options)), [batches])
    useLayoutEffect(() => () => meshes.forEach(releaseBatch), [meshes])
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
    const geometry = useMemo(() => new THREE.CylinderGeometry(radiusTo, radiusFrom, 1, 24, 6, true).translate(0, 0.5, 0), [radiusFrom, radiusTo])
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { colour: { value: new THREE.Color(color) }, opacity: { value: 0 } },
        vertexShader: `varying float vAlong; varying vec3 vNormalView; varying vec3 vView;
            void main(){ vAlong = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = normalize(-mv.xyz);
            vNormalView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform vec3 colour; uniform float opacity; varying float vAlong; varying vec3 vNormalView; varying vec3 vView;
            void main(){ float edge = pow(abs(dot(vNormalView, vView)), 1.6); float far = 1.0 - vAlong;
            gl_FragColor = vec4(colour, edge * far * far * smoothstep(0.0, 0.04, vAlong) * opacity); }`,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    }), [color])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    return <mesh geometry={geometry} material={material} position={place.position} quaternion={place.quaternion} scale={[1, place.length, 1]} renderOrder={6} />
}

// Glow sprites (as kit's Glow: additive, camera-facing, unfogged) drawn in one
// call. Each item: { position, color, size, opacity, softness }, optionally
// `order` (dimmed with that circuit of `grid`), `behind` (shows only past the edge of what it stands behind) and `phase` (blinks, as the
// city's beacons do). The falloff is kit's glow texture, texel for texel;
// with `map`, that texture instead.
const GLOW_VERTEX = /* glsl */`
attribute vec2 corner; attribute vec4 tint; attribute vec3 shape;
uniform float levels[8]; uniform float time;
varying vec2 vUv; varying vec4 vTint; varying float vSoftness;
void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float size = abs(shape.x);
    mv.xy += corner * size;
    gl_Position = projectionMatrix * mv;
    // A card facing the camera slices into the ground and the wall it hangs
    // on, showing a hard line. Depth-test it as if it hung nearer the viewer.
    // (Not one that stands behind something on purpose: it must stay behind it.)
    float nearer = shape.x > 0.0 ? min(-mv.z - 0.3, min(size * 0.45, 3.4)) : 0.0;
    if (nearer > 0.0) {
        vec4 front = projectionMatrix * vec4(mv.xy, mv.z + nearer, 1.0);
        gl_Position.z = front.z / front.w * gl_Position.w;
    }
    vUv = corner + 0.5;
    float level = shape.z >= 0.0 ? levels[int(shape.z)] : 1.0;
    float blink = tint.a < 0.0 ? 0.25 + 0.75 * max(0.0, sin(time * 2.2 + shape.y)) : 1.0;
    vTint = vec4(tint.rgb, abs(tint.a) * level * blink);
    vSoftness = shape.y;
}`
const GLOW_FRAGMENT = /* glsl */`
uniform sampler2D map; uniform float useMap;
varying vec2 vUv; varying vec4 vTint; varying float vSoftness;
void main() {
    vec4 texel = vec4(1.0);
    if (useMap > 0.5) texel = texture2D(map, vUv);
    else {
        vec2 at = (floor(vUv * 128.0) + 0.5) / 128.0;
        texel.a = floor(255.0 * pow(max(0.0, 1.0 - length(at - 0.5) * 2.0), vSoftness) + 0.5) / 255.0;
    }
    gl_FragColor = vTint * texel;
    #include <colorspace_fragment>
}`
export function GlowSprites({ items, grid = null, map = null, renderOrder = 4 }) {
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { levels: { value: new Array(8).fill(1) }, time: { value: 0 }, map: { value: map }, useMap: { value: map ? 1 : 0 } },
        vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        toneMapped: false, fog: false,
    }), [map])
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
    const material = useMemo(() => shared ?? glowPointsMaterial(size, opacity), [shared, size, opacity])
    useLayoutEffect(() => () => geometry.dispose(), [geometry])
    useLayoutEffect(() => {
        if (!grid) return undefined
        const channel = { order, apply: level => { material.opacity = opacity * level } }
        grid.channels.add(channel)
        return () => { grid.channels.delete(channel) }
    }, [grid, order, material, opacity])
    return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />
}
