/* eslint-disable react-hooks/immutability -- Traffic, the train and the searchlights move in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { seeded } from '../kit'
import { box, cylinder, partsBuilder } from './DriveInRooftopParts'
import { LampBeam } from './DriveInRooftopMerged'
import { prefersReducedMotion } from './roomLife'
import { prebuilt } from './roomPrebuild'
import { ROAD, trafficRuns } from './RooftopMotion'

// The city keeps moving behind the billboard: an expressway on tall piers
// threads between the towers, cars streaming both ways with their lamps on, an
// elevated train rattling past every minute or so, and over the far towers a
// pair of searchlights stroking the clouds. Every vehicle is moved by its
// shader from the clock alone.

// Lamps along the parapets; colours past white glow by night (CITY_PROP).
const LAMPS = Array.from({ length: 13 }, (_, index) => -102 + index * 17)
function roadGeometry() {
    const add = partsBuilder()
    const { half, width } = ROAD
    add.add('p', box(half * 2, 0.9, width), [0, -0.45, 0], [0, 0, 0], 1, '#4e4c50')
    add.add('p', box(half * 2, 0.02, width - 0.8), [0, 0.01, 0], [0, 0, 0], 1, '#2c2c30')
    for (const side of [-1, 1]) {
        add.add('p', box(half * 2, 0.34, 0.22), [0, 0.17, side * (width / 2 - 0.12)], [0, 0, 0], 1, '#77747a')
        // A strip of sodium light runs along the deck's edge.
        add.add('p', box(half * 2, 0.07, 0.05), [0, -0.12, side * (width / 2 + 0.02)], [0, 0, 0], 1, new THREE.Color(2.3, 1.05, 0.3))
        // The tarmac under the lamps, lit in pools.
        for (const x of LAMPS) add.add('p', box(7, 0.02, 2.6), [x + side * 4, 0.02, side * (width / 2 - 2.2)], [0, 0, 0], 1, new THREE.Color(1.3, 0.85, 0.45))
    }
    // The rail viaduct's bed down the middle.
    add.add('p', box(half * 2, 0.3, 2.4), [0, 0.16, 0], [0, 0, 0], 1, '#5c585c')
    for (let x = -half + 8; x < half; x += 17) {
        add.add('p', box(1.6, 60, 2.2), [x, -31, 0], [0, 0, 0], 1, '#403e42')
        add.add('p', box(2.0, 1.3, width - 1), [x, -1.4, 0], [0, 0, 0], 1, '#46444a')
    }
    return add.build().p
}
function lampGeometry() {
    const add = partsBuilder()
    for (const x of LAMPS) for (const side of [-1, 1]) {
        add.add('p', cylinder(0.05, 0.08, 4.4, 5), [x + side * 4, 2.4, side * (ROAD.width / 2 - 0.12)], [0, 0, 0], 1, '#6a686e')
        add.add('p', box(0.1, 0.08, 1.7), [x + side * 4, 4.55, side * (ROAD.width / 2 - 0.9)], [0, 0, 0], 1, '#6a686e')
        add.add('p', box(0.3, 0.07, 0.6), [x + side * 4, 4.5, side * (ROAD.width / 2 - 1.6)], [0, 0, 0], 1, new THREE.Color(2.4, 1.9, 1.2))
    }
    return add.build().p
}

// A car heading +x, and one carriage of the train: lamps and windows in colours past white.
function carGeometry() {
    const add = partsBuilder()
    add.add('p', box(4.3, 0.4, 1.8), [0, 0.52, 0])
    add.add('p', box(4.0, 0.24, 1.7), [-0.05, 0.82, 0])
    // The cabin: glass drawn in toward a painted roof.
    const cabin = new THREE.CylinderGeometry(0.72, 1, 0.55, 4, 1, true).rotateY(Math.PI / 4).toNonIndexed()
    cabin.computeVertexNormals()
    add.add('p', cabin, [-0.3, 1.2, 0], [0, 0, 0], [1.72, 1, 1.18], '#30343c')
    add.add('p', box(1.76, 0.05, 1.22), [-0.3, 1.48, 0])
    cabin.dispose()
    for (const x of [-1.35, 1.35]) add.add('p', box(0.66, 0.6, 1.86), [x, 0.32, 0], [0, 0, 0], 1, '#121214')
    for (const side of [-1, 1]) {
        add.add('p', box(0.06, 0.2, 0.42), [2.16, 0.68, side * 0.62], [0, 0, 0], 1, new THREE.Color(5, 4.8, 4.2))
        add.add('p', box(0.06, 0.2, 0.42), [-2.16, 0.7, side * 0.62], [0, 0, 0], 1, new THREE.Color(4, 0.25, 0.15))
    }
    return add.build().p
}
// Its windows are lit rooms, not blank panes: a bright ceiling over a warm
// wall, folk sitting and standing against it, and two pairs of doors.
function trainGeometry() {
    const random = seeded(31)
    const add = partsBuilder()
    const put = (size, at, colour) => add.add('p', box(...size), at, [0, 0, 0], 1, colour)
    const [wall, ceiling, lamp] = [new THREE.Color(1.62, 1.3, 0.86), new THREE.Color(2.2, 1.95, 1.45), new THREE.Color(3.4, 3.2, 2.7)]
    put([13.6, 2.7, 2.3], [0, 2.0, 0], '#b8bcc4')
    put([13.3, 0.25, 2.0], [0, 3.44, 0], '#7a7e86')
    for (const x of [-3.8, 3.8]) put([2.6, 0.32, 1.5], [x, 3.66, 0], '#5c6068')
    put([12.6, 0.6, 1.8], [0, 0.5, 0], '#1c1c20')
    for (const x of [-4.6, 4.6]) put([2.7, 0.7, 2.0], [x, 0.34, 0], '#121216')
    put([13.64, 0.22, 2.34], [0, 1.35, 0], '#c8343a')
    put([13.64, 0.07, 2.34], [0, 1.16, 0], '#e8e4da')
    for (const side of [-1, 1]) {
        const out = depth => side * (1.15 + depth)
        for (let window = 0; window < 8; window += 1) {
            const x = -5.6 + window * 1.6
            const door = window === 2 || window === 5
            const [wide, tall, y] = door ? [1.2, 1.75, 2.12] : [1.24, 0.98, 2.4]
            put([wide + 0.1, tall + 0.1, 0.03], [x, y, out(0.01)], '#2a2c32')
            put([wide, tall, 0.03], [x, y, out(0.022)], wall)
            put([wide, 0.2, 0.03], [x, y + tall / 2 - 0.1, out(0.03)], ceiling)
            put([wide * 0.8, 0.05, 0.03], [x, y + tall / 2 - 0.09, out(0.036)], lamp)
            if (door) {
                put([0.09, tall, 0.03], [x, y, out(0.05)], '#8a8e96')
                put([wide, 0.62, 0.03], [x, y - tall / 2 + 0.31, out(0.045)], '#a4a8b0')
            }
            // Who is by it: heads and shoulders, seated low or standing at the pole.
            for (let seat = 0; seat < 2; seat += 1) {
                if (random() < 0.42) continue
                const stands = door || random() < 0.3
                const at = x + (seat - 0.5) * 0.58 + (random() - 0.5) * 0.12
                const head = y + (stands ? 0.16 : -0.1) + random() * 0.06
                const tone = ['#241c1a', '#1c2028', '#2c2420', '#20242c'][Math.floor(random() * 4)]
                add.add('p', new THREE.CircleGeometry(0.11, 10), [at, head, out(0.054)], [0, side > 0 ? 0 : Math.PI, 0], [1, 1.2, 1], tone)
                const foot = door ? y - tall / 2 + 0.62 : y - tall / 2
                put([0.38, head - 0.13 - foot, 0.012], [at, (head - 0.13 + foot) / 2, out(0.046)], tone)
            }
        }
    }
    return add.build().p
}

// Along the road: `run` is { lane z, speed (its sign is the way it faces), where it starts, the length of its round }.
const VEHICLE_VERTEX = /* glsl */`
attribute vec4 run; attribute vec3 paint; uniform float time; uniform float day;
varying vec3 vWorld; varying vec3 vNormalWorld; varying vec3 vColour;
void main() {
    float way = sign(run.y);
    float along = mod(run.z + time * run.y, run.w) - run.w * 0.5;
    vec3 p = vec3(position.x * way, position.y, position.z * way);
    // Up and down on its springs over the joints.
    p.y += 0.03 * sin(along * 0.7 + run.z);
    vWorld = (modelMatrix * vec4(p + vec3(along, 0.0, run.x), 1.0)).xyz;
    vNormalWorld = vec3(normal.x * way, normal.y, normal.z * way);
    // (White parts take the car's own paint.)
    // By night the road's own lamps show it.
    vColour = color * (min(color.r, min(color.g, color.b)) > 0.99 && color.r < 1.01 ? paint : vec3(1.0));
    if (max(vColour.r, max(vColour.g, vColour.b)) < 1.2) vColour *= mix(3.2, 1.0, day) * (p.y > 1.0 ? 1.15 : 0.9);
    vColour = max(vColour.r, max(vColour.g, vColour.b)) > 1.2 && color.r < 1.2 ? vColour / max(vColour.r, max(vColour.g, vColour.b)) * 1.19 : vColour;
    // Off the ends of the road: gone.
    gl_Position = abs(along) > ${ROAD.half.toFixed(1)} ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`
