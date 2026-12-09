/* eslint-disable react-hooks/immutability -- Beacons, fans, neon and the rain ripples animate their three.js objects in place. */
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { GLSL_NOISE, Glow, Instances, Particles, PhotoScreen, SkyDome, glowTexture, paintedTexture, reliefMaps, seeded, signTexture, speckle } from '../kit'
import { useMuseumProp } from '../../useMuseumProp'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { playMuseumSound } from '../../museumSound'
import { Breaker, PoweredGlow, PuddleSplash, Spray } from './RooftopProps'
import { createPowerGrid, seconds, usePowered } from './RooftopPower'
import RooftopLife from './RooftopLife'
import { useRoomLights, useSeason } from './roomLife'

// Neon Rooftop: a rain-slick roof high above a city. The photo is lit up on a
// billboard framed in neon.

const SKY = { top: '#05030c', bottom: '#2c1238', horizon: '#5a2a5a' }

// ------------------------------------------------------------------ helpers

// Many small halos (bulbs, lamps) in one draw; with a `grid`, on the breaker's circuit.
function GlowPoints({ items, size = 0.6, opacity = 1, grid = null, order = 0 }) {
    const geometry = useMemo(() => {
        const positions = new Float32Array(items.length * 3)
        const colours = new Float32Array(items.length * 3)
        const colour = new THREE.Color()
        items.forEach((item, index) => {
            positions.set(item.position, index * 3)
            colour.set(item.color ?? '#ffffff').toArray(colours, index * 3)
        })
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        result.setAttribute('color', new THREE.BufferAttribute(colours, 3))
        return result
    }, [items])
    const material = useMemo(() => new THREE.PointsMaterial({ size, map: glowTexture(1.4), vertexColors: true, transparent: true, opacity,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true }), [size, opacity])
    useLayoutEffect(() => () => geometry.dispose(), [geometry])
    usePowered(grid, order, level => { material.opacity = opacity * level })
    return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />
}

// The city at night as a reflection map: purple sky, a sea of lit windows
// below the horizon, neon off every side and the billboard straight ahead.
// The wet roof, puddles and steel mirror it.
let environment = null
function neonEnvironment() {
    if (environment) return environment
    const width = 1024
    const height = 512
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    const random = seeded(61)
    const at = (x, y, z) => {
        const length = Math.hypot(x, y, z)
        return [(Math.atan2(z, x) / (Math.PI * 2) + 0.5) * width, (0.5 - Math.asin(y / length) / Math.PI) * height]
    }
    const sky = context.createLinearGradient(0, 0, 0, height)
    sky.addColorStop(0, '#050309')
    sky.addColorStop(0.3, '#160a24')
    sky.addColorStop(0.47, '#4a1f52')
    sky.addColorStop(0.5, '#2a1434')
    sky.addColorStop(0.62, '#0d0814')
    sky.addColorStop(1, '#040306')
    context.fillStyle = sky
    context.fillRect(0, 0, width, height)
    // The city below: dense window lights thinning toward the street.
    for (let index = 0; index < 9000; index += 1) {
        const y = height / 2 + Math.pow(random(), 1.8) * height * 0.16
        const warm = random() < 0.6
        context.fillStyle = warm ? `rgba(255,${170 + random() * 50},${90 + random() * 40},${0.3 + random() * 0.6})` : `rgba(140,200,255,${0.3 + random() * 0.6})`
        context.fillRect(random() * width, y, 1.4, 1.4)
    }
    // Distant towers rising past the roof line, with their own windows.
    for (let index = 0; index < 60; index += 1) {
        const x = random() * width
        const w = 6 + random() * 18
        const h = 4 + Math.pow(random(), 2) * 40
        context.fillStyle = '#0b0712'
        context.fillRect(x, height / 2 - h, w, h + 2)
        for (let dot = 0; dot < h * w * 0.08; dot += 1) {
            context.fillStyle = random() < 0.5 ? 'rgba(255,200,130,0.7)' : 'rgba(150,210,255,0.6)'
            context.fillRect(x + random() * w, height / 2 - random() * h, 1, 1)
        }
    }
    const glow = (x, y, radius, colour) => {
        const gradient = context.createRadialGradient(x, y, 0, x, y, radius)
        gradient.addColorStop(0, colour)
        gradient.addColorStop(1, 'rgba(0,0,0,0)')
        context.fillStyle = gradient
        context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }
    // Neon signs on the nearby towers and street glow.
    for (const [x, y, z, radius, colour] of [[-34, 6, -16, 40, 'rgba(255,60,160,0.85)'], [36, 8, -30, 40, 'rgba(60,220,255,0.85)'],
        [-22, 10, -58, 34, 'rgba(255,170,50,0.8)'], [26, 4, -56, 30, 'rgba(120,255,160,0.7)'], [30, 3, 10, 40, 'rgba(255,80,120,0.6)'],
        [-30, 3, 18, 40, 'rgba(90,140,255,0.6)'], [11.5, 2, -11, 14, 'rgba(255,60,150,0.9)'], [-9, 2.5, -6, 14, 'rgba(255,170,40,0.9)']]) {
        const [px, py] = at(x, y, z)
        glow(px, py, radius, colour)
    }
    // The billboard: photo-bright, framed in pink and cyan.
    const [left, top] = at(-6.3, 10.5 - 1.94, -25)
    const [right, bottom] = at(6.3, 3.1 - 1.94, -25)
    glow((left + right) / 2, (top + bottom) / 2, 90, 'rgba(255,120,200,0.4)')
    context.fillStyle = '#ff4fb4'
    context.fillRect(left - 3, top - 3, right - left + 6, bottom - top + 6)
    context.fillStyle = '#3fe0ff'
    context.fillRect(left - 3, top, 3, bottom - top)
    context.fillRect(right, top, 3, bottom - top)
    // A soft, muted stand-in for the photo itself.
    const face = context.createLinearGradient(0, top, 0, bottom)
    face.addColorStop(0, '#3a2440')
    face.addColorStop(0.5, '#4a2c48')
    face.addColorStop(1, '#2a1a30')
    context.fillStyle = face
    context.fillRect(left, top, right - left, bottom - top)
    environment = new THREE.CanvasTexture(canvas)
    environment.mapping = THREE.EquirectangularReflectionMapping
    environment.colorSpace = THREE.SRGBColorSpace
    return environment
}

// ----------------------------------------------------------------- textures

// Concrete roof pavers, set in a grid with dark joints, stained and wet.
const roofTexture = () => paintedTexture('roof-pavers2', 1024, (context, size, random) => {
    speckle(context, size, random, {
        base: '#2e2d31', flecks: ['#343337', '#28272b', '#38373c', '#2b2a2e', '#3c3b40'], count: 40000,
    })
    const tiles = 4
    const step = size / tiles
    for (let x = 0; x < tiles; x += 1) for (let y = 0; y < tiles; y += 1) {
        // Each slab a slightly different shade.
        const shade = random()
        context.fillStyle = shade < 0.5 ? `rgba(0,0,0,${0.02 + shade * 0.06})` : `rgba(90,86,100,${(shade - 0.5) * 0.06})`
        context.fillRect(x * step + 4, y * step + 4, step - 8, step - 8)
        // A worn, lighter centre and a chipped corner or two.
        const gradient = context.createRadialGradient(x * step + step / 2, y * step + step / 2, 0, x * step + step / 2, y * step + step / 2, step * 0.6)
        gradient.addColorStop(0, 'rgba(120,116,130,0.05)')
        gradient.addColorStop(1, 'rgba(0,0,0,0)')
        context.fillStyle = gradient
        context.fillRect(x * step, y * step, step, step)
    }
    context.fillStyle = '#141416'
    for (let index = 0; index <= tiles; index += 1) {
        context.fillRect(index * step - 4, 0, 8, size)
        context.fillRect(0, index * step - 4, size, 8)
    }
    // Moss and grime in the joints, rust drips and cracks.
    for (let index = 0; index < 400; index += 1) {
        const along = Math.floor(random() * (tiles + 1)) * step
        const offset = random() * size
        const [x, y] = random() < 0.5 ? [along, offset] : [offset, along]
        context.fillStyle = random() < 0.5 ? 'rgba(40,52,30,0.3)' : 'rgba(20,18,16,0.35)'
        context.beginPath(); context.arc(x + (random() - 0.5) * 5, y + (random() - 0.5) * 5, 1.5 + random() * 3, 0, Math.PI * 2); context.fill()
    }
    context.strokeStyle = 'rgba(10,10,12,0.4)'
    for (let index = 0; index < 6; index += 1) {
        let x = random() * size
        let y = random() * size
        context.lineWidth = 0.8 + random()
        context.beginPath(); context.moveTo(x, y)
        for (let segment = 0; segment < 8; segment += 1) { x += (random() - 0.5) * 40; y += (random() - 0.5) * 40; context.lineTo(x, y) }
        context.stroke()
    }
}, { repeat: [6.5, 7.5] })

