import * as THREE from 'three'

// The figures on the plinths, modelled as clay is: limbs, muscles and folds
// are simple solids melted into one another (a distance field), and the skin is
// drawn over the lot. Bronze is dark in its hollows and rubbed bright where it
// stands proud; marble gathers a little dust in its folds. Built once each, and
// ahead of time when the page is idle.

const V = THREE.Vector3
const mix = (a, b, t) => a + (b - a) * t
const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value))
const smooth = (low, high, value) => { const t = clamp((value - low) / (high - low)); return t * t * (3 - 2 * t) }

// A limb from one point to another, tapering; a rounded mass; and how they melt together.
const limb = (ax, ay, az, bx, by, bz, ra, rb = ra) => {
    const [dx, dy, dz] = [bx - ax, by - ay, bz - az]
    const long = dx * dx + dy * dy + dz * dz
    return (x, y, z) => {
        const t = clamp(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / long)
        return Math.hypot(x - ax - dx * t, y - ay - dy * t, z - az - dz * t) - mix(ra, rb, t)
    }
}
const mass = (cx, cy, cz, rx, ry = rx, rz = rx, lean = 0) => {
    const [c, s] = [Math.cos(lean), Math.sin(lean)]
    return (x, y, z) => {
        const [px, py, pz] = [(x - cx) * c + (y - cy) * s, (y - cy) * c - (x - cx) * s, z - cz]
        const near = Math.hypot(px / rx, py / ry, pz / rz)
        const slope = Math.hypot(px / (rx * rx), py / (ry * ry), pz / (rz * rz))
        return slope > 1e-6 ? near * (near - 1) / slope : -Math.min(rx, ry, rz)
    }
}
const block = (cx, cy, cz, hx, hy, hz, r = 0.006) => (x, y, z) => {
    const [qx, qy, qz] = [Math.abs(x - cx) - hx + r, Math.abs(y - cy) - hy + r, Math.abs(z - cz) - hz + r]
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r
}
const melt = (k, parts) => (x, y, z) => {
    let d = parts[0](x, y, z)
    for (let index = 1; index < parts.length; index += 1) {
        const e = parts[index](x, y, z)
        const h = Math.max(k - Math.abs(d - e), 0) / k
        d = Math.min(d, e) - h * h * k * 0.25
    }
    return d
}
const both = side => [-1, 1].map(side)
const mound = (rx, rz, height = 0.03) => mass(0, 0, 0, rx, height, rz)

const BRONZE = { surface: 'brass', roughness: 0.46, metalness: 0.74 }
const MARBLE = { surface: 'ceramic', roughness: 0.34, metalness: 0, finish: 'stone' }

