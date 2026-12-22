import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { MUSEUM_DIMENSIONS } from '../../utils/museumLayout'
import { museumRoomCofferPanels } from '../../utils/museumSkylights'
import { createMuseumCeilingFieldGeometry, museumCeilingPaint } from './museumCeilingPainting'
import { advanceMuseumAmbient, trackMuseumVisitor, MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'
import { MuseumRoomMoldings } from './MuseumMoldings'
import { museumFinish } from '../../utils/museumGalleryFinish'

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1)
const UNIT_PLANE = new THREE.PlaneGeometry(1, 1)
const EMPTY_FIXTURE_XS = Object.freeze([])
// Piers, coffers and soffits are painted plaster: a trowelled cloud and an
// orange-peel skin (shader detail only).
const PLASTER_FINISH = museumFinish('plaster')

export function ArchitectureBatch({ items, color = '#ffffff', luminous = false, roughness = 0.78, castShadow = false, receiveShadow = false }) {
    const mesh = useRef(null)
    useLayoutEffect(() => {
        const matrix = new THREE.Matrix4()
        const position = new THREE.Vector3()
        const scale = new THREE.Vector3()
        const rotation = new THREE.Quaternion()
        const tint = new THREE.Color()
        items.forEach((item, index) => {
            matrix.compose(position.set(...item.position), rotation, scale.set(...item.size))
            mesh.current.setMatrixAt(index, matrix)
            if (item.color) mesh.current.setColorAt(index, tint.set(item.color))
        })
        mesh.current.instanceMatrix.needsUpdate = true
        if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true
        mesh.current.computeBoundingSphere()
    }, [items])
    return (
        <instancedMesh ref={mesh} args={[UNIT_BOX, undefined, items.length]} castShadow={castShadow} receiveShadow={receiveShadow}>
            {luminous
                ? <meshBasicMaterial color={color} toneMapped={false} />
                : <meshStandardMaterial color={color} roughness={roughness} {...PLASTER_FINISH} />}
        </instancedMesh>
    )
}

// Paintings hang at 2.65 m with their picture-light diffuser at 3.92 m,
// 0.52 m off the wall. The wash is the light that grazes the wallpaper
// around the frame: brightest just below the lamp, widening and falling off
// with distance, with only a short upward spill. Additive on the dark paper
// and depth-tested behind the frame, so it costs one small quad per picture.
const WASH_SIZE = [5.2, 4.6]
const WASH_BOTTOM_Y = 0.3
const PICTURE_LIGHT_WASH = Object.freeze({ lampY: 3.92, size: WASH_SIZE, bottomY: WASH_BOTTOM_Y })
// Picture lights carry more of the room at night and stutter with the rare
// flicker (lampGain). Walking up to a picture, its light warms and brightens
// a little, and settles again as the visitor moves on.
const WASH_UNIFORMS = {
    museumVisitor: MUSEUM_AMBIENT_UNIFORMS.museumVisitor,
    lampGain: MUSEUM_SKY_UNIFORMS.lampGain,
    lampWarmth: MUSEUM_SKY_UNIFORMS.lampWarmth,
}