const concreteTexture = () => paintedTexture('roof-concrete-relief', 512, (context, size, random) => {
    speckle(context, size, random, {
        base: '#5a5b60', flecks: ['#4a4b4f', '#66676c', '#3f4044', '#707177'], blotches: [['rgba(20,20,30,0.35)', 24, 70], ['rgba(120,120,130,0.15)', 16, 50]], count: 22000,
    })
    // Formwork lines and rain streaks running down from the coping.
    context.fillStyle = 'rgba(20,20,26,0.5)'
    for (let x = 0; x < size; x += size / 4) context.fillRect(x, 0, 2, size)
    for (let index = 0; index < 70; index += 1) {
        context.fillStyle = `rgba(16,14,20,${0.08 + random() * 0.18})`
        context.fillRect(random() * size, 0, 1.5 + random() * 5, size * (0.2 + random() * 0.6))
    }
}, { repeat: [8, 1] })

const louvreTexture = () => paintedTexture('roof-louvre', 256, (context, size, random) => {
    speckle(context, size, random, { base: '#7c8186', flecks: ['#6f7479', '#8a8f94', '#62666b'], count: 3000 })
    for (let y = 0; y < size; y += 16) {
        context.fillStyle = 'rgba(15,16,18,0.85)'
        context.fillRect(10, y + 9, size - 20, 5)
        context.fillStyle = 'rgba(200,205,210,0.3)'
        context.fillRect(10, y + 7, size - 20, 2)
    }
    context.fillStyle = 'rgba(120,60,30,0.25)'
    for (let index = 0; index < 12; index += 1) context.fillRect(random() * size, random() * size, 2 + random() * 4, 20 + random() * 60)
}, { repeat: [2, 1] })

const stavesTexture = () => paintedTexture('roof-staves-relief', 512, (context, size, random) => {
    for (let index = 0; index < 32; index += 1) {
        context.fillStyle = ['#5a3d29', '#4b3222', '#664631'][Math.floor(random() * 3)]
        context.fillRect(index * 16, 0, 15, size)
        for (let line = 0; line < 4; line += 1) {
            context.fillStyle = `rgba(30,18,10,${0.2 + random() * 0.3})`
            context.fillRect(index * 16 + random() * 14, 0, 1, size)
        }
    }
    context.fillStyle = 'rgba(10,6,4,0.8)'
    for (let index = 0; index < 32; index += 1) context.fillRect(index * 16 + 15, 0, 1, size)
}, { repeat: [2, 1] })

const puddleAlpha = () => paintedTexture('roof-puddle-alpha-soft', 128, (context, size) => {
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    gradient.addColorStop(0, '#ffffff')
    gradient.addColorStop(0.4, '#d8d8d8')
    gradient.addColorStop(0.75, '#606060')
    gradient.addColorStop(1, '#000000')
    context.fillStyle = gradient
    context.fillRect(0, 0, size, size)
}, { color: false })

const withRelief = (map, options, extra = {}) => new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, options), ...extra })

// --------------------------------------------------------------------- city

// City blocks: windows laid out in world space so every tower has true-size
// floors, lit at random, warm or cool, with the night haze folded in.
const CITY = /* glsl */`
uniform float time; uniform vec3 haze; uniform vec3 sky; uniform float day; uniform float rain; varying vec3 vWorld; varying vec3 vNormalWorld;
${GLSL_NOISE}
void main() {
    vec3 n = normalize(vNormalWorld);
    vec2 facade = abs(n.x) > 0.5 ? vWorld.zy : vWorld.xy;
    vec2 cell = floor(facade / vec2(2.2, 3.2));
    vec2 inCell = fract(facade / vec2(2.2, 3.2));
    float window = step(0.18, inCell.x) * step(inCell.x, 0.82) * step(0.25, inCell.y) * step(inCell.y, 0.8);
    float building = kitHash(floor(vWorld * 0.02) + 7.0);
    // Fewer windows lit by day.
    float lit = step(0.55 - 0.25 * building + 0.3 * day, kitHash(vec3(cell, floor(vWorld.x * 0.01 + vWorld.z * 0.013))));
    float flicker = 0.85 + 0.15 * sin(time * 2.0 + kitHash(vec3(cell, 3.0)) * 50.0);
    vec3 warm = vec3(1.0, 0.72, 0.38);
    vec3 cool = vec3(0.55, 0.78, 1.0);
    vec3 glass = mix(warm, cool, step(0.6, kitHash(vec3(cell, 9.0))));
    vec3 colour = vec3(0.025, 0.025, 0.035) * (0.6 + 0.4 * max(n.y, 0.0));
    // By day the towers show their stone and glass, the panes mirroring the sky.
    vec3 stone = mix(vec3(0.3, 0.31, 0.34), vec3(0.44, 0.41, 0.38), building) * (0.55 + 0.45 * max(n.y, 0.0)) * (0.8 + 0.2 * n.x);
    colour = mix(colour, stone * mix(vec3(1.0), sky, 0.25), day);
    if (n.y < 0.5) {
        colour = mix(colour, mix(colour, sky * 0.4 + 0.02, day), window);
        colour = mix(colour, glass * 1.4 * flicker, window * lit * (1.0 - 0.45 * day));
    }
    float distance = length(vWorld - cameraPosition);
    colour = mix(colour, haze, 1.0 - exp(-distance * (0.006 - 0.0025 * day + 0.007 * rain)));
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`

// Near towers that rise past this roof, each carrying a big neon sign.
const NEIGHBOURS = [
    { position: [-36, -20, -14], size: [14, 70, 18], sign: { text: 'HOTEL', colour: '#ff3d9a', face: [1, 0], at: [0, 7, 0], size: [3.2, 11], vertical: true } },
    { position: [38, -18, -32], size: [16, 76, 16], sign: { text: 'BAR 24H', colour: '#3fe0ff', face: [-1, 0], at: [0, 9, 2], size: [10, 3] } },
    { position: [-24, -26, -62], size: [18, 78, 14], sign: { text: 'RAMEN', colour: '#ffb02e', face: [0, 1], at: [0, 8, 0], size: [11, 3.4] } },
    { position: [28, -30, -60], size: [14, 74, 14], sign: { text: 'ARCADE', colour: '#7dff9a', face: [0, 1], at: [0, 4, 0], size: [10, 2.8] } },
]

const NIGHT_HAZE = new THREE.Color('#2a1736')
function City({ quality, life }) {
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, haze: { value: new THREE.Color('#2a1736') }, sky: { value: new THREE.Color('#5f97da') }, day: { value: 0 }, rain: { value: 0 } },
        vertexShader: `varying vec3 vWorld; varying vec3 vNormalWorld;
            void main(){ vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0); vWorld = world.xyz;
            vNormalWorld = normalize(mat3(modelMatrix * instanceMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * world; }`,
        fragmentShader: CITY, fog: false,
    }), [])
    useFrame(({ clock }) => {
        const { uniforms } = material
        uniforms.time.value = clock.elapsedTime
        // The time of day and the weather, from the room's sky (RooftopLife).
        uniforms.day.value = life.day
        uniforms.rain.value = life.rain
        uniforms.sky.value.copy(life.top)
        uniforms.haze.value.copy(NIGHT_HAZE).lerp(life.horizon, Math.min(1, life.day * 1.2) * 0.8).lerp(life.storm, life.rain * 0.4)
    })
    const { towers, beacons } = useMemo(() => {
        const random = seeded(99)
        const towers = []
        const beacons = []
        const count = quality === 'high' ? 340 : 160
        // This roof is high up: nearby blocks sit well below it, and only
        // distant towers rise past it, so the city spreads out underfoot.
        for (let index = 0; index < count; index += 1) {
            const angle = random() * Math.PI * 2
            const radius = 30 + Math.pow(random(), 0.8) * 130
            const x = Math.cos(angle) * radius
            const z = -15 + Math.sin(angle) * radius
            const width = 9 + random() * 16
            const depth = 9 + random() * 16
            const reach = THREE.MathUtils.smoothstep(radius, 45, 140)
            const top = -38 + random() * 26 + Math.pow(random(), 2.2) * 80 * reach
            const height = top + 120
            // Keep clear of the near neighbours.
            if (NEIGHBOURS.some(({ position }) => Math.hypot(position[0] - x, position[2] - z) < 16)) continue
            towers.push({ position: [x, top - height / 2, z], scale: [width, height, depth], rotation: [0, Math.round(random() * 3) * 0.1, 0] })
            if (top > 18 && random() < 0.6) beacons.push([x, top + 1.5, z])
        }
        for (const { position, size } of NEIGHBOURS) {
            towers.push({ position, scale: size })
            beacons.push([position[0], position[1] + size[1] / 2 + 1.2, position[2]])
        }
        return { towers, beacons }
    }, [quality])
    const box = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    const blinks = useRef([])
    useFrame(({ clock }) => {
        blinks.current.forEach((sprite, index) => {
            if (sprite) sprite.material.opacity = 0.25 + 0.75 * Math.max(0, Math.sin(clock.elapsedTime * 2.2 + index * 1.7))
        })
    })
    return <group>
        <Instances geometry={box} material={material} items={towers} />
        {beacons.map((position, index) => <sprite key={index} ref={element => { blinks.current[index] = element }} position={position} scale={[3, 3, 1]}>
            <spriteMaterial map={beaconMap()} color="#ff2a2a" transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} fog={false} />
        </sprite>)}
        {NEIGHBOURS.map(({ position, size, sign }) => <NeighbourSign key={sign.text} position={position} size={size} sign={sign} />)}
    </group>
}

