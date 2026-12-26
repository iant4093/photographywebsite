import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { Glow, reliefMaps, surfaceDetail } from '../kit'
import { glassy } from './roomPaint'
import { LairCat } from './LairCat'
import { useMuseumProp } from '../../useMuseumProp'
import { playMuseumSound } from '../../museumSound'
import { chairParts, drabTexture, leatherTexture, stencilTexture } from './LairShapes'
import { mergeParts, rod } from './LairReefShapes'

// The Island Lair's furniture and kit, modelled in parts: the villain's
// swivel chair, the console desks, ammunition crates, a work light, steel
// drums and the torpedo on its trolley.

const seconds = () => performance.now() / 1000

const CHAIR_SPIN = 2.2
const TURN = Math.PI * 2


// Geometries and materials built for a prop, disposed with it.
function useDisposed(things) {
    useLayoutEffect(() => () => things.flat().forEach(thing => thing?.dispose?.()), [things])
}

// ------------------------------------------------------------------ chair

// The villain's chair. It turns on its column, a full turn with a little
// overshoot as it settles; asked again mid-spin, it takes another turn from
// wherever it has got to. The base stays put; the seat swivels.
// Where its occupant sits.
const CUSHION = [0, 0.612, 0.05]

export function CommandChair({ scope, active, position, rotation = 0, alarm }) {
    const parts = useMemo(() => chairParts(), [])
    const materials = useMemo(() => {
        const grain = leatherTexture()
        return {
            // (Its polish is in how smooth it is: a coat of varnish over it is a shader of its own.)
            leather: new THREE.MeshStandardMaterial({ map: grain, ...reliefMaps(grain, { strength: 1.4, roughness: [0.52, 0.34] }) }),
            button: new THREE.MeshStandardMaterial({ color: '#3a080a', roughness: 0.2 }),
            // Polished chrome with fine swirl marks; the dark parts satin plastic, scuffed. (Local: the seat spins.)
            chrome: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#d4d8dc', metalness: 1, roughness: 0.16 }), 'brushedMetal', { local: true, scale: 10, roughness: [0.7, 1.6] }),
            dark: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#141416', metalness: 0.3, roughness: 0.55 }), 'plastic', { local: true, grimeColor: '#5a5650' }),
        }
    }, [])
    useDisposed(useMemo(() => [Object.values(parts), Object.values(materials)], [parts, materials]))
    const seat = useRef(null)
    const spin = useRef({ angle: 0, from: 0, to: 0, start: -10 })
    const [x, , z] = position
    useMuseumProp({
        id: 'lair-chair', scope, active, radius: 0.6,
        position: [x, 1.0, z],
        label: 'Spin the chair',
        onUse: () => {
            const state = spin.current
            const now = seconds()
            if (now - state.start < 0.35) return false
            const spinning = now - state.start < CHAIR_SPIN
            state.from = state.angle
            state.to = (spinning ? state.to : state.angle) + TURN
            state.start = now
            playMuseumSound('whoosh', { at: [x, 1, z] })
            playMuseumSound('creak', { at: [x, 0.5, z], volume: 0.25 })
        },
    })
    useFrame(() => {
        const state = spin.current
        if (!seat.current || state.angle === state.to) return
        const p = Math.min(1, (seconds() - state.start) / CHAIR_SPIN)
        // Ease out with a slight overshoot, as a heavy chair on a free bearing.
        const q = p - 1
        const eased = 1 + 2.1 * q * q * q + 1.1 * q * q
        state.angle = p >= 1 ? state.to : state.from + (state.to - state.from) * eased
        seat.current.rotation.y = state.angle
    })
    return <group name="lair-chair" position={position} rotation={[0, rotation, 0]}>
        <mesh geometry={parts.chrome} material={materials.chrome} />
        <group ref={seat} name="lair-chair-seat">
            <mesh geometry={parts.column} material={materials.chrome} />
            <mesh geometry={parts.dark} material={materials.dark} />
            <mesh geometry={parts.leather} material={materials.leather} />
            <mesh geometry={parts.buttons} material={materials.button} />
            <LairCat spin={spin} alarm={alarm} since={seconds} rest={CUSHION} spinSeconds={CHAIR_SPIN} />
        </group>
    </group>
}

// ---------------------------------------------------------------- crates

