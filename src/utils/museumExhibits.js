// Photography exhibits for the category rooms and album bays: a glazed
// camera vitrine, a large-format field camera on its tripod and a small
// framed print on an easel. They are plain part lists in a display's local
// frame (front = +z), merged into the same three wood, brass and ceramic
// batches as every other display, so they add no draw calls or programs.

// A stable per-room or per-album stream: the same room is always dressed
// the same way, but neighbouring rooms differ.
export function museumExhibitRandom(id) {
    let state = 2166136261
    for (const char of String(id)) state = Math.imul(state ^ char.charCodeAt(0), 16777619)
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        return state / 4294967296
    }
}

// Collision footprints, [width, height, depth] along the local axes.
export const MUSEUM_EXHIBIT_SIZES = Object.freeze({
    'camera-case': [1.24, 1.32, 0.66],
    'field-camera': [0.96, 1.76, 0.96],
    'print-easel': [0.8, 1.84, 0.9],
    sculpture: [0.82, 2.23, 0.70],
})

// The vitrine's glass box, local to the display, for the glazing batch.
export const MUSEUM_VITRINE_GLASS = Object.freeze({ position: [0, 1.106, 0], size: [1.102, 0.376, 0.542] })

// The axis-aligned half extents of a footprint turned by `yaw`.
export function museumExhibitExtents(kind, yaw) {
    const [width, , depth] = MUSEUM_EXHIBIT_SIZES[kind]
    const cos = Math.abs(Math.cos(yaw))
    const sin = Math.abs(Math.sin(yaw))
    return [(cos * width + sin * depth) / 2, (sin * width + cos * depth) / 2]
}

const paper = { roughness: 0.9, metalness: 0, finish: 'paper' }
const cloth = { roughness: 0.88, metalness: 0, finish: 'cloth' }
const leather = { roughness: 0.74, metalness: 0, fineShade: 'underface', finish: 'leather' }
const chrome = { roughness: 0.26, metalness: 0.86, finish: 'nickel' }
const lensGlass = { roughness: 0.08, metalness: 0.1, finish: 'none' }
// Velvets to show brass, chrome and black leather against.
const FELTS = ['#17493c', '#5e1524', '#1c3566', '#43204c']
const velvet = { roughness: 0.96, metalness: 0, finish: 'none' }
const CHROME = '#c6c2b8'
const BLACK = '#262220'
// How much brighter a vitrine's own lamp makes what stands in it.
const CASE_LIGHT = 2.7