// field(x, y, z): metres from the skin, y up from the plinth's block. `rods`
// are drawn as they are: too thin to melt.
const FIGURES = {
    // A dancer in arabesque.
    dancer: { ...BRONZE, scale: 1.12, shift: 0.05, box: [-0.4, 0, -0.27, 0.32, 0.8, 0.17], cell: 0.0155,
        field: melt(0.028, [
            melt(0.02, [limb(-0.015, 0.03, 0, -0.012, 0.09, 0, 0.012, 0.015), limb(-0.012, 0.09, 0, 0.004, 0.235, 0.002, 0.016, 0.026), limb(0.004, 0.235, 0.002, 0, 0.43, 0, 0.027, 0.043)]),
            melt(0.02, [limb(-0.01, 0.45, 0, -0.17, 0.535, -0.01, 0.043, 0.026), limb(-0.17, 0.535, -0.01, -0.315, 0.615, -0.012, 0.026, 0.014), limb(-0.315, 0.615, -0.012, -0.375, 0.632, -0.012, 0.013, 0.007)]),
            mass(0, 0.45, 0, 0.05, 0.048, 0.05), limb(0.004, 0.47, 0, 0.034, 0.56, 0, 0.037, 0.034), mass(0.05, 0.605, 0, 0.042, 0.055, 0.052, 0.25), limb(0.06, 0.65, 0, 0.076, 0.7, 0, 0.018, 0.016),
            melt(0.012, [limb(0.055, 0.64, 0.045, 0.165, 0.69, 0.06, 0.019, 0.014), limb(0.165, 0.69, 0.06, 0.28, 0.745, 0.05, 0.014, 0.007)]),
            melt(0.012, [limb(0.045, 0.64, -0.045, -0.02, 0.655, -0.15, 0.019, 0.014), limb(-0.02, 0.655, -0.15, -0.075, 0.7, -0.24, 0.014, 0.007)]),
            melt(0.012, [mass(0.09, 0.738, 0, 0.031, 0.038, 0.029, -0.15), mass(0.054, 0.755, 0, 0.019), mass(0.117, 0.73, 0, 0.012, 0.008, 0.008)]),
            (x, y, z) => {
                const [px, pz] = [x + 0.012, z]
                const r = Math.hypot(px, pz)
                const wave = 0.012 * Math.sin(Math.atan2(pz, px) * 11) * clamp(r / 0.15)
                return Math.max(Math.abs(y - 0.462 - px * -0.32 + r * 0.16 - wave) - 0.009, r - 0.152) * 0.7
            },
            mound(0.12, 0.1, 0.026),
        ]) },
    // An owl on a broken bough, looking straight at you.
    owl: { ...MARBLE, scale: 1.2, box: [-0.24, -0.01, -0.19, 0.24, 0.79, 0.19], cell: 0.0152,
        field: (() => {
            const body = melt(0.05, [mass(0, 0.335, -0.005, 0.142, 0.235, 0.118), mass(0, 0.565, 0.005, 0.138, 0.112, 0.108), ...both(side => limb(side * 0.075, 0.64, 0.03, side * 0.122, 0.745, 0.012, 0.034, 0.006))])
            const wings = both(side => mass(side * 0.132, 0.345, -0.022, 0.046, 0.205, 0.098))
            const tail = block(0, 0.1, -0.095, 0.055, 0.1, 0.018)
            const eyes = both(side => mass(side * 0.056, 0.578, 0.098, 0.0245))
            const beak = melt(0.012, [limb(0, 0.567, 0.108, 0, 0.535, 0.142, 0.017, 0.012), limb(0, 0.535, 0.142, 0, 0.502, 0.133, 0.011, 0.003)])
            const toes = melt(0.008, both(side => [-0.024, 0, 0.024].map(spread => limb(side * 0.052 + spread * 0.5, 0.12, 0.05, side * 0.052 + spread, 0.075, 0.108, 0.013, 0.008))).flat())
            const bough = melt(0.03, [limb(-0.225, 0.045, 0.02, 0.215, 0.06, 0.02, 0.046, 0.038), limb(0.1, 0.055, 0.02, 0.17, 0.135, -0.03, 0.022, 0.012), mass(0, 0, 0, 0.13, 0.024, 0.11)])
            return (x, y, z) => {
                let d = body(x, y, z)
                // Feathers: small and round down the breast, long and lapped on the wings.
                const breast = smooth(0.02, 0.09, z) * smooth(0.49, 0.44, y) * smooth(0.13, 0.17, y)
                if (breast > 0) { const row = y * 27; const shift = Math.floor(row) % 2 ? 0.5 : 0; d -= 0.0075 * breast * (1 - (row - Math.floor(row))) * Math.abs(Math.cos((x * 23 + shift) * Math.PI)) }
                for (const wing of wings) { const w = wing(x, y, z); const row = y * 15 + Math.abs(z) * 5; d = Math.min(d, w - 0.008 * (1 - (row - Math.floor(row)))) }
                // Each eye in a dish of feathers, ringed by a ridge.
                if (z > 0.02) for (const side of [-1, 1]) {
                    const [ex, ey] = [x - side * 0.058, y - 0.574]
                    const r = Math.hypot(ex, ey)
                    d += 0.014 * smooth(0.062, 0.03, r) - 0.009 * Math.exp(-(((r - 0.068) / 0.011) ** 2)) + 0.0016 * Math.sin(Math.atan2(ey, ex) * 18) * smooth(0.024, 0.034, r) * smooth(0.066, 0.056, r)
                }
                return Math.min(d, eyes[0](x, y, z), eyes[1](x, y, z), beak(x, y, z), tail(x, y, z) + 0.004 * Math.sin(x * 150), toes(x, y, z), bough(x, y, z) + 0.004 * Math.sin(y * 90 + z * 110 + 3 * Math.sin(x * 21)))
            }
        })() },
    // A hare sitting up, ears high, listening.
    hare: { ...BRONZE, scale: 1.12, box: [-0.16, 0, -0.2, 0.16, 0.82, 0.21], cell: 0.0155,
        field: melt(0.03, [
            mass(0, 0.19, -0.035, 0.092, 0.175, 0.105), mass(0, 0.31, 0.01, 0.07, 0.105, 0.066), limb(0, 0.36, 0.015, 0, 0.45, 0.03, 0.05, 0.042),
            ...both(side => mass(side * 0.075, 0.115, -0.01, 0.046, 0.1, 0.09)), ...both(side => limb(side * 0.076, 0.03, -0.03, side * 0.082, 0.024, 0.14, 0.024, 0.019)),
            ...both(side => melt(0.01, [limb(side * 0.048, 0.33, 0.055, side * 0.05, 0.24, 0.115, 0.023, 0.016), limb(side * 0.05, 0.24, 0.115, side * 0.03, 0.225, 0.165, 0.015, 0.012)])),
            melt(0.018, [mass(0, 0.5, 0.045, 0.046, 0.05, 0.062), mass(0, 0.483, 0.105, 0.027, 0.026, 0.034), ...both(side => mass(side * 0.026, 0.478, 0.098, 0.018, 0.018, 0.02)), ...both(side => mass(side * 0.041, 0.516, 0.066, 0.01, 0.011, 0.012))]),
            ...both(side => melt(0.01, [limb(side * 0.022, 0.535, 0.02, side * 0.045, 0.66, -0.015, 0.012, 0.021), limb(side * 0.045, 0.66, -0.015, side * 0.056, 0.79, -0.045, 0.021, 0.007)])),
            mass(0, 0.085, -0.145, 0.034), mound(0.14, 0.17, 0.024),
        ]) },
    // The photographer, head under the cloth, one hand up to the lens.
    photographer: { ...BRONZE, scale: 1.3, shift: -0.05, box: [-0.25, 0, -0.14, 0.33, 0.68, 0.16], cell: 0.0145,
        rods: [[0.155, 0.51, 0, 0.27, 0.01, 0.1, 0.0065], [0.155, 0.51, 0, 0.27, 0.01, -0.1, 0.0065], [0.15, 0.51, 0, 0.055, 0.01, 0.02, 0.0065]],
        field: (() => {
            const man = melt(0.03, [
                limb(-0.17, 0.035, 0.045, -0.155, 0.21, 0.045, 0.021, 0.029), limb(-0.155, 0.21, 0.045, -0.13, 0.38, 0.03, 0.03, 0.042), limb(-0.06, 0.035, -0.045, -0.075, 0.215, -0.045, 0.021, 0.029), limb(-0.075, 0.215, -0.045, -0.12, 0.38, -0.028, 0.03, 0.042),
                limb(-0.17, 0.018, 0.045, -0.115, 0.014, 0.052, 0.019, 0.013), limb(-0.06, 0.018, -0.045, -0.005, 0.014, -0.045, 0.019, 0.013),
                mass(-0.13, 0.4, 0, 0.056, 0.06, 0.058), limb(-0.12, 0.43, 0, -0.03, 0.56, 0, 0.055, 0.056), mass(-0.155, 0.33, 0, 0.045, 0.1, 0.062, 0.2),
                melt(0.012, [limb(-0.03, 0.555, 0.06, 0.0, 0.46, 0.1, 0.027, 0.021), limb(0.0, 0.46, 0.1, 0.15, 0.51, 0.075, 0.02, 0.013), mass(0.165, 0.518, 0.07, 0.016)]),
            ])
            const camera = Math.min
            const box = block(0.15, 0.565, 0, 0.022, 0.056, 0.05)
            const front = block(0.232, 0.56, 0, 0.007, 0.038, 0.035)
            const bellows = (x, y, z) => Math.max(Math.abs(y - 0.562), Math.abs(z)) - mix(0.046, 0.03, clamp((x - 0.17) / 0.055)) - 0.004 * Math.sin(x * 420)
            const lens = melt(0.004, [limb(0.235, 0.56, 0, 0.268, 0.56, 0, 0.018), limb(0.264, 0.56, 0, 0.276, 0.56, 0, 0.023)])
            // The cloth: thrown over his head and the back of the camera, hanging in folds.
            const cloth = melt(0.05, [mass(0.03, 0.605, 0, 0.055, 0.056, 0.055), limb(0.03, 0.61, 0, 0.13, 0.61, 0, 0.055, 0.06), limb(0.0, 0.58, 0.045, 0.06, 0.45, 0.066, 0.03, 0.02), limb(0.0, 0.58, -0.045, 0.06, 0.45, -0.066, 0.03, 0.02), limb(-0.03, 0.59, 0, -0.075, 0.5, 0, 0.045, 0.03)])
            return (x, y, z) => camera(man(x, y, z), box(x, y, z), front(x, y, z), lens(x, y, z), Math.max(bellows(x, y, z), 0.17 - x, x - 0.228) * 0.8, cloth(x, y, z) + 0.0055 * Math.sin(x * 74 + z * 60 + y * 20), mass(0.03, 0, 0, 0.27, 0.022, 0.125)(x, y, z))
        })() },
    // A nautilus shell on its edge, its mouth open to the light.
    nautilus: { ...MARBLE, scale: 1.52, shift: -0.06, box: [-0.22, 0, -0.14, 0.34, 0.62, 0.14], cell: 0.0135,
        field: (() => {
            const [grow, end] = [0.176, 13.4]
            const stand = melt(0.03, [mass(0.02, 0, 0, 0.13, 0.024, 0.1), limb(0.0, 0.0, 0, 0.0, 0.09, 0, 0.04, 0.03)])
            const [cx, cy] = [0, 0.285]
            // Its tube winds outward, each turn lying in the groove of the last.
            const whorls = (px, py, z, inset) => {
                const [r, angle] = [Math.hypot(px, py), Math.atan2(py, px)]
                let d = 1
                for (let turn = angle; turn < end + 0.5; turn += Math.PI * 2) {
                    const at = Math.min(turn, end)
                    const middle = 0.0197 * Math.exp(grow * at)
                    const off = turn > end ? (turn - end) * r : 0
                    d = Math.min(d, Math.hypot(r - middle, z * 1.12, off) - middle * (0.565 + 0.014 * Math.sin(at * 17)) + inset)
                }
                return d
            }
            return (x, y, z) => {
                const [px, py] = [x - cx, y - cy]
                const shell = whorls(px, py, z, 0)
                // The mouth, hollowed out a hand's breadth in.
                const [mx, my] = [Math.cos(end) * 0.0197 * Math.exp(grow * end), Math.sin(end) * 0.0197 * Math.exp(grow * end)]
                const mouth = melt(0.03, [mass(mx, my, 0, 0.086, 0.086, 0.076), mass(mx - Math.sin(end) * 0.08, my + Math.cos(end) * 0.08, 0, 0.104, 0.104, 0.094)])(px, py, z)
                return Math.min(Math.max(shell, -mouth), stand(x, y, z))
            }
        })() },
    // A heron among reeds, on one leg.
    heron: { ...BRONZE, scale: 1.14, shift: -0.01, box: [-0.33, 0, -0.13, 0.34, 0.84, 0.13], cell: 0.0155,
        rods: [[-0.01, 0.02, 0.01, 0.012, 0.2, 0.01, 0.0065], [0.012, 0.2, 0.01, -0.02, 0.4, 0.01, 0.0075], [-0.01, 0.4, -0.02, 0.065, 0.27, -0.02, 0.0075], [0.065, 0.27, -0.02, -0.02, 0.22, -0.02, 0.0055], [0.165, 0.782, 0, 0.325, 0.762, 0, 0.0095], [0.105, 0.797, 0, 0.0, 0.822, 0, 0.0045],
            [-0.16, 0.01, 0.05, -0.2, 0.52, 0.06, 0.005], [-0.12, 0.01, -0.06, -0.09, 0.44, -0.075, 0.005], [0.15, 0.01, 0.05, 0.21, 0.42, 0.055, 0.005], [-0.2, 0.52, 0.06, -0.206, 0.61, 0.061, 0.014], [-0.09, 0.44, -0.075, -0.085, 0.52, -0.077, 0.014], [0.21, 0.42, 0.055, 0.222, 0.5, 0.056, 0.014]],
        field: melt(0.024, [
            (x, y, z) => mass(-0.05, 0.47, 0, 0.16, 0.072, 0.066, 0.42)(x, y, z) + 0.0045 * Math.sin((x * 1.3 - y * 0.4) * 95) * smooth(0.06, -0.1, x), limb(-0.15, 0.41, 0, -0.29, 0.335, 0, 0.032, 0.008),
            limb(0.06, 0.53, 0, 0.135, 0.585, 0, 0.044, 0.026), limb(0.135, 0.585, 0, 0.075, 0.685, 0, 0.024, 0.018), limb(0.075, 0.685, 0, 0.115, 0.765, 0, 0.018, 0.015), mass(0.135, 0.785, 0, 0.038, 0.02, 0.018, -0.05),
            limb(-0.02, 0.42, 0.01, -0.02, 0.38, 0.01, 0.026, 0.013), mound(0.24, 0.11, 0.026),
        ]) },
}
export const MUSEUM_FIGURES = Object.freeze(Object.fromEntries(Object.entries(FIGURES).map(([name, { surface, roughness, metalness, finish }]) => [name, Object.freeze({ surface, roughness, metalness, ...(finish && { finish }) })])))