function NeighbourSign({ position, size, sign }) {
    const texture = useMemo(() => signTexture(`roof-neighbour:${sign.text}`, sign.vertical ? 256 : 1024, sign.vertical ? 1024 : 256, (context, width, height) => {
        context.fillStyle = '#0a0610'
        context.fillRect(0, 0, width, height)
        context.strokeStyle = sign.colour
        context.lineWidth = 8
        context.shadowColor = sign.colour
        context.shadowBlur = 24
        context.strokeRect(14, 14, width - 28, height - 28)
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.fillStyle = '#ffffff'
        context.font = `bold ${sign.vertical ? 170 : 170}px "Trebuchet MS", sans-serif`
        if (sign.vertical) {
            const letters = [...sign.text]
            letters.forEach((letter, index) => {
                const y = height * (index + 0.5) / letters.length
                context.strokeStyle = sign.colour
                context.lineWidth = 10
                context.strokeText(letter, width / 2, y)
                context.fillText(letter, width / 2, y)
            })
        } else {
            context.lineWidth = 10
            context.strokeText(sign.text, width / 2, height / 2 + 6)
            context.fillText(sign.text, width / 2, height / 2 + 6)
        }
    }), [sign])
    const [fx, fz] = sign.face
    const top = position[1] + size[1] / 2
    const centre = [position[0] + fx * (size[0] / 2 + 0.6) + sign.at[2] * fz, Math.min(sign.at[1], top - sign.size[1] / 2 - 0.8), position[2] + fz * (size[2] / 2 + 0.6) + sign.at[2] * fx]
    const rotationY = Math.atan2(fx, fz)
    return <group position={centre} rotation={[0, rotationY, 0]}>
        <mesh><planeGeometry args={sign.size} /><meshBasicMaterial map={texture} toneMapped={false} /></mesh>
        <Glow position={[0, 0, 1.2]} color={sign.colour} size={Math.max(...sign.size) * 1.9} opacity={0.4} softness={2} />
    </group>
}

let beaconTexture = null
function beaconMap() {
    if (beaconTexture) return beaconTexture
    beaconTexture = paintedTexture('roof-beacon', 64, (context, size) => {
        const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
        gradient.addColorStop(0, 'rgba(255,255,255,1)')
        gradient.addColorStop(0.2, 'rgba(255,255,255,0.6)')
        gradient.addColorStop(1, 'rgba(255,255,255,0)')
        context.fillStyle = gradient
        context.fillRect(0, 0, size, size)
    }, { color: false })
    beaconTexture.wrapS = beaconTexture.wrapT = THREE.ClampToEdgeWrapping
    return beaconTexture
}

function neonSign(key, text, colour, font = 'bold 96px "Trebuchet MS", sans-serif') {
    return signTexture(key, 512, 160, (context, width, height) => {
        context.clearRect(0, 0, width, height)
        context.font = font
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.shadowColor = colour
        context.shadowBlur = 28
        context.lineWidth = 6
        context.strokeStyle = colour
        context.strokeText(text, width / 2, height / 2)
        context.fillStyle = '#ffffff'
        context.fillText(text, width / 2, height / 2)
    })
}

// ------------------------------------------------------------------- props

// A neon tube's glass: dark when its power is cut.
function useTube(grid, order, colour) {
    const material = useMemo(() => new THREE.MeshBasicMaterial({ color: colour, toneMapped: false }), [colour])
    const lit = useMemo(() => new THREE.Color(colour), [colour])
    useLayoutEffect(() => () => material.dispose(), [material])
    usePowered(grid, order, level => { material.color.copy(lit).multiplyScalar(0.06 + 0.94 * level) })
    return material
}

// The breaker's order down the line: the hut's sign and door lamp, the LIVE
// sign, the lounge's string lights, then the billboard's tubes top, sides
// and bottom, and last its lamps.
const NEON = { hut: 0, live: 1, lounge: 2, top: 3, sides: 4, bottom: 5, lamps: 6 }

function Billboard({ screen, photo, portal, grid }) {
    const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: '#3b3e44', metalness: 0.85, roughness: 0.32, envMap: neonEnvironment(), envMapIntensity: 1.2 }), [])
    const pink = useTube(grid, NEON.top, '#ff4fb4')
    const pinkBelow = useTube(grid, NEON.bottom, '#ff4fb4')
    const cyan = useTube(grid, NEON.sides, '#3fe0ff')
    // With its lamps out the board falls dim, though the photo still shows.
    const board = useRef(null)
    usePowered(grid, NEON.lamps, level => {
        const uniforms = board.current?.children[0]?.material.uniforms
        if (uniforms) uniforms.brightness.value = 1.12 * (0.3 + 0.7 * level)
    })
    const [x, y, z] = screen.position
    const { width, height } = screen
    const frameW = 12.6
    const frameH = 7.4
    const legHeight = y - frameH / 2
    const braces = useMemo(() => {
        const items = []
        // X-bracing between the legs, under the board.
        const span = Math.hypot(9, legHeight)
        items.push({ position: [0, legHeight / 2, 0.2], rotation: [0, 0, Math.atan2(9, legHeight)], scale: [1, span, 1] })
        items.push({ position: [0, legHeight / 2, 0.2], rotation: [0, 0, -Math.atan2(9, legHeight)], scale: [1, span, 1] })
        // Back framing behind the board.
        for (const px of [-4.5, -1.5, 1.5, 4.5]) items.push({ position: [px, y, -0.45], scale: [1.6, frameH, 1.6] })
        for (const py of [-2.4, 0, 2.4]) items.push({ position: [0, y + py, -0.45], rotation: [0, 0, Math.PI / 2], scale: [1.6, frameW, 1.6] })
        return items
    }, [legHeight, y])
    const strut = useMemo(() => new THREE.BoxGeometry(0.12, 1, 0.12), [])
    return <group position={[x, 0, z]}>
        {/* Legs, cross-bracing and catwalk. */}
        {[-4.5, 4.5].map(px => <mesh key={px} material={steel} position={[px, legHeight / 2, 0.2]}>
            <boxGeometry args={[0.5, legHeight, 0.5]} />
        </mesh>)}
        <Instances geometry={strut} material={steel} items={braces} />
        <mesh material={steel} position={[0, y - frameH / 2 - 0.4, 0.2]}><boxGeometry args={[frameW + 0.4, 0.2, 0.3]} /></mesh>
        <mesh material={steel} position={[0, y - frameH / 2 - 0.15, 0.9]}><boxGeometry args={[frameW, 0.06, 1.2]} /></mesh>
        <mesh material={steel} position={[0, y - frameH / 2 - 0.85, 1.45]}><boxGeometry args={[frameW, 0.05, 0.05]} /></mesh>
        <mesh material={steel} position={[0, y, -0.15]}><boxGeometry args={[frameW + 0.3, frameH + 0.3, 0.3]} /></mesh>
        <mesh position={[0, y, 0.005]}><planeGeometry args={[frameW, frameH]} /><meshBasicMaterial color="#05050a" /></mesh>
        <group ref={board} position={[0, y, 0.02]}>
            <PhotoScreen photo={photo} width={width} height={height} portal={portal} effect={{ brightness: 1.12, vignette: 0.12 }} />
        </group>
        {/* Neon tubes around the frame. */}
        <mesh material={pink} position={[0, y + frameH / 2 + 0.05, 0.1]}><boxGeometry args={[frameW + 0.2, 0.07, 0.07]} /></mesh>
        <mesh material={pinkBelow} position={[0, y - frameH / 2 - 0.05, 0.1]}><boxGeometry args={[frameW + 0.2, 0.07, 0.07]} /></mesh>
        {[-1, 1].map(side => <mesh key={side} material={cyan} position={[side * (frameW / 2 + 0.05), y, 0.1]}><boxGeometry args={[0.07, frameH + 0.2, 0.07]} /></mesh>)}
        {/* The tubes' halos sit just behind the board, so they glow round
            its edges without washing over the photo. */}
        <PoweredGlow grid={grid} order={NEON.top} position={[0, y + frameH / 2, -0.35]} color="#ff4fb4" size={10} opacity={0.35} />
        <PoweredGlow grid={grid} order={NEON.bottom} position={[0, y - frameH / 2, -0.35]} color="#ff4fb4" size={10} opacity={0.35} />
        {[-1, 1].map(side => <PoweredGlow key={side} grid={grid} order={NEON.sides} position={[side * frameW / 2, y, -0.35]} color="#3fe0ff" size={7} opacity={0.4} />)}
        {/* Lamps on arms lighting the board. */}
        {[-4.5, -1.5, 1.5, 4.5].map(px => <group key={px} position={[px, y - frameH / 2 - 0.1, 1.5]}>
            <mesh material={steel} position={[0, 0, -0.6]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.03, 0.03, 1.2, 6]} /></mesh>
            <mesh material={steel} rotation={[-0.6, 0, 0]}><boxGeometry args={[0.4, 0.2, 0.3]} /></mesh>
            <PoweredGlow grid={grid} order={NEON.lamps} position={[0, -0.02, 0]} color="#fff3d8" size={0.9} opacity={0.8} />
        </group>)}
        <PoweredGlow grid={grid} order={NEON.lamps} position={[0, y, -0.35]} color={photo?.tint ?? '#ffffff'} size={20} opacity={0.14} softness={2.4} />
    </group>
}