// `place(position, size, color, surface, shape, rotation, properties)` in the
// display's local frame, as museumGalleryDisplayParts provides it.
export function museumExhibitParts(display, place) {
    const variant = display.variant || 0
    // A box spanning two local points, its long axis along local z.
    const beam = (a, b, width, depth, color, surface = 'wood', properties = {}) => {
        const dx = b[0] - a[0]
        const dy = b[1] - a[1]
        const dz = b[2] - a[2]
        place(a.map((value, axis) => (value + b[axis]) / 2), [width, depth, Math.hypot(dx, dy, dz)], color, surface, 'box',
            [-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0], properties)
    }
    const lerp = (a, b, t) => a.map((value, axis) => value + (b[axis] - value) * t)
    // A small object turned by `angle` about its own base point; `lit` under a case lamp.
    const object = (ox, oy, oz, angle, scale = 1, lit = 1) => (position, size, color, surface = 'ceramic', shape = 'box', rotation = [0, 0, 0], properties = {}) => {
        const [x, y, z] = position.map(value => value * scale)
        place([ox + x * Math.cos(angle) + z * Math.sin(angle), oy + y, oz - x * Math.sin(angle) + z * Math.cos(angle)],
            size.map(value => value * scale), color, surface, shape, [rotation[0], rotation[1] + angle, rotation[2]], { ...properties, lit })
    }

    if (display.kind === 'camera-case') {
        const felt = FELTS[variant % FELTS.length]
        // A walnut cabinet with fielded panels, a moulded cap and a brass
        // bead carries a felt-lined glazed case.
        place([0, 0.05, 0], [1.2, 0.1, 0.62], '#8a6a50', 'wood', 'chamfer', [0, 0, 0], { fineShade: 'underface' })
        place([0, 0.47, 0], [1.12, 0.76, 0.54], '#b08e70', 'wood', 'box', [0, 0, 0], { fineShade: 'joint' })
        for (const z of [-1, 1]) for (const x of [-0.272, 0.272]) {
            place([x, 0.48, z * 0.276], [0.46, 0.5, 0.012], '#c6a383', 'wood', 'box', [0, 0, 0], { fineShade: 'joint' })
        }
        for (const x of [-1, 1]) place([x * 0.566, 0.48, 0], [0.012, 0.5, 0.4], '#c6a383', 'wood', 'box', [0, 0, 0], { fineShade: 'joint' })
        place([0, 0.846, 0], [1.15, 0.012, 0.57], '#a98a55', 'brass')
        place([0, 0.876, 0], [1.22, 0.048, 0.64], '#c4a283', 'wood', 'chamfer', [0, 0, 0], { fineShade: 'underface' })
        place([0, 0.901, 0], [1.1, 0.034, 0.54], felt, 'ceramic', 'drape', [0, 0, 0], { ...velvet, lit: CASE_LIGHT * 1.35 })
        const [gx, gz] = [0.56, 0.28]
        const [bottom, top] = [0.912, 1.3]
        for (const x of [-gx, gx]) for (const z of [-gz, gz]) place([x, (bottom + top) / 2, z], [0.018, top - bottom, 0.018], '#b0925a', 'brass')
        for (const z of [-gz, gz]) place([0, top, z], [2 * gx + 0.018, 0.018, 0.018], '#b0925a', 'brass')
        for (const x of [-gx, gx]) place([x, top, 0], [0.018, 0.018, 2 * gz - 0.018], '#b0925a', 'brass')
        // Each piece on a stand of its own, the middle one highest; the ends are
        // black lacquer, so the pieces and their velvet carry the light.
        place([0, 0.944, -0.04], [0.35, 0.07, 0.27], '#1a1513', 'ceramic', 'chamfer', [0, 0, 0], { roughness: 0.16, metalness: 0, finish: 'none', lit: CASE_LIGHT })
        place([0, 0.981, -0.04], [0.33, 0.006, 0.25], '#c9a765', 'brass', 'chamfer', [0, 0, 0], { lit: 1.4 })
        for (const x of [-0.355, 0.355]) place([x, 0.914, -0.02], [0.3, 0.02, 0.25], '#1a1513', 'ceramic', 'chamfer', [0, 0, 0], { roughness: 0.16, metalness: 0, finish: 'none', lit: CASE_LIGHT })
        // A slim brass lamp trough runs under the lid at the back, its warm
        // strip turned down on the pieces, which are toned to match: the cases
        // read as lit from inside without a light in the scene.
        place([0, top - 0.02, -gz + 0.034], [2 * gx - 0.06, 0.026, 0.036], '#c9a765', 'brass', 'chamfer')
        place([0, top - 0.0345, -gz + 0.036], [2 * gx - 0.1, 0.004, 0.022], '#ffe3b0', 'ceramic', 'box', [0, 0, 0], { roughness: 0.6, metalness: 0, finish: 'none', lit: 9 })
        // The big bellows camera always takes the middle stand in every other case.
        const exhibits = [rangefinder, daguerreotype, lens, reflex, flashgun, boxCamera]
        const slots = [[-0.355, 0.925, -0.02, 0.30], [0, 0.985, -0.05, -0.12], [0.355, 0.925, -0.01, -0.36]]
        slots.forEach(([x, y, z, angle], index) => {
            // Shown well over life size, so they fill the case and read from the aisle.
            const draw = object(x, y, z, angle, 1.72, CASE_LIGHT)
            const piece = index === 1 && variant % 2 ? foldingCamera : exhibits[(variant + index * 2 + (index > 1 ? 1 : 0)) % exhibits.length]
            piece(draw)
            // A cream caption card in front of each piece.
            const card = object(x, 0.912, 0.222, 0, 1, CASE_LIGHT)
            card([0, 0.012, 0], [0.13, 0.004, 0.056], '#e6dcc6', 'ceramic', 'box', [0.38, 0, 0], paper)
            card([-0.012, 0.0158, -0.004], [0.08, 0.001, 0.005], '#4a4038', 'ceramic', 'box', [0.38, 0, 0], paper)
            card([-0.022, 0.011, 0.008], [0.06, 0.001, 0.003], '#8a7c68', 'ceramic', 'box', [0.38, 0, 0], paper)
        })
    } else if (display.kind === 'field-camera') {
        // A three-legged ash tripod with brass ferrules and leg clamps.
        const head = 1.2
        for (let leg = 0; leg < 3; leg += 1) {
            const angle = Math.PI + leg * Math.PI * 2 / 3
            const foot = [Math.sin(angle) * 0.4, 0.012, Math.cos(angle) * 0.4]
            const top = [Math.sin(angle) * 0.07, head - 0.02, Math.cos(angle) * 0.07]
            beam(foot, top, 0.042, 0.032, '#e8bd86', 'wood', { fineShade: 'joint' })
            beam(foot, lerp(foot, top, 0.07), 0.046, 0.036, '#cda75c', 'brass')
            beam(lerp(foot, top, 0.52), lerp(foot, top, 0.58), 0.05, 0.04, '#cda75c', 'brass')
        }
        place([0, head, 0], [0.11, 0.045, 0.11], '#b38a5e', 'wood', 'cylinder')
        place([0, head + 0.028, 0], [0.075, 0.012, 0.075], '#b09257', 'brass', 'cylinder')
        // The camera itself is shown a quarter over life size.
        // Scaled from the top of the brass head plate, where the bed sits.
        const pivot = head + 0.034
        const camera = (position, size, color, surface, shape, rotation, properties) => place(
            [position[0] * 1.25, pivot + (position[1] - pivot) * 1.25, position[2] * 1.25], size.map(value => value * 1.25), color, surface, shape, rotation, properties)
        // Bed, rear standard with ground glass, square leather bellows and a
        // brass lens on a black lens board.
        const bed = head + 0.049
        camera([0, bed, 0], [0.22, 0.03, 0.46], '#efc48c', 'wood', 'chamfer')
        for (const x of [-0.08, 0.08]) camera([x, bed + 0.019, 0], [0.012, 0.008, 0.44], '#b49757', 'brass')
        for (const x of [-0.12, 0.12]) camera([x, bed, 0.12], [0.018, 0.02, 0.018], '#b49757', 'brass', 'cylinder', [0, 0, Math.PI / 2])
        const rearY = bed + 0.165
        camera([0, rearY, -0.15], [0.27, 0.3, 0.035], '#f0c892', 'wood', 'chamfer', [0, 0, 0], { fineShade: 'joint' })
        camera([0, rearY, -0.1685], [0.21, 0.23, 0.003], '#a3a59d', 'ceramic', 'box', [0, 0, 0], { roughness: 0.55, metalness: 0 })
        for (const x of [-0.152, 0.152]) camera([x, rearY - 0.01, -0.15], [0.022, 0.32, 0.03], '#dcb07a', 'wood', 'box')
        const frontY = bed + 0.135
        for (const x of [-0.1, 0.1]) camera([x, frontY - 0.01, 0.15], [0.022, 0.23, 0.028], '#dcb07a', 'wood', 'box')
        camera([0, frontY, 0.15], [0.17, 0.17, 0.014], BLACK, 'ceramic', 'box', [0, 0, 0], leather)
        const pleats = 9
        for (let index = 0; index < pleats; index += 1) {
            const t = (index + 0.5) / pleats
            const size = (0.235 + (0.15 - 0.235) * t) * (index % 2 ? 0.94 : 1)
            camera([0, rearY + (frontY - rearY) * t, -0.13 + 0.27 * t], [size, size, 0.031], index % 2 ? '#6e2a26' : '#a5443a', 'ceramic', 'box', [0, 0, 0], leather)
        }
        for (const [z, radius, length, color, surface, properties] of [
            [0.183, 0.046, 0.052, '#e0b765', 'brass', {}],
            [0.214, 0.04, 0.012, BLACK, 'ceramic', leather],
            [0.221, 0.033, 0.004, '#1f3a3d', 'ceramic', lensGlass],
        ]) camera([0, frontY, z], [radius, length, radius], color, surface, 'cylinder', [Math.PI / 2, 0, 0], properties)
        // The dark-cloth hood is thrown back over the rear standard.
        camera([0, rearY + 0.165, -0.2], [0.3, 0.014, 0.17], '#1d1b1b', 'ceramic', 'box', [-0.35, 0, 0], cloth)
        camera([0, rearY + 0.03, -0.285], [0.3, 0.25, 0.014], '#1d1b1b', 'ceramic', 'box', [0.12, 0, 0], cloth)
    } else if (display.kind === 'print-easel') {
        // An A-frame studio easel leaning back, its tray carrying a matted
        // silver print. The print is opaque blocks: no texture or request.
        const crown = [0, 1.8, -0.12]
        const feet = [[-0.3, 0.012, 0.1], [0.3, 0.012, 0.1]]
        const tops = [[-0.05, 1.78, -0.12], [0.05, 1.78, -0.12]]
        feet.forEach((foot, index) => beam(foot, tops[index], 0.042, 0.03, '#b88f64', 'wood', { fineShade: 'joint' }))
        beam([0, 0.012, -0.4], [0, 1.6, -0.135], 0.036, 0.028, '#a87f55', 'wood')
        place(crown.map((value, axis) => axis === 1 ? value - 0.03 : value), [0.16, 0.05, 0.04], '#b88f64', 'wood', 'chamfer')
        const brace = 0.28 / 1.78
        beam(lerp(feet[0], tops[0], brace), lerp(feet[1], tops[1], brace), 0.03, 0.022, '#a87f55', 'wood')
        const ledgeY = 0.86
        const ledgeT = ledgeY / 1.78
        const ledgeZ = 0.1 - 0.22 * ledgeT
        place([0, ledgeY, ledgeZ + 0.045], [0.78, 0.03, 0.1], '#b88f64', 'wood', 'chamfer', [0, 0, 0], { fineShade: 'underface' })
        place([0, ledgeY + 0.027, ledgeZ + 0.088], [0.78, 0.025, 0.012], '#b88f64', 'wood', 'box')
        place([0, ledgeY - 0.008, ledgeZ + 0.096], [0.12, 0.022, 0.003], '#b39457', 'brass')
        const tilt = Math.atan2(0.22, 1.78)
        const origin = [0, ledgeY + 0.015, ledgeZ + 0.04]
        const print = (x, v, w, size, color, surface = 'ceramic', properties = paper, roll = 0) => {
            place([origin[0] + x, origin[1] + v * Math.cos(tilt) + w * Math.sin(tilt), origin[2] - v * Math.sin(tilt) + w * Math.cos(tilt)],
                size, color, surface, 'box', [-tilt, 0, roll], properties)
        }
        const portrait = variant % 3 === 2
        const [width, height] = portrait ? [0.52, 0.68] : [0.74, 0.56]
        const frame = variant % 2 ? '#2c2622' : '#a08453'
        const frameSurface = variant % 2 ? 'wood' : 'brass'
        for (const side of [-1, 1]) {
            print(0, height / 2 + side * (height / 2 - 0.022), 0, [width, 0.044, 0.03], frame, frameSurface, {})
            print(side * (width / 2 - 0.022), height / 2, 0, [0.044, height - 0.088, 0.03], frame, frameSurface, {})
        }
        print(0, height / 2, 0.006, [width - 0.088, height - 0.088, 0.006], '#e2d9c6')
        const [pw, ph] = [width - 0.2, height - 0.2]
        const tone = variant % 4 === 3 ? ['#d1bea0', '#a48f72', '#6e5d49', '#3d3229'] : ['#d6d6d1', '#a5a6a2', '#6c6d6a', '#323331']
        const photo = (x, v, size, color, roll = 0) => print(x, height / 2 + v, 0.0105, size, color, 'ceramic', paper, roll)
        photo(0, 0, [pw, ph, 0.002], tone[0])
        if (portrait) {
            // A head-and-shoulders study against a dark backdrop.
            photo(0, 0, [pw - 0.002, ph - 0.002, 0.003], tone[3])
            photo(0, -ph * 0.34, [pw * 0.72, ph * 0.3, 0.004], tone[2])
            photo(0, ph * 0.06, [pw * 0.3, ph * 0.36, 0.004], tone[1])
            photo(-pw * 0.03, ph * 0.1, [pw * 0.14, ph * 0.2, 0.0045], tone[0])
        } else if (variant % 2) {
            // Seascape: pale sky, a hard horizon and a glinting sea.
            photo(0, ph * 0.18, [pw, ph * 0.62, 0.003], tone[1])
            photo(0, ph * 0.34, [pw, ph * 0.28, 0.0035], tone[0])
            photo(0, -ph * 0.3, [pw, ph * 0.38, 0.003], tone[2])
            photo(pw * 0.12, -ph * 0.22, [pw * 0.18, ph * 0.035, 0.0035], tone[0])
            photo(pw * 0.08, -ph * 0.32, [pw * 0.1, ph * 0.025, 0.0035], tone[1])
            photo(0, -ph * 0.105, [pw, 0.004, 0.0035], tone[3])
        } else {
            // Mountains: two peaks (squares turned on end, their lower halves
            // under the valley floor) against a pale sky.
            const diamond = Math.PI / 4
            photo(0, ph * 0.19, [pw, ph * 0.62, 0.003], tone[0])
            photo(pw * 0.1, -ph * 0.12, [ph * 0.42, ph * 0.42, 0.0035], tone[1], diamond)
            photo(-pw * 0.2, -ph * 0.12, [ph * 0.3, ph * 0.3, 0.004], tone[2], diamond)
            photo(0, -ph * 0.31, [pw, ph * 0.38, 0.0045], tone[3])
            photo(pw * 0.18, -ph * 0.2, [pw * 0.3, ph * 0.03, 0.005], tone[2])
        }
    }
}

