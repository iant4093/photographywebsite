import * as THREE from 'three'

// Tracks pressed into snow: boots, paws, hooves, birds' feet, tyres and sled
// runners. Each is a flat quad that lightens and darkens the snow under it as
// a hollow of that shape would in the room's own light, so it needs no lights
// of its own, and a whole room's worth is one cheap draw.

const CELL = 128
const [COLUMNS, ROWS] = [4, 2]
const KINDS = ['boot', 'paw', 'bird', 'tread', 'runner', 'hoof', 'wheel', 'drag']
// Metres across and along each one, at size 1.
const SIZES = { boot: [0.21, 0.4], paw: [0.15, 0.17], bird: [0.13, 0.15], tread: [0.34, 0.5], runner: [0.15, 0.5], hoof: [0.12, 0.15], wheel: [0.09, 0.32], drag: [0.3, 0.5] }

const { smoothstep } = THREE.MathUtils
// Inside an ellipse: below 1. All in the print's own square, -1 to 1, toes at +1.
const ellipse = (x, y, cx, cy, rx, ry) => Math.hypot((x - cx) / rx, (y - cy) / ry)
const nearest = (x, y, marks) => Math.min(...marks.map(mark => ellipse(x, y, ...mark)))
const line = (x, y, ax, ay, bx, by, wide) => {
    const [dx, dy] = [bx - ax, by - ay]
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
    return Math.hypot(x - ax - dx * t, y - ay - dy * t) / wide
}
const PRESSED = {
    boot: (x, y) => {
        const sole = nearest(x, y, [[0.04, 0.32, 0.46, 0.46], [-0.02, -0.08, 0.32, 0.42], [-0.03, -0.52, 0.36, 0.3]])
        const bars = 0.14 * Math.max(0, Math.sin(y * 24 + Math.abs(x) * 5)) * (Math.abs(y + 0.16) > 0.1 ? 1 : 0)
        return [sole, 1 - bars]
    },
    paw: (x, y) => [nearest(x, y, [[0, -0.25, 0.4, 0.34], [-0.5, 0.16, 0.17, 0.24], [-0.19, 0.5, 0.17, 0.25], [0.19, 0.5, 0.17, 0.25], [0.5, 0.16, 0.17, 0.24]]), 1],
    bird: (x, y) => [Math.min(line(x, y, 0, -0.7, 0, 0.75, 0.1), line(x, y, 0, -0.1, -0.6, 0.5, 0.09), line(x, y, 0, -0.1, 0.6, 0.5, 0.09)), 0.8],
    tread: (x, y) => [Math.abs(x) / 0.72, 0.72 + 0.28 * Math.sign(Math.sin((y + Math.abs(x) * 0.7) * Math.PI * 6))],
    runner: x => [Math.abs(x) / 0.5, 1],
    hoof: (x, y) => [nearest(x, y, [[-0.24, 0, 0.2, 0.6], [0.24, 0, 0.2, 0.6]]), 1],
    wheel: (x, y) => [Math.abs(x) / 0.55, 0.85 + 0.15 * Math.sign(Math.sin(y * Math.PI * 10))],
    drag: (x, y) => [Math.abs(x + 0.12 * Math.sin(y * Math.PI)) / 0.6, 0.45],
}
// The snow's height there: sunk in the print, pushed up a little round it.
export function trackHeight(kind, x, y) {
    const [edge, floor] = PRESSED[kind](x, y)
    const rim = 0.3 * Math.exp(-(((edge - 1.16) / 0.13) ** 2))
    return rim - floor * (1 - smoothstep(edge, 0.84, 1.08))
}

let atlas = null
function trackAtlas() {
    if (atlas) return atlas
    const [width, height] = [CELL * COLUMNS, CELL * ROWS]
    const pixels = new Uint8Array(width * height * 4)
    const heights = new Float32Array(CELL * CELL)
    KINDS.forEach((kind, number) => {
        for (let row = 0; row < CELL; row += 1) for (let column = 0; column < CELL; column += 1) heights[row * CELL + column] = trackHeight(kind, (column + 0.5) / CELL * 2 - 1, (row + 0.5) / CELL * 2 - 1)
        const at = (row, column) => heights[((row + CELL) % CELL) * CELL + Math.min(CELL - 1, Math.max(0, column))]
        const [left, top] = [(number % COLUMNS) * CELL, Math.floor(number / COLUMNS) * CELL]
        for (let row = 0; row < CELL; row += 1) for (let column = 0; column < CELL; column += 1) {
            const pixel = ((top + row) * width + left + column) * 4
            // How it slopes across and along, and how deep it is.
            pixels[pixel] = 127.5 + 127.5 * THREE.MathUtils.clamp((at(row, column - 2) - at(row, column + 2)) * 1.1, -1, 1)
            pixels[pixel + 1] = 127.5 + 127.5 * THREE.MathUtils.clamp((at(row - 2, column) - at(row + 2, column)) * 1.1, -1, 1)
            pixels[pixel + 2] = 255 * Math.max(0, -at(row, column))
            pixels[pixel + 3] = 255
        }
    })
    atlas = new THREE.DataTexture(pixels, width, height)
    atlas.magFilter = THREE.LinearFilter
    atlas.minFilter = THREE.LinearMipmapLinearFilter
    atlas.generateMipmaps = true
    atlas.anisotropy = 8
    atlas.needsUpdate = true
    return atlas
}