function WaterTower({ position }) {
    const wood = useMemo(() => withRelief(stavesTexture(), { strength: 2.4, roughness: [0.9, 0.55] }, { envMap: neonEnvironment(), envMapIntensity: 0.6 }), [])
    const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2c2e31', metalness: 0.75, roughness: 0.4, envMap: neonEnvironment(), envMapIntensity: 1 }), [])
    const [x, , z] = position
    return <group position={[x, 0, z]}>
        {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([dx, dz]) => <mesh key={`${dx}${dz}`} material={steel} position={[dx * 1.3, 2.4, dz * 1.3]}>
            <boxGeometry args={[0.16, 4.8, 0.16]} />
        </mesh>)}
        {/* Cross-bracing between the legs. */}
        {[0, 1, 2, 3].map(side => <group key={side} rotation={[0, side * Math.PI / 2, 0]}>
            {[-1, 1].map(lean => <mesh key={lean} material={steel} position={[0, 2.4, 1.3]} rotation={[0, 0, lean * 0.5]}>
                <boxGeometry args={[0.06, 5.0, 0.06]} /></mesh>)}
        </group>)}
        <mesh material={steel} position={[0, 4.85, 0]}><cylinderGeometry args={[2.0, 2.0, 0.15, 24]} /></mesh>
        <mesh material={wood} position={[0, 6.6, 0]}><cylinderGeometry args={[1.8, 1.9, 3.4, 32, 1]} /></mesh>
        {[5.4, 6.6, 7.8].map(y => <mesh key={y} material={steel} position={[0, y, 0]}><torusGeometry args={[1.88, 0.03, 6, 40]} /></mesh>)}
        <mesh material={steel} position={[0, 8.75, 0]}><coneGeometry args={[2.05, 0.95, 32]} /></mesh>
        {/* A ladder up the side. */}
        {[-0.22, 0.22].map(dx => <mesh key={dx} material={steel} position={[dx, 4.4, 1.98]}><boxGeometry args={[0.04, 8.8, 0.04]} /></mesh>)}
        <Instances geometry={RUNG} material={steel} items={Array.from({ length: 26 }, (_, index) => ({ position: [0, 0.3 + index * 0.33, 1.98] }))} />
    </group>
}
const RUNG = new THREE.BoxGeometry(0.44, 0.03, 0.03)

// Kicking a unit: a thud, a shudder, and the fan spins up hard, flinging the
// rain off its blades, then winds back down. With the breaker off the fans
// coast to a stop (a kick still sets one turning).
const FAN_SPEED = 6
function Hvac({ obstacle, grid, scope, active, id }) {
    const [x, , z] = obstacle.position
    const [width, , depth] = obstacle.size
    const top = useMemo(() => [x, 1.6, z], [x, z])
    const speed = useRef(FAN_SPEED)
    const kicked = useRef(-Infinity)
    const body = useRef(null)
    useMuseumProp({
        id: `rooftop-fan-${id}`, scope, active, radius: Math.max(width, depth) * 0.45, position: [x, 1.0, z],
        label: 'Kick the fan',
        onUse: () => {
            if (seconds() - kicked.current < 0.6) return false
            kicked.current = seconds()
            speed.current = Math.min(speed.current + 26, 40)
            playMuseumSound('thud', { at: [x, 0.5, z] })
            playMuseumSound('whoosh', { at: top, volume: 0.6 })
        },
    })
    const shell = useMemo(() => withRelief(louvreTexture(), { strength: 2.2, roughness: [0.6, 0.3] }, { metalness: 0.6, envMap: neonEnvironment(), envMapIntensity: 1 }), [])
    const dark = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1a1b1d', roughness: 0.6 }), [])
    const blade = useMemo(() => new THREE.MeshStandardMaterial({ color: '#9ea3a8', metalness: 0.8, roughness: 0.3, envMap: neonEnvironment(), envMapIntensity: 1 }), [])
    const fan = useRef(null)
    useFrame((_, delta) => {
        const step = Math.min(delta, 0.05)
        // Eases toward its running speed (or to rest without power), slowly, as a heavy fan does.
        speed.current += ((grid.live ? FAN_SPEED : 0) - speed.current) * Math.min(1, step * 0.55)
        if (fan.current) fan.current.rotation.y += step * speed.current
        // A shudder for half a second after the kick.
        const since = seconds() - kicked.current
        if (body.current) {
            const shake = since < 0.5 ? (1 - since / 0.5) ** 2 : 0
            body.current.position.x = shake ? Math.sin(since * 70) * 0.018 * shake : 0
            body.current.rotation.z = shake ? Math.sin(since * 55 + 1) * 0.012 * shake : 0
        }
    })
    const radius = Math.min(width, depth) * 0.38
    return <group position={[x, 0, z]} rotation={[0, obstacle.rotationY, 0]}><group ref={body}>
        <mesh material={shell} position={[0, 0.8, 0]}><boxGeometry args={[width, 1.4, depth]} /></mesh>
        {/* Rails it stands on, a top lid and the fan in its shroud. */}
        {[-1, 1].map(side => <mesh key={side} material={dark} position={[0, 0.05, side * (depth / 2 - 0.15)]}><boxGeometry args={[width + 0.2, 0.1, 0.18]} /></mesh>)}
        <mesh material={blade} position={[0, 1.53, 0]}><boxGeometry args={[width + 0.06, 0.06, depth + 0.06]} /></mesh>
        <mesh material={blade} position={[0, 1.62, 0]}><cylinderGeometry args={[radius + 0.06, radius + 0.06, 0.14, 28, 1, true]} /></mesh>
        <mesh material={dark} position={[0, 1.565, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[radius, 24]} /></mesh>
        <group ref={fan} position={[0, 1.6, 0]}>
            {[0, 1, 2, 3].map(index => <mesh key={index} material={blade} rotation={[0.25, index * Math.PI / 2, 0]}>
                <boxGeometry args={[0.12, 0.02, radius * 1.8]} />
            </mesh>)}
        </group>
        <mesh material={dark} position={[0, 1.7, 0]}><cylinderGeometry args={[0.1, 0.1, 0.08, 12]} /></mesh>
        <PoweredGlow grid={grid} order={NEON.hut} position={[width / 2 + 0.02, 1.25, depth / 2 - 0.3]} color="#4dff7a" size={0.35} opacity={0.9} />
        <group position={[0, 1.62, 0]}><Spray startRef={kicked} count={64} radius={radius * 0.9} spread={2.4} lift={2.4} size={0.07} floorY={-1.6} seed={31} /></group>
    </group></group>
}

function AccessHut({ obstacle, grid, scope, active }) {
    const [x, , z] = obstacle.position
    const [width, , depth] = obstacle.size
    const brick = useMemo(() => withRelief(concreteTexture(), { strength: 1.4, roughness: [0.92, 0.7] }, { color: '#9a7a6c' }), [])
    const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4a4f55', metalness: 0.8, roughness: 0.35, envMap: neonEnvironment(), envMapIntensity: 1 }), [])
    const sign = useMemo(() => neonSign('roof-noodles', 'NOODLES', '#ffb02e', 'bold 88px "Trebuchet MS", sans-serif'), [])
    const signFace = useRef(null)
    const doorLamp = useRef(null)
    const lampLit = useMemo(() => new THREE.Color('#ffe6b0'), [])
    usePowered(grid, NEON.hut, level => {
        signFace.current?.material.color.setScalar(0.05 + 0.95 * level)
        doorLamp.current?.color.copy(lampLit).multiplyScalar(0.08 + 0.92 * level)
    })
    const beacon = useRef(null)
    useFrame(({ clock }) => {
        if (beacon.current) beacon.current.material.opacity = Math.sin(clock.elapsedTime * 3.1) > 0.3 ? 1 : 0.08
    })
    const mastHeight = 7
    const mast = useMemo(() => {
        const items = []
        for (let level = 0; level < 10; level += 1) {
            const y = 3 + level * mastHeight / 10
            for (let side = 0; side < 3; side += 1) {
                const angle = side / 3 * Math.PI * 2
                items.push({ position: [Math.cos(angle) * 0.18, y + 0.35, Math.sin(angle) * 0.18], rotation: [0, -angle, side % 2 ? 0.6 : -0.6], scale: [0.5, 0.85, 0.5] })
            }
        }
        return items
    }, [])
    const strut = useMemo(() => new THREE.BoxGeometry(0.04, 1, 0.04), [])
    return <group position={[x, 0, z]}>
        <mesh material={brick} position={[0, 1.5, 0]}><boxGeometry args={[width, 3, depth]} /></mesh>
        <mesh material={steel} position={[0, 3.05, 0]}><boxGeometry args={[width + 0.2, 0.1, depth + 0.2]} /></mesh>
        <mesh position={[width / 2 + 0.01, 1.1, 0.4]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[1.0, 2.1]} />
            <meshStandardMaterial color="#3d4248" metalness={0.5} roughness={0.5} /></mesh>
        <mesh position={[width / 2 + 0.02, 2.5, 0.4]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[0.3, 0.2]} />
            <meshBasicMaterial ref={doorLamp} color="#ffe6b0" toneMapped={false} /></mesh>
        <PoweredGlow grid={grid} order={NEON.hut} position={[width / 2 + 0.3, 2.5, 0.4]} color="#ffd590" size={2} opacity={0.6} />
        <mesh ref={signFace} position={[width / 2 + 0.05, 3.6, -0.6]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[3, 0.95]} />
            <meshBasicMaterial map={sign} transparent toneMapped={false} depthWrite={false} /></mesh>
        <PoweredGlow grid={grid} order={NEON.hut} position={[width / 2 + 0.4, 3.6, -0.6]} color="#ffa020" size={4.5} opacity={0.45} />
        {/* The roof's breaker, beside the door under the sign. */}
        <Breaker grid={grid} position={[width / 2, 1.35, -0.95]} rotationY={Math.PI / 2} world={[x + width / 2 + 0.12, 1.35, z - 0.95]}
            scope={scope} active={active} />
        {/* Antenna mast with a blinking aircraft light, and a satellite dish. */}
        {[0, 1, 2].map(side => {
            const angle = side / 3 * Math.PI * 2
            return <mesh key={side} material={steel} position={[Math.cos(angle) * 0.2 - 0.6, 3 + mastHeight / 2, Math.sin(angle) * 0.2 - 0.6]}>
                <cylinderGeometry args={[0.025, 0.03, mastHeight, 6]} /></mesh>
        })}
        <group position={[-0.6, 0, -0.6]}><Instances geometry={strut} material={steel} items={mast} /></group>
        <mesh material={steel} position={[-0.6, 3 + mastHeight + 0.8, -0.6]}><cylinderGeometry args={[0.012, 0.02, 1.6, 4]} /></mesh>
        <mesh position={[-0.6, 3 + mastHeight + 1.65, -0.6]}><sphereGeometry args={[0.08, 10, 8]} /><meshBasicMaterial color="#ff2a1a" toneMapped={false} /></mesh>
        <sprite ref={beacon} position={[-0.6, 3 + mastHeight + 1.65, -0.6]} scale={[2.2, 2.2, 1]}>
            <spriteMaterial map={beaconMap()} color="#ff2a1a" transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} fog={false} />
        </sprite>
        <group position={[0.9, 3.1, 0.7]} rotation={[0, 0.9, 0]}>
            <mesh material={steel} position={[0, 0.35, 0]}><cylinderGeometry args={[0.05, 0.07, 0.7, 8]} /></mesh>
            <mesh material={steel} position={[0, 0.95, 0.05]} rotation={[-1.1, 0, 0]}>
                <sphereGeometry args={[0.6, 24, 8, 0, Math.PI * 2, 0, 0.75]} /></mesh>
            <mesh material={steel} position={[0, 1.15, 0.45]} rotation={[0.45, 0, 0]}><cylinderGeometry args={[0.015, 0.015, 0.8, 4]} /></mesh>
        </group>
    </group>
}

