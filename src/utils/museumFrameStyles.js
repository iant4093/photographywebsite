import * as THREE from 'three'

// Every album keeps one of four frames, on its painting in the gallery and on
// all its prints in the wing: carved gilt (the museum's own, whose profiles
// live with their frames), rippled ebony with a gilt sight edge, a swept
// silver-gilt with shells, and flat walnut inlaid with brass. They differ only
// in shape and vertex colour, so every style is drawn with the same material.
//
// A profile runs from the outer edge (t = 0) to the liner (t = 1), its height
// from 0 to 1 over the frame's own relief: [t, height, colour].

const GOLD = { light: '#d7b071', body: '#b48a50', shade: '#82602f', deep: '#5d4223' }
const EBONY = { light: '#5c493d', body: '#2e2420', deep: '#0e0a08' }
const SILVER = { light: '#f4e9cf', body: '#cfbf9c', shade: '#93825f', deep: '#5b4c36' }
const WALNUT = { light: '#b57d50', body: '#8b5633', deep: '#3a2214' }

const ripples = Array.from({ length: 7 }, (_, index) => {
    const t = 0.12 + index * 0.082
    const h = 0.34 + index * 0.075
    return [[t, h, EBONY.deep], [t + 0.03, h + 0.075, EBONY.light], [t + 0.055, h + 0.08, EBONY.body]]
}).flat()

const STYLES = [
    null,
    {
        rows: [[0, 0.22, EBONY.body], [0.03, 0.36, EBONY.light], [0.07, 0.38, EBONY.body], ...ripples,
            [0.7, 0.96, EBONY.light], [0.75, 0.95, EBONY.body], [0.79, 0.7, EBONY.deep], [0.83, 0.62, GOLD.deep], [0.87, 0.72, GOLD.light], [0.94, 0.74, GOLD.body], [1, 0.57, GOLD.shade]],
        corners: 'leaf',
    },
    {
        rows: [[0, 0.5, SILVER.shade], [0.03, 0.86, SILVER.light], [0.09, 1, SILVER.light], [0.16, 0.94, SILVER.body], [0.21, 0.74, SILVER.shade], [0.25, 0.7, SILVER.deep],
            [0.3, 0.44, SILVER.deep], [0.42, 0.2, SILVER.shade], [0.56, 0.16, SILVER.body], [0.68, 0.3, SILVER.light], [0.75, 0.46, SILVER.body], [0.78, 0.44, SILVER.deep],
            [0.82, 0.6, SILVER.light], [0.89, 0.68, SILVER.light], [0.95, 0.63, SILVER.body], [1, 0.57, SILVER.shade]],
        corners: 'shell',
    },
    {
        rows: [[0, 0.46, WALNUT.body], [0.03, 0.6, WALNUT.light], [0.08, 0.62, WALNUT.body], [0.2, 0.63, GOLD.light], [0.27, 0.63, WALNUT.body], [0.48, 0.64, WALNUT.light], [0.62, 0.64, WALNUT.body],
            [0.65, 0.4, WALNUT.deep], [0.72, 0.36, GOLD.deep], [0.76, 0.48, GOLD.light], [0.85, 0.56, GOLD.light], [0.93, 0.54, GOLD.body], [1, 0.57, GOLD.shade]],
        corners: 'boss',
    },
]
export const MUSEUM_FRAME_STYLES = STYLES.length

export function museumFrameStyle(albumId) {
    let state = 2166136261
    for (const character of String(albumId ?? '')) state = Math.imul(state ^ character.charCodeAt(0), 16777619)
    return ((state ^ (state >>> 13)) >>> 0) % STYLES.length
}

// The style's profile points for sweepRectangleProfile: its `wide` metres of
// moulding from `back` behind, with its relief from `low` to `high`.
export function museumFrameProfile(style, { wide, back, low, high }) {
    const { rows } = STYLES[style]
    return [[0, back, rows[0][2]], ...rows.map(([t, h, colour]) => [t * wide, low + h * (high - low), colour])]
}

// Its carving, as [geometry, colour]: `shell` is createShellOrnament.
export function museumFrameCarving(style, halfWidth, halfHeight, { wide, low, high }, shell) {
    const { corners } = STYLES[style]
    const parts = []
    const lift = h => low + h * (high - low)
    const each = place => { for (const [x, y] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) place(x, y) }
    if (corners === 'boss') {
        each((x, y) => {
            const at = [x * (halfWidth - wide * 0.33), y * (halfHeight - wide * 0.33)]
            const deep = lift(0.9) - lift(0.2)
            parts.push([new THREE.BoxGeometry(wide * 0.7, wide * 0.7, deep).translate(...at, lift(0.55)), GOLD.shade],
                [new THREE.CylinderGeometry(wide * 0.2, wide * 0.29, wide * 0.12, 8).rotateX(Math.PI / 2).translate(...at, lift(0.9) + wide * 0.05), GOLD.light])
        })
        return parts
    }
    const size = corners === 'leaf' ? 0.52 : 0.8
    const colour = corners === 'leaf' ? GOLD.body : SILVER.light
    const carved = shell({ radius: wide * size, top: lift(0.86), back: lift(0.1), dome: wide * 0.24, rib: wide * 0.1, spread: 1, samples: 11, lobes: corners === 'leaf' ? 3 : 5 })
    each((x, y) => parts.push([carved.clone().rotateZ(Math.atan2(-x, y)).translate(x * (halfWidth - wide * 0.86), y * (halfHeight - wide * 0.86), 0), colour]))
    // A swept frame has a shell in the middle of each side as well, opening inward.
    if (corners === 'shell') for (const [x, y, turn] of [[0, 1, Math.PI], [0, -1, 0], [1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2]]) {
        parts.push([carved.clone().scale(1.15, 1, 1).rotateZ(turn).translate(x * (halfWidth - wide * 0.06), y * (halfHeight - wide * 0.06), 0), colour])
    }
    carved.dispose()
    return parts
}