// The skin over a distance field (surface nets): a point in every cell the skin
// passes through, joined to its neighbours, with the field's own normals.
function skin(field, [x0, y0, z0, x1, y1, z1], cell) {
    const [nx, ny, nz] = [[x0, x1], [y0, y1], [z0, z1]].map(([low, high]) => Math.ceil((high - low) / cell) + 4)
    const origin = [x0 - cell * 1.5, y0 - cell * 1.5, z0 - cell * 1.5]
    const values = new Float32Array(nx * ny * nz)
    const at = (i, j, k) => i + nx * (j + ny * k)
    // Most of the block is nowhere near the skin: ask once per lump of it, and only look closer where it could be.
    const LUMP = 4
    for (let kk = 0; kk < nz; kk += LUMP) for (let jj = 0; jj < ny; jj += LUMP) for (let ii = 0; ii < nx; ii += LUMP) {
        const middle = field(origin[0] + (ii + 1.5) * cell, origin[1] + (jj + 1.5) * cell, origin[2] + (kk + 1.5) * cell)
        const far = Math.abs(middle) > cell * 2.7 + 0.022
        for (let k = kk; k < Math.min(nz, kk + LUMP); k += 1) for (let j = jj; j < Math.min(ny, jj + LUMP); j += 1) for (let i = ii; i < Math.min(nx, ii + LUMP); i += 1) {
            values[at(i, j, k)] = far ? middle : field(origin[0] + i * cell, origin[1] + j * cell, origin[2] + k * cell)
        }
    }
    const cells = new Int32Array(nx * ny * nz).fill(-1)
    const points = []
    for (let k = 0; k < nz - 1; k += 1) for (let j = 0; j < ny - 1; j += 1) for (let i = 0; i < nx - 1; i += 1) {
        let [count, sx, sy, sz] = [0, 0, 0, 0]
        for (let axis = 0; axis < 3; axis += 1) for (let edge = 0; edge < 4; edge += 1) {
            const [u, v] = [edge & 1, edge >> 1]
            const from = axis === 0 ? [0, u, v] : axis === 1 ? [u, 0, v] : [u, v, 0]
            const a = values[at(i + from[0], j + from[1], k + from[2])]
            const to = [...from]
            to[axis] = 1
            const b = values[at(i + to[0], j + to[1], k + to[2])]
            if ((a < 0) === (b < 0)) continue
            const t = a / (a - b)
            sx += i + from[0] + (axis === 0 ? t : 0); sy += j + from[1] + (axis === 1 ? t : 0); sz += k + from[2] + (axis === 2 ? t : 0)
            count += 1
        }
        if (!count) continue
        cells[at(i, j, k)] = points.length
        points.push([origin[0] + sx / count * cell, origin[1] + sy / count * cell, origin[2] + sz / count * cell])
    }
    const faces = []
    for (let k = 1; k < nz - 1; k += 1) for (let j = 1; j < ny - 1; j += 1) for (let i = 1; i < nx - 1; i += 1) {
        const inside = values[at(i, j, k)] < 0
        for (let axis = 0; axis < 3; axis += 1) {
            const next = values[at(i + (axis === 0), j + (axis === 1), k + (axis === 2))] < 0
            if (inside === next) continue
            const back = (a, b) => (axis === 0 ? cells[at(i, j - a, k - b)] : axis === 1 ? cells[at(i - b, j, k - a)] : cells[at(i - a, j - b, k)])
            const quad = [back(1, 1), back(0, 1), back(0, 0), back(1, 0)]
            if (quad.some(index => index < 0)) continue
            const [a, b, c, d] = inside ? quad : [...quad].reverse()
            faces.push(a, b, c, a, c, d)
        }
    }
    return { points, faces }
}

