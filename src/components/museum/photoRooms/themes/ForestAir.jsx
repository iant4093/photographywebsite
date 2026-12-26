import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { SEASON } from './forestSeasons'
import { seeded, useTime } from '../kit'
import { FOREST_AIR } from './forestFoliage'
import { devicePixels, pointMaterial } from './pointLooks'
import { film, filmMaterial } from './filmLooks'

// What hangs and drifts in the air of the outdoor rooms: leaves and petals
// that tumble down and settle, ground mist, and fireflies. Each is one draw,
// worked out on the GPU from a seed per piece.

const seeds = (count, seed, size = 4) => {
    const random = seeded(seed)
    return new Float32Array(count * size).map(() => random())
}

const quads = (count, attributes) => {
    const plane = new THREE.PlaneGeometry(1, 1)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.index = plane.index
    geometry.setAttribute('position', plane.getAttribute('position'))
    geometry.setAttribute('uv', plane.getAttribute('uv'))
    for (const [name, array, size] of attributes) geometry.setAttribute(name, new THREE.InstancedBufferAttribute(array, size))
    geometry.instanceCount = count
    return film(geometry)
}

function useDrawn(build) {
    // Built once per mount: a room's air never changes its numbers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const made = useMemo(() => build(), [])
    useLayoutEffect(() => () => { made.geometry.dispose(); made.material.dispose() }, [made])
    return made
}

// ------------------------------------------------------- falling leaves

// Each leaf lets go somewhere in the box, slips from side to side on the
// air (tilting into every slip, as a real one does), some of them spinning
// like keys instead, is carried off by a gust, then lies on the ground a
// while before its next fall.


const SHAPES = { leaf: 0, petal: 1, maple: 2 }

// `fall`: metres a second; `rest`: seconds lying on the ground; `carry`: how far the wind takes them.
export function FallingLeaves({ count, low, high, size = 0.12, fall = 0.7, rest = 9, carry = 1, color, colorB = null, shape = 'leaf', seed = 41, air = FOREST_AIR }) {
    const { geometry, material } = useDrawn(() => ({
        geometry: quads(count, [['seed', seeds(count, seed), 4], ['more', seeds(count, seed + 1), 4]]),
        material: filmMaterial('leaves', { time: air.time, sunWay: air.sunWay, low: { value: new THREE.Vector3(...low) }, high: { value: new THREE.Vector3(...high) },
                size: { value: size }, fall: { value: fall }, rest: { value: rest }, carry: { value: carry },
                colour: { value: new THREE.Color(color) }, colourB: { value: new THREE.Color(colorB ?? color) }, cut: { value: SHAPES[shape] ?? 0 } }),
    }))
    return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
}

// ---------------------------------------------------------------- mist

// Banks of mist lying in the hollows: wide cards that turn to face the
// visitor, thin away as one walks into them, and roll slowly downwind.

// `banks`: [x, y, z, strength, width, height].
export function GroundMist({ ref, banks, color = '#dfe4e0', opacity = 0.5, seed = 51 }) {
    const { geometry, material } = useDrawn(() => ({
        geometry: quads(banks.length, [['place', new Float32Array(banks.flatMap(bank => bank.slice(0, 4))), 4],
            ['shape', new Float32Array(banks.flatMap((bank, index) => [bank[4], bank[5], (index * 0.618 + seed * 0.37) % 1])), 3]]),
        material: filmMaterial('mist', { time: { value: 0 }, colour: { value: new THREE.Color(color) }, opacity: { value: opacity } }),
    }))
    useTime([material])
    return <mesh ref={ref} name="mist" geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />
}

// ----------------------------------------------------------- fireflies

// Fireflies wander a hand or two above the grass, dark between flashes.
// Each flash is a quick rise and a slow fade while its owner swoops upward,
// and they answer one another: the flashes run over the meadow in waves.

// In winter there are none: the same lights, small, pale and quick to go, are
// frost hanging in the air and catching the moon.
export function Fireflies({ count, low, high, size = 0.6, color = '#c8f03a', colorB = '#ffcf4a', seed = 61 }) {
    const frost = SEASON.snow
    const { geometry, material } = useDrawn(() => {
        const points = new THREE.BufferGeometry()
        points.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        points.setAttribute('seed', new THREE.BufferAttribute(seeds(count, seed), 4))
        points.setAttribute('more', new THREE.BufferAttribute(seeds(count, seed + 1), 4))
        return { geometry: points, material: pointMaterial('flashes', { time: { value: 0 }, low: { value: new THREE.Vector3(...low) }, high: { value: new THREE.Vector3(...high) }, size: { value: frost ? size * 0.42 : size },
                colour: { value: new THREE.Color(frost ? '#9cc4ff' : color) }, colourB: { value: new THREE.Color(frost ? '#e6f0ff' : colorB) },
                heart: { value: frost ? new THREE.Vector3(0.9, 0.96, 1) : new THREE.Vector3(1, 1, 0.72) }, opacity: { value: 1 },
                pixelRatio: { value: devicePixels() } }, { blending: THREE.AdditiveBlending }) }
    })
    useTime([material])
    return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={6} />
}
