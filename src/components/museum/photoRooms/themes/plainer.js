import * as THREE from 'three'

// The same shape in fewer triangles, for when it stands a way off: points
// closer together than `cell` (metres) become one, and what that leaves flat is
// left out. Points facing different ways share a place but keep their own
// light, so edges stay crisp and nothing comes apart.
export function plainer(geometry, cell) {
    const place = geometry.getAttribute('position')
    const normal = geometry.getAttribute('normal')
    const { count } = place
    const cells = new Map()
    const cellOf = new Uint32Array(count)
    const sums = []
    for (let index = 0; index < count; index += 1) {
        const [x, y, z] = [place.getX(index), place.getY(index), place.getZ(index)]
        const key = (Math.round(x / cell) + 2048) * 16777216 + (Math.round(y / cell) + 2048) * 4096 + Math.round(z / cell) + 2048
        let at = cells.get(key)
        if (at === undefined) {
            at = sums.length / 4
            cells.set(key, at)
            sums.push(0, 0, 0, 0)
        }
        cellOf[index] = at
        sums[at * 4] += x
        sums[at * 4 + 1] += y
        sums[at * 4 + 2] += z
        sums[at * 4 + 3] += 1
    }
    // Which way each faces: one of six.
    const facing = index => {
        const [x, y, z] = [normal.getX(index), normal.getY(index), normal.getZ(index)]
        const [ax, ay, az] = [Math.abs(x), Math.abs(y), Math.abs(z)]
        return ax >= ay && ax >= az ? (x > 0 ? 0 : 1) : ay >= az ? (y > 0 ? 2 : 3) : z > 0 ? 4 : 5
    }
    const kept = new Map()
    const from = []
    const points = new Int32Array(count).fill(-1)
    const pointOf = index => {
        if (points[index] >= 0) return points[index]
        const key = cellOf[index] * 6 + facing(index)
        if (!kept.has(key)) {
            kept.set(key, from.length)
            from.push(index)
        }
        return points[index] = kept.get(key)
    }
    const shape = geometry.index
    const corners = shape ? shape.count : count
    const index = []
    const told = new Set()
    for (let at = 0; at < corners; at += 3) {
        const [a, b, c] = shape ? [shape.getX(at), shape.getX(at + 1), shape.getX(at + 2)] : [at, at + 1, at + 2]
        if (cellOf[a] === cellOf[b] || cellOf[b] === cellOf[c] || cellOf[c] === cellOf[a]) continue
        const [p, q, r] = [pointOf(a), pointOf(b), pointOf(c)]
        // (Two that have become the same are one.)
        const least = Math.min(p, q, r)
        const key = least === p ? `${p},${q},${r}` : least === q ? `${q},${r},${p}` : `${r},${p},${q}`
        if (told.has(key)) continue
        told.add(key)
        index.push(p, q, r)
    }
    const result = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
        const { itemSize } = attribute
        const array = new Float32Array(from.length * itemSize)
        from.forEach((source, to) => {
            for (let part = 0; part < itemSize; part += 1) array[to * itemSize + part] = name === 'position' ? sums[cellOf[source] * 4 + part] / sums[cellOf[source] * 4 + 3] : attribute.array[source * itemSize + part]
        })
        result.setAttribute(name, new THREE.BufferAttribute(array, itemSize))
    }
    result.setIndex(index)
    return result
}

// A shape and its plainer versions, for what is seen from near and far: `cells` for each, in metres.
const made = new WeakMap()
export function levelsOf(geometry, cells) {
    if (!made.has(geometry)) made.set(geometry, [geometry, ...cells.map(cell => plainer(geometry, cell))])
    return made.get(geometry)
}

// Which of its versions something `far` (metres) off should be now, given the
// one it is: it takes a little more to change back, so nothing flickers.
export const levelAt = (far, reaches, now) => {
    const level = reaches.filter(reach => far > reach).length
    return level < now && far > reaches[now - 1] * 0.88 ? now : level
}
