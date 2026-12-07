import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { useMuseumProp } from './useMuseumProp'
import { playMuseumSound } from './museumSound'
import { BURST_SECONDS, fireMuseumFlash, museumFlashBursts, requestMuseumSnapshot } from './museumEffects'

// Small things to do in the gallery and album wings: ring the reception
// bell, take a snapshot with the desk camera, fire an exhibit's flashbulb.

// ------------------------------------------------------------ flash bursts


let glowTexture = null
function sharedGlowTexture() {
    if (glowTexture) return glowTexture
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const context = canvas.getContext('2d')
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64)
    gradient.addColorStop(0, 'rgba(255,255,255,1)')
    gradient.addColorStop(0.18, 'rgba(255,246,226,0.75)')
    gradient.addColorStop(0.5, 'rgba(255,232,196,0.18)')
    gradient.addColorStop(1, 'rgba(255,232,196,0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 128, 128)
    glowTexture = new THREE.CanvasTexture(canvas)
    glowTexture.colorSpace = THREE.SRGBColorSpace
    return glowTexture
}

// One instance per drawn world (photo rooms are their own scenes); only the
// active one ages and draws the bursts.
export function MuseumFlashBursts({ active = true }) {
    const sprites = useRef([])
    const texture = useMemo(() => sharedGlowTexture(), [])
    useFrame((_, delta) => {
        if (!active) {
            for (const sprite of sprites.current) if (sprite) sprite.visible = false
            return
        }
        const bursts = museumFlashBursts
        for (let index = bursts.length - 1; index >= 0; index -= 1) {
            bursts[index].age += Math.min(delta, 0.05)
            if (bursts[index].age > BURST_SECONDS) bursts.splice(index, 1)
        }
        sprites.current.forEach((sprite, index) => {
            if (!sprite) return
            const burst = museumFlashBursts[index]
            if (!burst || burst.age < 0) {
                sprite.visible = false
                return
            }
            const t = burst.age / BURST_SECONDS
            sprite.visible = true
            sprite.position.set(...burst.position)
            sprite.material.opacity = (1 - t) ** 2
            sprite.material.color.set(burst.color ?? '#ffffff')
            sprite.scale.setScalar(burst.size * (0.7 + 0.5 * t))
        })
    })
    return [0, 1, 2, 3].map(index => (
        <sprite key={index} ref={sprite => { sprites.current[index] = sprite }} visible={false} renderOrder={1000} frustumCulled={false}>
            <spriteMaterial map={texture} transparent depthWrite={false} depthTest={false} blending={THREE.AdditiveBlending} toneMapped={false} fog={false} />
        </sprite>
    ))
}

// ------------------------------------------------------------ snapshots

export function MuseumSnapshot() {
    const pending = useRef(false)
    const { gl, scene, camera } = useThree()
    useEffect(() => {
        const request = () => { pending.current = true }
        window.addEventListener('museum-snapshot', request)
        return () => window.removeEventListener('museum-snapshot', request)
    }, [])
    useFrame(() => {
        if (!pending.current) return
        pending.current = false
        try {
            // Read straight after drawing, in the same task, so the frame is
            // still there without keeping the drawing buffer.
            gl.render(scene, camera)
            const source = gl.domElement
            const width = Math.min(960, source.width)
            const height = Math.round(width * source.height / source.width)
            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            canvas.getContext('2d').drawImage(source, 0, 0, width, height)
            const url = canvas.toDataURL('image/jpeg', 0.88)
            window.dispatchEvent(new CustomEvent('museum-snapshot-taken', { detail: { url } }))
        } catch {
            // A lost context or a tainted canvas: no snapshot this time.
        }
    })
    return null
}

// ------------------------------------------------------------ props

function useCooldown(seconds) {
    const last = useRef(0)
    return () => {
        const now = performance.now() / 1000
        if (now - last.current < seconds) return false
        last.current = now
        return true
    }
}