// Vintage cameras for the vitrine, built on its felt deck at `draw`'s origin.
function rangefinder(draw) {
    draw([0, 0.004, 0], [0.152, 0.008, 0.038], CHROME, 'brass', 'chamfer', [0, 0, 0], chrome)
    draw([0, 0.041, 0], [0.15, 0.066, 0.036], BLACK, 'ceramic', 'box', [0, 0, 0], leather)
    draw([0, 0.083, 0], [0.152, 0.018, 0.038], CHROME, 'brass', 'chamfer', [0, 0, 0], chrome)
    for (const x of [-0.052, 0.047]) draw([x, 0.083, 0.0195], [0.018, 0.011, 0.002], '#30383a', 'ceramic', 'box', [0, 0, 0], lensGlass)
    draw([0.045, 0.096, 0], [0.012, 0.008, 0.012], CHROME, 'brass', 'cylinder', [0, 0, 0], chrome)
    for (const [z, radius, length, color, properties] of [
        [0.034, 0.022, 0.032, CHROME, chrome],
        [0.042, 0.024, 0.01, BLACK, leather],
        [0.0505, 0.016, 0.003, '#1f3a3d', lensGlass],
    ]) draw([0, 0.04, z], [radius, length, radius], color, color === CHROME ? 'brass' : 'ceramic', 'cylinder', [Math.PI / 2, 0, 0], properties)
    rangefinderTop(draw)
}

