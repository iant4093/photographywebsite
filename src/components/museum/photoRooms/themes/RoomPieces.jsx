import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { Instances, seeded, useTime } from '../kit'
import { placed, placeOf } from './placedCopies'
import { specksMaterial } from './roomPoints'

// Repeated pieces and specks of dust for the lair, the reef and the starship,
// as the kit has them, but by fewer shaders (see roomPaint.js).

// Every repeated piece carries a colour, white if it was given none: those
// with and those without would be two programs.
const painted = new WeakMap()
function withColours(items) {
    if (!painted.has(items)) painted.set(items, items.map(item => (item.color ? item : { ...item, color: '#ffffff' })))
    return painted.get(items)
}
// Copies that stay where they are put, as one plain mesh: they wear the shader
// the room's plain things do, and need none for being repeated.
export function Settled({ geometry, material, items }) {
    const shape = useMemo(() => placed(geometry, items.map(placeOf), { colours: items.some(item => item.color) ? items.map(item => new THREE.Color(item.color ?? '#ffffff')) : null, material }), [geometry, material, items])
    useEffect(() => () => shape.dispose(), [shape])
    return items.length > 0 && <mesh geometry={shape} material={material} dispose={null} />
}
export const Pieces = ({ items, ...rest }) => <Instances {...rest} items={withColours(items)} />

// A thing made of light on the holotable: a repeated piece, if only of one, as its asteroids are.
export const Hologram = ({ geometry, material, children, ...rest }) => <instancedMesh args={[geometry, material, 1]} {...rest}>{children}</instancedMesh>

// The kit's Particles, to the letter, with the kind a number: one program for all of a room's.
export function Specks({ kind = 'dust', count = 200, low, high, size = 0.08, speed = 1, color = '#ffffff', colorB = null, opacity = 1, additive = true, seed = 3 }) {
    const geometry = useMemo(() => {
        const random = seeded(seed)
        const seeds = new Float32Array(count * 4)
        for (let index = 0; index < seeds.length; index += 1) seeds[index] = random()
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        result.setAttribute('seed', new THREE.BufferAttribute(seeds, 4))
        return result
    }, [count, seed])
    // (Keyed by value: the box comes as fresh lists on every render.)
    const [lowKey, highKey] = [low.join(','), high.join(',')]
    const material = useMemo(() => specksMaterial({
        low: lowKey.split(',').map(Number), high: highKey.split(',').map(Number), size, speed, color, colorB: colorB ?? color, opacity, kind, additive,
    }), [kind, lowKey, highKey, size, speed, color, colorB, opacity, additive])
    useTime([material])
    useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
}