function DeskBell({ scope, desk, active }) {
    const [deskX, , deskZ] = desk.position
    const top = desk.surfaceY
    const position = useMemo(() => [deskX - 0.74, top, deskZ + 0.36], [deskX, deskZ, top])
    const plunger = useRef(null)
    const press = useRef(0)
    const ready = useCooldown(0.25)
    useMuseumProp({
        id: 'reception-bell', scope, active, radius: 0.24,
        position: [position[0], top + 0.07, position[2]],
        label: 'Ring the bell',
        onUse: () => {
            if (!ready()) return
            press.current = 1
            playMuseumSound('desk-bell', { at: position })
        },
    })
    useFrame((_, delta) => {
        if (!plunger.current || press.current <= 0) return
        press.current = Math.max(0, press.current - delta * 7)
        plunger.current.position.y = 0.083 - 0.013 * Math.sin(press.current * Math.PI)
    })
    return (
        <group position={position}>
            <mesh position={[0, 0.007, 0]} castShadow receiveShadow>
                <cylinderGeometry args={[0.074, 0.078, 0.014, 32]} />
                <meshStandardMaterial color="#2b1d15" roughness={0.55} />
            </mesh>
            <mesh position={[0, 0.014, 0]} scale={[1, 0.82, 1]} castShadow>
                <sphereGeometry args={[0.06, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
                <meshPhysicalMaterial color="#c9a25a" metalness={0.9} roughness={0.22} clearcoat={0.4} />
            </mesh>
            <group ref={plunger} position={[0, 0.083, 0]}>
                <mesh position={[0, -0.008, 0]}>
                    <cylinderGeometry args={[0.005, 0.005, 0.016, 10]} />
                    <meshStandardMaterial color="#8d7347" metalness={0.85} roughness={0.3} />
                </mesh>
                <mesh>
                    <sphereGeometry args={[0.011, 14, 10]} />
                    <meshPhysicalMaterial color="#d9b46a" metalness={0.9} roughness={0.2} />
                </mesh>
            </group>
        </group>
    )
}

function DeskCamera({ scope, desk, active }) {
    const [deskX, , deskZ] = desk.position
    const position = [deskX + 1.42, desk.surfaceY + 0.17, deskZ + 0.05]
    const ready = useCooldown(1.2)
    useMuseumProp({
        id: 'reception-camera', scope, active, radius: 0.3, position,
        label: 'Take a snapshot',
        onUse: () => {
            if (!ready()) return
            playMuseumSound('shutter')
            requestMuseumSnapshot()
        },
    })
    return null
}

const EXHIBIT_ACTIONS = {
    'camera-case': { label: 'Fire the flashbulb', sound: 'flash', height: 1.02, delay: 0.58, size: 3.4, radius: 0.6 },
    'field-camera': { label: 'Trip the shutter', sound: 'shutter', height: 1.42, delay: 0.06, size: 1.4, radius: 0.5 },
}

function ExhibitProp({ display, scope, active }) {
    const action = EXHIBIT_ACTIONS[display.kind]
    const position = useMemo(() => [display.position[0], (display.position[1] ?? 0) + action.height, display.position[2]],
        [display.position, action.height])
    const ready = useCooldown(1.1)
    useMuseumProp({
        id: display.id, scope, active, radius: action.radius, position,
        label: action.label,
        onUse: () => {
            if (!ready()) return
            playMuseumSound(action.sound, { at: position })
            fireMuseumFlash(position, { delay: action.delay, size: action.size })
        },
    })
    return null
}

export function MuseumExhibitProps({ displays, scope, active }) {
    return (displays ?? []).filter(display => EXHIBIT_ACTIONS[display.kind]).map(display => (
        <ExhibitProp key={display.id} display={display} scope={scope} active={active} />
    ))
}

// A rustle when the visitor brushes past a plant (the leaves shake in the
// leaf shader, museumAmbient.js).
export function MuseumPlantRustle({ plants, active }) {
    const last = useRef(new Map())
    const previous = useRef(null)
    useFrame(({ camera, clock }, delta) => {
        if (!active || !plants?.length || !(delta > 0)) return
        const { x, z } = camera.position
        const before = previous.current
        previous.current = { x, z }
        if (!before) return
        const speed = Math.hypot(x - before.x, z - before.z) / delta
        if (speed < 0.9 || speed > 12) return
        for (const plant of plants) {
            const [px, , pz] = plant.position
            if (Math.hypot(x - px, z - pz) > 1.25) continue
            const at = last.current.get(plant) ?? -Infinity
            if (clock.elapsedTime - at < 1.1) continue
            last.current.set(plant, clock.elapsedTime)
            playMuseumSound('rustle', { at: [px, 0.9, pz], volume: Math.min(1, speed / 2.5) })
        }
    })
    return null
}

export default function MuseumGalleryProps({ layout, active }) {
    const plants = useMemo(() => [
        ...(layout.dressing?.lobbyPlants ?? []), ...(layout.dressing?.hallPlants ?? []),
        ...layout.rooms.flatMap(room => room.plants ?? []),
    ], [layout])
    return (
        <>
            {layout.desk && <DeskBell scope={layout} desk={layout.desk} active={active} />}
            {layout.desk && <DeskCamera scope={layout} desk={layout.desk} active={active} />}
            <MuseumExhibitProps displays={layout.dressing?.displays} scope={layout} active={active} />
            <MuseumPlantRustle plants={plants} active={active} />
        </>
    )
}