// Ducts along the left parapet into the hut, a pipe run along the right one,
// mushroom vents breathing steam, and a dish on a tripod.
function Services({ quality }) {
    const galvanised = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8b9097', metalness: 0.85, roughness: 0.3, envMap: neonEnvironment(), envMapIntensity: 1.3 }), [])
    const pipe = useMemo(() => new THREE.MeshStandardMaterial({ color: '#7a3a2a', metalness: 0.6, roughness: 0.4, envMap: neonEnvironment(), envMapIntensity: 1 }), [])
    const yellow = useMemo(() => new THREE.MeshStandardMaterial({ color: '#c8a42a', metalness: 0.5, roughness: 0.45, envMap: neonEnvironment(), envMapIntensity: 1 }), [])
    const dark = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1d1e22', roughness: 0.7 }), [])
    const unit = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    const tube = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 14), [])
    const parts = useMemo(() => {
        const duct = [{ position: [-12.2, 0.85, -16.5], scale: [0.7, 0.6, 19] }, { position: [-11.45, 0.85, -7.3], scale: [0.8, 0.6, 0.7] }]
        const seams = []
        for (let z = -7.5; z > -26; z -= 1.2) seams.push({ position: [-12.2, 0.85, z], scale: [0.76, 0.66, 0.05] })
        const stands = []
        for (let z = -8; z > -26; z -= 2.4) stands.push({ position: [-12.2, 0.27, z], scale: [0.9, 0.54, 0.12] })
        const pipes = [{ position: [12.35, 0.42, -14.5], rotation: [Math.PI / 2, 0, 0], scale: [0.13, 25, 0.13] }]
        const gas = [{ position: [12.7, 0.38, -14.5], rotation: [Math.PI / 2, 0, 0], scale: [0.07, 25, 0.07] }]
        const pipeStands = []
        for (let z = -3; z > -27; z -= 2.5) pipeStands.push({ position: [12.5, 0.14, z], scale: [0.7, 0.28, 0.14] })
        const vents = [[-4.6, -10.6], [4.8, -5.6], [-6.4, -22]]
        return { duct, seams, stands, pipes, gas, pipeStands, vents }
    }, [])
    const ventStem = useMemo(() => new THREE.CylinderGeometry(0.16, 0.2, 0.8, 14), [])
    const ventCap = useMemo(() => new THREE.SphereGeometry(0.42, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2.2), [])
    return <group>
        <Instances geometry={unit} material={galvanised} items={parts.duct} />
        <Instances geometry={unit} material={dark} items={parts.seams} />
        <Instances geometry={unit} material={dark} items={[...parts.stands, ...parts.pipeStands]} />
        <Instances geometry={tube} material={pipe} items={parts.pipes} />
        <Instances geometry={tube} material={yellow} items={parts.gas} />
        <Instances geometry={ventStem} material={galvanised} items={parts.vents.map(([x, z]) => ({ position: [x, 0.4, z] }))} />
        <Instances geometry={ventCap} material={galvanised} items={parts.vents.map(([x, z]) => ({ position: [x, 0.78, z] }))} />
        {parts.vents.map(([x, z], index) => index !== 1 && <Particles key={index} kind="ember" count={quality === 'high' ? 70 : 30} low={[x - 0.3, 0.9, z - 0.3]}
            high={[x + 0.3, 4.6, z + 0.3]} size={0.75} speed={0.22} color="#6a5a78" opacity={0.28} additive={false} seed={9 + index} />)}
        {/* Dish on a tripod in the back corner. */}
        <group position={[-10.6, 0, -25.4]} rotation={[0, 0.6, 0]}>
            {[0, 1, 2].map(leg => <mesh key={leg} material={galvanised} position={[Math.cos(leg * 2.1) * 0.35, 0.6, Math.sin(leg * 2.1) * 0.35]}
                rotation={[Math.sin(leg * 2.1) * 0.35, 0, -Math.cos(leg * 2.1) * 0.35]}><cylinderGeometry args={[0.03, 0.03, 1.3, 6]} /></mesh>)}
            <mesh material={galvanised} position={[0, 1.6, 0.1]} rotation={[-1.0, 0, 0]}><sphereGeometry args={[0.95, 28, 10, 0, Math.PI * 2, 0, 0.7]} /></mesh>
            <mesh material={dark} position={[0, 1.95, 0.75]} rotation={[0.55, 0, 0]}><cylinderGeometry args={[0.02, 0.02, 1.2, 4]} /></mesh>
        </group>
    </group>
}

// Euler XYZ angles for a turn about y followed by a tilt about the turned x.
const yawThenTilt = (yaw, tilt) => new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, 0, 'YXZ')), 'XYZ').toArray().slice(0, 3)

// A sheltered corner to sit and watch: loungers, a table, planters, and
// warm bulbs strung between four poles.
const LOUNGE = { poles: [[6.8, -19], [11.2, -19], [11.2, -25.2], [6.8, -25.2]], chairs: [[7.9, -21.2], [10.1, -21.2]], table: [9, -23.4],
    planters: [[11.2, -22.1], [6.8, -22.1]] }