const HALO_VERTEX = /* glsl */`
attribute vec4 run; attribute vec4 lamp; uniform float time; uniform float scale; varying vec4 vLamp;
void main() {
    float along = mod(run.z + time * run.y, run.w) - run.w * 0.5;
    vec4 mv = viewMatrix * modelMatrix * vec4(along + lamp.x * sign(run.y), 0.95, run.x, 1.0);
    vLamp = vec4(lamp.y > 0.5 ? vec3(1.0, 0.16, 0.08) : vec3(1.0, 0.94, 0.82), lamp.z);
    gl_Position = abs(along) > ${ROAD.half.toFixed(1)} ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
    gl_PointSize = lamp.w * scale / max(1.0, -mv.z);
}`
const HALO_FRAGMENT = /* glsl */`
uniform float day; varying vec4 vLamp;
void main() {
    float a = pow(max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0), 2.0) * vLamp.a * (1.0 - 0.75 * day);
    gl_FragColor = vec4(vLamp.rgb, a);
    #include <colorspace_fragment>
}`

const PAINTS = ['#c8ccd4', '#1c1e24', '#8a2a2a', '#2a4a7a', '#d8a82a', '#e8e6e0', '#4a5058', '#d8a82a']

export function Expressway({ uniforms, fragment, quality }) {
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const shapes = useMemo(() => prebuilt('roof-road', () => ({ road: mergeColours(roadGeometry(), lampGeometry()), car: carGeometry(), train: trainGeometry() })), [])
    const built = useMemo(() => {
        const random = seeded(8)
        const runs = trafficRuns(quality === 'high' ? 52 : 24)
        const instanced = (geometry, list, paints) => {
            const result = new THREE.InstancedBufferGeometry()
            result.setIndex(geometry.index)
            for (const [name, attribute] of Object.entries(geometry.attributes)) result.setAttribute(name, attribute)
            result.setAttribute('run', new THREE.InstancedBufferAttribute(new Float32Array(list.flat()), 4))
            result.setAttribute('paint', new THREE.InstancedBufferAttribute(new Float32Array(paints.flat()), 3))
            result.instanceCount = list.length
            return result
        }
        const colour = new THREE.Color()
        const cars = instanced(shapes.car, runs, runs.map(() => colour.set(PAINTS[Math.floor(random() * PAINTS.length)]).toArray()))
        // Six carriages nose to tail, on a round much longer than the road.
        const train = instanced(shapes.train, Array.from({ length: 6 }, (_, index) => [0, -19, index * 14.1, 1150]), Array.from({ length: 6 }, () => [1, 1, 1]))
        // Each car's lamps: a white glare ahead of it and a red glow behind.
        const halos = new THREE.BufferGeometry()
        const both = runs.flatMap(run => [run, run])
        halos.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(both.length * 3), 3))
        halos.setAttribute('run', new THREE.Float32BufferAttribute(both.flat(), 4))
        halos.setAttribute('lamp', new THREE.Float32BufferAttribute(runs.flatMap(() => [2.7, 0, 1, 5.2, -2.4, 1, 1, 3.4]), 4))
        return { cars, train, halos }
    }, [shapes, quality])
    const materials = useMemo(() => {
        const own = { ...uniforms, time: { value: 0 }, scale: { value: 400 } }
        return {
            own,
            vehicle: new THREE.ShaderMaterial({ uniforms: own, vertexShader: VEHICLE_VERTEX, fragmentShader: fragment, vertexColors: true, fog: false }),
            road: new THREE.ShaderMaterial({ uniforms: own, vertexColors: true, fog: false, fragmentShader: fragment,
                vertexShader: 'varying vec3 vWorld; varying vec3 vNormalWorld; varying vec3 vColour; void main() { vColour = color; vNormalWorld = normal; vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }' }),
            halo: new THREE.ShaderMaterial({ uniforms: own, vertexShader: HALO_VERTEX, fragmentShader: HALO_FRAGMENT, transparent: true, depthWrite: false,
                blending: THREE.AdditiveBlending, toneMapped: false, fog: false }),
        }
    }, [uniforms, fragment])
    useLayoutEffect(() => () => { Object.values(built).forEach(geometry => geometry.dispose()) }, [built])
    useLayoutEffect(() => () => { for (const key of ['vehicle', 'road', 'halo']) materials[key].dispose() }, [materials])
    useFrame(({ clock, gl }) => {
        if (!reduced) materials.own.time.value = clock.elapsedTime
        materials.own.scale.value = gl.domElement.height / 2
    })
    return <group name="expressway" position={[0, ROAD.y, ROAD.z]}>
        <mesh geometry={shapes.road} material={materials.road} dispose={null} />
        <mesh geometry={built.cars} material={materials.vehicle} frustumCulled={false} />
        <mesh geometry={built.train} material={materials.vehicle} frustumCulled={false} />
        <points geometry={built.halos} material={materials.halo} frustumCulled={false} renderOrder={3} />
    </group>
}
function mergeColours(...geometries) {
    const add = partsBuilder()
    geometries.forEach(geometry => { add.add('p', geometry, [0, 0, 0]); geometry.dispose() })
    return add.build().p
}

