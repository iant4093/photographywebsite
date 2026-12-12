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