// Ammunition crates: painted steel boxes with ribbed edges, latches, side
// handles and a stencil fitted inside each face it is painted on.
// `crates`: [{ size: [w, h, d], position, rotationY, stencil: 0 | 1, faces: ['front', 'left'] }]
export function AmmoCrates({ crates, position }) {
    const { body, trim, decals } = useMemo(() => {
        const bodies = []
        const trims = []
        const decalParts = [[], []]
        for (const { size: [w, h, d], position: at, rotationY = 0, stencil = 0, faces = ['front'] } of crates) {
            const place = (geometry, local, rotation = [0, 0, 0]) => {
                const point = new THREE.Vector3(...local).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotationY)
                return [geometry, [at[0] + point.x, at[1] + point.y, at[2] + point.z], [rotation[0], rotation[1] + rotationY, rotation[2], 'YXZ']]
            }
            bodies.push(place(new RoundedBoxGeometry(w - 0.02, h - 0.02, d - 0.02, 2, 0.02), [0, h / 2, 0]))
            // Ribs round the top and bottom, and corner guards up each edge: the
            // crate spans 0 to h exactly, so it stands on the floor and a crate
            // stacked at h stands on it.
            for (const y of [0.025, h - 0.025]) {
                trims.push(place(new RoundedBoxGeometry(w, 0.05, d, 2, 0.012), [0, y, 0]))
            }
            for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
                trims.push(place(new RoundedBoxGeometry(0.07, h, 0.07, 2, 0.012), [sx * (w / 2 - 0.03), h / 2, sz * (d / 2 - 0.03)]))
            }
            // Latches on the front, under the lid seam, and a handle high on each end.
            const grip = Math.max(h * 0.62, h - 0.24)
            for (const sx of [-1, 1]) {
                trims.push(place(new RoundedBoxGeometry(0.07, 0.1, 0.025, 2, 0.006), [sx * w * 0.28, h - 0.12, d / 2 + 0.005]))
                trims.push(place(new THREE.TorusGeometry(0.06, 0.009, 6, 12, Math.PI), [sx * (w / 2 + 0.012), grip, 0], [0, Math.PI / 2, Math.PI]))
                trims.push(place(new THREE.BoxGeometry(0.02, 0.03, 0.16), [sx * (w / 2 + 0.006), grip, 0]))
            }
            // The lid seam: a thin proud band.
            trims.push(place(new THREE.BoxGeometry(w + 0.004, 0.012, d + 0.004), [0, h - 0.16, 0]))
            // Stencils on the body's face (it is 1 cm inside the ribs), each
            // inside its face's clear band at the texture's 2:1: between the
            // corner guards, above the foot rib and below the latches (front)
            // or the handle (ends), 3 cm clear of each, so the words never
            // leave the crate or run under its fittings.
            for (const face of faces) {
                const across = face === 'front' ? w : d
                const [low, high] = [0.05 + 0.03, (face === 'front' ? h - 0.17 : grip - 0.075) - 0.03]
                const decalWidth = Math.min(across - 0.2, (high - low) * 2)
                const plane = new THREE.PlaneGeometry(decalWidth, decalWidth / 2)
                // The stencil is painted in the middle half of its square canvas.
                const uv = plane.getAttribute('uv')
                for (let index = 0; index < uv.count; index += 1) uv.setY(index, 0.25 + uv.getY(index) * 0.5)
                const y = (low + high) / 2
                if (face === 'front') decalParts[stencil].push(place(plane, [0, y, d / 2 - 0.008]))
                else decalParts[stencil].push(place(plane, [-w / 2 + 0.008, y, 0], [0, -Math.PI / 2, 0]))
            }
        }
        return { body: mergeParts(bodies), trim: mergeParts(trims), decals: decalParts.map(list => (list.length ? mergeParts(list) : null)) }
    }, [crates])
    const materials = useMemo(() => {
        const drab = drabTexture()
        // (By the desks' and gratings' shader: the stencils need none to cut them out.)
        const decal = (lines, key) => glassy(new THREE.MeshStandardMaterial({ map: stencilTexture(key, lines), transparent: true, roughness: 0.8,
            polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }))
        return {
            body: new THREE.MeshStandardMaterial({ map: drab, ...reliefMaps(drab, { strength: 1.6, roughness: [0.8, 0.55] }), metalness: 0.35 }),
            // Corner caps and hasps: olive paint, chipped to steel and edged with rust.
            trim: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#4a5236', metalness: 0.5, roughness: 0.5 }), 'paintedMetal', { scale: 8 }),
            decals: [decal([['AMMUNITION', 0.42], ['LOT 7-44  ·  HANDLE WITH CARE', 0.2]], 'ammo'),
                decal([['DEMOLITION', 0.42], ['KEEP DRY  ·  NO NAKED FLAME', 0.2]], 'demo')],
        }
    }, [])
    useDisposed(useMemo(() => [body, trim, decals, materials.body, materials.trim, materials.decals], [body, trim, decals, materials]))
    return <group position={position}>
        <mesh geometry={body} material={materials.body} />
        <mesh geometry={trim} material={materials.trim} />
        {decals.map((geometry, index) => geometry && <mesh key={index} geometry={geometry} material={materials.decals[index]} />)}
    </group>
}

