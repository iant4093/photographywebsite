/* eslint-disable react-hooks/immutability -- Flashes, kernels, the reel and the leader's uniforms animate in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { GLSL_NOISE, glowTexture, seeded, signTexture } from '../kit'
import { useMuseumProp } from '../../useMuseumProp'
import { playMuseumSound } from '../../museumSound'
import { flutter, inFrame, reelAt, seconds } from './DriveInReel'
import { LampBeam, Merged } from './DriveInRooftopMerged'
import { box, cylinder, glowSprite, lathe, partsBuilder, roundedBox, sphere } from './DriveInRooftopParts'
import { detailed } from './roomSurfaces'

// Things to do at the Starlight Drive-In: honk any car's horn (its lights
// flash with it), make popcorn at the snack stand, and change the reel in the
// projection booth (the screen runs out, goes dark and counts down a leader
// before the picture comes back).
//
// Nothing here is a three.js light: flashes are additive sprites and beams
// that share their programs with the room's own glows, and the leader and
// kernels are drawn from the start so the room's warm-up compiles them.


// ------------------------------------------------------------------ horns

// A car's horn. Its headlamps throw two beams up the lot and light the
// tarmac ahead, and its tail lamps flare, in step with the horn's two
// blasts. Drawn only while it lasts; the sprites, beams and the pool on the
// ground use the same programs as the room's glows, beams and neon, so
// showing them compiles nothing.
const BEAMS = [-0.65, 0.65].map(side => [[side, 0.775, -2.52], [side * 1.7, 0.15, -13]])
function CarHorn({ obstacle, scope, active, onHonk }) {
    const [x, , z] = obstacle.position
    const group = useRef(null)
    const beams = useRef(null)
    const started = useRef(-Infinity)
    const materials = useMemo(() => ({ head: glowSprite('#fff3da'), tail: glowSprite('#ff3424'), haze: glowSprite('#ffeccc', 2.4),
        pool: new THREE.MeshBasicMaterial({ map: glowTexture(1.2), color: '#fff0d4', transparent: true, opacity: 0, depthWrite: false,
            blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 }) }), [])
    useLayoutEffect(() => () => Object.values(materials).forEach(material => material.dispose()), [materials])
    useMuseumProp({
        id: `drivein-horn:${x},${z}`, scope, active, radius: 1.4, position: [x, 1.0, z],
        label: 'Honk the horn',
        onUse: () => {
            if (seconds() - started.current < 1.1) return false
            started.current = seconds()
            playMuseumSound('honk', { at: [x, 0.9, z] })
            onHonk()
        },
    })
    useFrame(() => {
        const target = group.current
        if (!target) return
        const t = seconds() - started.current
        if (t > 1) {
            if (target.visible) target.visible = false
            return
        }
        target.visible = true
        // Each blast: snaps on, holds, fades a little after the horn stops.
        const blast = u => (u < 0 ? 0 : u < 0.24 ? Math.min(1, u / 0.03) : Math.max(0, 1 - (u - 0.24) / 0.3))
        const level = Math.max(blast(t), blast(t - 0.32))
        materials.head.opacity = level
        materials.tail.opacity = 0.9 * level
        materials.haze.opacity = 0.35 * level
        materials.pool.opacity = 0.55 * level
        beams.current?.children.forEach(beam => { beam.material.uniforms.opacity.value = 0.8 * level })
    })
    return <group ref={group} position={[x, 0, z]} rotation={[0, obstacle.rotationY, 0]} visible={false}>
        {[-0.65, 0.65].map(side => <sprite key={`h${side}`} material={materials.head} position={[side, 0.8, -2.6]} scale={[2, 2, 1]} renderOrder={4} />)}
        {[-0.76, 0.76].map(side => <sprite key={`t${side}`} material={materials.tail} position={[side, 0.84, 2.6]} scale={[1.3, 1.3, 1]} renderOrder={4} />)}
        <sprite material={materials.haze} position={[0, 1.1, -5]} scale={[7, 7, 1]} renderOrder={4} />
        {/* The tarmac ahead, lit: one long pool, brightest where the beams land. */}
        <mesh material={materials.pool} position={[0, 0.03, -7.2]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}><planeGeometry args={[4.4, 8]} /></mesh>
        <group ref={beams}>
            {[-0.64, 0.64].map(side => <LampBeam key={side} from={BEAMS[side < 0 ? 0 : 1][0]} to={BEAMS[side < 0 ? 0 : 1][1]} radiusFrom={0.1} radiusTo={2} />)}
        </group>
    </group>
}

