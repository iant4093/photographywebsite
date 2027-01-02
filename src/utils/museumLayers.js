import * as THREE from 'three'

// Things drawn in two versions, a full one within reach and a plain one beyond
// it, without another draw or another material: one geometry holds both, and
// its index says which vertices are drawn. It is only rewritten when something
// changes sides. `spans`: { x, z, near: [first vertex, count], far: [...] }.
// (Instead of [first, count], a version may be a list of corners, for a
// geometry whose triangles share them.)
// A span may have a third version, `speck`, for where it is only a few pixels.
// Given what can be seen from here (`sight`: MUSEUM_HALL_SIGHT, or an album's),
// what cannot is left out as well: put back at once, taken out at leisure.
const lengthOf = run => (ArrayBuffer.isView(run) ? run.length : run[1])
export function layeredIndex(geometry, spans, reach) {
    const index = new THREE.BufferAttribute(new Uint32Array(spans.reduce((sum, span) => sum + Math.max(...[span.near, span.far].map(lengthOf)), 0)), 1)
    geometry.setIndex(index)
    let tidied = 0
    // (Distances are compared squared: some hundred of these, in every frame.)
    const within = (span, x, z, far) => (span.x - x) ** 2 + (span.z - z) ** 2 < far * far
    const show = ({ x, z }, first = false, sight = null) => {
        let changed = first
        const tidy = sight && performance.now() - tidied > 500
        if (tidy) tidied = performance.now()
        for (const span of spans) {
            if (sight) {
                const lost = sight.hides(span)
                if (lost !== Boolean(span.lost) && (!lost || tidy)) { span.lost = lost; changed = true }
            }
            const close = within(span, x, z, reach + (span.close ? 2 : 0))
            const tiny = Boolean(span.speck) && !within(span, x, z, (museumTouch() ? 18 : 26) - (span.tiny ? 2 : 0))
            if (tiny !== Boolean(span.tiny)) { span.tiny = tiny; changed = true }
            if (close !== Boolean(span.close)) { span.close = close; changed = true }
        }
        if (!changed) return
        let count = 0
        for (const span of spans) {
            if (span.lost) continue
            const run = span.close ? span.near : span.tiny ? span.speck : span.far
            const length = lengthOf(run)
            if (ArrayBuffer.isView(run)) index.array.set(run, count)
            else for (let step = 0; step < length; step += 1) index.array[count + step] = run[0] + step
            count += length
        }
        geometry.setDrawRange(0, count)
        // (Only what is drawn goes to the card.)
        index.clearUpdateRanges()
        index.addUpdateRange(0, count)
        index.needsUpdate = true
    }
    show({ x: Infinity, z: 0 }, true)
    return show
}

// A coarse copy of an unindexed geometry: its corners drawn together on to a
// grid of `cell` metres, and every triangle that collapses left out.
export function museumCoarse(geometry, cell) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry
    const at = flat.getAttribute('position').array
    const snap = value => Math.round(value / cell) * cell
    // (Filled in a loop: handed over one by one it took four times as long.)
    const grid = new Int32Array(at.length)
    for (let index = 0; index < at.length; index += 1) grid[index] = Math.round(at[index] / cell)
    const same = (a, b) => grid[a] === grid[b] && grid[a + 1] === grid[b + 1] && grid[a + 2] === grid[b + 2]
    const kept = []
    for (let first = 0; first < at.length; first += 9) {
        if (!same(first, first + 3) && !same(first + 3, first + 6) && !same(first, first + 6)) kept.push(first / 3)
    }
    const coarse = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(flat.attributes)) {
        const size = attribute.itemSize
        const array = new attribute.array.constructor(kept.length * 3 * size)
        const from = attribute.array
        let to = 0
        for (const first of kept) for (let index = first * size; index < (first + 3) * size; index += 1, to += 1) array[to] = from[index]
        if (name === 'position') for (let index = 0; index < array.length; index += 1) array[index] = snap(array[index])
        coarse.setAttribute(name, new THREE.BufferAttribute(array, size, attribute.normalized))
    }
    if (flat !== geometry) flat.dispose()
    return coarse
}

// A plain copy of a sheet laid out in rows (`across` corners to each of
// `down`): every other line of it, sharing the same corners. `turned`: its
// faces look the other way from a plane's.
export function museumEveryOther(geometry, across, down, turned = false) {
    const lines = count => Array.from({ length: count }, (_, line) => line).filter(line => line % 2 === 0 || line === count - 1)
    const [columns, rows] = [lines(across), lines(down)]
    const index = []
    for (let row = 1; row < rows.length; row += 1) for (let column = 1; column < columns.length; column += 1) {
        const at = (r, c) => rows[r] * across + columns[c]
        const [a, b, c, d] = [at(row - 1, column - 1), at(row, column - 1), at(row, column), at(row - 1, column)]
        if (turned) index.push(a, d, c, a, c, b)
        else index.push(a, b, d, b, c, d)
    }
    const plain = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(geometry.attributes)) plain.setAttribute(name, attribute)
    plain.setIndex(index)
    return plain
}

// Touch devices get the plain versions sooner.
let touch = null
export const museumTouch = () => (touch ??= typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches))
