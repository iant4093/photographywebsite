import * as THREE from 'three'

// Things drawn in two versions, a full one within reach and a plain one beyond
// it, without another draw or another material: one geometry holds both, and
// its index says which vertices are drawn. It is only rewritten when something
// changes sides. `spans`: { x, z, near: [first vertex, count], far: [...] }.
// A span may have a third version, `speck`, for where it is only a few pixels.
// Given how far along the hall can be seen (museumDuskReach), what lies beyond
// is left out as well: put back at once, taken out at leisure.
export function layeredIndex(geometry, spans, reach) {
    const index = new THREE.BufferAttribute(new Uint32Array(spans.reduce((sum, span) => sum + Math.max(span.near[1], span.far[1]), 0)), 1)
    geometry.setIndex(index)
    let tidied = 0
    const show = ({ x, z }, first = false, dusk = null) => {
        let changed = first
        const tidy = dusk && performance.now() - tidied > 500
        if (tidy) tidied = performance.now()
        for (const span of spans) {
            if (dusk) {
                const lost = Math.abs(span.z - dusk.along) - 9 > dusk.reach
                if (lost !== Boolean(span.lost) && (!lost || tidy)) { span.lost = lost; changed = true }
            }
            const away = Math.hypot(span.x - x, span.z - z)
            const close = away < reach + (span.close ? 2 : 0)
            const tiny = Boolean(span.speck) && away > (museumTouch() ? 24 : 40) - (span.tiny ? 2 : 0)
            if (tiny !== Boolean(span.tiny)) { span.tiny = tiny; changed = true }
            if (close !== Boolean(span.close)) { span.close = close; changed = true }
        }
        if (!changed) return
        let count = 0
        for (const span of spans) {
            if (span.lost) continue
            const [from, length] = span.close ? span.near : span.tiny ? span.speck : span.far
            for (let step = 0; step < length; step += 1) index.array[count + step] = from + step
            count += length
        }
        geometry.setDrawRange(0, count)
        index.needsUpdate = true
    }
    show({ x: Infinity, z: 0 }, true)
    return show
}

// A coarse copy of an unindexed geometry: its corners drawn together on to a
// grid of `cell` metres, and every triangle that collapses left out.
export function museumCoarse(geometry, cell) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry
    const at = flat.getAttribute('position')
    const snap = value => Math.round(value / cell) * cell
    const kept = []
    for (let first = 0; first < at.count; first += 3) {
        const corners = [0, 1, 2].map(step => [snap(at.getX(first + step)), snap(at.getY(first + step)), snap(at.getZ(first + step))])
        const same = (a, b) => a.every((value, axis) => Math.abs(value - b[axis]) < cell / 2)
        if (!same(corners[0], corners[1]) && !same(corners[1], corners[2]) && !same(corners[0], corners[2])) kept.push(first)
    }
    const coarse = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(flat.attributes)) {
        const size = attribute.itemSize
        const array = new attribute.array.constructor(kept.length * 3 * size)
        kept.forEach((first, index) => array.set(attribute.array.subarray(first * size, (first + 3) * size), index * 3 * size))
        if (name === 'position') for (let index = 0; index < array.length; index += 1) array[index] = snap(array[index])
        coarse.setAttribute(name, new THREE.BufferAttribute(array, size, attribute.normalized))
    }
    if (flat !== geometry) flat.dispose()
    return coarse
}

// Touch devices get the plain versions sooner.
let touch = null
export const museumTouch = () => (touch ??= typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches))
