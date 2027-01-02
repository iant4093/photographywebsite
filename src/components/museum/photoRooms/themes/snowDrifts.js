import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { allOf } from './roomPrebuild'

const { clamp, lerp, smoothstep } = THREE.MathUtils

// Every snow shape says how thick it lies (its colour's alpha): it thins to
// slush at its edge instead of ending like a sheet of paper. Its slopes are
// drawn out: snow throws so much light about that its shape would all but
// vanish, so those turned from the sun go blue. Wind has combed its top into
// fine ripples.
// (Its grain comes from one small picture of noise, looked up twice: worked
// out afresh for every pixel it was the dearest thing in a snowed-in room.)
const SNOW_VERTEX_PARS = 'varying vec3 vSnowPos; varying vec3 vSnowNormal;'
const SNOW_VERTEX = `
{
    vec4 snowAt = vec4(transformed, 1.0);
    vec3 snowWay = objectNormal;
    #ifdef USE_BATCHING
        snowAt = batchingMatrix * snowAt;
        snowWay = mat3(batchingMatrix) * snowWay;
    #endif
    vSnowPos = (modelMatrix * snowAt).xyz;
    vSnowNormal = normalize(mat3(modelMatrix) * snowWay);
}`
const SNOW_PARS = `uniform vec2 snowSun; uniform float snowLitter; uniform sampler2D snowGrain; uniform vec4 snowFrame; uniform vec3 snowPhoto;
varying vec3 vSnowPos; varying vec3 vSnowNormal;`
// `snowLitter`: the same field, of fallen leaves or petals (seasonGround.js).
// Its picture says in its alpha how soon each leaf falls: one shows once
// enough lies there, so a carpet thins leaf by leaf.
const SNOW_COLOUR = /* glsl */`
vec3 snowN = normalize(vSnowNormal);
vec2 snowOn = vSnowPos.xz + vSnowPos.y * vec2(0.61, 0.79);
float snowPixel = length(fwidth(snowOn));
float snowNear = 1.0 - smoothstep(0.04, 0.16, snowPixel);
// Broad tone from the picture stretched wide, grain from it as it is.
float snowBroad = texture2D(snowGrain, mat2(0.8, -0.6, 0.6, 0.8) * snowOn * 0.075).r;
vec4 snowSeen = texture2D(snowGrain, snowOn * 0.31);
float snowHeight = (snowSeen.g - 0.5) * 0.3 - snowSeen.b * 0.14;
float snowGlint = 0.0;
if (snowLitter > 0.5) {
    #ifdef USE_MAP
        vec4 leaf = texture2D(map, vMapUv);
        float between = max(fwidth(leaf.a) * 0.7, 0.05);
        diffuseColor.rgb = diffuse * leaf.rgb * vColor.rgb * (0.78 + 0.44 * snowBroad);
        diffuseColor.a = smoothstep(-between, between, leaf.a - 1.0 + vColor.a);
        snowHeight += (leaf.g + leaf.r) * 2.2;
    #endif
    if (diffuseColor.a < 0.01) discard;
} else {
    float snowThin = diffuseColor.a;
    float snowCrumbs = (snowSeen.g * 0.3 + snowBroad * 0.7 - 0.5) * 0.8 * smoothstep(0.0, 0.2, snowThin) * (1.0 - smoothstep(0.7, 1.0, snowThin));
    diffuseColor.a = smoothstep(0.08, 0.8, snowThin + snowCrumbs);
    if (diffuseColor.a < 0.004) discard;
    diffuseColor.rgb *= 1.0 + (snowBroad - 0.5) * 0.48 + (snowSeen.g - 0.5) * 0.18;
    // Thin snow is wet: greyer than what lies deep.
    diffuseColor.rgb *= mix(vec3(0.62, 0.68, 0.76), vec3(1.0), smoothstep(0.35, 0.95, diffuseColor.a));
    float snowRipple = 0.0;
    if (snowNear > 0.0) {
        vec2 snowWind = vSnowPos.xz * mat2(0.83, 0.56, -0.56, 0.83);
        float snowBent = snowWind.x * 17.0 + snowBroad * 13.0 + sin(snowWind.y * 2.3 + snowBroad * 5.0) * 1.6;
        snowRipple = sin(snowBent + 0.55 * sin(snowBent)) * smoothstep(0.5, 0.95, snowN.y) * snowNear * smoothstep(0.35, 0.62, snowBroad);
        snowHeight += snowRipple * 1.1;
        vec2 snowCell = floor(vSnowPos.xz * 70.0 + floor(vSnowPos.y * 70.0));
        snowGlint = step(0.987, fract(sin(dot(snowCell, vec2(127.1, 311.7))) * 43758.5453)) * (1.0 - smoothstep(0.006, 0.02, snowPixel));
    }
    float snowFacing = dot(snowN.xz, snowSun) * 2.6 + snowRipple * 0.12;
    diffuseColor.rgb *= mix(vec3(0.52, 0.66, 0.93), vec3(1.07, 1.03, 0.98), smoothstep(-0.5, 0.4, snowFacing));
}`
// Its grain and ripples tilt the light, as three's bump map does.
const SNOW_NORMAL = /* glsl */`
if (snowNear > 0.0) {
    vec3 snowX = dFdx(-vViewPosition);
    vec3 snowY = dFdy(-vViewPosition);
    vec3 snowR1 = cross(snowY, normal);
    vec3 snowR2 = cross(normal, snowX);
    float snowDet = dot(snowX, snowR1) * faceDirection;
    float snowH = snowHeight * 0.004 * snowNear;
    normal = normalize(abs(snowDet) * normal - sign(snowDet) * (dFdx(snowH) * snowR1 + dFdy(snowH) * snowR2));
}`