function Lounge({ grid }) {
    const wood = useMemo(() => new THREE.MeshStandardMaterial({ color: '#6e4a30', roughness: 0.4, envMap: neonEnvironment(), envMapIntensity: 0.9 }), [])
    const cushion = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2e5d73', roughness: 0.85 }), [])
    const black = useMemo(() => new THREE.MeshStandardMaterial({ color: '#222326', metalness: 0.6, roughness: 0.35, envMap: neonEnvironment(), envMapIntensity: 1 }), [])
    const leaves = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1f4a2c', roughness: 0.6, flatShading: true }), [])
    const unit = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    const bush = useMemo(() => new THREE.IcosahedronGeometry(0.5, 1), [])
    const { frames, cushions, tops, pots, plants, wire, bulbs } = useMemo(() => {
        const frames = []
        const cushions = []
        // Loungers face the billboard.
        for (const [x, z] of LOUNGE.chairs) {
            const angle = Math.atan2(-x, -27.6 - z) + Math.PI
            const local = (lx, ly, lz) => [x + Math.cos(angle) * lx + Math.sin(angle) * lz, ly, z - Math.sin(angle) * lx + Math.cos(angle) * lz]
            frames.push({ position: local(0, 0.2, 0), rotation: [0, angle, 0], scale: [0.7, 0.08, 1.9] })
            for (const [lx, lz] of [[-0.3, -0.85], [0.3, -0.85], [-0.3, 0.85], [0.3, 0.85]]) frames.push({ position: local(lx, 0.1, lz), rotation: [0, angle, 0], scale: [0.06, 0.2, 0.06] })
            cushions.push({ position: local(0, 0.3, -0.25), rotation: [0, angle, 0], scale: [0.66, 0.1, 1.3] })
            cushions.push({ position: local(0, 0.55, 0.68), rotation: yawThenTilt(angle, -0.9), scale: [0.66, 0.1, 0.62] })
        }
        const [tx, tz] = LOUNGE.table
        const tops = [{ position: [tx, 0.45, tz], scale: [1.1, 0.06, 0.7] }, { position: [tx, 0.22, tz], scale: [0.12, 0.44, 0.12] }]
        const pots = LOUNGE.planters.map(([x, z]) => ({ position: [x, 0.35, z], scale: [0.7, 0.7, 0.7] }))
        const plants = LOUNGE.planters.map(([x, z]) => ({ position: [x, 1.0, z], scale: [0.9, 1.1, 0.9] }))
        const segments = []
        const bulbs = []
        LOUNGE.poles.forEach((a, index) => {
            const b = LOUNGE.poles[(index + 1) % LOUNGE.poles.length]
            let previous = null
            for (let step = 0; step <= 14; step += 1) {
                const t = step / 14
                const point = [a[0] + (b[0] - a[0]) * t, 2.8 - Math.sin(Math.PI * t) * 0.45, a[1] + (b[1] - a[1]) * t]
                if (previous) segments.push(...previous, ...point)
                if (step % 2 === 1) bulbs.push({ position: [point[0], point[1] - 0.07, point[2]], color: '#ffcf8a' })
                previous = point
            }
        })
        const wire = new THREE.BufferGeometry()
        wire.setAttribute('position', new THREE.Float32BufferAttribute(segments, 3))
        return { frames, cushions, tops, pots, plants, wire, bulbs }
    }, [])
    useLayoutEffect(() => () => wire.dispose(), [wire])
    const bulb = useMemo(() => new THREE.SphereGeometry(0.06, 10, 8), [])
    const bulbMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffe0aa', toneMapped: false }), [])
    const bulbLit = useMemo(() => new THREE.Color('#ffe0aa'), [])
    usePowered(grid, NEON.lounge, level => { bulbMaterial.color.copy(bulbLit).multiplyScalar(0.12 + 0.88 * level) })
    const pole = useMemo(() => new THREE.CylinderGeometry(0.05, 0.06, 2.9, 8), [])
    const [tx, tz] = LOUNGE.table
    return <group>
        <Instances geometry={unit} material={wood} items={frames} />
        <Instances geometry={unit} material={cushion} items={cushions} />
        <Instances geometry={unit} material={black} items={tops} />
        <Instances geometry={unit} material={black} items={pots} />
        <Instances geometry={bush} material={leaves} items={plants} />
        <Instances geometry={pole} material={black} items={LOUNGE.poles.map(([x, z]) => ({ position: [x, 1.45, z] }))} />
        <lineSegments geometry={wire}><lineBasicMaterial color="#0d0c0e" /></lineSegments>
        <Instances geometry={bulb} material={bulbMaterial} items={bulbs.map(({ position }) => ({ position }))} />
        <GlowPoints items={bulbs} size={0.7} opacity={0.8} grid={grid} order={NEON.lounge} />
        {/* A lantern on the table (on batteries: it stays lit when the breaker is off). */}
        <mesh position={[tx, 0.6, tz]}><cylinderGeometry args={[0.08, 0.08, 0.24, 10]} /><meshBasicMaterial color="#ffcf8a" toneMapped={false} /></mesh>
        <Glow position={[tx, 0.65, tz]} color="#ffb060" size={1.8} opacity={0.7} />
        <PoweredGlow grid={grid} order={NEON.lounge} position={[tx, 1.6, tz + 1]} color="#ffb870" size={7} opacity={0.12} softness={2.4} />
    </group>
}

// A pyramid skylight over the stairwell below, warm light glowing up through it.
const SKYLIGHT = [3.4, -11]
function Skylight({ position }) {
    const frame = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2b2e33', metalness: 0.8, roughness: 0.3, envMap: neonEnvironment(), envMapIntensity: 1.2 }), [])
    const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#a8bccb', metalness: 0.15, roughness: 0.04, transparent: true, opacity: 0.38,
        depthWrite: false, envMap: neonEnvironment(), envMapIntensity: 1.8 }), [])
    const below = useMemo(() => new THREE.MeshBasicMaterial({ map: glowTexture(1.1), color: '#ffc58a', transparent: true, toneMapped: false, depthWrite: false }), [])
    // Four triangular panes on a rectangular curb, meeting at the apex.
    const [w, d, base, apex] = [0.86, 0.67, 0.44, 0.84]
    const panes = useMemo(() => {
        const corners = { a: [-w, base, -d], b: [w, base, -d], c: [w, base, d], e: [-w, base, d], t: [0, apex, 0] }
        const faces = [['e', 'c', 't'], ['c', 'b', 't'], ['b', 'a', 't'], ['a', 'e', 't']]
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(faces.flatMap(face => face.flatMap(key => corners[key])), 3))
        geometry.computeVertexNormals()
        return geometry
    }, [w, d, base, apex])
    useLayoutEffect(() => () => panes.dispose(), [panes])
    // Metal frame: hip ribs to the apex, a sill round the curb and a glazing bar across each pane.
    const bars = useMemo(() => {
        const between = (from, to, thickness = 0.04) => {
            const a = new THREE.Vector3(...from)
            const b = new THREE.Vector3(...to)
            const direction = b.clone().sub(a)
            const euler = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize()))
            return { position: a.clone().add(b).multiplyScalar(0.5).toArray(), rotation: [euler.x, euler.y, euler.z], scale: [thickness, direction.length(), thickness] }
        }
        const mid = (base + apex) / 2
        return [
            ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => between([sx * w, base, sz * d], [0, apex, 0], 0.045)),
            between([-w, base, -d], [w, base, -d], 0.06), between([-w, base, d], [w, base, d], 0.06),
            between([-w, base, -d], [-w, base, d], 0.06), between([w, base, -d], [w, base, d], 0.06),
            between([-w / 2, mid, d / 2], [w / 2, mid, d / 2]), between([-w / 2, mid, -d / 2], [w / 2, mid, -d / 2]),
            between([w / 2, mid, -d / 2], [w / 2, mid, d / 2]), between([-w / 2, mid, -d / 2], [-w / 2, mid, d / 2]),
        ]
    }, [w, d, base, apex])
    const bar = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    const [x, z] = position
    return <group position={[x, 0, z]}>
        <mesh material={frame} position={[0, 0.21, 0]}><boxGeometry args={[1.9, 0.42, 1.5]} /></mesh>
        {/* The lit stairwell below, seen through the glass. */}
        <mesh material={below} position={[0, base + 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[1.7, 1.34]} /></mesh>
        <mesh geometry={panes} material={glass} renderOrder={2} />
        <Instances geometry={bar} material={frame} items={bars} />
        <Glow position={[0, 0.75, 0]} color="#ffb86a" size={3.0} opacity={0.18} softness={2.4} />
    </group>
}

// A worn helipad marking painted on the roof.
function Helipad() {
    const texture = useMemo(() => signTexture('roof-helipad', 512, 512, (context, width) => {
        context.clearRect(0, 0, width, width)
        context.strokeStyle = 'rgba(224,190,70,0.85)'
        context.lineWidth = 22
        context.beginPath(); context.arc(width / 2, width / 2, width / 2 - 20, 0, Math.PI * 2); context.stroke()
        context.fillStyle = 'rgba(232,228,214,0.8)'
        context.fillRect(150, 130, 50, 252)
        context.fillRect(312, 130, 50, 252)
        context.fillRect(150, 232, 212, 48)
        // Scuffed by years of boots and rain.
        context.globalCompositeOperation = 'destination-out'
        const random = seeded(19)
        for (let index = 0; index < 2600; index += 1) {
            context.fillStyle = `rgba(0,0,0,${0.2 + random() * 0.8})`
            const size = 1 + random() * 5
            context.fillRect(random() * width, random() * width, size, size)
        }
        context.globalCompositeOperation = 'source-over'
    }), [])
    return <mesh position={[0, 0.008, -15.6]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[5.6, 5.6]} />
        <meshStandardMaterial map={texture} transparent depthWrite={false} roughness={0.3} metalness={0.1} envMap={neonEnvironment()} envMapIntensity={0.6}
            polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-4} />
    </mesh>
}

