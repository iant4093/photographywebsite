import * as THREE from 'three'

// Things drawn in two versions, a full one within reach and a plain one beyond
// it, without another draw or another material: one geometry holds both, and
// its index says which vertices are drawn. It is only rewritten when something
// changes sides. `spans`: { x, z, near: [first vertex, count], far: [...] }.
export function layeredIndex(geometry, spans, reach) {
    const index = new THREE.BufferAttribute(new Uint32Array(spans.reduce((sum, span) => sum + Math.max(span.near[1], span.far[1]), 0)), 1)
    geometry.setIndex(index)
    const show = ({ x, z }, first = false) => {
        let changed = first
        for (const span of spans) {
            const close = Math.hypot(span.x - x, span.z - z) < reach + (span.close ? 2 : 0)
            if (close !== Boolean(span.close)) { span.close = close; changed = true }
        }
        if (!changed) return
        let count = 0
        for (const span of spans) {
            const [from, length] = span.close ? span.near : span.far
            for (let step = 0; step < length; step += 1) index.array[count + step] = from + step
            count += length
        }
        geometry.setDrawRange(0, count)
        index.needsUpdate = true
    }
    show({ x: Infinity, z: 0 }, true)
    return show
}

// Touch devices get the plain versions sooner.
let touch = null
export const museumTouch = () => (touch ??= typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches))