// Knurled dials, a lever, an accessory shoe and strap lugs.
function rangefinderTop(draw) {
    draw([-0.05, 0.096, 0], [0.0125, 0.009, 0.0125], CHROME, 'brass', 'cylinder', [0, 0, 0], chrome)
    draw([-0.05, 0.1015, 0], [0.005, 0.004, 0.005], '#8c2f28', 'ceramic', 'cylinder', [0, 0, 0], { roughness: 0.4, metalness: 0, finish: 'none' })
    draw([0.022, 0.0955, 0], [0.0085, 0.008, 0.0085], CHROME, 'brass', 'cylinder', [0, 0, 0], chrome)
    draw([0, 0.0935, -0.002], [0.02, 0.003, 0.02], '#7d786d', 'brass', 'box', [0, 0, 0], chrome)
    for (const side of [-1, 1]) draw([side * 0.078, 0.066, 0], [0.007, 0.007, 0.03], CHROME, 'brass', 'lens-ring', [0, Math.PI / 2, 0], chrome)
    for (const x of [-0.074, 0.074]) draw([x, 0.041, 0.0182], [0.002, 0.066, 0.001], '#9b958a', 'brass', 'box', [0, 0, 0], chrome)
    draw([0, 0.04, 0.0508], [0.0205, 0.0205, 0.02], CHROME, 'brass', 'lens-ring', [0, 0, 0], chrome)
}