// A honk makes its passengers jump and the car bob (`life.nudge`, DriveInCars.jsx).
export function CarHorns({ cars, scope, active, life }) {
    return cars.map((car, index) => <CarHorn key={`${car.position[0]},${car.position[2]}`} obstacle={car} scope={scope} active={active} onHonk={() => life.nudge?.(index)} />)
}

// ---------------------------------------------------------------- popcorn

const POPCORN_SECONDS = 4.6
// The kettle: a lidded steel pot turned from its profile (bottom up, so it faces out).
const KETTLE = [[0, 0], [0.05, 0], [0.068, 0.012], [0.075, 0.05], [0.08, 0.075], [0.07, 0.08], [0.03, 0.09], [0, 0.092]].map(([r, y]) => new THREE.Vector2(r, y))
const POPS = [{ at: 0.45, volume: 1 }, { at: 1.5, volume: 0.9 }, { at: 2.5, volume: 0.65 }]

const popcornSign = () => signTexture('drivein-popcorn-crest', 256, 64, (context, width, height) => {
    context.fillStyle = '#b8261f'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#ffd54a'
    context.font = 'bold 44px "Trebuchet MS", sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText('POPCORN', width / 2, height / 2 + 2)
})

// A popcorn machine on a serving counter (`frame` is the stand's, `local`
// where it sits on the counter): kernels heaped under a hanging kettle. Making
// popcorn heats the kettle, pops the kernels about the case and tips it out.
export function PopcornMachine({ frame, local, envMap, scope, active }) {
    const world = useMemo(() => inFrame(frame, [local[0], local[1] + 0.3, local[2]]), [frame, local])
    const materials = useMemo(() => ({
        // Red enamel and stainless steel, finger-marked and scuffed.
        red: detailed('paint', { color: '#b8261f', roughness: 0.4, metalness: 0.3 }, { tile: 0.5 }),
        steel: detailed('steel', { color: '#d8dde2', metalness: 1, roughness: 0.18, envMap, envMapIntensity: 1.4 }, { tile: 0.4 }),
        glass: new THREE.MeshStandardMaterial({ color: '#e4eef4', roughness: 0.04, metalness: 0.6, transparent: true, opacity: 0.2,
            envMap, envMapIntensity: 1.8, depthWrite: false }),
        kernel: new THREE.MeshStandardMaterial({ color: '#fff2c8', emissive: '#ffb04a', emissiveIntensity: 0.32, roughness: 0.85, flatShading: true }),
        warmth: glowSprite('#ffc46a', 1.6),
    }), [envMap])
    const geometries = useMemo(() => ({ kernel: new THREE.IcosahedronGeometry(0.017, 0), unit: new THREE.BoxGeometry(1, 1, 1) }), [])
    useLayoutEffect(() => () => {
        Object.values(materials).forEach(material => material.dispose())
        Object.values(geometries).forEach(geometry => geometry.dispose())
    }, [materials, geometries])
    // Kernels heaped on the case floor (y 0.14), highest in the middle.
    const kernels = useMemo(() => {
        const random = seeded(57)
        return Array.from({ length: 64 }, () => {
            const x = (random() - 0.5) * 0.28
            const z = (random() - 0.5) * 0.2
            const heap = 0.08 * (1 - Math.min(1, (x * x) / 0.02 + (z * z) / 0.01) * 0.85)
            return { home: [x, 0.155 + random() * heap, z], pop: 0.45 + random() * 2.5, hop: 0.07 + random() * 0.16,
                drift: [(random() - 0.5) * 0.09, (random() - 0.5) * 0.06], spin: random() * 6 }
        })
    }, [])
    const mesh = useRef(null)
    const kettle = useRef(null)
    const warmth = useRef(null)
    const started = useRef(-Infinity)
    const last = useRef(Infinity)
    const settled = useRef(false)
    const dummy = useMemo(() => new THREE.Object3D(), [])
    useMuseumProp({
        id: 'drivein-popcorn', scope, active, radius: 0.45, position: world,
        label: 'Make popcorn',
        onUse: () => {
            // One batch at a time: a press mid-batch is ignored.
            if (seconds() - started.current < POPCORN_SECONDS) return false
            started.current = seconds()
            last.current = 0
            settled.current = false
            playMuseumSound('click', { at: world })
        },
    })
    useFrame(() => {
        const target = mesh.current
        if (!target) return
        const t = seconds() - started.current
        const running = t >= 0 && t < POPCORN_SECONDS
        if (!running && settled.current) return
        settled.current = !running
        for (const pop of POPS) if (last.current < pop.at && t >= pop.at) playMuseumSound('pop', { at: world, volume: pop.volume })
        last.current = t
        kernels.forEach((kernel, index) => {
            const u = running ? (t - kernel.pop) / 0.75 : -1
            const [hx, hy, hz] = kernel.home
            let lift = 0
            let out = 0
            let puff = 1
            if (u >= 0 && u <= 1) {
                // Two bounces, the second smaller, a little sideways and back.
                lift = kernel.hop * Math.abs(Math.sin(Math.PI * 2 * u)) * (1 - u * 0.6)
                out = Math.sin(Math.PI * u)
                puff = 1 + 0.7 * Math.max(0, 1 - u * 5)
            }
            dummy.position.set(hx + kernel.drift[0] * out, hy + lift, hz + kernel.drift[1] * out)
            dummy.rotation.set(kernel.spin + Math.max(0, u) * 9, kernel.spin * 2, 0)
            dummy.scale.setScalar(puff)
            dummy.updateMatrix()
            target.setMatrixAt(index, dummy.matrix)
        })
        target.instanceMatrix.needsUpdate = true
        // The kettle glows while it heats, then tips its batch out.
        const heat = running ? Math.min(1, t / 0.4) * Math.min(1, (POPCORN_SECONDS - t) / 0.8) : 0
        if (warmth.current) warmth.current.material.opacity = 0.28 + 0.6 * heat * (0.85 + 0.15 * flutter(t, 3))
        if (kettle.current) kettle.current.rotation.z = running && t > 3.1 ? -0.95 * Math.sin(Math.PI * Math.min(1, (t - 3.1) / 1.2)) : 0
    })
    // The cabinet, modelled: a rounded red base with a drawer and chrome kick
    // plate, round chrome corner posts, a crowned roof with a vent cupola, and
    // the crest on a chrome-edged backer.
    const shell = useMemo(() => {
        const add = partsBuilder()
        add.add('red', roundedBox(0.38, 0.13, 0.3, 0.015), [0, 0.065, 0])
        add.add('steel', roundedBox(0.385, 0.025, 0.305, 0.008), [0, 0.0125, 0])
        add.add('dark', roundedBox(0.2, 0.06, 0.01, 0.004), [0, 0.07, 0.15])
        add.add('steel', roundedBox(0.07, 0.012, 0.014, 0.005), [0, 0.07, 0.158])
        add.add('steel', box(0.36, 0.012, 0.28), [0, 0.136, 0])
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add.add('steel', cylinder(0.011, 0.011, 0.37, 10), [sx * 0.172, 0.32, sz * 0.127])
        add.add('red', roundedBox(0.4, 0.045, 0.32, 0.015), [0, 0.525, 0])
        add.add('steel', box(0.405, 0.01, 0.325), [0, 0.505, 0])
        add.add('red', lathe('popcorn-cupola', [[0.09, 0], [0.09, 0.03], [0.06, 0.05], [0.02, 0.06], [0, 0.06]], 16), [0.06, 0.545, -0.06])
        add.add('steel', sphere(0.014, 8, 6), [0.06, 0.612, -0.06])
        add.add('red', roundedBox(0.37, 0.1, 0.02, 0.008), [0, 0.6, -0.012])
        for (const side of [-1, 1]) {
            add.add('steel', box(0.38, 0.008, 0.012), [0, 0.6 + side * 0.052, 0])
            add.add('steel', box(0.008, 0.11, 0.012), [side * 0.187, 0.6, 0])
        }
        return add.build()
    }, [])
    const shellMaterials = useMemo(() => ({ red: materials.red, steel: materials.steel, dark: detailed('paint', { color: '#2a1a16', roughness: 0.6 }, { tile: 0.5 }) }), [materials])
    useLayoutEffect(() => () => shellMaterials.dark.dispose(), [shellMaterials])
    const [lx, ly, lz] = local
    const box_ = (key, material, position, scale) => <mesh key={key} geometry={geometries.unit} material={material} position={position} scale={scale} />
    return <group position={[lx, ly, lz]}>
        <Merged parts={shell} materials={shellMaterials} />
        <mesh position={[0, 0.6, 0.0015]}><planeGeometry args={[0.36, 0.09]} /><meshBasicMaterial map={popcornSign()} toneMapped={false} /></mesh>
        <instancedMesh ref={mesh} args={[geometries.kernel, materials.kernel, kernels.length]} frustumCulled={false} />
        <group ref={kettle} position={[0.02, 0.45, 0]}>
            <mesh material={materials.steel} position={[0, 0.03, 0]}><cylinderGeometry args={[0.006, 0.006, 0.06, 6]} /></mesh>
            <mesh material={materials.steel} position={[0, -0.055, 0]}><latheGeometry args={[KETTLE, 20]} /></mesh>
            {[-1, 1].map(side => <mesh key={side} material={materials.steel} position={[side * 0.065, 0.005, 0]} rotation={[0, 0, side * 0.5]}>
                <cylinderGeometry args={[0.005, 0.005, 0.05, 5]} /></mesh>)}
        </group>
        <sprite ref={warmth} material={materials.warmth} position={[0, 0.34, 0.05]} scale={[0.75, 0.75, 1]} renderOrder={4} />
        {box_('glass', materials.glass, [0, 0.32, 0], [0.334, 0.36, 0.244])}
    </group>
}