// `light`: which way the room's sun or moon lies, [x, z].
export function trackMaterial(light) {
    const [x, z] = light
    const length = Math.hypot(x, z) || 1
    return new THREE.ShaderMaterial({
        uniforms: { map: { value: trackAtlas() }, sun: { value: new THREE.Vector2(x / length, z / length) } },
        vertexShader: /* glsl */`attribute vec4 track; uniform vec2 sun; varying vec2 vUv; varying vec2 vSun; varying float vStrength;
            void main() {
                vUv = uv;
                // The light, in the print's own axes (track: cos, sin, mirrored, strength).
                vSun = vec2((sun.x * track.x - sun.y * track.y) * track.z, -(sun.x * track.y + sun.y * track.x));
                vStrength = track.w;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                vStrength *= 1.0 - smoothstep(20.0, 34.0, gl_Position.w);
            }`,
        fragmentShader: /* glsl */`uniform sampler2D map; varying vec2 vUv; varying vec2 vSun; varying float vStrength;
            void main() {
                vec4 press = texture2D(map, vUv);
                float slope = dot(press.xy * 2.0 - 1.0, vSun);
                float shade = slope * (slope > 0.0 ? 0.2 : 0.34) - press.z * 0.15;
                gl_FragColor = vec4(0.5 + (vec3(shade) + vec3(-0.035, -0.005, 0.045) * press.z) * vStrength, 1.0);
            }`,
        // Twice what is there times this: 0.5 leaves the snow as it is.
        blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
        transparent: true, depthWrite: false, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -6,
    })
}

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
// Room for `count` prints.
export function trackGeometry(count) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 12), 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 8), 2))
    geometry.setAttribute('track', new THREE.BufferAttribute(new Float32Array(count * 16), 4))
    geometry.setIndex(Array.from({ length: count }, (_, index) => [0, 1, 2, 0, 2, 3].map(corner => index * 4 + corner)).flat())
    return geometry
}

// Writes one print. It points along `turn`: 0 is toward -z, as a visitor's yaw is. `mirror` -1 is a left foot.
export function writeTrack(geometry, index, kind, x, y, z, turn, { size = 1, strength = 1, mirror = 1, long = 1 } = {}) {
    const { position, uv, track } = geometry.attributes
    const [width, length] = SIZES[kind]
    const number = KINDS.indexOf(kind)
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    for (let corner = 0; corner < 4; corner += 1) {
        const [u, v] = CORNERS[corner]
        const [across, along] = [u * width / 2 * size, v * length / 2 * size * long]
        position.setXYZ(index * 4 + corner, x + across * c - along * s, y, z - across * s - along * c)
        uv.setXY(index * 4 + corner, (number % COLUMNS + 0.5 + u * mirror * 0.492) / COLUMNS, (Math.floor(number / COLUMNS) + 0.5 + v * 0.496) / ROWS)
        track.setXYZW(index * 4 + corner, c, s, mirror, strength)
    }
}

// How a creature's feet fall along its way: [across, along, size, mirrored] for each step of `stride` metres.
const GAITS = {
    boot: { stride: 0.68, feet: step => [[step % 2 ? 0.11 : -0.11, 0, 1, step % 2 ? 1 : -1]] },
    fox: { kind: 'paw', stride: 0.36, feet: step => [[step % 2 ? 0.03 : -0.03, 0, 0.62, 1]] },
    dog: { kind: 'paw', stride: 0.5, feet: step => (step % 2 ? [[0.13, 0, 0.95, 1], [-0.13, 0.2, 0.9, 1]] : [[-0.12, 0, 0.95, 1], [0.12, 0.2, 0.9, 1]]) },
    hare: { kind: 'paw', stride: 0.95, feet: () => [[-0.09, 0.2, 0.85, 1], [0.09, 0.24, 0.85, 1], [0.015, -0.05, 0.5, 1], [-0.01, -0.22, 0.5, 1]] },
    bird: { stride: 0.17, feet: step => [[step % 2 ? 0.045 : -0.045, 0, 0.6, 1]] },
    crane: { kind: 'bird', stride: 0.42, feet: step => [[step % 2 ? 0.05 : -0.05, 0, 1.35, 1]] },
    deer: { kind: 'hoof', stride: 0.58, feet: step => [[step % 2 ? 0.09 : -0.09, 0, 1, 1]] },
}