// Raised timber planters of grasses and shrubs, and a bench, in the front-left corner.
function GardenCorner() {
    const timber = useMemo(() => withRelief(stavesTexture(), { strength: 1.4, roughness: [0.85, 0.65] }, { color: '#a08068' }), [])
    const soil = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1e1712', roughness: 1 }), [])
    const leaves = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, flatShading: true }), [])
    const unit = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    const blade = useMemo(() => new THREE.ConeGeometry(0.03, 1, 4).translate(0, 0.5, 0), [])
    const bush = useMemo(() => new THREE.IcosahedronGeometry(0.5, 1), [])
    const { boxes, tops, grasses, bushes, bench, stakes } = useMemo(() => {
        const random = seeded(27)
        const beds = [[-11, -1.4, 2.3, 0.9], [-8.4, -1.4, 2.3, 0.9], [-12.2, -4.0, 0.9, 0.9]]
        const boxes = beds.map(([x, z, w, d]) => ({ position: [x, 0.32, z], scale: [w, 0.64, d] }))
        const tops = beds.map(([x, z, w, d]) => ({ position: [x, 0.6, z], scale: [w - 0.12, 0.04, d - 0.12] }))
        const grasses = []
        const bushes = []
        for (const [x, z, w, d] of beds) {
            for (let index = 0; index < 26; index += 1) {
                const px = x + (random() - 0.5) * (w - 0.3)
                const pz = z + (random() - 0.5) * (d - 0.3)
                grasses.push({ position: [px, 0.6, pz], rotation: [(random() - 0.5) * 0.5, 0, (random() - 0.5) * 0.5], scale: [1, 0.4 + random() * 0.5, 1],
                    color: random() < 0.5 ? '#2f4a26' : '#3e5a2c' })
            }
            for (let index = 0; index < Math.max(1, Math.round(w)); index += 1) {
                bushes.push({ position: [x + (random() - 0.5) * (w - 0.6), 0.85, z], scale: [0.7 + random() * 0.3, 0.6 + random() * 0.3, 0.6], color: '#2a5a30' })
            }
        }
        bushes.push({ position: [-12.2, 1.4, -4.0], scale: [1.0, 1.5, 1.0], color: '#24502c' })
        const bench = [{ position: [-9.7, 0.42, -2.9], scale: [1.6, 0.06, 0.45] }, { position: [-9.7, 0.7, -2.68], scale: [1.6, 0.4, 0.05] },
            { position: [-10.4, 0.2, -2.9], scale: [0.06, 0.4, 0.4] }, { position: [-9.0, 0.2, -2.9], scale: [0.06, 0.4, 0.4] }]
        // Little solar stake lights tucked among the plants.
        const stakes = beds.flatMap(([x, z, w]) => {
            const count = Math.max(1, Math.round(w))
            return Array.from({ length: count }, (_, index) => [x - w / 2 + (index + 0.5) * w / count, z + 0.25])
        })
        return { boxes, tops, grasses, bushes, bench, stakes }
    }, [])
    const stakeHead = useMemo(() => new THREE.SphereGeometry(0.04, 8, 6), [])
    const stakeLight = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false }), [])
    return <group>
        <Instances geometry={unit} material={timber} items={[...boxes, ...bench]} />
        <Instances geometry={unit} material={soil} items={tops} />
        <Instances geometry={blade} material={leaves} items={grasses} />
        <Instances geometry={bush} material={leaves} items={bushes} />
        <Instances geometry={stakeHead} material={stakeLight} items={stakes.map(([x, z]) => ({ position: [x, 0.92, z] }))} />
        <GlowPoints items={stakes.map(([x, z]) => ({ position: [x, 0.92, z], color: '#ffc27a' }))} size={0.9} opacity={0.8} />
        <Glow position={[-10, 0.9, -1.8]} color="#ffb870" size={5} opacity={0.08} softness={2.6} />
    </group>
}

// Shipping crates and a pallet stacked in the front-right corner.
function Crates() {
    const wood = useMemo(() => withRelief(stavesTexture(), { strength: 1.4, roughness: [0.85, 0.6] }, { color: '#c8a888' }), [])
    const unit = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    const items = useMemo(() => [
        { position: [10.6, 0.4, -1.5], scale: [0.9, 0.8, 0.9], rotation: [0, 0.1, 0] },
        { position: [11.6, 0.4, -1.6], scale: [0.9, 0.8, 0.9], rotation: [0, -0.06, 0] },
        { position: [11.1, 1.15, -1.55], scale: [0.8, 0.7, 0.8], rotation: [0, 0.3, 0] },
        { position: [11.2, 0.35, -2.6], scale: [1.2, 0.7, 0.7], rotation: [0, 0.04, 0] },
        { position: [10.2, 0.08, -2.7], scale: [1.2, 0.16, 1.0], rotation: [0, -0.2, 0] },
    ], [])
    return <Instances geometry={unit} material={wood} items={items} />
}

// Low puddles: dark mirrors of the neon city.
const PUDDLES = [
    { x: -2.4, z: -8.4, rx: 1.8, rz: 1.0, angle: 0.3 }, { x: 1.9, z: -13.4, rx: 1.3, rz: 0.75, angle: -0.4 },
    { x: -1.2, z: -16.2, rx: 2.4, rz: 1.2, angle: 0.1 }, { x: 4.6, z: -19.8, rx: 1.2, rz: 0.7, angle: 0.5 },
    { x: -4.8, z: -14.6, rx: 1.0, rz: 0.6, angle: -0.2 }, { x: 0.8, z: -22.4, rx: 2.0, rz: 1.0, angle: 0.05 },
    { x: -7.6, z: -11.8, rx: 1.3, rz: 0.8, angle: 0.7 }, { x: 6.2, z: -3.8, rx: 1.1, rz: 0.7, angle: -0.6 },
    { x: -3.6, z: -25.0, rx: 1.4, rz: 0.8, angle: 0.2 },
]
function Puddles({ puddles }) {
    const geometry = useMemo(() => {
        const random = seeded(4)
        const shape = new THREE.Shape()
        const steps = 30
        const wobble = Array.from({ length: 4 }, () => [random() * 6, 0.08 + random() * 0.1])
        for (let step = 0; step <= steps; step += 1) {
            const angle = step / steps * Math.PI * 2
            const r = 1 + wobble.reduce((sum, [phase, amount], octave) => sum + Math.sin(angle * (octave + 2) + phase) * amount, 0)
            const point = [Math.cos(angle) * r * 0.5, Math.sin(angle) * r * 0.5]
            if (step) shape.lineTo(...point); else shape.moveTo(...point)
        }
        const result = new THREE.ShapeGeometry(shape, 4)
        const position = result.getAttribute('position')
        const uv = result.getAttribute('uv')
        for (let index = 0; index < position.count; index += 1) uv.setXY(index, position.getX(index) / 1.4 + 0.5, position.getY(index) / 1.4 + 0.5)
        result.rotateX(-Math.PI / 2)
        return result
    }, [])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4a4658', roughness: 0.07, metalness: 1, envMap: neonEnvironment(), envMapIntensity: 0.8,
        alphaMap: puddleAlpha(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }), [])
    const items = useMemo(() => puddles.map(({ x, z, rx, rz, angle }) => ({ position: [x, 0.01, z], rotation: [0, angle, 0], scale: [rx * 2, 1, rz * 2] })), [puddles])
    return <Instances geometry={geometry} material={material} items={items} />
}

// Rain striking the roof: rings spreading and fading in a scatter of cells,
// one quad over the whole floor.
const RIPPLE_FRAGMENT = /* glsl */`
uniform float time; uniform float level; varying vec2 vWorld;
${GLSL_NOISE}
void main() {
    float total = 0.0;
    for (int layer = 0; layer < 2; layer++) {
        float fl = float(layer);
        vec2 p = vWorld * (1.6 + fl * 0.7) + fl * 13.1;
        vec2 cell = floor(p);
        vec2 local = fract(p);
        float h = kitHash(vec3(cell, fl));
        vec2 centre = vec2(kitHash(vec3(cell, 4.0 + fl)), kitHash(vec3(cell, 8.0 + fl))) * 0.6 + 0.2;
        float life = fract(time * (0.7 + 0.5 * h) + h * 9.0);
        float r = length(local - centre);
        float ring = smoothstep(0.025, 0.0, abs(r - life * 0.32)) * (1.0 - life) * (1.0 - life);
        // Heavier rain: more cells ringing.
        total += ring * step(0.35 - 0.3 * min(level, 1.0), h);
    }
    gl_FragColor = vec4(vec3(0.75, 0.8, 1.0), total * 0.11 * (1.0 + 1.2 * level));
}`
function RainRipples({ width, length, life }) {
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, level: { value: 0 } },
        vertexShader: 'varying vec2 vWorld; void main(){ vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xz; gl_Position = projectionMatrix * viewMatrix * world; }',
        fragmentShader: RIPPLE_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
    }), [])
    useFrame(({ clock }) => {
        material.uniforms.time.value = clock.elapsedTime
        material.uniforms.level.value = life.rain
    })
    useLayoutEffect(() => () => material.dispose(), [material])
    return <mesh material={material} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, -length / 2]} renderOrder={3}>
        <planeGeometry args={[width, length]} />
    </mesh>
}