// Two searchlights on far roofs, crossing and parting over the city by night.
const LIGHTS = [{ at: [-62, -4, -108], lean: 0.5, pace: 0.13, phase: 0 }, { at: [70, -6, -92], lean: 0.42, pace: 0.105, phase: 2.2 }]
const FOOT = [0, 0, 0]
const TOP = [0, 120, 0]
export function Searchlights({ life }) {
    const groups = useRef([])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }) => {
        const t = reduced ? 0 : clock.elapsedTime
        LIGHTS.forEach(({ lean, pace, phase }, index) => {
            const group = groups.current[index]
            if (!group) return
            group.rotation.set(0.12 + 0.16 * Math.sin(t * pace * 1.7 + phase), 0, lean * Math.sin(t * pace + phase))
            const beam = group.children[0]
            beam.material.uniforms.opacity.value = 0.34 * (1 - Math.min(1, life.day * 2)) * (1 - 0.6 * life.rain)
            beam.visible = beam.material.uniforms.opacity.value > 0.002
        })
    })
    return LIGHTS.map(({ at }, index) => <group key={index} position={at} ref={element => { groups.current[index] = element }}>
        <LampBeam from={FOOT} to={TOP} radiusFrom={0.9} radiusTo={8} color="#cfe0ff" />
    </group>)
}
