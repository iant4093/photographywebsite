// Both plant variants share this small, folded leaf. Its narrow root, lifted
// midrib and pointed tip produce a clean silhouette without overlapping disks.
export const MUSEUM_PLANT_LEAF_MESH = Object.freeze({
    positions: [
        0, 0, 0,
        -0.08, 0.07, 0.23, 0, 0.1, 0.23, 0.08, 0.07, 0.23,
        -0.115, 0.11, 0.5, 0, 0.15, 0.5, 0.115, 0.11, 0.5,
        -0.075, 0.075, 0.77, 0, 0.105, 0.77, 0.075, 0.075, 0.77,
        0, -0.045, 1,
    ],
    indices: [
        0, 1, 2, 0, 2, 3,
        1, 4, 5, 1, 5, 2, 2, 5, 6, 2, 6, 3,
        4, 7, 8, 4, 8, 5, 5, 8, 9, 5, 9, 6,
        7, 10, 8, 8, 10, 9,
    ],
})

export const MUSEUM_PLANT_FORM = Object.freeze({
    potHeight: 0.6,
    potTopRadius: 0.34,
    potBottomRadius: 0.255,
    soilY: 0.558,
    soilRadius: 0.318,
    stemRadius: 0.012,
    leafCount: 8,
    wallClearance: 0.15,
})

const LEAF_LENGTHS = [0.64, 0.58, 0.67, 0.6, 0.65, 0.56, 0.62, 0.55]
// A compact crown: short petioles, so little bare stalk shows above the
// skirt of low leaves (MuseumDressing) that fills in round the soil.
const LEAF_HEIGHTS = [0.93, 1.1, 1.01, 1.24, 0.97, 1.16, 1.05, 1.3]

export function museumPlantLeaves(variant = 0) {
    return LEAF_LENGTHS.map((length, index) => {
        const angle = index * Math.PI / 4 + (index % 2 ? 0.035 : -0.035)
        const radius = 0.13
        return {
            angle,
            lift: variant === 1 ? 0.25 + (index % 3) * 0.06 : -0.035 + (index % 3) * 0.055,
            length: length * (variant === 1 ? 0.93 : 1),
            width: variant === 1 ? 0.86 : 1,
            position: [Math.sin(angle) * radius, LEAF_HEIGHTS[index], Math.cos(angle) * radius],
            stemStart: [Math.sin(angle) * 0.065, MUSEUM_PLANT_FORM.soilY - 0.01, Math.cos(angle) * 0.065],
        }
    })
}

// Use the exact rendered vertices for placement and clearance checks, including
// rotation and scale. Tall variants no longer silently outgrow their layout.
export function museumPlantLeafVertices(leaf) {
    const vertices = []
    const cosLift = Math.cos(leaf.lift)
    const sinLift = Math.sin(leaf.lift)
    const cosAngle = Math.cos(leaf.angle)
    const sinAngle = Math.sin(leaf.angle)
    for (let index = 0; index < MUSEUM_PLANT_LEAF_MESH.positions.length; index += 3) {
        const x = MUSEUM_PLANT_LEAF_MESH.positions[index] * leaf.width
        const y = MUSEUM_PLANT_LEAF_MESH.positions[index + 1] * leaf.length
        const z = MUSEUM_PLANT_LEAF_MESH.positions[index + 2] * leaf.length
        const liftedY = y * cosLift + z * sinLift
        const liftedZ = z * cosLift - y * sinLift
        vertices.push([
            leaf.position[0] + x * cosAngle + liftedZ * sinAngle,
            leaf.position[1] + liftedY,
            leaf.position[2] - x * sinAngle + liftedZ * cosAngle,
        ])
    }
    return vertices
}

export function museumPlantFoliageRadius(renderScale = 1, renderVariant = 0) {
    const radius = Math.max(MUSEUM_PLANT_FORM.potTopRadius, ...museumPlantLeaves(renderVariant)
        .flatMap(leaf => museumPlantLeafVertices(leaf).map(([x, , z]) => Math.hypot(x, z))))
    return radius * renderScale
}