function reflex(draw) {
    // A twin-lens reflex: two stacked lenses and a folding chrome hood.
    draw([0, 0.065, 0], [0.084, 0.13, 0.084], BLACK, 'ceramic', 'box', [0, 0, 0], leather)
    draw([0, 0.004, 0], [0.086, 0.008, 0.086], CHROME, 'brass', 'chamfer', [0, 0, 0], chrome)
    draw([0, 0.15, -0.004], [0.08, 0.04, 0.076], CHROME, 'brass', 'chamfer', [0, 0, 0], chrome)
    draw([0, 0.071, 0.044], [0.07, 0.112, 0.006], '#2c2a27', 'ceramic', 'box', [0, 0, 0], leather)
    for (const y of [0.042, 0.1]) {
        draw([0, y, 0.054], [0.019, 0.016, 0.019], CHROME, 'brass', 'cylinder', [Math.PI / 2, 0, 0], chrome)
        draw([0, y, 0.0625], [0.014, 0.003, 0.014], '#1f3a3d', 'ceramic', 'cylinder', [Math.PI / 2, 0, 0], lensGlass)
        draw([0, y, 0.0632], [0.0175, 0.0175, 0.018], CHROME, 'brass', 'lens-ring', [0, 0, 0], chrome)
    }
    // The hood stands open over its ground glass; bright rules edge the leather.
    for (const x of [-0.037, 0.037]) draw([x, 0.182, -0.004], [0.003, 0.03, 0.07], CHROME, 'brass', 'box', [0, 0, x * 3], chrome)
    draw([0, 0.182, -0.04], [0.074, 0.032, 0.003], CHROME, 'brass', 'box', [-0.12, 0, 0], chrome)
    for (const x of [-0.041, 0.041]) draw([x, 0.066, 0.0428], [0.002, 0.118, 0.001], '#b9b3a6', 'brass', 'box', [0, 0, 0], chrome)
    draw([-0.047, 0.03, 0], [0.011, 0.009, 0.011], CHROME, 'brass', 'cylinder', [0, 0, Math.PI / 2], chrome)
    draw([0.047, 0.08, 0.01], [0.016, 0.01, 0.016], CHROME, 'brass', 'cylinder', [0, 0, Math.PI / 2], chrome)
}

function lens(draw) {
    // A brass portrait lens lying on its side.
    draw([0, 0.036, 0], [0.036, 0.11, 0.036], '#b29256', 'brass', 'cylinder', [0, 0, Math.PI / 2])
    draw([0.06, 0.036, 0], [0.04, 0.012, 0.04], '#a5864c', 'brass', 'cylinder', [0, 0, Math.PI / 2])
    draw([0.067, 0.036, 0], [0.028, 0.003, 0.028], '#1f3a3d', 'ceramic', 'cylinder', [0, 0, Math.PI / 2], lensGlass)
    draw([-0.02, 0.036, 0], [0.038, 0.012, 0.038], BLACK, 'ceramic', 'cylinder', [0, 0, Math.PI / 2], leather)
    draw([0.0665, 0.036, 0], [0.034, 0.034, 0.03], '#d8b46a', 'brass', 'lens-ring', [0, Math.PI / 2, 0])
    for (const x of [0.012, 0.022, 0.032]) draw([x, 0.036, 0], [0.0375, 0.004, 0.0375], '#c9a55c', 'brass', 'cylinder', [0, 0, Math.PI / 2])
    draw([-0.054, 0.036, 0], [0.032, 0.006, 0.032], '#8f7340', 'brass', 'cylinder', [0, 0, Math.PI / 2])
}