// The prints of a walk through `points` ([x, z]).
export function walked(gait, points, { strength = 1, size = 1, seed = 1 } = {}) {
    const { kind = gait, stride, feet } = GAITS[gait]
    const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal')
    const steps = Math.floor(curve.getLength() / stride)
    const prints = []
    for (let step = 0; step <= steps; step += 1) {
        const t = step / Math.max(1, steps)
        const at = curve.getPointAt(t)
        const way = curve.getTangentAt(t)
        const turn = Math.atan2(-way.x, -way.z)
        for (const [across, along, scale, mirror] of feet(step)) {
            const stray = Math.sin(step * 12.9 + across * 70 + along * 31 + seed * 7.3)
            prints.push({ kind, x: at.x + way.x * along - way.z * (across + stray * 0.018), z: at.z + way.z * along + way.x * (across + stray * 0.018),
                turn: turn + stray * 0.12 - (kind === 'boot' ? mirror * 0.12 : 0), size: scale * size, mirror, strength: strength * (0.86 + 0.14 * stray) })
        }
    }
    return prints
}

// A pair of ruts (tyres, runners) `gauge` metres apart through `points`; no gauge, a single one.
export function rutted(kind, points, { gauge = 0, strength = 1, size = 1, fade = true } = {}) {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal')
    const step = SIZES[kind][1] * size
    const steps = Math.max(2, Math.round(curve.getLength() / step))
    // Where the rut runs at `t`: on a bend the outer one is the longer.
    const rut = (t, side) => {
        const at = curve.getPointAt(t)
        const way = curve.getTangentAt(t)
        return [at.x - way.z * side * gauge / 2, at.z + way.x * side * gauge / 2]
    }
    const prints = []
    for (const side of gauge ? [-1, 1] : [0]) for (let index = 0; index < steps; index += 1) {
        const [ax, az] = rut(index / steps, side)
        const [bx, bz] = rut((index + 1) / steps, side)
        const end = fade ? Math.min(1, index / 3, (steps - 1 - index) / 3) : 1
        prints.push({ kind, x: (ax + bx) / 2, z: (az + bz) / 2, turn: Math.atan2(ax - bx, az - bz), size, long: Math.hypot(bx - ax, bz - az) / step * 1.03, strength: strength * end, mirror: 1 })
    }
    return prints
}

// All of a room's old tracks as one shape, lying on `heightAt(x, z)` (none where that is null: bare ground).
export function trackedSnow(prints, heightAt) {
    const lying = prints.map(print => ({ ...print, y: heightAt(print.x, print.z) })).filter(({ y, strength }) => y !== null && strength > 0)
    const geometry = trackGeometry(lying.length)
    lying.forEach(({ kind, x, y, z, turn, ...rest }, index) => writeTrack(geometry, index, kind, x, y, z, turn, rest))
    geometry.computeBoundingSphere()
    return geometry
}

// Everyone's fresh prints: feed it where each walker is and it says when a foot
// comes down (or, `rolling`, when a wheelchair has gone another tyre's length).
export const STRIDE = 0.66
export function stepsOf() {
    const walkers = new Map()
    return (id, x, z, land, rolling = false, paces = STRIDE, wide = 0.11) => {
        const walker = walkers.get(id)
        if (!walker) {
            walkers.set(id, { x, z, side: 1 })
            return
        }
        const [dx, dz] = [x - walker.x, z - walker.z]
        const gone = Math.hypot(dx, dz)
        const stride = rolling ? SIZES.wheel[1] : paces
        if (gone < stride) return
        walker.x = x
        walker.z = z
        // Placed somewhere new rather than walked there.
        if (gone > STRIDE * 2.5) return
        walker.side = -walker.side
        const turn = Math.atan2(-dx, -dz)
        if (rolling) for (const side of [-1, 1]) land(x - dx / 2 + Math.cos(turn) * side * 0.29, z - dz / 2 - Math.sin(turn) * side * 0.29, turn, side, gone / stride)
        else land(x + Math.cos(turn) * walker.side * wide, z - Math.sin(turn) * walker.side * wide, turn - (wide > 0.1 ? walker.side * 0.12 : 0), walker.side)
    }
}