// Rendered blade: the same outline as MUSEUM_PLANT_LEAF_MESH, re-tessellated
// into 9 rows x 5 columns. Every vertex is a convex combination of the
// envelope vertices, so layout clearance computed from the envelope still
// bounds the rendered leaf exactly. The extra vertices carry the midrib,
// lateral veins and darker margins as vertex colour.
export const MUSEUM_PLANT_LEAF_DETAIL = (() => {
    const p = MUSEUM_PLANT_LEAF_MESH.positions
    const point = index => [p[index * 3], p[index * 3 + 1], p[index * 3 + 2]]
    const rows = [
        [point(0), point(0), point(0)],
        [point(1), point(2), point(3)],
        [point(4), point(5), point(6)],
        [point(7), point(8), point(9)],
        [point(10), point(10), point(10)],
    ]
    const mix = (a, b, t) => a.map((value, axis) => value + (b[axis] - value) * t)
    const fractions = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]
    const columns = [-1, -0.5, 0, 0.5, 1]
    const positions = []
    const colors = []
    for (const f of fractions) {
        const low = Math.min(3, Math.floor(f))
        const t = f - low
        const row = [0, 1, 2].map(column => mix(rows[low][column], rows[low + 1][column], t))
        for (const s of columns) {
            const vertex = s < 0 ? mix(row[1], row[0], -s) : mix(row[1], row[2], s)
            positions.push(...vertex)
            const along = f / 4
            const margin = Math.abs(s)
            const phase = (((along * 7 - margin * 1.6) % 1) + 1) % 1
            const vein = Math.max(0, 1 - Math.abs(phase - 0.5) * 6) * (1 - margin) * 0.08
            const shade = 0.72 + (1 - margin) * 0.2 + vein - Math.max(0, along - 0.8) * 0.18 + (s === 0 ? 0.08 : 0)
            colors.push(shade * 0.93, shade, shade * 0.86)
        }
    }
    const indices = []
    const width = columns.length
    for (let r = 0; r < fractions.length - 1; r += 1) {
        for (let c = 0; c < width - 1; c += 1) {
            const a = r * width + c
            const b = a + width
            indices.push(a, a + 1, b + 1, a, b + 1, b)
        }
    }
    return Object.freeze({ positions, colors, indices })
})()

// Young, rolled leaves rising from the crown between the outer petioles.
export const MUSEUM_PLANT_INNER_LEAF_COUNT = 4

export function museumPlantInnerLeaves(variant = 0) {
    return Array.from({ length: MUSEUM_PLANT_INNER_LEAF_COUNT }, (_, index) => {
        // The widest gaps between the alternately skewed petioles.
        const angle = index * Math.PI / 2 + Math.PI / 8
        const radius = 0.02
        return {
            angle,
            lift: 1.2 + (index % 2) * 0.08,
            length: [0.36, 0.31, 0.38, 0.33][index] * (variant === 1 ? 0.9 : 1),
            width: 0.19,
            position: [Math.sin(angle) * radius, MUSEUM_PLANT_FORM.soilY + 0.02, Math.cos(angle) * radius],
        }
    })
}

export function museumPlantDetailVertices(leaf) {
    const vertices = []
    const cosLift = Math.cos(leaf.lift)
    const sinLift = Math.sin(leaf.lift)
    const cosAngle = Math.cos(leaf.angle)
    const sinAngle = Math.sin(leaf.angle)
    const source = MUSEUM_PLANT_LEAF_DETAIL.positions
    for (let index = 0; index < source.length; index += 3) {
        const x = source[index] * leaf.width
        const y = source[index + 1] * leaf.length
        const z = source[index + 2] * leaf.length
        const liftedY = y * cosLift + z * sinLift
        const liftedZ = z * cosLift - y * sinLift
        vertices.push([
            leaf.position[0] + x * cosAngle + liftedZ * sinAngle,
            leaf.position[1] + liftedY,
            leaf.position[2] - x * sinAngle + liftedZ * cosAngle,
        ])
    }
    return vertices
}

// A sheaf of tall upright blades between the crown's stalks, and a few white
// spathes on long stems above it. All of it stands inside the crown's radius.
export const MUSEUM_PLANT_UPRIGHTS = Object.freeze(Array.from({ length: 9 }, (_, index) => {
    const angle = index * 2.4 + 0.4
    return Object.freeze({
        angle,
        roll: ((index * 7) % 5 - 2) * 0.12,
        lift: 0.86 + ((index * 3) % 4) * 0.1,
        length: 0.66 + ((index * 5) % 4) * 0.06,
        width: 0.62,
        position: [Math.sin(angle) * 0.05, MUSEUM_PLANT_FORM.soilY + 0.02, Math.cos(angle) * 0.05],
    })
}))
export const MUSEUM_PLANT_FLOWERS = Object.freeze([[0.5, 0.17, 1.42], [2.7, 0.2, 1.3], [4.6, 0.13, 1.52]].map(([angle, out, height]) => Object.freeze({
    angle,
    roll: 0.25,
    lift: 0.95,
    length: 0.2,
    width: 0.42,
    position: [Math.sin(angle) * out, height, Math.cos(angle) * out],
    stemStart: [Math.sin(angle) * 0.03, MUSEUM_PLANT_FORM.soilY, Math.cos(angle) * 0.03],
})))