// The photograph's own light on the ground before it (snowFrame: its x, its z, half its width, how far it reaches).
const SNOW_PHOTO = /* glsl */`
float photoAhead = vSnowPos.z - snowFrame.y;
float photoAside = abs(vSnowPos.x - snowFrame.x) - photoAhead * 0.28;
totalEmissiveRadiance += diffuseColor.rgb * snowPhoto * smoothstep(-0.1, 0.7, photoAhead) * exp(-photoAhead / snowFrame.w) * smoothstep(snowFrame.z * 1.5 + 1.2, snowFrame.z * 0.4, photoAside);`
export const noPhoto = () => ({ frame: { value: new THREE.Vector4(0, 0, 1, 1) }, light: { value: new THREE.Color(0, 0, 0) } })

// Noise that tiles: broad (8 swells across) in red, grain (80) in green, pits in blue.
let grain = null
function snowGrain() {
    if (grain) return grain
    const size = 256
    const pixels = new Uint8Array(size * size * 4)
    const lattice = (cells, seed) => {
        const values = Float32Array.from({ length: cells * cells }, (_, index) => hash(index % cells + seed, Math.floor(index / cells) + seed * 2.3))
        return (u, v) => {
            const [x, y] = [u * cells, v * cells]
            const [ix, iy] = [Math.floor(x), Math.floor(y)]
            const [fx, fy] = [x - ix, y - iy].map(f => f * f * (3 - 2 * f))
            const at = (cx, cy) => values[(cy % cells) * cells + cx % cells]
            return lerp(lerp(at(ix, iy), at(ix + 1, iy), fx), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), fx), fy)
        }
    }
    const [broad, broader, fine, finer, pits] = [lattice(8, 3), lattice(4, 11), lattice(40, 7), lattice(80, 5), lattice(110, 13)]
    for (let row = 0; row < size; row += 1) for (let column = 0; column < size; column += 1) {
        const [u, v] = [column / size, row / size]
        pixels.set([255 * (broad(u, v) * 0.75 + broader(u, v) * 0.25), 255 * (fine(u, v) * 0.55 + finer(u, v) * 0.45), 255 * smoothstep(pits(u, v), 0.62, 0.82), 255], (row * size + column) * 4)
    }
    grain = new THREE.DataTexture(pixels, size, size)
    grain.wrapS = grain.wrapT = THREE.RepeatWrapping
    grain.magFilter = THREE.LinearFilter
    grain.minFilter = THREE.LinearMipmapLinearFilter
    grain.generateMipmaps = true
    grain.anisotropy = 4
    grain.needsUpdate = true
    return grain
}