// -------------------------------------------------------------- the reel

const LEADER_FRAGMENT = /* glsl */`
uniform sampler2D digits; uniform float amount; uniform float flash; uniform float count; uniform float time; uniform float aspect;
varying vec2 vUv;
${GLSL_NOISE}
void main() {
    if (amount <= 0.001) discard;
    vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
    float frame = floor(time * 24.0);
    vec3 colour = vec3(0.01);
    if (count >= 0.0) {
        // Academy-style leader: a sweep hand round two rings and a crosshair,
        // the number in the middle, each second.
        float r = length(p);
        float turn = fract(atan(p.x, p.y) / 6.2831853 + 1.0);
        colour = vec3(0.42, 0.41, 0.39) * (turn < fract(count) ? 0.5 : 1.0);
        colour = mix(colour, vec3(0.9), smoothstep(0.008, 0.0, abs(r - 0.34)) + smoothstep(0.008, 0.0, abs(r - 0.41)));
        colour = mix(colour, vec3(0.05), max(smoothstep(0.004, 0.0, abs(p.x)), smoothstep(0.004, 0.0, abs(p.y))) * 0.8);
        vec2 cell = p / 0.52 + 0.5;
        if (cell.x > 0.0 && cell.x < 1.0 && cell.y > 0.0 && cell.y < 1.0) {
            float digit = texture2D(digits, vec2((min(floor(count), 3.0) + cell.x) / 4.0, cell.y)).a;
            colour = mix(colour, vec3(0.03), digit);
        }
        colour *= 1.0 - 0.75 * pow(length(vUv - 0.5) * 1.3, 2.0);
    }
    colour = mix(colour, vec3(1.0, 0.96, 0.88), flash);
    // Scratches, dust and the grain and flicker of old film.
    float scratch = step(0.9965, kitHash(vec3(floor(vUv.x * 420.0), floor(time * 12.0), 3.0)));
    float dust = step(0.9993, kitHash(vec3(floor(vUv * vec2(260.0, 150.0)), frame)));
    float worn = count >= 0.0 || flash > 0.0 ? 1.0 : 0.15;
    colour += (scratch * 0.3 + dust * 0.6) * worn;
    colour += (kitHash(vec3(floor(vUv * vec2(320.0, 180.0)), frame + 5.0)) - 0.5) * 0.05 * worn;
    colour *= 0.9 + 0.1 * kitHash(vec3(frame, 1.0, 7.0));
    gl_FragColor = vec4(max(colour, 0.0), amount);
    #include <colorspace_fragment>
}`