// A parlour palm's frond in a unit frame like the blade's (root at the origin,
// reaching out along z): a stalk that rises, then bows over, with paired
// leaflets hanging from it, folded along their middles.
export const MUSEUM_PALM_REACH = 0.545
export function createMuseumPalmFrond(pairs = 13) {
    const positions = []
    const colors = []
    const indices = []
    const spine = t => [0, 1.02 * t - 0.52 * t ** 2.7, MUSEUM_PALM_REACH * t ** 1.55]
    const push = (point, shade) => {
        positions.push(...point)
        colors.push(shade * 0.96, shade, shade * 0.8)
        return positions.length / 3 - 1
    }
    // The stalk: a thin ribbon creased along its length.
    const steps = 6
    for (let step = 0; step <= steps; step += 1) {
        const t = step / steps
        const [, y, z] = spine(t)
        const half = 0.0085 * (1 - t * 0.75)
        push([-half, y - half * 0.7, z], 0.72)
        push([0, y, z], 0.95)
        push([half, y - half * 0.7, z], 0.72)
        if (!step) continue
        const a = (step - 1) * 3
        indices.push(a, a + 1, a + 4, a, a + 4, a + 3, a + 1, a + 2, a + 5, a + 1, a + 5, a + 4)
    }
    for (let pair = 0; pair < pairs; pair += 1) {
        const t = 0.26 + 0.74 * (pair + 0.5) / pairs
        const [, y, z] = spine(t)
        const next = spine(Math.min(1, t + 0.03))
        const along = Math.atan2(next[1] - y, next[2] - z)
        // Longest in the middle of the frond.
        const length = 0.27 * Math.sin(Math.PI * Math.min(0.97, 0.16 + (t - 0.26) * 1.08)) ** 0.75 + 0.03
        for (const side of [-1, 1]) {
            const sweep = 0.55 + 0.25 * t
            const droop = 0.32 + 0.5 * t
            const at = (reach, across, lift) => {
                const out = length * reach
                const forward = out * sweep * 0.75 + across
                return [side * out * 0.86, y + forward * Math.sin(along) - out * reach * droop + lift, Math.min(MUSEUM_PALM_REACH + 0.05, z + forward * Math.cos(along))]
            }
            const width = 0.021
            const shade = 0.8 + 0.2 * ((pair * 7) % 4) / 3
            const root = push([0, y, z], 0.62)
            const front = push(at(0.42, width, -0.006), shade * 0.86)
            const rib = push(at(0.45, 0, 0.006), shade * 1.12)
            const back = push(at(0.42, -width, -0.006), shade * 0.8)
            const tip = push(at(1, 0, 0), shade * 1.05)
            indices.push(root, front, rib, root, rib, back, front, tip, rib, rib, tip, back)
        }
    }
    return { positions, colors, indices }
}

// Fronds of a palm: tall ones opening from the middle, shorter outside.
export function museumPalmFronds(seed = 0) {
    return Array.from({ length: 13 }, (_, index) => {
        const outer = index >= 7
        const angle = index * 2.399 + seed * 1.3
        return {
            angle,
            roll: ((index * 5 + seed) % 5 - 2) * 0.05,
            lift: outer ? -0.2 - (index % 3) * 0.09 : 0.1 + (index % 3) * 0.13,
            length: outer ? 0.74 + (index % 2) * 0.08 : 1.06 + ((index * 3) % 4) * 0.07,
            width: 1.05,
            position: [Math.sin(angle) * 0.045, MUSEUM_PLANT_FORM.soilY + 0.01, Math.cos(angle) * 0.045],
        }
    })
}

// The furthest any frond reaches from its pot's middle (m, unscaled).
export function museumPalmRadius(seed = 0) {
    const { positions } = createMuseumPalmFrond()
    let most = 0
    for (const { angle, lift, length, width, position } of museumPalmFronds(seed)) {
        for (let index = 0; index < positions.length; index += 3) {
            const x = positions[index] * width
            const out = positions[index + 2] * length * Math.cos(lift) - positions[index + 1] * length * Math.sin(lift)
            most = Math.max(most, Math.hypot(position[0] + x * Math.cos(angle) + out * Math.sin(angle), position[2] - x * Math.sin(angle) + out * Math.cos(angle)))
        }
    }
    return most
}