// A work light on a tripod: three legs from a collar down to rubber feet,
// a mast, and a caged lamp head tipped toward the console.
export function WorkLight({ position, yaw = 0, darkSteel, warm }) {
    const frame = useMemo(() => {
        const parts = []
        const collar = 0.95
        for (let index = 0; index < 3; index += 1) {
            const angle = index / 3 * Math.PI * 2
            const foot = [Math.cos(angle) * 0.42, 0.02, Math.sin(angle) * 0.42]
            parts.push([rod([[0, collar, 0], [foot[0], foot[1], foot[2]]], 0.014, 2, 6)])
            parts.push([new THREE.SphereGeometry(0.03, 8, 6), foot])
            // A brace from each leg back to the mast.
            parts.push([rod([[foot[0] * 0.45, collar * 0.55, foot[2] * 0.45], [0, collar * 0.62, 0]], 0.008, 2, 5)])
        }
        parts.push([new THREE.CylinderGeometry(0.035, 0.035, 0.1, 10), [0, collar, 0]])
        parts.push([new THREE.CylinderGeometry(0.018, 0.018, 0.75, 8), [0, collar + 0.35, 0]])
        parts.push([new THREE.CylinderGeometry(0.03, 0.03, 0.06, 10), [0, collar * 0.62, 0]])
        // The yoke the head swings in.
        parts.push([new THREE.BoxGeometry(0.34, 0.02, 0.03), [0, 1.66, 0]])
        for (const side of [-1, 1]) parts.push([new THREE.BoxGeometry(0.02, 0.16, 0.03), [side * 0.16, 1.73, 0]])
        // A cable from the head down the mast to the floor.
        parts.push([rod([[0.03, 1.66, 0.02], [0.03, 1.2, 0.03], [0.05, 0.6, 0.06], [0.2, 0.05, 0.25], [0.6, 0.012, 0.5]], 0.008, 30, 5)])
        return mergeParts(parts)
    }, [])
    const head = useMemo(() => {
        const parts = [[new RoundedBoxGeometry(0.3, 0.22, 0.14, 3, 0.03), [0, 0, 0]]]
        // A wire guard over the lens.
        for (let index = -2; index <= 2; index += 1) parts.push([new THREE.CylinderGeometry(0.004, 0.004, 0.2, 4), [index * 0.05, 0, 0.085]])
        parts.push([new THREE.BoxGeometry(0.28, 0.008, 0.008), [0, 0.095, 0.085]], [new THREE.BoxGeometry(0.28, 0.008, 0.008), [0, -0.095, 0.085]])
        // Cooling fins behind.
        for (let index = -3; index <= 3; index += 1) parts.push([new THREE.BoxGeometry(0.006, 0.18, 0.04), [index * 0.035, 0, -0.085]])
        return mergeParts(parts)
    }, [])
    useDisposed(useMemo(() => [frame, head], [frame, head]))
    return <group position={position} rotation={[0, yaw, 0]}>
        <mesh geometry={frame} material={darkSteel} />
        <group position={[0, 1.76, 0]} rotation={[0.35, 0, 0]}>
            <mesh geometry={head} material={darkSteel} />
            <mesh material={warm} position={[0, 0, 0.0715]}><planeGeometry args={[0.24, 0.16]} /></mesh>
            <Glow position={[0, 0, 0.2]} color="#ffd0a0" size={1.2} opacity={0.45} />
        </group>
    </group>
}