// The buzz of the roof's neon and the HVAC, heard as you walk up to them; it
// stops while the breaker is off. Its own component, so the breaker only
// re-renders this when the power goes and comes back.
function RoofHum({ grid, visible, hut, hvacs: [a, b], half }) {
    const [live, setLive] = useState(true)
    useFrame(() => { if (grid.live !== live) setLive(grid.live) })
    const active = visible && live
    useMuseumSoundEmitter('hum', [0, 3.1, -27], { reach: 11, active })
    useMuseumSoundEmitter('hum', [hut.position[0] + hut.size[0] / 2, 3.6, hut.position[2] - 0.6], { reach: 6, active })
    useMuseumSoundEmitter('hum', [(a.position[0] + b.position[0]) / 2, 1.4, (a.position[2] + b.position[2]) / 2], { reach: 7, active })
    useMuseumSoundEmitter('hum', [half + 0.2, 1.9, -11], { reach: 5, active })
    return null
}

// The room's own coloured lights are on the breaker's circuit too: the
// billboard's pink and cyan spots, the point lights standing in for the
// billboard lamps, the hut's sign, the lounge bulbs and the LIVE sign, and the
// neon's reflections on the wet roof (the theme's glowing floor pools). They
// are the shared room lights (ThemeLights and the floor decals), found in the
// room's scene and dimmed in step with the signs they belong to.
const POINT_CIRCUITS = [NEON.lamps, NEON.hut, NEON.lounge, NEON.live]
const SPOT_CIRCUITS = [NEON.top, NEON.sides]
function BlackoutLights({ grid, anchor }) {
    const lights = useRoomLights(anchor)
    // Each circuit's level as the breaker cycles (1 = lit), applied next frame.
    const power = useMemo(() => ({ levels: {}, dirty: false, pools: null }), [])
    usePowered(grid, NEON.top, value => { power.levels[NEON.top] = value; power.dirty = true })
    usePowered(grid, NEON.sides, value => { power.levels[NEON.sides] = value; power.dirty = true })
    usePowered(grid, NEON.lamps, value => { power.levels[NEON.lamps] = value; power.dirty = true })
    usePowered(grid, NEON.hut, value => { power.levels[NEON.hut] = value; power.dirty = true })
    usePowered(grid, NEON.lounge, value => { power.levels[NEON.lounge] = value; power.dirty = true })
    usePowered(grid, NEON.live, value => { power.levels[NEON.live] = value; power.dirty = true })
    useFrame(() => {
        const room = lights.current
        if (!power.dirty || !room) return
        power.dirty = false
        const level = order => power.levels[order] ?? 1
        room.spots.forEach((spot, index) => {
            const base = room.base.spots[index]
            if (base) spot.intensity = base.intensity * (0.04 + 0.96 * level(SPOT_CIRCUITS[index] ?? NEON.top))
        })
        room.points.forEach((point, index) => {
            const base = room.base.points[index]
            if (base && POINT_CIRCUITS[index] !== undefined) point.intensity = base.intensity * (0.04 + 0.96 * level(POINT_CIRCUITS[index]))
        })
        // The neon pools on the roof: pink follows the top tubes, cyan the sides.
        if (!power.pools && anchor.current) {
            let root = anchor.current
            while (root.parent && !root.isScene) root = root.parent
            root.traverse(object => {
                const attribute = object.isInstancedMesh && object.material?.defines?.DECAL_GLOW !== undefined && object.geometry.getAttribute('decalColor')
                if (attribute && !power.pools) power.pools = { attribute, base: Float32Array.from(attribute.array) }
            })
        }
        if (power.pools) {
            const { attribute, base } = power.pools
            for (let index = 0; index < attribute.count; index += 1) {
                const pink = base[index * 4] > base[index * 4 + 2]
                attribute.array[index * 4 + 3] = base[index * 4 + 3] * level(pink ? NEON.top : NEON.sides)
            }
            attribute.needsUpdate = true
        }
    })
    return null
}

// The LIVE sign on the right parapet, on the breaker's circuit.
function LiveSign({ position, grid }) {
    const texture = useMemo(() => neonSign('roof-live', 'LIVE', '#ff3d9a'), [])
    const face = useRef(null)
    usePowered(grid, NEON.live, level => face.current?.material.color.setScalar(0.05 + 0.95 * level))
    const [x, y, z] = position
    return <group>
        <mesh ref={face} position={position} rotation={[0, -Math.PI / 2, 0]}><planeGeometry args={[2.4, 0.75]} />
            <meshBasicMaterial map={texture} transparent toneMapped={false} depthWrite={false} /></mesh>
        <PoweredGlow grid={grid} order={NEON.live} position={[x - 0.55, y, z]} color="#ff3d9a" size={4} opacity={0.5} />
    </group>
}

export default function RooftopTheme({ world, theme, photo, quality, visible }) {
    const roof = useMemo(() => withRelief(roofTexture(), { strength: 1.5, roughness: [0.34, 0.2] },
        { metalness: 0.2, envMap: neonEnvironment(), envMapIntensity: 1.15 }), [])
    const concrete = useMemo(() => withRelief(concreteTexture(), { strength: 1.4, roughness: [0.92, 0.7] }, { envMap: neonEnvironment(), envMapIntensity: 0.5 }), [])
    const cap = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8c9096', metalness: 0.8, roughness: 0.25, envMap: neonEnvironment(), envMapIntensity: 1.4 }), [])
    const half = theme.width / 2
    const [hvacA, hvacB] = [theme.obstacles[1], theme.obstacles[2]]
    const hut = theme.obstacles[3]
    // The roof's circuit: the breaker drives it, the neon and fans follow it.
    const grid = useMemo(() => createPowerGrid(), [])
    const puddles = useMemo(() => (quality === 'high' ? PUDDLES : PUDDLES.slice(0, 6)), [quality])
    // The time of day, the weather and the season (RooftopLife runs them):
    // `life` carries the levels to the city, the ripples and the wet roof.
    const season = useSeason()
    const life = useMemo(() => ({ day: 0, rain: 0, flash: 0, top: new THREE.Color(SKY.top), horizon: new THREE.Color(SKY.horizon), storm: new THREE.Color('#3a3f4c') }), [])
    const sky = useRef(null)
    const anchor = useRef(null)
    // By day the wet roof mirrors less neon and shows its pavers in the daylight.
    useFrame(() => {
        roof.envMapIntensity = 1.15 * (1 - 0.45 * life.day)
        roof.color.setScalar(1 + 1.1 * life.day)
    })
    return <group ref={anchor}>
        <RoofHum grid={grid} visible={visible} hut={hut} hvacs={[hvacA, hvacB]} half={half} />
        <BlackoutLights grid={grid} anchor={anchor} />
        <group ref={sky}><SkyDome top={SKY.top} bottom={SKY.bottom} horizon={SKY.horizon} stars={0.15} /></group>
        <RooftopLife world={world} theme={theme} visible={visible} quality={quality} sky={sky} anchor={anchor} life={life} season={season} />
        <City quality={quality} life={life} />
        <mesh material={roof} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -15]}><planeGeometry args={[theme.width + 0.6, theme.length + 0.8]} /></mesh>
        <Puddles puddles={puddles} />
        <PuddleSplash puddles={puddles} scope={world} active={visible} />
        {quality === 'high' && !season.snow && <RainRipples width={theme.width} length={theme.length} life={life} />}
        {/* Parapet with a metal cap all round. */}
        {[[0, 0.55, half * 2 + 1.2, 0], [0, -theme.length - 0.55, half * 2 + 1.2, 0], [-half - 0.6, -15, theme.length + 1.2, Math.PI / 2],
            [half + 0.6, -15, theme.length + 1.2, Math.PI / 2]].map(([x, z, length, rotation]) => <group key={`${x},${z}`} position={[x, 0, z]} rotation={[0, rotation, 0]}>
            <mesh material={concrete} position={[0, 0.55, 0]}><boxGeometry args={[length, 1.1, 0.4]} /></mesh>
            <mesh material={cap} position={[0, 1.13, 0]}><boxGeometry args={[length, 0.06, 0.5]} /></mesh>
        </group>)}
        <Billboard screen={world.screen} photo={photo} portal={world.print} grid={grid} />
        <WaterTower position={theme.obstacles[0].position} />
        <Hvac obstacle={hvacA} grid={grid} scope={world} active={visible} id="a" />
        <Hvac obstacle={hvacB} grid={grid} scope={world} active={visible} id="b" />
        <AccessHut obstacle={hut} grid={grid} scope={world} active={visible} />
        <Services quality={quality} />
        <Lounge grid={grid} />
        <Skylight position={SKYLIGHT} />
        <Helipad />
        <GardenCorner />
        <Crates />
        {/* A neon sign on the parapet. */}
        <LiveSign position={[half + 0.35, 1.9, -11]} grid={grid} />
        {/* In winter the drizzle is a light snowfall. */}
        {season.snow
            ? <Particles kind="snow" count={quality === 'high' ? 900 : 350} low={[-14, 0, -31]} high={[14, 14, 1]} size={0.07} speed={0.7}
                color="#ffffff" opacity={0.8} additive={false} seed={17} />
            : <Particles kind="rain" count={quality === 'high' ? 1600 : 600} low={[-14, 0, -31]} high={[14, 14, 1]} size={0.55} speed={7}
                color="#9fb6d8" opacity={0.35} additive={false} seed={17} />}
    </group>
}