// Built directly: a JSX `uniforms` prop would copy the shared uniforms.
const WASH_MATERIAL = new THREE.ShaderMaterial({
    uniforms: WASH_UNIFORMS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
    uniform vec4 museumVisitor;
    varying vec2 vUv;
    varying float vNear;
    void main() {
        vUv = uv;
        vec3 center = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vNear = 1.0 - smoothstep(1.4, 4.2, distance(center.xz, museumVisitor.xz));
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    }
`,
    fragmentShader: `
    uniform float lampGain;
    uniform float lampWarmth;
    varying vec2 vUv;
    varying float vNear;
    void main() {
        float x = (vUv.x - 0.5) * ${WASH_SIZE[0].toFixed(2)};
        float y = ${WASH_BOTTOM_Y.toFixed(2)} + vUv.y * ${WASH_SIZE[1].toFixed(2)};
        float drop = ${PICTURE_LIGHT_WASH.lampY.toFixed(2)} - y;
        float below = max(drop, 0.0);
        float spread = 1.1 + below * 0.6;
        float cone = exp(-1.6 * (x / spread) * (x / spread));
        float falloff = drop >= 0.0
            ? 1.0 / (1.0 + below * below * 0.3)
            : exp(drop * 7.0) * 0.45;
        // Soft limits: the dado rail below and the quad edges.
        float limits = smoothstep(0.55, 1.2, y) * smoothstep(0.0, 0.12, 1.0 - vUv.y)
            * smoothstep(0.0, 0.1, vUv.x) * smoothstep(0.0, 0.1, 1.0 - vUv.x);
        vec3 color = mix(vec3(0.98, 0.74, 0.47), vec3(1.0, 0.66, 0.36), clamp(lampWarmth * 0.5 + vNear * 0.6, 0.0, 1.0));
        float gain = lampGain * (1.0 + 0.35 * vNear);
        gl_FragColor = vec4(color, cone * falloff * limits * 0.5 * gain);
    }
`,
})

function PictureLightWash({ paintings }) {
    const mesh = useRef(null)
    useLayoutEffect(() => {
        const matrix = new THREE.Matrix4()
        const position = new THREE.Vector3()
        const scale = new THREE.Vector3(WASH_SIZE[0], WASH_SIZE[1], 1)
        const rotation = new THREE.Quaternion()
        paintings.forEach((painting, index) => {
            const direction = painting.normal[2]
            rotation.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, painting.rotationY)
            // Flush to the wallpaper, behind every piece of the frame assembly.
            position.set(painting.position[0], WASH_BOTTOM_Y + WASH_SIZE[1] / 2, painting.position[2] - direction * 0.115)
            matrix.compose(position, rotation, scale)
            mesh.current.setMatrixAt(index, matrix)
        })
        mesh.current.instanceMatrix.needsUpdate = true
        mesh.current.computeBoundingSphere()
    }, [paintings])
    return (
        <instancedMesh ref={mesh} args={[UNIT_PLANE, undefined, paintings.length]} material={WASH_MATERIAL} renderOrder={1} />
    )
}

export function MuseumCofferedCeiling({ room }) {
    // Surrounds and insets share one material; per-instance color keeps them
    // distinct in a single draw.
    const panels = useMemo(() => {
        const { surround, inset } = museumRoomCofferPanels(room)
        return [
            ...surround.map(item => ({ ...item, color: '#82705b' })),
            ...inset.map(item => ({ ...item, color: '#d1c2a8' })),
        ]
    }, [room])
    const fields = useMemo(() => museumRoomCofferPanels(room).inset.filter(({ size: [width, , depth] }) => width > 0.5 && depth > 0.5)
        .map(({ position: [x, y, z], size: [width, thickness, depth] }) => ({ x, y: y - thickness / 2 - 0.004, z, width: width - 0.16, depth: depth - 0.16 })), [room])
    return <>
        <ArchitectureBatch items={panels} />
        <MuseumCeilingPaintings fields={fields} />
    </>
}

// The painted fields within the coffers (museumCeilingPainting.js), one draw.
export function MuseumCeilingPaintings({ fields }) {
    const geometry = useMemo(() => createMuseumCeilingFieldGeometry(fields), [fields])
    useLayoutEffect(() => () => geometry.dispose(), [geometry])
    return <mesh name="museum-ceiling-paintings" geometry={geometry} material={museumCeilingPaint()} />
}

export function MuseumRoomArchitecture({ room, shellCenterX, shellDepth, ribXs, fixtureXs = EMPTY_FIXTURE_XS }) {
    const batches = useMemo(() => {
        const stone = []
        const brass = []
        const cove = []
        const wallZ = room.width / 2 - 0.2
        for (const direction of [-1, 1]) {
            const z = room.centerZ + direction * wallZ
            // The profiled crown, dado and skirting are MuseumRoomMoldings.
            // All piers are in frame gaps; the picture rail is above the
            // highest light arm.
            brass.push({ position: [shellCenterX, 4.68, z], size: [shellDepth, 0.035, 0.1] })
            cove.push({ position: [shellCenterX, 5.96, z - direction * 0.055], size: [shellDepth - 0.12, 0.025, 0.05] })
            for (const x of [room.innerX + room.side * 0.22, room.outerX - room.side * 0.19]) {
                stone.push({ position: [x, 3.05, z], size: [0.22, 6.1, 0.2] })
            }
            for (const x of ribXs) {
                stone.push({ position: [x, 3.05, z], size: [0.2, 5.7, 0.18] })
                brass.push({ position: [x, 3.12, z - direction * 0.1], size: [0.035, 5.25, 0.018] })
            }
        }
        for (const x of ribXs) {
            stone.push({ position: [x, 5.83, room.centerZ], size: [0.2, 0.2, room.width - 0.3] })
        }
        // Stone and the matte brass inlays share one material: one draw with
        // per-instance color rather than two.
        return {
            solid: [...stone.map(item => ({ ...item, color: '#bbae99' })), ...brass.map(item => ({ ...item, color: '#9f7845' }))],
            cove,
        }
    }, [ribXs, room, shellCenterX, shellDepth])
    return (
        <group>
            <ArchitectureBatch items={batches.solid} />
            <ArchitectureBatch items={batches.cove} color="#f5d5a4" luminous />
            <PictureLightWash paintings={room.paintings} />
            <MuseumRoomMoldings room={room} fixtureXs={fixtureXs} />
        </group>
    )
}

const MOTES = 340
// The hall's slow dust. Built directly so it shares the ambient clock.
const DUST_MATERIAL = new THREE.ShaderMaterial({
    uniforms: MUSEUM_AMBIENT_UNIFORMS, transparent: true, depthWrite: false,
    vertexShader: `
    uniform float museumAmbientTime;
    uniform vec4 museumVisitor;
    varying float visibility;
    void main() {
        float time = museumAmbientTime;
        vec3 p = position;
        // Each mote drifts its own way, slowly sinking or riding the warm air up.
        float own = fract(position.x * 91.7 + position.z * 47.3);
        p.x += (sin(time * (0.11 + own * 0.12) + position.z * 25.0) + 0.5 * sin(time * 0.37 + own * 40.0)) * 0.018;
        p.z += sin(time * (0.09 + own * 0.1) + position.x * 31.0) * 0.006;
        p.y = mod(p.y + 0.5 + time * (own - 0.35) * 0.008, 1.0) - 0.5;
        // Someone hurrying past sets the nearby dust wheeling.
        vec4 world = modelMatrix * vec4(p, 1.0);
        vec2 away = world.xz - museumVisitor.xz;
        float near = 1.0 - smoothstep(0.4, 1.8, length(away));
        float turn = near * museumVisitor.w * 1.4 * (0.8 + 0.4 * sin(time * 2.0 + position.x * 40.0));
        world.xz = museumVisitor.xz + mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * away;
        world.y += turn * 0.12;
        vec4 view = viewMatrix * world;
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp((9.0 + 15.0 * own * own) / max(0.6, -view.z), 1.4, 7.0);
        // They tumble, catching the lamps as they turn: most dim, a few bright.
        float turnover = 0.5 + 0.5 * sin(time * (0.5 + own * 1.3) + own * 60.0);
        visibility = smoothstep(0.5, 1.6, -view.z) * (1.0 - smoothstep(9.0, 20.0, -view.z)) * (0.16 + 0.84 * turnover * turnover * turnover);
    }
`,
    fragmentShader: `
    varying float visibility;
    void main() {
        float radius = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(1.0, 0.85, 0.63, (1.0 - smoothstep(0.0, 1.0, radius)) * visibility * 0.62);
    }
`,
})

export function MuseumAtmosphere({ layout, roomId, motionSuppressed }) {
    const room = layout.rooms.find(item => item.id === roomId)
    const volume = useMemo(() => {
        if (room) return {
            center: [room.centerX, 2.8, room.centerZ],
            size: [Math.max(1, room.depth - 1.6), 4.8, room.width - 1.6],
        }
        return {
            center: [0, 3, (MUSEUM_DIMENSIONS.lobbyFrontZ + layout.hallBackZ) / 2],
            size: [7.2, 5.4, layout.hallLength - 2],
        }
    }, [layout, room])
    const geometry = useMemo(() => {
        const points = new THREE.BufferGeometry()
        const positions = new Float32Array(MOTES * 3)
        for (let index = 0; index < MOTES; index += 1) {
            // Stable distribution: no random allocations or instance updates
            // while walking. The vertex shader moves every mote in one draw.
            positions[index * 3] = ((index * 0.618034) % 1) - 0.5
            positions[index * 3 + 1] = ((index * 0.414214) % 1) - 0.5
            positions[index * 3 + 2] = ((index * 0.732051) % 1) - 0.5
        }
        points.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        return points
    }, [])
    useEffect(() => () => geometry.dispose(), [geometry])
    // The only writer of the shared ambient clock. It keeps running while an
    // album wing is open (this component stays mounted, hidden), so plants and
    // skylight beams there share the same time and reduced-motion state.
    useFrame((state, delta) => {
        advanceMuseumAmbient(delta, motionSuppressed)
        trackMuseumVisitor(state.camera.position, delta)
    })
    if (motionSuppressed) return null
    return (
        <points position={volume.center} scale={volume.size} geometry={geometry} material={DUST_MATERIAL} frustumCulled={false} />
    )
}
