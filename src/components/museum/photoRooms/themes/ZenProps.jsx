/* eslint-disable react-hooks/immutability -- Shader uniforms, lights and animation state are written in place every frame. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { glowTexture } from '../kit'
import { useMuseumProp } from '../../useMuseumProp'
import { playMuseumSound } from '../../museumSound'
import { WATER_Y } from './zenShapes'

// Things to do in the Moon Garden: blow out (and relight) the stone
// lanterns, and scatter food for the koi. The garden's shared state (lantern
// levels, the feeding spot, rings on the pond) lives in one object the theme
// makes, read by the pond's shader and the koi.

// A rate limit for a prop's action (a re-press mid-animation is ignored).
function useCooldown(seconds) {
    const last = useRef(-Infinity)
    return () => {
        const now = performance.now() / 1000
        if (now - last.current < seconds) return false
        last.current = now
        return true
    }
}

// A soft glow sprite whose opacity the caller animates.
function Flare({ ref, position, color, size = 1, softness = 1.6, additive = true, opacity = 0 }) {
    return <sprite ref={ref} position={position} scale={[size, size, 1]} renderOrder={additive ? 4 : 6} visible={opacity > 0}>
        <spriteMaterial map={glowTexture(softness)} color={color} transparent opacity={opacity} depthWrite={false}
            blending={additive ? THREE.AdditiveBlending : THREE.NormalBlending} toneMapped={false} fog={false} />
    </sprite>
}

function setFlare(sprite, opacity) {
    if (!sprite) return
    sprite.visible = opacity > 0.004
    sprite.material.opacity = opacity
}

const smooth = (edge0, edge1, value) => THREE.MathUtils.smoothstep(value, edge0, edge1)

// -------------------------------------------------------------- lanterns

const LIT = new THREE.Color('#ffc87a')
const DARK = new THREE.Color('#1e1812')

// The room's own point lights near the lanterns (found by position, in the
// room's scene), so blowing a lantern out also darkens the sand round it.
// Their intensity is only scaled, which costs no shader recompile, and put
// back when the garden unmounts.
function useLanternLights(anchor, lanterns, levels, garden) {
    const linked = useRef([])
    useEffect(() => {
        let room = anchor.current
        while (room && !room.isScene) room = room.parent
        if (!room) return undefined
        const found = []
        room.traverse(object => {
            if (!object.isPointLight) return
            // The theme's own intensity, kept on the light so a relink never
            // takes a dimmed value for it.
            object.userData.zenLanternBase ??= object.intensity
            if (object.userData.zenLanternBase <= 0) return
            const near = lanterns.map(({ position: [x, , z] }, index) => ({ index, distance: Math.hypot(object.position.x - x, object.position.z - z) }))
                .filter(({ distance }) => distance < 3.5 && Math.abs(object.position.y - 1.6) < 1.2).map(({ index }) => index)
            if (near.length) found.push({ light: object, base: object.userData.zenLanternBase, near })
        })
        linked.current = found
        return () => {
            found.forEach(({ light, base }) => {
                light.intensity = base
                delete light.userData.zenLanternBase
            })
            linked.current = []
        }
    }, [anchor, lanterns])
    useFrame(() => {
        for (const { light, base, near } of linked.current) {
            let sum = 0
            for (const index of near) sum += levels[index]
            // By day (ZenLife's lampLevel) the lanterns burn low.
            light.intensity = base * sum / near.length * (garden.lampLevel ?? 1)
        }
    })
}

function Lantern({ obstacle, index, scope, active, levels, garden }) {
    const [x, , z] = obstacle.position
    const glow = useRef(null)
    const halo = useRef(null)
    const smoke = useRef([])
    const [lit, setLit] = useState(true)
    // `changed` is finite: the flicker takes a sine of the time since.
    const timeline = useRef({ lit: true, changed: -1000, level: 1 })
    const get = useThree(state => state.get)
    const ready = useCooldown(0.8)
    const material = useMemo(() => new THREE.MeshBasicMaterial({ color: LIT, toneMapped: false }), [])
    useLayoutEffect(() => () => material.dispose(), [material])
    const flame = useMemo(() => [x, 1.42, z], [x, z])
    useMuseumProp({
        id: `zen-lantern-${index}`, scope, active, radius: 0.36, position: flame,
        label: lit ? 'Blow out the lantern' : 'Light the lantern',
        // Shared: 1 lit, 0 out.
        onUse: ({ remote = false, state: wanted, restore = false } = {}) => {
            const state = timeline.current
            const told = wanted !== undefined
            if (told && (wanted === 1) === state.lit) return false
            if (!told && !ready()) return false
            state.lit = !state.lit
            // Found that way on arrival: already settled, no sputter or smoke.
            state.changed = restore ? -1000 : get().clock.elapsedTime
            setLit(state.lit)
            if (restore) return false
            if (remote) ready()
            if (state.lit) {
                playMuseumSound('click', { at: flame, volume: 0.5 })
                playMuseumSound('crackle', { at: flame, volume: 0.35 })
            } else {
                playMuseumSound('whoosh', { at: flame, volume: 0.32 })
            }
            return state.lit ? 1 : 0
        },
    })
    useFrame(({ clock }, delta) => {
        const state = timeline.current
        const now = clock.elapsedTime
        const age = now - state.changed
        // A candle's breath while lit; on lighting it sputters before it
        // settles, and blown out it gutters away in a moment.
        const breath = 1 + 0.045 * Math.sin(now * 7.3 + index * 1.7) + 0.03 * Math.sin(now * 12.9 + index * 3.1)
        let level
        if (state.lit) {
            const catching = smooth(0, 1.1, age)
            const sputter = 1 - 0.35 * (1 - catching) * (0.5 + 0.5 * Math.sin(age * 37))
            level = catching * sputter * breath
        } else {
            level = state.level * Math.exp(-Math.min(delta, 0.05) * 9)
        }
        // Never hand a light NaN (it would black out the whole room).
        if (!Number.isFinite(level)) level = state.lit ? 1 : 0
        state.level = level
        levels[index] = level
        material.color.copy(DARK).lerp(LIT, Math.min(1, level))
        const lamp = garden.lampLevel ?? 1
        setFlare(glow.current, 0.75 * level * (0.4 + 0.6 * lamp))
        setFlare(halo.current, 0.12 * level * lamp)
        // A wisp of smoke after it is blown out.
        smoke.current.forEach((puff, number) => {
            if (!puff) return
            const t = state.lit ? 1 : (age - number * 0.35) / 2.4
            const on = t > 0 && t < 1
            puff.visible = on
            if (!on) return
            puff.position.set(x + Math.sin(t * 5 + number) * 0.05, 1.55 + t * 0.9, z)
            puff.scale.setScalar(0.22 + t * 0.7)
            puff.material.opacity = 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.6)) * (1 - t)
        })
    })
    return <group name={`lantern-fire-${index}`}>
        <mesh material={material} position={[x, 1.4, z]}><cylinderGeometry args={[0.17, 0.17, 0.3, 6]} /></mesh>
        <Flare ref={glow} position={[x, 1.42, z]} color="#ffb259" size={2.8} opacity={0.75} />
        <Flare ref={halo} position={[x, 1.3, z]} color="#ff9a4a" size={6} softness={2.4} opacity={0.12} />
        {[0, 1].map(number => <Flare key={number} ref={element => { smoke.current[number] = element }} color="#c4c6d4" size={0.3} softness={1.2} additive={false} />)}
    </group>
}

// The four stone lanterns' fires: each can be blown out and relit.
export function ZenLanterns({ lanterns, scope, active, garden }) {
    const anchor = useRef(null)
    useLanternLights(anchor, lanterns, garden.lanterns, garden)
    return <group ref={anchor}>
        {lanterns.map((obstacle, index) => <Lantern key={index} obstacle={obstacle} index={index} scope={scope} active={active} levels={garden.lanterns} garden={garden} />)}
    </group>
}

// ------------------------------------------------------------ koi feeding

const PELLETS = 12
const FEED_MARKS = [{ at: 0.4, sound: 'splash', volume: 0.22 }, { at: 2.3, sound: 'bubbles', volume: 0.55 }, { at: 4.4, sound: 'bubbles', volume: 0.45 }]
// When (after the toss) each pellet is snapped up.
const eatenAt = index => 2.2 + index * 0.42

// Scatter food on the pond: pellets patter onto the water where the visitor
// is looking, the koi race over and gulp them down, rings on the surface.
export function KoiFood({ pond, scope, active, garden }) {
    const [px, , pz] = pond.position
    const [width, , depth] = pond.size
    const pellets = useRef(null)
    const get = useThree(state => state.get)
    const ready = useCooldown(2.5)
    const geometry = useMemo(() => new THREE.SphereGeometry(0.022, 8, 6), [])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ color: '#d8a456', roughness: 0.7, emissive: '#3a2410', emissiveIntensity: 0.6 }), [])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    const work = useMemo(() => ({
        forward: new THREE.Vector3(), matrix: new THREE.Matrix4(), last: Infinity,
        scatter: Array.from({ length: PELLETS }, (_, index) => [Math.cos(index * 2.4) * (0.08 + (index % 4) * 0.07), Math.sin(index * 2.4) * (0.08 + (index % 4) * 0.07)]),
    }), [])
    // Where the food lands: where the visitor's gaze meets the water, kept
    // inside the rim and out from under the bridge.
    const spot = () => {
        const { camera } = get()
        const { forward } = work
        camera.getWorldDirection(forward)
        const rx = width * 0.5 * 0.72
        const rz = depth * 0.5 * 0.72
        let u
        let v
        if (forward.y < -0.08) {
            const t = (WATER_Y - camera.position.y) / forward.y
            u = (camera.position.x + forward.x * t - px) / rx
            v = (camera.position.z + forward.z * t - pz) / rz
        } else {
            u = (camera.position.x - px) / rx
            v = (camera.position.z - pz) / rz
        }
        const reach = Math.hypot(u, v)
        if (reach > 1) { u /= reach; v /= reach }
        const side = Math.sign(camera.position.z - pz) || 1
        if (Math.abs(v * rz) < 1.0) v = side * 1.0 / rz
        const again = Math.hypot(u, v)
        if (again > 1) u = Math.sign(u) * Math.sqrt(Math.max(0, 1 - v * v))
        return [px + u * rx, pz + v * rz]
    }
    useMuseumProp({
        id: 'zen-koi-food', scope, active, radius: 2.4, position: [px, 0.3, pz],
        label: 'Feed the koi',
        onUse: ({ remote = false } = {}) => {
            if (!ready()) return false
            // Someone else's handful lands somewhere along the near bank.
            const [x, z] = remote ? [px + (Math.random() - 0.5) * width * 0.5, pz + (Math.random() < 0.5 ? -1 : 1) * Math.min(1.2, depth * 0.3)] : spot()
            const now = get().clock.elapsedTime
            const feed = garden.feed
            feed.x = x
            feed.z = z
            feed.start = now
            work.last = -1
            playMuseumSound('pop', { at: [x, 0.3, z], volume: 0.25 })
        },
    })
    useFrame(({ clock }) => {
        const feed = garden.feed
        const age = clock.elapsedTime - feed.start
        const last = work.last
        work.last = age
        const mesh = pellets.current
        if (!mesh) return
        if (last > eatenAt(PELLETS - 1) + 0.5) return
        for (const mark of FEED_MARKS) if (last < mark.at && age >= mark.at) playMuseumSound(mark.sound, { at: [feed.x, 0.1, feed.z], volume: mark.volume })
        const { matrix, scatter } = work
        scatter.forEach(([dx, dz], index) => {
            const x = feed.x + dx
            const z = feed.z + dz
            // Rings where pellets land, and where each one is taken.
            const landed = 0.3 + (index % 3) * 0.05
            if (index % 4 === 0 && last < landed && age >= landed) garden.drop(x, z, feed.start + landed, 0.7)
            const eaten = eatenAt(index)
            if (index % 2 === 0 && last < eaten && age >= eaten) garden.drop(x, z, feed.start + eaten, 1)
            const falling = smooth(0, landed, age)
            const y = THREE.MathUtils.lerp(0.55, WATER_Y + 0.012, falling * falling) + 0.004 * Math.sin(age * 3 + index)
            const scale = age < eaten ? 1 : 0.0001
            matrix.makeScale(scale, scale * 0.8, scale).setPosition(x, y, z)
            mesh.setMatrixAt(index, matrix)
        })
        mesh.instanceMatrix.needsUpdate = true
        mesh.visible = age < eatenAt(PELLETS - 1)
    })
    return <instancedMesh ref={pellets} args={[geometry, material, PELLETS]} visible={false} frustumCulled={false} />
}
