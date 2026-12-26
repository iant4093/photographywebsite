/* eslint-disable react-hooks/immutability -- Cars rock, folks move and lamps glow in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { glowTexture, paintedTexture, seeded, signTexture } from '../kit'
import { playMuseumSound } from '../../museumSound'
import { intersectsObstacle } from '../../../../utils/museumLayout'
import { DRIVE_IN_ARRIVAL_BAY, DRIVE_IN_BOOTH, DRIVE_IN_BUILDING, DRIVE_IN_CHAIRS, DRIVE_IN_MOVING, DRIVE_IN_TABLES, driveInArrivalCurve } from '../../../../utils/museumDriveInLot'
import { carPiece, carPieceTasks } from './DriveInCarShapes'
import { HEAVE, PITCH, ROLL, createCarRig } from './DriveInCarRig'
import { castPeople, createCrowd, peopleShapes } from './DriveInPeople'
import { flutter } from './DriveInReel'
import { nightEnvironment, woodTexture } from './DriveInNight'
import { glowSprite, makeBatch, releaseBatch, transform } from './DriveInRooftopParts'
import { haloMaterial } from './pointLooks'
import { GlowPoints, LampBeam } from './DriveInRooftopMerged'
import { SEASON } from './forestSeasons'
import { snowMaterial } from './snowDrifts'
import { happeningStarted, prefersReducedMotion } from './roomLife'
import { prebuildWhenIdle } from './roomPrebuild'
import { detailed, surface } from './roomSurfaces'

// Tonight's cars (their shapes are in DriveInCarShapes.js) and everyone in
// them: parked, they rock on their springs as folks shift about, a dome light
// comes on now and then, and a latecomer drives in.

// Paint, second colour (roof and flash), and the two colours of its vinyl.
const LIVERIES = [
    ['#1f8f8a', '#f3ecdc', '#1c5a58', '#e6dcc4'], ['#c8322e', '#f4efe2', '#7a1a18', '#ead9b8'], ['#eadfc4', '#7b3f2b', '#8a3a22', '#e8d2a6'],
    ['#8fd1b6', '#f6f1e3', '#2f7a64', '#f0ead8'], ['#e98fb0', '#fbf3ea', '#a84a70', '#f6e6de'], ['#1c2026', '#c8302a', '#a82824', '#efe4d0'],
    ['#4f8fd0', '#f0ebe0', '#2a5688', '#e8e2d2'], ['#dfa83c', '#f4efe2', '#8a5a1c', '#f0e2ba'], ['#7a2a4a', '#efe6d8', '#5a1c34', '#e2c8b8'], ['#2f6a46', '#f1ece0', '#22482f', '#dccfa8'],
]
const STYLES = ['sedan', 'wagon', 'convertible', 'sedan', 'sedan', 'convertible', 'wagon', 'wagon', 'sedan', 'sedan']

// The screen's light caught in the glass: soft diagonal bands, as emission.
const glassSheen = () => paintedTexture('drivein-glass-sheen', 128, (context, size) => {
    context.fillStyle = '#000000'
    context.fillRect(0, 0, size, size)
    context.filter = 'blur(6px)'
    context.fillStyle = 'rgba(255,255,255,0.55)'
    context.beginPath(); context.moveTo(size * 0.1, size); context.lineTo(size * 0.35, size); context.lineTo(size * 0.75, 0); context.lineTo(size * 0.5, 0); context.fill()
    context.fillStyle = 'rgba(255,255,255,0.3)'
    context.beginPath(); context.moveTo(size * 0.45, size); context.lineTo(size * 0.52, size); context.lineTo(size * 0.92, 0); context.lineTo(size * 0.85, 0); context.fill()
    context.filter = 'none'
})

// A hubcap's pressed rings, bright and dark, along the lathe's profile, so it reads as chrome even at night.
const hubcapRings = () => paintedTexture('drivein-hubcap-rings', 64, (context, size) => {
    for (const [from, to, level] of [[0, 0.18, 0.95], [0.18, 0.26, 0.25], [0.26, 0.48, 0.7], [0.48, 0.54, 0.2], [0.54, 0.78, 0.55], [0.78, 0.86, 0.15], [0.86, 1, 0.8]]) {
        context.fillStyle = `rgb(${level * 255},${level * 255},${level * 250})`
        context.fillRect(0, from * size, size, (to - from) * size)
    }
}, { color: false })

// Eight number plates on one sheet, from here and from over the state line.
const PLATES = [['5K-218', 'SUNSHINE STATE', '#d9b548', '#2a2414'], ['RJN 404', 'LAKE COUNTRY', '#26406e', '#f0e6c8'], ['2B-7719', 'SUNSHINE STATE', '#d9b548', '#2a2414'], ['MOON 1', 'LAND OF PINES', '#e8e2d0', '#2f6a46'],
    ['7H-036', 'SUNSHINE STATE', '#d9b548', '#2a2414'], ['DOT 55', 'LAKE COUNTRY', '#26406e', '#f0e6c8'], ['9C-481', 'SUNSHINE STATE', '#d9b548', '#2a2414'], ['ELM 962', 'LAND OF PINES', '#e8e2d0', '#2f6a46']]
const plateSheet = () => signTexture('drivein-plates', 256, 256, (context, width) => {
    PLATES.forEach(([number, state, ground, ink], index) => {
        context.save()
        context.translate(index % 2 * width / 2, Math.floor(index / 2) * 64)
        context.fillStyle = ground
        context.fillRect(0, 0, 128, 64)
        context.strokeStyle = context.fillStyle = ink
        context.lineWidth = 3
        context.strokeRect(4, 4, 120, 56)
        context.textAlign = 'center'
        context.font = 'bold 11px "Trebuchet MS", sans-serif'
        context.fillText(state, 64, 18)
        context.font = 'bold 28px "Arial Narrow", "Trebuchet MS", sans-serif'
        context.fillText(number, 64, 48)
        context.restore()
    })
})
const plates = PLATES.map((_, index) => {
    const plate = new THREE.PlaneGeometry(0.32, 0.16).translate(0, 0.645, 2.4275)
    const uv = plate.getAttribute('uv')
    for (let vertex = 0; vertex < uv.count; vertex += 1) uv.setXY(vertex, (uv.getX(vertex) + index % 2) / 2, (uv.getY(vertex) + 3 - Math.floor(index / 2)) / 4)
    return plate
})

let materials = null
function carMaterials() {
    if (materials) return materials
    const env = nightEnvironment()
    const timber = woodTexture()
    materials = {
        // Polished paint: a faint orange peel and road dust low down. (A clear
        // coat over it mirrored the night twice for every pixel, in a shader of its own.)
        paint: surface(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.13, metalness: 0.42,
            envMap: env, envMapIntensity: 1.5 }), 'paint', { local: true, mottle: 0.06, grime: 0.25, grimeColor: '#5a4e42', chips: 0.05, rust: 0.05, bump: 0.2 }),
        glass: new THREE.MeshStandardMaterial({ color: '#6d8294', roughness: 0.03, metalness: 0.9, transparent: true, opacity: 0.24,
            envMap: env, envMapIntensity: 2.6, depthWrite: false, emissive: '#7d90aa', emissiveMap: glassSheen(), emissiveIntensity: 0.3 }),
        chrome: detailed('chrome', { color: '#e4e9ee', metalness: 1, roughness: 0.13, envMap: env, envMapIntensity: 1.6 }, { local: true }),
        cap: detailed('chrome', { color: '#e4e9ee', metalness: 1, roughness: 0.16, envMap: env, envMapIntensity: 1.6,
            emissive: '#9aa4b0', emissiveMap: hubcapRings(), emissiveIntensity: 0.45 }, { local: true }),
        // Tyres and their white walls, door gaps, the dark of the arches.
        rubber: detailed('rubber', { color: '#ffffff', roughness: 0.8 }, { tile: 0.3, local: true, grime: 0.2 }),
        // Vinyl seats and door cards (and luggage).
        vinyl: detailed('vinyl', { color: '#ffffff', roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0.03 }, { local: true }),
        lens: detailed('chrome', { color: '#dfe4e8', roughness: 0.1, metalness: 0.4, envMap: env, envMapIntensity: 1.6, emissive: '#cfd8e4', emissiveIntensity: 0.12 }, { tile: 0.3, local: true }),
        lights: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
        timber: new THREE.MeshStandardMaterial({ map: timber, roughness: 0.45, envMap: env, envMapIntensity: 0.5 }),
        snow: snowMaterial(),
        plate: new THREE.MeshStandardMaterial({ map: plateSheet(), roughness: 0.5, metalness: 0.2 }),
        people: detailed('plastic', { color: '#ffffff', roughness: 0.75, vertexColors: true }, { local: true, grime: 0.05, chips: 0, bump: 0.05, mottle: 0.06 }),
    }
    return materials
}

// Which material each finish is, and its colour.
const FINISHES = {
    body: ['paint', 0], roof: ['paint', 1], flash: ['paint', 1], main: ['vinyl', 2], second: ['vinyl', 3], glass: ['glass'], chrome: ['chrome'], bright: ['chrome'], lens: ['lens'],
    dark: ['rubber', '#0b0b0c'], seam: ['rubber', '#050505'], timber: ['timber', new THREE.Color(3.6, 2.3, 1.2)], ash: ['timber', new THREE.Color(8, 9.5, 8.6)],
    lamp: ['lights', '#b80d08'], bulb: ['lights', '#ff4a30'], lampRib: ['lights', '#5e0604'], amber: ['lights', '#7a3e08'], dial: ['lights', '#ffc26a'], crest: ['lights', '#e8b02a'],
    tyre: ['rubber', '#101113'], white: ['rubber', '#ece8df'], rim: ['paint', 0], cap: ['cap'],
}

// Every part of `cars` ({ matrix, style, livery, plate, extras }), one batch per
// material, and a rig per car to move them by.
function buildCars(cars) {
    const kit = carMaterials()
    const byMaterial = new Map()
    const rigs = cars.map(car => createCarRig(car.matrix))
    const waiting = []
    const add = (material, geometry, matrix, color, bind) => {
        if (!byMaterial.has(material)) byMaterial.set(material, [])
        const list = byMaterial.get(material)
        waiting.push({ material, id: list.length, bind })
        list.push({ geometry, matrix, color })
    }
    cars.forEach(({ matrix, style, livery, plate, extras = {} }, index) => {
        const { body, wheels } = rigs[index].parts
        const finish = (key, geometry, into, more) => {
            const [material, colour] = FINISHES[key]
            add(material, geometry, matrix, typeof colour === 'number' ? livery[colour] : colour, (mesh, id) => into.push({ mesh, id, ...more }))
        }
        for (const [key, geometry] of Object.entries(carPiece(style))) finish(key, geometry, body)
        for (const side of [-1, 1]) for (const front of [true, false]) for (const [key, geometry] of Object.entries(carPiece('wheel'))) finish(key, geometry, wheels, { side, front })
        add('plate', plates[plate % plates.length], matrix, undefined, (mesh, id) => body.push({ mesh, id }))
        const load = (material, geometry, colour) => add(material, geometry, matrix, colour, (mesh, id) => body.push({ mesh, id }))
        if (extras.snow) load('snow', carPiece(`snow-${style}`))
        if (extras.rack) load('chrome', carPiece('rack'))
        if (extras.board) {
            const { deck, stripe } = extras.boardOn ??= Object.fromEntries(Object.entries(carPiece('board')).map(([key, geometry]) => [key, geometry.clone().rotateY(0.03).translate(0.16, 1.585, 0.75)]))
            load('vinyl', deck, '#f2e2b8')
            load('vinyl', stripe, '#e0522a')
        }
        if (extras.cases) for (const [key, geometry] of Object.entries(carPiece('cases'))) load('vinyl', geometry, { tan: '#a8703c', red: '#9a2c24', strap: '#3a2418' }[key])
    })
    const meshes = Object.fromEntries([...byMaterial].map(([material, items]) => {
        const mesh = makeBatch(kit[material], items, material === 'snow' ? { attributes: ['position', 'normal', 'color'], sort: false } : {})
        mesh.name = `cars-${material}`
        return [material, mesh]
    }))
    for (const { material, id, bind } of waiting) bind(meshes[material], id)
    rigs.forEach(rig => { rig.poseBody(); rig.poseWheels() })
    return { meshes: Object.values(meshes), rigs }
}

const EXTRAS = { 1: { rack: true, cases: true }, 6: { rack: true, board: true }, 7: { rack: true } }
// The whip aerial on every other car, leaning back in the wind.
const AERIALS = [0, 3, 4, 8]

// Folks' chairs, turned to the screen, and their table; the stand's and the booth's frames.
const CHAIR_TURNS = [0.06, -0.08, -0.12]
const places = () => ({
    chairs: DRIVE_IN_CHAIRS.map(([x, z], index) => [x, z, CHAIR_TURNS[index]]), table: DRIVE_IN_TABLES[0],
    stand: transform(DRIVE_IN_BUILDING.stand.position, [0, DRIVE_IN_BUILDING.stand.rotationY, 0]), booth: transform(DRIVE_IN_BOOTH.position, [0, DRIVE_IN_BOOTH.rotationY, 0]),
})

// `life.nudge(index)` rocks a car (its horn does, DriveInProps.jsx).
export function Cars({ cars, tint, life, visible }) {
    const kit = carMaterials()
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const { meshes, rigs, crowd, lamps, domes, whips } = useMemo(() => {
        const random = seeded(5)
        const lot = cars.map((obstacle, index) => ({
            matrix: transform([obstacle.position[0], 0, obstacle.position[2]], [0, obstacle.rotationY + (random() - 0.5) * 0.03, 0]),
            style: STYLES[index % STYLES.length], livery: LIVERIES[index % LIVERIES.length], plate: index, extras: { ...EXTRAS[index], snow: SEASON.snow && index !== 9 }, // (The last has a blanket over its roof.)
        }))
        const { meshes, rigs } = buildCars(lot)
        const point = (index, x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(lot[index].matrix).toArray()
        const lamps = lot.flatMap(({ style }, index) => [-1, 1].map(side => ({ position: point(index, side * 0.76, style === 'wagon' ? 0.78 : 0.84, 2.6), color: '#ff2a1c' })))
        // A dome light over the front seats of each, dark until somebody wants it.
        const domes = new THREE.BufferGeometry()
        domes.setAttribute('position', new THREE.Float32BufferAttribute(lot.flatMap((_, index) => point(index, 0, 1.2, 0.05)), 3))
        domes.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(lot.length * 3), 3))
        const crowd = createCrowd(castPeople(cars, places()), kit.people)
        const whips = makeBatch(kit.chrome, AERIALS.map(() => ({ geometry: carPiece('antenna') })), { cull: false })
        whips.name = 'aerials'
        whips.frustumCulled = false
        whips.userData.noShadow = true
        return { meshes, rigs, crowd, lamps, domes, whips }
    }, [cars, kit])
    useLayoutEffect(() => () => { meshes.forEach(releaseBatch); releaseBatch(crowd.mesh); domes.dispose(); releaseBatch(whips) }, [meshes, crowd, domes, whips])
    // The screen's light faintly fills each cabin.
    useLayoutEffect(() => { kit.vinyl.emissive.set(tint ?? '#ffffff') }, [kit, tint])
    const domeMaterial = useMemo(() => haloMaterial(2.1, 0.8), [])
    // When each car next stirs, and its dome light's hours. Still at first: the
    // room's one shadow map is drawn over the first seconds, and leaves out what moves.
    const evening = useMemo(() => {
        const random = seeded(12)
        return { random, shown: 0, next: rigs.map(() => 7 + random() * 14), lit: rigs.map(() => 0), light: rigs.map(() => 12 + random() * 70), level: rigs.map(() => 0) }
    }, [rigs])
    useLayoutEffect(() => {
        life.nudge = index => {
            rigs[index]?.push(PITCH, 0.16)
            rigs[index]?.push(HEAVE, 0.2)
            crowd.startle(index)
        }
        return () => { life.nudge = null }
    }, [life, rigs, crowd])
    const scratch = useMemo(() => ({ local: new THREE.Matrix4(), carPose: index => rigs[index].body }), [rigs])
    useFrame(({ clock }, delta) => {
        if (!visible) return
        const t = clock.elapsedTime
        const step = Math.min(delta, 0.1)
        const { random, next, lit, light, level } = evening
        evening.shown += step
        rigs.forEach((rig, index) => {
            if (!reduced && evening.shown > next[index]) {
                // Somebody shifts over, or drops back in the seat, or the kids are at it again.
                next[index] = evening.shown + (index % 4 === 1 ? 2.5 + random() * 6 : 6 + random() * 14)
                const side = random() < 0.5 ? -1 : 1
                rig.push(ROLL, side * (0.11 + random() * 0.14))
                rig.push(HEAVE, -0.09 - random() * 0.1)
                rig.push(PITCH, (random() - 0.5) * 0.16)
            }
            if (rig.step(step)) rig.poseBody()
            // The dome light: on for a few seconds, its filament warming and cooling.
            if (evening.shown > light[index]) {
                lit[index] = evening.shown + 4 + random() * 6
                light[index] = lit[index] + 40 + random() * 90
            }
            const before = level[index]
            level[index] = THREE.MathUtils.damp(before, evening.shown < lit[index] ? 1 : 0, 9, step)
            if (Math.abs(level[index] - before) > 1e-4) {
                domes.getAttribute('color').setXYZ(index, level[index], level[index] * 0.72, level[index] * 0.38)
                domes.getAttribute('color').needsUpdate = true
            }
        })
        crowd.update(t, step, scratch.carPose, reduced, life.wet.level)
        // Aerials whip a little after their car, and tremble in the breeze.
        AERIALS.forEach((car, index) => {
            const rig = rigs[car]
            const wind = reduced ? 0 : 0.012 * Math.sin(t * 2.3 + index * 2) + 0.007 * Math.sin(t * 7.1 + index)
            scratch.local.makeRotationFromEuler(whipTurn.set(0.16 + wind + rig.at[PITCH] * 4, 0, -0.05 - rig.at[ROLL] * 4)).setPosition(0.8, 0.95, -1.7)
            whips.setMatrixAt(index, scratch.local.premultiply(rig.body))
        })
        // The picture's flicker plays over the seats.
        kit.vinyl.emissiveIntensity = 0.032 + (reduced ? 0 : 0.012 * flutter(t * 0.4, 5))
    })
    return <group>
        {meshes.map(mesh => <primitive key={mesh.uuid} object={mesh} dispose={null} />)}
        <primitive object={crowd.mesh} dispose={null} />
        <primitive object={whips} dispose={null} />
        <GlowPoints items={lamps} size={0.8} opacity={0.75} />
        <points geometry={domes} material={domeMaterial} frustumCulled={false} renderOrder={4} />
    </group>
}
const whipTurn = new THREE.Euler()

// A latecomer: a car rolls in off the road through the gate with its lamps
// on, its beams swinging across the lot as it comes down the lane, noses
// into the free bay at the end of the back row and puts its lights out. Once
// the happening is over it stays until nobody is looking its way, then it is
// gone. It is solid all the while: it moves the room's own obstacle for it
// (see driveInObstacles), and it never drives into a visitor. It slows and
// waits while one stands in its way (or near its path ahead), then goes on.
const ARRIVAL = { drive: 1.5, park: 26 }
// How near (m, beyond its footprint) a visitor holds it up: a wheelchair's reach and a little more.
const ARRIVAL_CLEARANCE = 0.95
const ARRIVAL_LOOKAHEAD = 1.4
const BEAMS = [-0.65, 0.65].map(side => [[side, 0.775, -2.52], [side * 1.7, 0.15, -14]])
export function ArrivingCar({ state, world }) {
    const kit = carMaterials()
    const { meshes, rig, crowd } = useMemo(() => {
        const { meshes, rigs: [rig] } = buildCars([{ matrix: transform(), style: 'sedan', livery: LIVERIES[6], plate: 3 }])
        meshes.forEach(mesh => { mesh.userData.noShadow = true })
        const pair = [[-0.36, 1], [0.36, -1]].map(([x, partner], index) => ({ car: 0, seat: [x, 0.685, 0.02], partner, size: 0.97, hair: index, seed: 0.3 + index * 0.43, popcorn: false,
            skin: ['#c98f68', '#e8b898'][index], hairColour: ['#141012', '#7a3418'][index], shirt: ['#f0e8d8', '#d8483a'][index], trousers: '#2e3a56' }))
        return { meshes, rig, crowd: createCrowd(pair, kit.people) }
    }, [kit])
    useLayoutEffect(() => () => { meshes.forEach(releaseBatch); releaseBatch(crowd.mesh) }, [meshes, crowd])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const curve = useMemo(() => driveInArrivalCurve(), [])
    const length = useMemo(() => curve.getLength(), [curve])
    const obstacle = useMemo(() => world.obstacles.find(item => item.moving === 'drive-in-arrival') ?? null, [world])
    const home = useMemo(() => obstacle && { position: [...obstacle.position], size: [...obstacle.size], rotationY: obstacle.rotationY }, [obstacle])
    // Back to its hiding place (inside a leg of the screen) when the room goes.
    useLayoutEffect(() => () => {
        if (!obstacle) return
        obstacle.position.splice(0, 3, ...home.position)
        obstacle.size.splice(0, 3, ...home.size)
        obstacle.rotationY = home.rotationY
    }, [obstacle, home])
    const materials = useMemo(() => ({ head: glowSprite('#fff3da'), tail: glowSprite('#ff3424'), haze: glowSprite('#ffeccc', 2.4), dome: glowSprite('#ffbe70', 1.8),
        pool: new THREE.MeshBasicMaterial({ map: glowTexture(1.2), color: '#fff0d4', transparent: true, opacity: 0, depthWrite: false,
            blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 }),
        shadow: new THREE.MeshBasicMaterial({ map: glowTexture(0.8), color: '#000000', transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false,
            polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }) }), [])
    useLayoutEffect(() => () => Object.values(materials).forEach(material => material.dispose()), [materials])
    const group = useRef(null)
    const beams = useRef(null)
    const lamps = useRef(null)
    // This occurrence's own clock: it stands still while the car waits.
    const run = useRef({ start: -1, clock: 0, rate: 1, parkedAt: -1, cues: 0, along: 0, pace: 0, turn: 0, stage: 0 })
    const scratch = useMemo(() => ({ point: new THREE.Vector3(), tangent: new THREE.Vector3(), view: new THREE.Vector3(), forward: new THREE.Vector3(),
        probe: { position: [0, 0.7, 0], size: [DRIVE_IN_MOVING.width, 1.4, DRIVE_IN_MOVING.length], rotationY: 0 } }), [])
    // The car's pose `along` (m) its way, into `probe`.
    const pose = along => {
        const u = Math.min(1, Math.max(0, along / length))
        curve.getPointAt(u, scratch.point)
        const { probe } = scratch
        probe.position[0] = scratch.point.x
        probe.position[2] = scratch.point.z
        if (u >= 0.999) probe.rotationY = DRIVE_IN_ARRIVAL_BAY.rotationY
        else {
            curve.getTangentAt(u, scratch.tangent)
            probe.rotationY = Math.atan2(-scratch.tangent.x, -scratch.tangent.z)
        }
        return probe
    }
    const distance = clock => THREE.MathUtils.smootherstep(clock, ARRIVAL.drive, ARRIVAL.park) * length
    const inTheWay = (along, at, reach) => intersectsObstacle(at.x, at.z, pose(along), reach)
    const hide = () => {
        if (group.current?.visible) group.current.visible = false
        if (obstacle && obstacle.size[0]) {
            obstacle.position.splice(0, 3, ...home.position)
            obstacle.size.splice(0, 3, ...home.size)
            obstacle.rotationY = home.rotationY
        }
    }
    const heads = useRef([])
    useFrame(({ camera, clock }, delta) => {
        const target = group.current
        if (!target) return
        const own = run.current
        const visitor = camera.position
        if (!state.live) {
            // Over: gone, unless it is in plain view (then it waits).
            if (target.visible) {
                camera.getWorldDirection(scratch.forward)
                scratch.view.subVectors(target.position, camera.position)
                const away = scratch.view.length()
                if (away < 70 && scratch.view.dot(scratch.forward) / away > 0.45) return
            }
            own.start = -1
            hide()
            return
        }
        if (own.start !== state.start) {
            // A new arrival, or one under way as the visitor comes in: join it,
            // unless that would put the car on top of them (then it starts from the road).
            Object.assign(own, { start: state.start, clock: state.elapsed, rate: 1, parkedAt: -1, cues: 0, along: -1, pace: 0, turn: 0, stage: 0 })
            if (inTheWay(distance(own.clock), visitor, ARRIVAL_CLEARANCE)) own.clock = 0
            if (own.clock >= ARRIVAL.park) own.parkedAt = own.clock
        }
        // Ease off for a visitor near its way ahead; never move onto one.
        const step = Math.min(delta, 0.1)
        const now = distance(own.clock)
        const blocked = now < length - 1e-3 && (inTheWay(Math.min(length, now + ARRIVAL_LOOKAHEAD), visitor, ARRIVAL_CLEARANCE)
            || inTheWay(distance(own.clock + step), visitor, ARRIVAL_CLEARANCE))
        own.rate = THREE.MathUtils.damp(own.rate, blocked ? 0 : 1, 6, step)
        const next = own.clock + step * own.rate
        if (!inTheWay(distance(next), visitor, ARRIVAL_CLEARANCE)) own.clock = next
        else own.rate = 0
        const t = own.clock
        const along = distance(t)
        const ahead = pose(along + 1.1).rotationY
        const at = pose(along)
        target.visible = true
        target.position.set(at.position[0], 0, at.position[2])
        target.rotation.y = at.rotationY
        if (obstacle) {
            obstacle.position[0] = at.position[0]
            obstacle.position[2] = at.position[2]
            obstacle.size[0] = DRIVE_IN_MOVING.width
            obstacle.size[2] = DRIVE_IN_MOVING.length
            obstacle.rotationY = at.rotationY
        }
        if (own.parkedAt < 0 && t >= ARRIVAL.park) own.parkedAt = t
        const sat = own.parkedAt < 0 ? -1 : t - own.parkedAt
        // On its springs: the nose lifts as it pulls away and dips as it brakes,
        // it leans out of its turns, shivers while the engine runs, bumps over
        // the kerb at the gate, and rocks back as it stops and as each door shuts.
        if (own.along < 0) own.along = along
        const pace = (along - own.along) / Math.max(step, 1e-3)
        const heave = THREE.MathUtils.clamp((pace - own.pace) / Math.max(step, 1e-3), -3, 3)
        own.pace = pace
        own.along = along
        const bend = Math.atan2(Math.sin(ahead - at.rotationY), Math.cos(ahead - at.rotationY)) / 1.1
        own.turn = THREE.MathUtils.damp(own.turn, along < length - 0.05 ? THREE.MathUtils.clamp(Math.atan(bend * 2.8) * 1.25, -0.6, 0.6) : 0.1, 5, step)
        const stop = THREE.MathUtils.smoothstep(t, ARRIVAL.park - 4, ARRIVAL.park - 1) * (1 - THREE.MathUtils.smoothstep(t, ARRIVAL.park - 0.55, ARRIVAL.park - 0.35))
        rig.target[PITCH] = reduced ? 0 : heave * 0.012 - 0.022 * stop - 0.02 * (own.pace > 0.15 ? 1 - own.rate : 0)
        rig.target[ROLL] = reduced ? 0 : THREE.MathUtils.clamp(-bend * pace * pace * 0.03, -0.035, 0.035)
        const running = sat < 0 || sat < 1.5
        rig.target[HEAVE] = running && !reduced ? 0.0014 * Math.sin(clock.elapsedTime * 71) : 0
        rig.wake()
        const bump = (stage, when, axis, amount) => {
            if (own.stage !== stage || !when) return
            own.stage = stage + 1
            if (!reduced) rig.push(axis, amount)
        }
        bump(0, at.position[2] < 2.2, HEAVE, 0.2)
        bump(1, at.position[2] < -0.8, HEAVE, 0.16)
        bump(2, sat > 1.5, ROLL, 0.11)
        bump(3, sat > 3, ROLL, -0.13)
        bump(4, sat > 4.4, ROLL, 0.13)
        rig.step(step)
        rig.poseBody()
        rig.poseWheels(along, own.turn)
        crowd.update(clock.elapsedTime, step, () => rig.body, reduced)
        // The dome light comes on as the engine goes off, while they settle.
        materials.dome.opacity = 0.8 * THREE.MathUtils.smoothstep(sat, 1.7, 2) * (1 - THREE.MathUtils.smoothstep(sat, 8, 9.5))
        // Headlamps up the lane, then out once it has stopped; brake lights as it pulls up.
        const lit = Math.min(1, t / 1.5) * (1 - THREE.MathUtils.smoothstep(t, ARRIVAL.park + 0.8, ARRIVAL.park + 1.6))
        const braking = Math.max(THREE.MathUtils.smoothstep(t, ARRIVAL.park - 2.5, ARRIVAL.park - 0.5), t < ARRIVAL.park ? 1 - own.rate : 0)
        const tail = (0.45 + 0.55 * braking) * (1 - THREE.MathUtils.smoothstep(t, ARRIVAL.park + 2.5, ARRIVAL.park + 3.5)) * Math.min(1, t / 1.5)
        materials.head.opacity = 0.9 * lit
        materials.haze.opacity = 0.25 * lit
        materials.pool.opacity = 0.45 * lit
        materials.tail.opacity = 0.85 * tail
        if (lamps.current) lamps.current.visible = lit > 0.01 || tail > 0.01 || materials.dome.opacity > 0.01
        // Head on, the lamps dazzle.
        scratch.view.subVectors(camera.position, target.position).normalize()
        const facing = Math.max(0, -Math.sin(at.rotationY) * scratch.view.x - Math.cos(at.rotationY) * scratch.view.z) ** 10
        for (const sprite of heads.current) sprite?.scale.setScalar(1.5 + 3.4 * facing)
        beams.current?.children.forEach(beam => { beam.material.uniforms.opacity.value = 0.62 * lit })
        // Its engine as it comes in off the road and down the lane, and the doors once it has parked.
        const [bx, , bz] = [DRIVE_IN_ARRIVAL_BAY.x, 0, DRIVE_IN_ARRIVAL_BAY.z]
        if (happeningStarted(state)) playMuseumSound('room-car', { at: [-15, 0.6, 6], reach: 34 })
        if (own.cues === 0 && t >= 12) {
            own.cues = 1
            if (t < 13) playMuseumSound('room-car', { at: [at.position[0], 0.6, at.position[2]], reach: 34, volume: 0.8 })
        }
        if (own.cues === 1 && own.parkedAt >= 0 && t >= own.parkedAt + 3) {
            own.cues = 2
            if (t < own.parkedAt + 3.6) playMuseumSound('thud', { at: [bx, 0.8, bz], reach: 20, volume: 0.35 })
        }
        if (own.cues === 2 && t >= own.parkedAt + 4.4) {
            own.cues = 3
            if (t < own.parkedAt + 5) playMuseumSound('thud', { at: [bx, 0.8, bz], reach: 20, volume: 0.3 })
        }
    })
    return <group ref={group} visible={false}>
        {meshes.map(mesh => <primitive key={mesh.uuid} object={mesh} dispose={null} />)}
        <primitive object={crowd.mesh} dispose={null} />
        <mesh material={materials.shadow} position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}><planeGeometry args={[3.0, 6.2]} /></mesh>
        <group ref={lamps}>
            {[-0.65, 0.65].map((side, index) => <sprite key={`h${side}`} ref={element => { heads.current[index] = element }} material={materials.head} position={[side, 0.775, -2.62]}
                scale={[1.6, 1.6, 1]} renderOrder={4} />)}
            {[-0.76, 0.76].map(side => <sprite key={`t${side}`} material={materials.tail} position={[side, 0.84, 2.6]} scale={[1.1, 1.1, 1]} renderOrder={4} />)}
            <sprite material={materials.dome} position={[0, 1.2, 0.05]} scale={[2, 2, 1]} renderOrder={4} />
            <sprite material={materials.haze} position={[0, 1.1, -5]} scale={[7, 7, 1]} renderOrder={4} />
            <mesh material={materials.pool} position={[0, 0.03, -7.2]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}><planeGeometry args={[4.4, 8]} /></mesh>
            <group ref={beams}>
                {[-0.64, 0.64].map(side => <LampBeam key={side} from={BEAMS[side < 0 ? 0 : 1][0]} to={BEAMS[side < 0 ? 0 : 1][1]} radiusFrom={0.1} radiusTo={2.1} />)}
            </group>
        </group>
    </group>
}

// The cars' shapes and everyone in them, made in idle time ahead of the visit.
prebuildWhenIdle([...carPieceTasks, peopleShapes, carMaterials])