// Wind-packed: soft tone over it, a grainy crust and the odd glinting crystal.
// Its colour is painted on (snowGeometry, snowField): blue in the hollows.
// `sun`: where the light comes from, [x, z]. It writes depth though its edge is
// see-through: what lies under it (the floor's painted shade, the feet of
// things) must stay under it.
// `solid`: for snow too deep to see through (snowField's `userData.deep`): drawn
// first and as it is, so nothing under it is worked out for nothing. (Its
// blending is the other's in so many words: three then gives it the same shader,
// and the graphics side need not make that ready for a second way.)
export function snowMaterial({ sun = [-1, -1], color = '#ccd7e8', solid = false, litter = null, photo = noPhoto() } = {}) {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.92, emissive: '#2a3448', emissiveIntensity: 0.16,
        vertexColors: true, transparent: !solid, depthWrite: true, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -2,
        ...(solid ? { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } : {}) })
    const bearing = { value: new THREE.Vector2(...sun).normalize() }
    const kind = { value: litter ? 1 : 0 }
    if (litter) {
        material.map = litter
        material.emissive.set('#000000')
    }
    material.defaultAttributeValues = { color: [1, 1, 1, 1] }
    material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, { snowSun: bearing, snowLitter: kind, snowGrain: { value: snowGrain() }, snowFrame: photo.frame, snowPhoto: photo.light })
        shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${SNOW_VERTEX_PARS}`).replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n${SNOW_VERTEX}`)
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${SNOW_PARS}`)
            .replace('#include <map_fragment>', '').replace('#include <color_fragment>', `#include <color_fragment>\n${SNOW_COLOUR}`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${SNOW_PHOTO}`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.06, snowGlint);')
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${SNOW_NORMAL}`)
    }
    material.customProgramCacheKey = () => 'museum-snow-3'
    return material
}

// Smooth noise over the ground, 0 to 1: metres in, whatever the scale asked for.
const hash = (x, z) => {
    const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453
    return s - Math.floor(s)
}
export function groundNoise(x, z) {
    const [ix, iz] = [Math.floor(x), Math.floor(z)]
    const [fx, fz] = [x - ix, z - iz]
    const [u, v] = [fx * fx * (3 - 2 * fx), fz * fz * (3 - 2 * fz)]
    return lerp(lerp(hash(ix, iz), hash(ix + 1, iz), u), lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), u), v)
}

// How far (x, z) is from a line of [x, z] points.
export function awayFrom(x, z, points) {
    let nearest = Infinity
    for (let index = 0; index < points.length - 1; index += 1) {
        const [ax, az] = points[index]
        const [dx, dz] = [points[index + 1][0] - ax, points[index + 1][1] - az]
        const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1)
        nearest = Math.min(nearest, Math.hypot(x - ax - dx * t, z - az - dz * t))
    }
    return nearest
}

// How far (x, z) is outside a turned box ({ position, size, rotationY }); 0 inside.
export function outsideBox(x, z, { position, size, rotationY = 0 }) {
    const [dx, dz] = [x - position[0], z - position[2]]
    const [c, s] = [Math.cos(rotationY), Math.sin(rotationY)]
    return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - size[0] / 2), Math.max(0, Math.abs(dx * s + dz * c) - size[2] / 2))
}

// White on the crests, blue in the hollows: what a snowfield's shape is read by.
const tint = (colours, index, hollow, alpha) => {
    const deep = clamp(hollow, 0, 1)
    colours.set([255 * lerp(1, 0.68, deep), 255 * lerp(1, 0.78, deep), 255 * lerp(1, 0.96, deep), 255 * clamp(alpha, 0, 1)], index * 4)
}

// Which corners of a square grid of heights (2^n + 1 a side) are worth a
// triangle: fine where the snow turns, wide where it runs level, and no
// cracks between (right-angled triangles, halved until each is `close`).
const MANY = 2048
export const drawnFrom = (heights, side, close) => allOf(drawnFromInParts(heights, side, close))
export function* drawnFromInParts(heights, side, close) {
    const max = side - 1
    const smallest = max * max * 2 - 2
    const parents = smallest - max * max
    const errors = new Float32Array(heights.length)
    for (let triangle = smallest - 1; triangle >= 0; triangle -= 1) {
        let id = triangle + 2
        let [ax, ay, bx, by, cx, cy] = [0, 0, 0, 0, 0, 0]
        if (id & 1) bx = by = cx = max
        else ax = ay = cy = max
        while ((id >>= 1) > 1) {
            const [mx, my] = [(ax + bx) >> 1, (ay + by) >> 1]
            if (id & 1) { bx = ax; by = ay; ax = cx; ay = cy } else { ax = bx; ay = by; bx = cx; by = cy }
            cx = mx
            cy = my
        }
        const [mx, my] = [(ax + bx) >> 1, (ay + by) >> 1]
        const middle = my * side + mx
        // (The middle of the other half's long side.)
        const [ox, oy] = [mx + my - ay, my + ax - mx]
        let error = Math.max(errors[middle], Math.abs((heights[ay * side + ax] + heights[by * side + bx]) / 2 - heights[middle]))
        if (triangle < parents) error = Math.max(error, errors[((ay + oy) >> 1) * side + ((ax + ox) >> 1)], errors[((by + oy) >> 1) * side + ((bx + ox) >> 1)])
        errors[middle] = error
        if (triangle % MANY === 0) yield
    }
    const triangles = []
    const halve = (ax, ay, bx, by, cx, cy) => {
        const [mx, my] = [(ax + bx) >> 1, (ay + by) >> 1]
        if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && errors[my * side + mx] > close) {
            halve(cx, cy, ax, ay, mx, my)
            halve(bx, by, cx, cy, mx, my)
        } else triangles.push([ay * side + ax, by * side + bx, cy * side + cx])
    }
    halve(0, 0, max, max, max, 0)
    yield
    halve(max, max, 0, 0, 0, max)
    yield
    return triangles
}

// A field of snow lying over a floor: `depth(x, z)` is how thick it is there
// in metres, bare ground at 0. Worked out on a grid of `fine` squares a side
// (a power of two), and drawn within `close` metres of that.
// With `cover(x, z)` (0 to 1) it is a carpet of leaves: how thickly they lie,
// `depth` only how high they are heaped. (Tens of milliseconds: in parts, for roomPrebuild.)
export const snowField = options => allOf(snowFieldInParts(options))
const ROWS = 4
export function* snowFieldInParts({ low: [x0, z0], high: [x1, z1], fine = 128, close = 0.012, base = 0.006, depth, cover = null }) {
    const side = fine + 1
    const step = Math.max(x1 - x0, z1 - z0) / fine
    const heights = new Float32Array(side * side)
    const shown = new Float32Array(side * side)
    const wanted = new Float32Array(side * side)
    const position = new Float32Array(heights.length * 3)
    const normals = new Float32Array(heights.length * 3)
    const colours = new Uint8ClampedArray(heights.length * 4)
    for (let row = 0; row < side; row += 1) for (let column = 0; column < side; column += 1) {
        if (!column && row % ROWS === 0) yield
        const at = row * side + column
        const [x, z] = [x0 + column * step, z0 + row * step]
        const inside = x <= x1 + 1e-6 && z <= z1 + 1e-6
        shown[at] = inside && cover ? clamp(cover(x, z), 0, 1) : 0
        heights[at] = inside && (!cover || shown[at] > 0) ? Math.max(0, depth(x, z)) : 0
        if (!cover) shown[at] = smoothstep(heights[at], 0, 0.075)
        // (Where it thins matters as much as how high it stands.)
        wanted[at] = heights[at] + shown[at] * 0.05
        position.set([x, base + heights[at], z], at * 3)
    }
    const height = (row, column) => heights[clamp(row, 0, fine) * side + clamp(column, 0, fine)]
    const way = new THREE.Vector3()
    for (let row = 0; row < side; row += 1) for (let column = 0; column < side; column += 1) {
        if (!column && row % (ROWS * 4) === 0) yield
        const at = row * side + column
        const round = (height(row - 2, column) + height(row + 2, column) + height(row, column - 2) + height(row, column + 2)) / 4
        if (cover) colours.set([255, 255, 255, shown[at] * 255], at * 4)
        else tint(colours, at, 0.14 + (round - heights[at]) * 14, shown[at])
        // Lit by the snow's own shape, however few triangles stand for it.
        way.set(height(row, column - 1) - height(row, column + 1), step * 2, height(row - 1, column) - height(row + 1, column)).normalize().toArray(normals, at * 3)
    }
    // Triangles that hide the ground wholly, and those it shows through; only the points they use.
    const kept = new Int32Array(heights.length).fill(-1)
    const order = []
    const index = []
    const deep = []
    for (const corners of yield* drawnFromInParts(wanted, side, close)) {
        if (corners.every(at => shown[at] <= 0)) continue
        const covers = !cover && corners.every(at => colours[at * 4 + 3] === 255)
        for (const at of corners) {
            if (kept[at] < 0) kept[at] = order.push(at) - 1
            ;(covers ? deep : index).push(kept[at])
        }
    }
    yield
    const pick = (values, size, Type) => {
        const result = new Type(order.length * size)
        order.forEach((at, slot) => { for (let part = 0; part < size; part += 1) result[slot * size + part] = values[at * size + part] })
        return result
    }
    const field = new THREE.BufferGeometry()
    field.setAttribute('position', new THREE.BufferAttribute(pick(position, 3, Float32Array), 3))
    field.setAttribute('normal', new THREE.BufferAttribute(pick(normals, 3, Float32Array), 3))
    field.setAttribute('color', new THREE.BufferAttribute(pick(colours, 4, Uint8Array), 4, true))
    if (cover) field.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from(order.flatMap(at => [position[at * 3], position[at * 3 + 2]])), 2))
    field.setIndex(index)
    if (deep.length) {
        const sheet = new THREE.BufferGeometry()
        for (const [name, attribute] of Object.entries(field.attributes)) sheet.setAttribute(name, attribute)
        sheet.setIndex(deep)
        field.userData.deep = sheet
    }
    return field
}

// Snow lying on a shape: a copy of whatever of it faces up, raised by how level
// it is there and crumbling away where it turns steep. `steep` is the upward
// lean it starts to stay at and the one it lies full at; `keep` picks the places.
export const snowOver = (geometry, options) => allOf(snowOverInParts(geometry, options))
export function* snowOverInParts(geometry, { steep = [0.35, 0.8], thick = 0.06, keep = null } = {}) {
    const [position, normal, index] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.index]
    // One lean for each point, however many faces with their own meet there: the sheet must not tear.
    const points = new Map()
    const pointOf = []
    for (let at = 0; at < position.count; at += 1) {
        if (at % MANY === 0) yield
        const key = `${Math.round(position.getX(at) * 500)},${Math.round(position.getY(at) * 500)},${Math.round(position.getZ(at) * 500)}`
        const point = points.get(key) ?? { at, up: 0, count: 0, slot: -1 }
        point.up += normal.getY(at)
        point.count += 1
        points.set(key, point)
        pointOf.push(point)
    }
    const [positions, colours, indices] = [[], [], []]
    const total = index ? index.count : position.count
    for (let face = 0; face < total; face += 3) {
        if (face % (MANY * 3) === 0) yield
        const corners = [0, 1, 2].map(corner => pointOf[index ? index.getX(face + corner) : face + corner])
        if (corners.every(({ up, count }) => up / count < steep[0])) continue
        if (corners[0] === corners[1] || corners[1] === corners[2] || corners[0] === corners[2]) continue
        if (keep && !keep(position.getX(corners[0].at), position.getY(corners[0].at), position.getZ(corners[0].at))) continue
        for (const point of corners) {
            if (point.slot < 0) {
                const [x, y, z] = [position.getX(point.at), position.getY(point.at), position.getZ(point.at)]
                const lying = smoothstep(point.up / point.count, ...steep)
                point.slot = positions.length / 3
                positions.push(x, y + 0.004 + thick * lying * (0.6 + 0.8 * groundNoise(x * 3.1 + y * 2, z * 3.1)), z)
                colours.push(255 - 60 * (1 - lying), 255 - 40 * (1 - lying), 255, 255 * lying)
            }
            indices.push(point.slot)
        }
    }
    const result = new THREE.BufferGeometry()
    result.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3))
    result.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(colours), 4, true))
    result.setIndex(indices)
    result.computeVertexNormals()
    return result
}

// One mesh of many snow shapes (and things painted in vertex colours that stand in it).
export const mergeSnow = parts => allOf(mergeSnowInParts(parts))
export function* mergeSnowInParts(parts) {
    for (const part of parts) {
        const { count } = part.getAttribute('position')
        if (!part.index) part.setIndex(Array.from({ length: count }, (_, index) => index))
        if (!part.getAttribute('normal')) part.computeVertexNormals()
        for (const name of Object.keys(part.attributes)) if (!['position', 'normal', 'color'].includes(name)) part.deleteAttribute(name)
        const painted = part.getAttribute('color')
        if (!painted || painted.itemSize !== 4 || !painted.normalized) {
            const colours = new Uint8Array(count * 4).fill(255)
            if (painted) for (let index = 0; index < count; index += 1) for (let channel = 0; channel < 3; channel += 1) colours[index * 4 + channel] = clamp(painted.getComponent(index, channel), 0, 1) * 255
            part.setAttribute('color', new THREE.BufferAttribute(colours, 4, true))
        }
        yield
    }
    const merged = mergeGeometries(parts)
    parts.forEach(part => part.dispose())
    return merged
}

// Snow lying where it settled. Each drift is a mound with soft shoulders and an
// uneven crest, thin or gone where the wind has scoured it: one mesh for all.
// `grain` is how far apart its points are, in metres.
export const snowGeometry = drifts => allOf(snowGeometryInParts(drifts))
export function* snowGeometryInParts(drifts) {
    const made = []
    for (const [number, { position: [x, y, z], turn = 0, scale: [w, h, d], pool = false, grain = 0.28 }] of drifts.entries()) {
        const columns = Math.min(90, Math.max(7, Math.round(w / grain)))
        const rows = Math.min(90, Math.max(7, Math.round(d / grain)))
        const geometry = new THREE.PlaneGeometry(1, 1, columns, rows).rotateX(-Math.PI / 2)
        const at = geometry.getAttribute('position')
        const colours = new Uint8ClampedArray(at.count * 4)
        for (let index = 0; index < at.count; index += 1) {
            const [u, v] = [at.getX(index), at.getZ(index)]
            const [px, pz] = [x + u * w, z + v * d]
            const wave = 0.5 + 0.25 * Math.sin(px * 2.9 + number * 2.1 + Math.sin(pz * 1.3)) + 0.25 * Math.sin(pz * 3.4 + number + Math.sin(px * 2.7) * 1.4)
            const [edgeU, edgeV] = [1 - (Math.abs(u) * 2) ** 5, 1 - (Math.abs(v) * 2) ** 5]
            const lift = h * (0.5 + 1.1 * wave) * Math.max(0, edgeU * edgeV) ** 0.4
            // The rims wander in and out instead of running dead straight.
            const ragged = 1 - 0.1 * (1 - wave)
            if (pool) {
                // A shallow pool of it: the square drawn into a round with a wandering shore,
                // its rim thinning out over the ground.
                const reach = Math.max(Math.abs(u), Math.abs(v)) * 2
                const way = Math.atan2(v, u)
                const shore = reach * (0.8 + 0.16 * Math.sin(way * 3 + number * 2) + 0.09 * Math.sin(way * 7 + number))
                at.setXYZ(index, Math.cos(way) * shore * w / 2, h * (1 - reach ** 3.2) * (0.65 + 0.7 * wave) + 0.004, Math.sin(way) * shore * d / 2)
                tint(colours, index, 0.75 - wave * 0.9 + reach ** 4 * 0.4, 1 - smoothstep(reach, 0.74, 1))
                continue
            }
            at.setXYZ(index, u * w * (w < d ? ragged : 1), lift - 0.004, v * d * (d <= w ? ragged : 1))
            tint(colours, index, 0.7 - wave * 0.9, 1)
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(colours.buffer), 4, true))
        geometry.computeVertexNormals()
        made.push(geometry.rotateY(turn).translate(x, y, z))
        yield
    }
    return yield* mergeSnowInParts(made)
}