function boxCamera(draw) {
    // A leatherette box camera with a small meniscus lens and strap lug.
    draw([0, 0.062, 0], [0.1, 0.124, 0.14], '#3a2f28', 'ceramic', 'chamfer', [0, 0, 0], leather)
    draw([0, 0.062, 0.071], [0.08, 0.1, 0.004], '#55504a', 'brass', 'box', [0, 0, 0], { roughness: 0.4, metalness: 0.6 })
    draw([0, 0.07, 0.076], [0.016, 0.008, 0.016], '#1f3a3d', 'ceramic', 'cylinder', [Math.PI / 2, 0, 0], lensGlass)
    draw([0, 0.135, 0], [0.022, 0.006, 0.08], '#6b4a35', 'ceramic', 'chamfer', [0, 0, 0], leather)
    for (const z of [-0.036, 0.036]) draw([0, 0.129, z], [0.024, 0.008, 0.008], CHROME, 'brass', 'box', [0, 0, 0], chrome)
    draw([0, 0.07, 0.0745], [0.021, 0.021, 0.02], CHROME, 'brass', 'lens-ring', [0, 0, 0], chrome)
    for (const x of [-0.024, 0.024]) draw([x, 0.103, 0.0745], [0.013, 0.011, 0.002], '#20292b', 'ceramic', 'box', [0, 0, 0], lensGlass)
    draw([0.052, 0.05, 0.02], [0.012, 0.008, 0.012], CHROME, 'brass', 'cylinder', [0, 0, Math.PI / 2], chrome)
}

function foldingCamera(draw) {
    // A folding plate camera, opened: a leather case, its front let down on
    // brass struts, red bellows drawn out along the rails to a chromed shutter.
    draw([0, 0.066, -0.04], [0.104, 0.132, 0.03], BLACK, 'ceramic', 'chamfer', [0, 0, 0], leather)
    for (const x of [-0.053, 0.053]) draw([x, 0.066, -0.04], [0.003, 0.128, 0.032], CHROME, 'brass', 'box', [0, 0, 0], chrome)
    draw([0, 0.008, 0.026], [0.1, 0.009, 0.104], '#8a5a34', 'ceramic', 'chamfer', [0, 0, 0], { roughness: 0.32, metalness: 0, finish: 'none' })
    for (const x of [-0.028, 0.028]) draw([x, 0.0145, 0.026], [0.005, 0.005, 0.1], '#d8b46a', 'brass')
    for (const x of [-0.049, 0.049]) draw([x, 0.045, 0.006], [0.004, 0.005, 0.1], '#d8b46a', 'brass', 'box', [0.75, 0, 0])
    for (let pleat = 0; pleat < 9; pleat += 1) {
        const t = pleat / 8
        const size = (0.1 - 0.044 * t) * (pleat % 2 ? 0.92 : 1)
        draw([0, 0.07 - 0.006 * t, -0.022 + 0.066 * t], [size, size * 1.08, 0.0085], pleat % 2 ? '#5e1a18' : '#a8322a', 'ceramic', 'box', [0, 0, 0], leather)
    }
    draw([0, 0.064, 0.05], [0.066, 0.078, 0.006], '#1b1817', 'ceramic', 'chamfer', [0, 0, 0], leather)
    for (const [z, radius, length, color, properties] of [[0.057, 0.026, 0.01, CHROME, chrome], [0.064, 0.02, 0.01, BLACK, leather], [0.0695, 0.015, 0.003, '#2a4a58', lensGlass]]) draw([0, 0.066, z], [radius, length, radius], color, color === CHROME ? 'brass' : 'ceramic', 'cylinder', [Math.PI / 2, 0, 0], properties)
    for (const [radius, z] of [[0.0245, 0.063], [0.0175, 0.0695]]) draw([0, 0.066, z], [radius, radius, 0.02], '#e2c27c', 'brass', 'lens-ring')
    draw([0, 0.102, 0.05], [0.014, 0.012, 0.012], CHROME, 'brass', 'chamfer', [0, 0, 0], chrome)
    draw([0, 0.138, -0.04], [0.05, 0.009, 0.014], '#6b4a35', 'ceramic', 'chamfer', [0, 0, 0], leather)
}