const TONES = {
    brass: { hollow: [0.055, 0.075, 0.05], body: [0.30, 0.17, 0.075], proud: [1.55, 0.92, 0.38] },
    ceramic: { hollow: [0.46, 0.38, 0.29], body: [0.90, 0.86, 0.78], proud: [1.12, 1.09, 1.02] },
}
export function createMuseumFigure(name, plain = false) {
    const { field, box, cell, scale, shift = 0, rods = [], surface } = FIGURES[name]
    const { points, faces } = skin(field, box, cell * (plain ? 3.2 : 1))
    const { hollow, body, proud } = TONES[surface]
    const dressed = points.map(([x, y, z]) => {
        const e = 0.004
        const normal = new V(field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)).normalize()
        // How open it is to the room, and how little there is behind it.
        const open = clamp(field(x + normal.x * 0.04, y + normal.y * 0.04, z + normal.z * 0.04) / 0.04)
        const thin = 1 - clamp(-field(x - normal.x * 0.022, y - normal.y * 0.022, z - normal.z * 0.022) / 0.022)
        const rubbed = smooth(0.12, 0.62, thin) * open * (0.65 + 0.35 * clamp(normal.y + 0.6))
        const shade = smooth(0.25, 1, open)
        return { at: new V(x * scale + shift, y * scale, z * scale), normal, tone: hollow.map((value, axis) => mix(mix(value, body[axis], shade), proud[axis], rubbed * 0.62)) }
    })
    const [positions, normals, tones] = [[], [], []]
    for (const index of faces) {
        const { at, normal, tone } = dressed[index]
        positions.push(at.x, at.y, at.z)
        normals.push(normal.x, normal.y, normal.z)
        tones.push(...tone)
    }
    for (const [ax, ay, az, bx, by, bz, r] of rods) {
        const [a, b] = [new V(ax * scale + shift, ay * scale, az * scale), new V(bx * scale + shift, by * scale, bz * scale)]
        const rod = new THREE.CylinderGeometry(r * scale * 0.8, r * scale, a.distanceTo(b), plain ? 3 : 6, 1).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), b.clone().sub(a).normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2).toNonIndexed()
        positions.push(...rod.getAttribute('position').array)
        normals.push(...rod.getAttribute('normal').array)
        for (let index = 0; index < rod.getAttribute('position').count; index += 1) tones.push(...body.map((value, axis) => mix(value, proud[axis], 0.35)))
        rod.dispose()
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2))
    geometry.setAttribute('tone', new THREE.Float32BufferAttribute(tones, 3))
    return geometry
}