const leaderDigits = () => signTexture('drivein-leader-digits', 1024, 256, (context, width, height) => {
    context.clearRect(0, 0, width, height)
    context.fillStyle = '#ffffff'
    context.font = 'bold 210px Georgia, "Times New Roman", serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    ;['5', '4', '3', '2'].forEach((digit, index) => context.fillText(digit, (index + 0.5) * width / 4, height / 2 + 10))
})

// Over the photo on the screen: the runout, the dark and the countdown
// leader while the reel is changed. Discards everything the rest of the time.
export function LeaderOverlay({ width, height, reelStart }) {
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { digits: { value: leaderDigits() }, amount: { value: 0 }, flash: { value: 0 }, count: { value: -1 }, time: { value: 0 },
            aspect: { value: width / height } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: LEADER_FRAGMENT, transparent: true, depthWrite: false, fog: false, toneMapped: false,
    }), [width, height])
    useLayoutEffect(() => () => material.dispose(), [material])
    useFrame(({ clock }) => {
        const state = reelAt(seconds() - reelStart.current)
        material.uniforms.amount.value = state.overlay
        material.uniforms.flash.value = state.flash
        material.uniforms.count.value = state.count
        material.uniforms.time.value = clock.elapsedTime
    })
    return <mesh material={material} renderOrder={1}><planeGeometry args={[width, height]} /></mesh>
}