function daguerreotype(draw) {
    // A portrait on silvered copper in its hinged case, red velvet facing it.
    const lean = -0.24
    const plate = (x, y, z, size, color, surface = 'ceramic', properties = leather) => draw([x, 0.004 + y * Math.cos(lean) - z * Math.sin(lean), -0.0125 + y * Math.sin(lean) + z * Math.cos(lean)], size, color, surface, 'box', [lean, 0, 0], properties)
    draw([0, 0.066, -0.036], [0.092, 0.122, 0.011], '#4a2618', 'ceramic', 'chamfer', [lean, 0, 0], leather)
    plate(0, 0.063, -0.001, [0.08, 0.11, 0.004], '#e0b45c', 'brass', { roughness: 0.3, metalness: 0.85 })
    plate(0, 0.063, 0.0012, [0.056, 0.082, 0.004], '#aeb0ae', 'ceramic', { roughness: 0.18, metalness: 0.3, finish: 'none' })
    plate(0, 0.038, 0.0032, [0.044, 0.028, 0.002], '#2c2a2a', 'ceramic', paper)
    plate(0, 0.058, 0.0036, [0.013, 0.016, 0.002], '#d8d4cc', 'ceramic', paper)
    draw([0, 0.0755, -0.0255], [0.0115, 0.003, 0.0145], '#e4e0d8', 'ceramic', 'cylinder', [Math.PI / 2 + lean, 0, 0], paper)
    draw([0, 0.0835, -0.0275], [0.0135, 0.003, 0.0085], '#2c2622', 'ceramic', 'cylinder', [Math.PI / 2 + lean, 0, 0], paper)
    // Its lid, let down in front.
    draw([0, 0.006, 0.042], [0.092, 0.01, 0.112], '#4a2618', 'ceramic', 'chamfer', [0, 0, 0], leather)
    draw([0, 0.0125, 0.042], [0.08, 0.005, 0.1], '#a01c30', 'ceramic', 'chamfer', [0, 0, 0], velvet)
    for (const y of [0.05, 0.09]) draw([0.05, y, -0.034 - y * 0.12], [0.006, 0.008, 0.006], '#d8b46a', 'brass')
}

function flashgun(draw) {
    // A flash gun: a dished reflector round its bulb on a ribbed battery case,
    // with a couple of spare bulbs and rolls of film beside it.
    draw([-0.012, 0.045, 0], [0.0155, 0.09, 0.0155], '#1d1b1a', 'ceramic', 'cylinder', [0, 0, 0], leather)
    for (const y of [0.004, 0.03, 0.06, 0.088]) draw([-0.012, y, 0], [0.0172, 0.006, 0.0172], CHROME, 'brass', 'cylinder', [0, 0, 0], chrome)
    for (const [z, radius, tone] of [[0.012, 0.024, '#8d9094'], [0.018, 0.038, '#b4b8bc'], [0.024, 0.048, '#dfe3e6']]) draw([-0.012, 0.125, z], [radius, 0.007, radius], tone, 'brass', 'cylinder', [Math.PI / 2, 0, 0], chrome)
    draw([-0.012, 0.125, 0.029], [0.0485, 0.0485, 0.03], '#f2f4f6', 'brass', 'lens-ring', [0, 0, 0], chrome)
    draw([-0.012, 0.125, 0.036], [0.026, 0.026, 0.03], '#a8ccf0', 'ceramic', 'pebble', [0, 0, 0], lensGlass)
    for (const [x, z, tone] of [[0.044, 0.03, '#d8a42c'], [0.05, -0.012, '#c4402c'], [0.074, 0.02, '#2f6a8c']]) {
        draw([x, 0.0165, z], [0.0095, 0.03, 0.0095], tone, 'ceramic', 'cylinder', [0, 0, 0], paper)
        for (const y of [0.002, 0.032]) draw([x, y, z], [0.0125, 0.004, 0.0125], CHROME, 'brass', 'cylinder', [0, 0, 0], chrome)
    }
}

// Leaves a hand's breadth beside the 0.45 m artwork and dado projection
// that every category-room long wall carries (room-wall-presentation).
const ROOM_WALL_STOP = 0.5
// The end wall's title placard and corner pilasters project 0.23 m, and the
// console there is 1.88 m long.
const FAR_WALL_STOP = 0.23 + 0.32
const CONSOLE_HALF_LENGTH = 0.94
const MAX_TURN = 0.6

function turnToward(inward, from, to) {
    const target = Math.atan2(to[0] - from[0], to[1] - from[1])
    const turn = Math.atan2(Math.sin(target - inward), Math.cos(target - inward))
    return inward + Math.max(-MAX_TURN, Math.min(MAX_TURN, turn))
}