// The booth's lot-side window: the lamp-lit room inside and the feed reel
// turning. Changing the reel spins it off fast, stops it, and starts it again.
const boothInside = () => signTexture('drivein-booth-inside', 256, 200, (context, width, height) => {
    const wall = context.createLinearGradient(0, 0, 0, height)
    wall.addColorStop(0, '#6e4c30')
    wall.addColorStop(1, '#24180f')
    context.fillStyle = wall
    context.fillRect(0, 0, width, height)
    const lamp = context.createRadialGradient(200, 64, 0, 200, 64, 90)
    lamp.addColorStop(0, 'rgba(255,236,190,0.95)')
    lamp.addColorStop(1, 'rgba(255,200,120,0)')
    context.fillStyle = lamp
    context.fillRect(0, 0, width, height)
    // The projector: lamp house, body, lens toward the screen, on a pedestal.
    context.fillStyle = '#17120e'
    context.fillRect(176, 40, 46, 70)
    context.fillRect(150, 104, 96, 46)
    context.fillRect(226, 116, 30, 16)
    context.fillRect(188, 150, 26, 50)
    context.fillStyle = 'rgba(255,240,200,0.9)'
    context.fillRect(184, 50, 30, 6)
})

const reelFace = () => signTexture('drivein-reel', 256, 256, (context, size) => {
    const c = size / 2
    const disc = (radius, colour) => { context.fillStyle = colour; context.beginPath(); context.arc(c, c, radius, 0, Math.PI * 2); context.fill() }
    context.clearRect(0, 0, size, size)
    disc(122, '#b9bdc0')
    context.strokeStyle = '#7d8286'
    context.lineWidth = 5
    context.beginPath(); context.arc(c, c, 119, 0, Math.PI * 2); context.stroke()
    // Five lightening holes, then the wound film behind the flange showing through them.
    context.globalCompositeOperation = 'destination-out'
    for (let hole = 0; hole < 5; hole += 1) {
        const angle = hole / 5 * Math.PI * 2
        context.beginPath(); context.arc(c + Math.cos(angle) * 72, c + Math.sin(angle) * 72, 30, 0, Math.PI * 2); context.fill()
    }
    context.globalCompositeOperation = 'destination-over'
    disc(96, '#3b2a1d')
    context.globalCompositeOperation = 'source-over'
    disc(22, '#55595c')
    disc(8, '#141414')
})

export function ReelWindow({ position, rotationY = Math.PI / 2, trim, reelStart }) {
    const inside = useMemo(() => new THREE.MeshBasicMaterial({ map: boothInside(), toneMapped: false }), [])
    const face = useMemo(() => new THREE.MeshBasicMaterial({ map: reelFace(), transparent: true, toneMapped: false, color: '#d8cdb8', depthWrite: false }), [])
    const glow = useMemo(() => glowSprite('#ffc98a'), [])
    useLayoutEffect(() => () => { inside.dispose(); face.dispose(); glow.dispose() }, [inside, face, glow])
    const spinner = useRef(null)
    useFrame((_, delta) => {
        const state = reelAt(seconds() - reelStart.current)
        if (spinner.current) spinner.current.rotation.z -= Math.min(delta, 0.05) * state.spin
        inside.color.setScalar(state.lamp)
        glow.opacity = 0.3 * state.lamp
    })
    const bar = (key, at, size) => <mesh key={key} material={trim} position={at}><boxGeometry args={size} /></mesh>
    return <group position={position} rotation={[0, rotationY, 0]}>
        <mesh material={inside} position={[0, 0, 0.006]}><planeGeometry args={[0.86, 0.66]} /></mesh>
        <mesh ref={spinner} material={face} position={[-0.12, 0.02, 0.016]} renderOrder={2}><planeGeometry args={[0.54, 0.54]} /></mesh>
        {bar('top', [0, 0.365, 0.03], [1.0, 0.07, 0.06])}
        {bar('bottom', [0, -0.365, 0.03], [1.0, 0.07, 0.06])}
        {bar('left', [-0.465, 0, 0.03], [0.07, 0.8, 0.06])}
        {bar('right', [0.465, 0, 0.03], [0.07, 0.8, 0.06])}
        {bar('sill', [0, -0.41, 0.07], [1.08, 0.05, 0.14])}
        <sprite material={glow} position={[0, 0, 0.35]} scale={[1.6, 1.6, 1]} renderOrder={4} />
    </group>
}