// Up to four exhibits per category room: a vitrine and an easel in the
// entrance corners (before the first painting), a sculpture or second
// vitrine past the last painting where the wall is long enough, and a field
// camera beside the end console. The room axis, its bench salons, painting fronts and doorway stay
// clear; which wall gets which piece is seeded by the room id.
export function museumRoomExhibits(room) {
    const random = museumExhibitRandom(room.id)
    const half = room.width / 2
    const depthOf = x => (x - room.innerX) * room.side
    const exhibits = []
    const add = (slot, kind, depth, wall, faceDepth, variant, angled, span = Infinity) => {
        const inward = wall < 0 ? 0 : Math.PI
        // Local +z faces world (sin yaw, cos yaw); depth runs along room.side.
        const worldX = d => room.innerX + room.side * d
        let yaw = inward
        if (angled) yaw = turnToward(inward, [worldX(depth), room.centerZ + wall * (half - 1.1)], [worldX(faceDepth), room.centerZ])
        const [extentX, extentZ] = museumExhibitExtents(kind, yaw)
        // A short far stretch (a cramped room) simply goes without.
        if (span < extentX * 2) return
        exhibits.push({
            id: `${room.id}-${slot}`, kind, rotationY: yaw, size: [...MUSEUM_EXHIBIT_SIZES[kind]], roomId: room.id, variant,
            position: [worldX(depth), 0, room.centerZ + wall * (half - ROOM_WALL_STOP - extentZ)],
        })
    }
    const variant = Math.floor(random() * 12)
    const nearWall = random() < 0.5 ? -1 : 1
    add('camera-case', 'camera-case', 1.62, nearWall, 0, variant, false)
    add('print-easel', 'print-easel', 1.62, -nearWall, 0.4, variant + 1, true)

    const lastFrame = Math.max(...room.paintings.map(painting => depthOf(painting.position[0]))) + 1.62
    // A plant's collider is a square turned with the plant; clear its corners.
    const plantStart = Math.min(...room.plants.map(plant => {
        const yaw = plant.rotationY || 0
        return depthOf(plant.position[0]) - (Math.abs(Math.cos(yaw)) * plant.size[0] + Math.abs(Math.sin(yaw)) * plant.size[2]) / 2
    }))
    const [from, to] = [lastFrame + 0.15, plantStart - 0.1]
    const farWall = random() < 0.5 ? -1 : 1
    if (random() < 0.5) add('far-sculpture', 'sculpture', (from + to) / 2, -farWall, 0, variant + 2, false, to - from)
    else add('far-camera-case', 'camera-case', (from + to) / 2, -farWall, 0, variant + 2, false, to - from)

    // The field camera stands beside the end-wall console, between it and
    // the corner plant, looking back down the room towards the doorway.
    const plant = room.plants.find(item => Math.sign(item.position[2] - room.centerZ) === farWall)
    if (plant) {
        const plantYaw = plant.rotationY || 0
        const plantReach = (Math.abs(Math.sin(plantYaw)) * plant.size[0] + Math.abs(Math.cos(plantYaw)) * plant.size[2]) / 2
        const [inner, outer] = [CONSOLE_HALF_LENGTH + 0.12, Math.abs(plant.position[2] - room.centerZ) - plantReach - 0.12]
        const facing = -room.side * Math.PI / 2
        const yaw = facing + farWall * room.side * 0.22
        const [extentX, extentZ] = museumExhibitExtents('field-camera', yaw)
        if (outer - inner >= extentZ * 2) {
            exhibits.push({
                id: `${room.id}-field-camera`, kind: 'field-camera', rotationY: yaw, size: [...MUSEUM_EXHIBIT_SIZES['field-camera']],
                roomId: room.id, variant: variant + 3,
                position: [room.outerX - room.side * (FAR_WALL_STOP + extentX), 0, room.centerZ + farWall * (inner + outer) / 2],
            })
        }
    }
    return exhibits
}

const BAY_KINDS = ['camera-case', 'print-easel', 'field-camera', 'sculpture']

// Two exhibits in an album bay's free corners (the plants hold the other
// two), against the side walls between the arch and the first or last
// print, where they block neither the axis, a print nor a bench.
// `wallStop`: the side walls' frame projection; `endStop`: the arch walls'.
export function museumBayExhibits(bay, { id, firstSide, wallStop, endStop }) {
    const random = museumExhibitRandom(id)
    const first = Math.floor(random() * BAY_KINDS.length)
    const kinds = [BAY_KINDS[first], BAY_KINDS[(first + 1 + Math.floor(random() * 3)) % BAY_KINDS.length]]
    const variant = Math.floor(random() * 12)
    const middle = (bay.front + bay.back) / 2
    return [[-firstSide, 1], [firstSide, -1]].map(([side, end], index) => {
        const kind = kinds[index]
        const inward = -side * Math.PI / 2
        const corner = [side * (bay.width / 2 - 1.1), end > 0 ? bay.front - 1.1 : bay.back + 1.1]
        const yaw = kind === 'print-easel' || kind === 'field-camera' ? turnToward(inward, corner, [0, middle]) : inward
        const [extentX, extentZ] = museumExhibitExtents(kind, yaw)
        return {
            id: `${id}-${index}`, kind, rotationY: yaw, size: [...MUSEUM_EXHIBIT_SIZES[kind]], roomId: null, variant: variant + index,
            position: [side * (bay.width / 2 - wallStop - extentX), 0, end > 0 ? bay.front - endStop - extentZ : bay.back + endStop + extentZ],
        }
    })
}
