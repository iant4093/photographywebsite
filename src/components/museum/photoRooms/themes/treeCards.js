import { MUSEUM_AMBIENT_UNIFORMS } from '../../../../utils/museumAmbient'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { paintedTexture, seeded } from '../kit'

// Trees for the wide outdoor rooms, built from textured cards: every bough of
// a fir is a drooping strip painted with twigs and needles, every clump of a
// broadleaf's crown a card of leaves. Unit trees (1 tall), placed many times.
// Their shading normals lean out from the trunk, so a crown lights as one soft
// mass, and vertex colours darken its heart. The bottom strip of each texture
// is bark, so a trunk shares its tree's material and draw.
const BARK = 0.09
const TEXTURE_SIZE = 512

function paintBark(context, size, random, tones) {
    const top = size * (1 - BARK)
    context.fillStyle = tones[0]
    context.fillRect(0, top, size, size - top)
    for (let index = 0; index < 90; index += 1) {
        context.fillStyle = tones[1 + Math.floor(random() * (tones.length - 1))]
        context.fillRect(random() * size, top + 1, 1 + random() * 5, size)
    }
}

// One bough, trunk end at the left and tip at the right: twigs swept toward
// the tip, each bristling with needles, and snow lying along them if wanted.
export const boughTexture = (snow = false) => paintedTexture(`fir-bough-${snow ? 'snow' : 'green'}-4`, TEXTURE_SIZE, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    const height = size * (1 - BARK - 0.02)
    const middle = height / 2
    const greens = snow ? ['#3c6350', '#527b68', '#6d9484', '#2f5141', '#8fb0a4'] : ['#1d3b22', '#2b5230', '#3b6a3c', '#16301c', '#4a7a44']
    context.lineCap = 'round'
    const twigs = []
    for (let index = 0; index < 30; index += 1) {
        const t = 0.02 + index / 30 * 0.93
        // Widest a quarter of the way out, narrowing to the tip.
        const reach = middle * 0.95 * Math.min(1, 0.55 + t * 2.2) * (1 - t) ** 0.62
        for (const side of [-1, 1]) twigs.push([t * size, side, reach * (0.82 + random() * 0.26), 0.5 + random() * 0.22])
    }
    twigs.push([size * 0.72, 0, size * 0.27, 0])
    const along = (x, side, length, sweep, s) => [x + Math.sin(sweep + (side ? 0.35 : Math.PI / 2)) * length * s, middle + side * Math.cos(sweep) * length * s]
    for (const pass of [0, 1]) for (const [x, side, length, sweep] of twigs) {
        const needles = Math.ceil(length / 3.4)
        for (let n = 0; n < needles; n += 1) {
            const s = n / needles
            const [px, py] = along(x, side, length, sweep, s)
            for (const lean of [-1, 1]) {
                const angle = Math.atan2(side * Math.cos(sweep), Math.sin(sweep + 0.35)) + lean * (0.65 + random() * 0.4)
                const l = (15 - s * 5) * (0.75 + random() * 0.5) * (pass ? 0.8 : 1)
                context.strokeStyle = greens[Math.floor(random() * greens.length)]
                context.lineWidth = pass ? 2 : 3
                const [tx, ty] = [px + Math.cos(angle) * l, py + Math.sin(angle) * l]
                context.beginPath(); context.moveTo(px, py); context.lineTo(tx, ty); context.stroke()
                if (!snow) continue
                // Frost on the needle's outer half.
                context.strokeStyle = 'rgba(214,230,240,0.75)'
                context.beginPath(); context.moveTo((px + tx) / 2, (py + ty) / 2); context.lineTo(tx, ty); context.stroke()
            }
        }
    }
    context.strokeStyle = '#2c2117'
    context.lineWidth = 6
    context.beginPath(); context.moveTo(0, middle); context.lineTo(size * 0.8, middle); context.stroke()
    if (snow) {
        // Lumps of snow along each twig, thicker toward the stem, broken by gaps.
        for (const [x, side, length, sweep] of twigs) {
            for (let s = 0.04; s < 0.95; s += 0.055) {
                if (random() < 0.24) continue
                const [px, py] = along(x, side, length, sweep, s)
                context.fillStyle = ['#f3f7fc', '#dfe8f3', '#ffffff', '#c9d7e8'][Math.floor(random() * 4)]
                const r = (10 - s * 4.5) * (0.6 + random() * 0.6)
                context.beginPath(); context.ellipse(px, py, r * 1.35, r * 0.85, sweep, 0, Math.PI * 2); context.fill()
            }
        }
    }
    // Rime on the tundra's trunks.
    paintBark(context, size, random, snow ? ['#8d9298', '#a9b3bd', '#6a625c', '#c3ced8'] : ['#33261b', '#241a12', '#4a3828', '#1c140d'])
}, { atOnce: true })

// A clump of leaves with a ragged edge.
export const leafClumpTexture = () => paintedTexture('leaf-clump-1', TEXTURE_SIZE, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    const height = size * (1 - BARK - 0.02)
    const tones = ['#1c3216', '#27431c', '#345624', '#43692c', '#547c36']
    for (let index = 0; index < 420; index += 1) {
        const angle = random() * Math.PI * 2
        const r = Math.sqrt(random()) * 0.47 * (0.8 + 0.2 * Math.sin(angle * 5 + 1))
        const x = size / 2 + Math.cos(angle) * r * size
        const y = height / 2 + Math.sin(angle) * r * height
        const l = 17 + random() * 15
        // Darker, larger leaves first; lit ones on top.
        context.fillStyle = tones[Math.min(tones.length - 1, Math.floor(index / 420 * 3 + random() * 2.4))]
        context.save()
        context.translate(Math.min(size - l, Math.max(l, x)), Math.min(height - l, Math.max(l, y)))
        context.rotate(random() * Math.PI * 2)
        context.beginPath(); context.moveTo(-l / 2, 0)
        context.quadraticCurveTo(0, -l * 0.42, l / 2, 0)
        context.quadraticCurveTo(0, l * 0.42, -l / 2, 0)
        context.fill()
        context.strokeStyle = 'rgba(150,180,110,0.35)'
        context.lineWidth = 1
        context.beginPath(); context.moveTo(-l / 2, 0); context.lineTo(l / 2, 0); context.stroke()
        context.restore()
    }
    paintBark(context, size, random, ['#3a2f24', '#2a2118', '#524434', '#1f1811'])
}, { atOnce: true })

// A sprig card for clipped shrubs: many small leaves, and blossom if wanted.
export const sprigTexture = (blossom = false) => paintedTexture(`shrub-sprig-${blossom ? 'azalea' : 'green'}-1`, TEXTURE_SIZE, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    const height = size * (1 - BARK - 0.02)
    const place = spread => {
        const angle = random() * Math.PI * 2
        const r = Math.sqrt(random()) * spread * (0.86 + 0.14 * Math.sin(angle * 6))
        return [size / 2 + Math.cos(angle) * r * size, height / 2 + Math.sin(angle) * r * height]
    }
    const tones = ['#1b3014', '#28451c', '#365a25', '#47702f', '#5f8a3f']
    for (let index = 0; index < 620; index += 1) {
        const [x, y] = place(0.46)
        const l = 13 + random() * 10
        context.save()
        context.translate(x, y)
        context.rotate(random() * Math.PI * 2)
        context.fillStyle = tones[Math.min(4, Math.floor(index / 620 * 3 + random() * 2.2))]
        context.beginPath(); context.moveTo(-l / 2, 0)
        context.quadraticCurveTo(0, -l * 0.5, l / 2, 0)
        context.quadraticCurveTo(0, l * 0.5, -l / 2, 0)
        context.fill()
        context.restore()
    }
    if (blossom) for (let index = 0; index < 34; index += 1) {
        const [x, y] = place(0.4)
        const r = 9 + random() * 4
        const [petal, heart] = [['#e8508a', '#a01c50'], ['#f28ab4', '#c23a70'], ['#d93a74', '#8a1440'], ['#f8c4da', '#d86a96']][Math.floor(random() * 4)]
        const turn = random() * 6
        for (let k = 0; k < 5; k += 1) {
            const a = turn + k / 5 * Math.PI * 2
            context.fillStyle = petal
            context.beginPath(); context.ellipse(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.62, r * 0.44, a, 0, Math.PI * 2); context.fill()
        }
        context.fillStyle = heart
        context.beginPath(); context.arc(x, y, r * 0.28, 0, Math.PI * 2); context.fill()
    }
    paintBark(context, size, random, ['#8a7f70', '#776c5e', '#a09584', '#6a6054'])
})

// Cut-out foliage. A canvas keeps no colour where it is clear, so filtering
// blends every edge toward black: dividing by the coverage takes that back
// out. Shrunk far away, thin needles fall under the cut and trees go bald:
// coverage is raised with the mip level to keep them as full as up close.
// `wind: false` for a caller that moves its trees itself.
export function treeMaterial(map, parameters = {}, { wind = true } = {}) {
    const material = new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, vertexColors: true, side: THREE.DoubleSide, roughness: 0.92, ...parameters })
    material.onBeforeCompile = shader => {
        // Wind: whole trees lean and recover as gusts cross the ground, each by
        // its own height and time, and the outer boughs tremble on their own.
        if (wind) shader.uniforms.museumAmbientTime = MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime
        if (wind) shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float museumAmbientTime;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
            {
                mat4 rooted = modelMatrix;
                #ifdef USE_INSTANCING
                    rooted = modelMatrix * instanceMatrix;
                #endif
                #ifdef USE_BATCHING
                    rooted = modelMatrix * batchingMatrix;
                #endif
                vec2 root = rooted[3].xz;
                float height = clamp(position.y, 0.0, 1.6);
                float gust = 0.5 + 0.5 * sin(museumAmbientTime * 0.42 + root.x * 0.09 + root.y * 0.06) * sin(museumAmbientTime * 0.23 + root.x * 0.05 - root.y * 0.08);
                float sway = sin(museumAmbientTime * 1.15 + root.x * 0.7 + root.y * 0.4) * 0.6 + 0.4;
                float reach = length(position.xz);
                float tremble = sin(museumAmbientTime * 3.7 + position.x * 17.0 + position.y * 23.0 + root.x) * reach;
                transformed.x += height * height * gust * sway * 0.035 + tremble * gust * 0.022;
                transformed.z += height * height * gust * cos(museumAmbientTime * 0.9 + root.y) * 0.016 + tremble * gust * 0.014;
                transformed.y += tremble * gust * 0.02;
            }`)
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
            vec4 foliage = texture2D(map, vMapUv);
            vec2 foliageStep = fwidth(vMapUv) * ${TEXTURE_SIZE}.0;
            float foliageMip = clamp(log2(max(foliageStep.x, foliageStep.y)), 0.0, 6.0);
            diffuseColor.rgb *= foliage.rgb / max(foliage.a, 0.2);
            diffuseColor.a *= foliage.a * (1.0 + foliageMip * 0.3);`)
            // The crown's normals hold from either side of a card; the far side is only a little dimmer.
            .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;\ndiffuseColor.rgb *= faceDirection > 0.0 ? 1.0 : 0.82;')
    }
    material.customProgramCacheKey = () => (wind ? 'museum-tree-card' : 'museum-tree-card-still')
    return material
}

const paint = (geometry, shade) => {
    const position = geometry.getAttribute('position')
    const colours = new Float32Array(position.count * 3)
    const point = new THREE.Vector3()
    for (let index = 0; index < position.count; index += 1) colours.fill(shade(point.fromBufferAttribute(position, index), index), index * 3, index * 3 + 3)
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    return geometry
}

// A trunk (or limb) wearing the texture's bark strip.
function bark(radiusTop, radiusBottom, height, segments = 7) {
    const geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments, 1, true).translate(0, height / 2, 0)
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < uv.count; index += 1) uv.setXY(index, uv.getX(index) * 2, 0.01 + uv.getY(index) * (BARK - 0.03))
    return paint(geometry, () => 0.85)
}

// A strip from `from`, along `angle` round the trunk, drooping as it goes.
function bough({ y, angle, length, width, rise, droop, roll, segments, shade }) {
    const geometry = new THREE.PlaneGeometry(1, 1, segments, 1)
    const position = geometry.getAttribute('position')
    const uv = geometry.getAttribute('uv')
    const normal = geometry.getAttribute('normal')
    const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle))
    const across = new THREE.Vector3(-out.z * Math.cos(roll), Math.sin(roll), out.x * Math.cos(roll))
    const colours = new Float32Array(position.count * 3)
    for (let index = 0; index < position.count; index += 1) {
        const t = position.getX(index) + 0.5
        const side = position.getY(index)
        const reach = t * length
        const height = y + rise * reach - droop * length * t * t
        position.setXYZ(index, out.x * reach + across.x * side * width, height + across.y * side * width - Math.abs(side) * width * 0.16, out.z * reach + across.z * side * width)
        uv.setXY(index, t, BARK + 0.02 + (side + 0.5) * (0.98 - BARK))
        normal.setXYZ(index, out.x * 0.62, 0.78, out.z * 0.62)
        colours.fill(shade * (0.38 + 0.62 * Math.min(1, t * 1.25)), index * 3, index * 3 + 3)
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    return geometry
}

const join = parts => {
    const merged = mergeGeometries(parts.map(part => part.toNonIndexed()), false)
    parts.forEach(part => part.dispose())
    return merged
}

// A fir: whorls of boughs from a wide skirt to a spire.
export function firGeometry(seed, { near = true, spread = 0.36 } = {}) {
    const random = seeded(seed)
    const tiers = near ? 18 : 12
    const parts = [bark(0.004, 0.026, 0.97, near ? 7 : 5)]
    for (let tier = 0; tier < tiers; tier += 1) {
        const f = tier / (tiers - 1)
        const base = (spread * (1 - f) ** 0.86 + 0.028) * (0.86 + random() * 0.24)
        const count = Math.max(4, Math.round((near ? 10 : 7) * (1 - f * 0.5)))
        const spin = tier * 2.4
        for (let index = 0; index < count; index += 1) {
            const length = base * (0.8 + random() * 0.4)
            const common = { y: 0.085 + f * 0.86 + (random() - 0.5) * 0.02, angle: spin + (index + random() * 0.5) / count * Math.PI * 2, length,
                rise: 0.1 + f * 0.55, droop: 0.42 - f * 0.12 + random() * 0.12, segments: near ? 3 : 2, shade: 0.8 + 0.2 * f }
            parts.push(bough({ ...common, width: Math.max(0.055, length * (near ? 0.68 : 0.85)), roll: (random() - 0.5) * 0.5 }))
            // A second card on edge gives the bough depth from the side.
            if (near && f < 0.9) parts.push(bough({ ...common, length: length * 0.92, width: length * 0.34, roll: Math.PI / 2.4, shade: common.shade * 0.7 }))
        }
    }
    parts.push(...[0, 1].map(turn => bough({ y: 0.93, angle: turn * 1.7, length: 0.075, width: 0.05, rise: 0.95, droop: 0, roll: 0, segments: 1, shade: 1 })))
    return join(parts)
}

// A broadleaf: a forked trunk under an egg-shaped crown of leaf clumps.
export function leafyGeometry(seed, { near = true } = {}) {
    const random = seeded(seed)
    const parts = [bark(0.032, 0.055, 0.62, near ? 8 : 5)]
    for (const side of [-1, 0.2, 1]) {
        const limb = bark(0.01, 0.03, 0.5, 5)
        parts.push(limb.rotateZ(side * 0.62).rotateY(random() * 3).translate(0, 0.52, 0))
    }
    const centre = new THREE.Vector3(0, 0.98, 0)
    const cards = near ? 110 : 34
    const point = new THREE.Vector3()
    const facing = new THREE.Vector3()
    const turn = new THREE.Quaternion()
    const forward = new THREE.Vector3(0, 0, 1)
    for (let index = 0; index < cards; index += 1) {
        const v = 1 - (index + 0.5) / cards * 1.72
        const ring = Math.sqrt(Math.max(0, 1 - v * v))
        const angle = index * 2.39996 + random() * 0.4
        // Lobes break up the outline; a third of the clumps fill the inside.
        const reach = (index % 3 ? 0.4 : 0.26) * (0.86 + 0.2 * Math.sin(angle * 3 + v * 4) + random() * 0.12)
        point.set(Math.cos(angle) * ring * reach, v * reach * 0.86, Math.sin(angle) * ring * reach)
        const size = (near ? 0.25 : 0.4) * (0.8 + random() * 0.45)
        const card = new THREE.PlaneGeometry(size, size)
        const uv = card.getAttribute('uv')
        for (let corner = 0; corner < 4; corner += 1) uv.setY(corner, BARK + 0.02 + uv.getY(corner) * (0.98 - BARK))
        facing.copy(point).normalize().add(new THREE.Vector3(random() - 0.5, random() - 0.3, random() - 0.5).multiplyScalar(1.1)).normalize()
        card.rotateZ(random() * 6).applyQuaternion(turn.setFromUnitVectors(forward, facing)).translate(point.x, point.y, point.z)
        const position = card.getAttribute('position')
        const normal = card.getAttribute('normal')
        for (let corner = 0; corner < 4; corner += 1) {
            facing.fromBufferAttribute(position, corner).normalize()
            normal.setXYZ(corner, facing.x, facing.y + 0.25, facing.z)
        }
        paint(card, p => (0.42 + 0.58 * Math.min(1, p.length() / 0.42)) * (0.72 + 0.28 * Math.min(1, Math.max(0, p.y / 0.4 + 0.5))))
        parts.push(card.translate(centre.x, centre.y, centre.z))
    }
    return join(parts)
}

// A clipped shrub: sprig cards standing off one or more mounds, each over a
// dark core so no light shows through. `mounds` are [x, y, z, radius(, squash)];
// `trunk` ([radius, height]) puts it on a stem, as a topiary.
export function shrubCards(seed, mounds, { trunk = null, density = 1, tint = '#ffffff' } = {}) {
    const random = seeded(seed)
    const parts = []
    const point = new THREE.Vector3()
    const facing = new THREE.Vector3()
    const turn = new THREE.Quaternion()
    const forward = new THREE.Vector3(0, 0, 1)
    const colour = new THREE.Color(tint)
    const tinted = (geometry, shade) => {
        paint(geometry, shade)
        const colours = geometry.getAttribute('color')
        for (let index = 0; index < colours.count; index += 1) colours.setXYZ(index, colours.getX(index) * colour.r, colours.getY(index) * colour.g, colours.getZ(index) * colour.b)
        return geometry
    }
    if (trunk) parts.push(paint(bark(trunk[0] * 0.8, trunk[0], trunk[1], 7), () => 0.45))
    for (const [x, y, z, radius, squash = 0.9] of mounds) {
        const core = new THREE.IcosahedronGeometry(radius * 0.84, 1).scale(1, squash, 1)
        const coreUv = core.getAttribute('uv')
        for (let index = 0; index < coreUv.count; index += 1) coreUv.setXY(index, coreUv.getX(index), BARK * 0.4)
        const coreColours = new Float32Array(coreUv.count * 3)
        for (let index = 0; index < coreUv.count; index += 1) coreColours.set([0.045, 0.085, 0.03], index * 3)
        core.setAttribute('color', new THREE.BufferAttribute(coreColours, 3))
        parts.push(core.translate(x, y, z))
        const cards = Math.round((46 + radius * 90) * density)
        for (let index = 0; index < cards; index += 1) {
            const v = 1 - (index + 0.5) / cards * 1.8
            const ring = Math.sqrt(Math.max(0, 1 - v * v))
            const angle = index * 2.39996 + random() * 0.5
            point.set(Math.cos(angle) * ring, v, Math.sin(angle) * ring)
            facing.copy(point).add(new THREE.Vector3(random() - 0.5, random() - 0.35, random() - 0.5).multiplyScalar(0.9)).normalize()
            const size = radius * (0.62 + random() * 0.3)
            const card = new THREE.PlaneGeometry(size, size)
            const uv = card.getAttribute('uv')
            for (let corner = 0; corner < 4; corner += 1) uv.setY(corner, BARK + 0.02 + uv.getY(corner) * (0.98 - BARK))
            const lift = 0.9 + random() * 0.14
            card.rotateZ(random() * 6).applyQuaternion(turn.setFromUnitVectors(forward, facing)).translate(point.x * radius * lift, point.y * radius * lift * squash, point.z * radius * lift)
            const position = card.getAttribute('position')
            const normal = card.getAttribute('normal')
            for (let corner = 0; corner < 4; corner += 1) {
                facing.fromBufferAttribute(position, corner).normalize()
                normal.setXYZ(corner, facing.x, facing.y + 0.3, facing.z)
            }
            tinted(card, p => (0.5 + 0.5 * Math.min(1, p.length() / radius)) * (0.62 + 0.38 * Math.min(1, Math.max(0, p.y / radius * 0.6 + 0.6))))
            parts.push(card.translate(x, y, z))
        }
    }
    return join(parts)
}

// Rough grass standing at the edges of things: long blades fanning from one
// foot, a few gone to straw or seed.
export const grassTuftTexture = () => paintedTexture('grass-tuft-1', 512, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    const tones = ['#26361a', '#344a20', '#45602a', '#587636', '#8a8448', '#6d7a3a']
    for (let index = 0; index < 150; index += 1) {
        const late = index / 150
        const foot = size * (0.5 + (random() - 0.5) * 0.62)
        const tall = size * (0.34 + random() * 0.6)
        const lean = (foot / size - 0.5) * size * 0.5 + (random() - 0.5) * size * 0.34
        const tip = Math.min(size - 6, Math.max(6, foot + lean))
        const wide = 3.5 + random() * 5
        const colour = tones[Math.min(tones.length - 1, Math.floor(late * 3.4 + random() * 2.6))]
        context.fillStyle = colour
        context.beginPath()
        context.moveTo(foot - wide, size)
        context.quadraticCurveTo(foot - wide * 0.6 + lean * 0.2, size - tall * 0.6, tip, size - tall)
        context.quadraticCurveTo(foot + wide * 0.6 + lean * 0.2, size - tall * 0.6, foot + wide, size)
        context.fill()
        if (random() < 0.12) {
            context.fillStyle = '#a89a62'
            for (let seed = 0; seed < 6; seed += 1) {
                context.beginPath(); context.ellipse(tip + (random() - 0.5) * 7, Math.max(6, size - tall + seed * 5), 2.6, 5, (random() - 0.5), 0, Math.PI * 2); context.fill()
            }
        }
    }
})
// Three crossed cards, a unit tall, darker at the foot.
export function grassTuft(seed) {
    const random = seeded(seed)
    return join([0, 1, 2].map(turn => {
        const card = new THREE.PlaneGeometry(1.25, 1, 1, 2).translate(0, 0.5, 0)
        // Clear of the picture's edges, whose wrap would draw the blades' feet above their tips.
        const uv = card.getAttribute('uv')
        for (let index = 0; index < uv.count; index += 1) uv.setXY(index, 0.03 + uv.getX(index) * 0.94, 0.03 + uv.getY(index) * 0.94)
        const position = card.getAttribute('position')
        for (let index = 0; index < position.count; index += 1) position.setZ(index, position.getY(index) ** 2 * (0.16 + random() * 0.1))
        card.rotateY(turn * Math.PI / 3 + random() * 0.5)
        const normal = card.getAttribute('normal')
        for (let index = 0; index < normal.count; index += 1) normal.setXYZ(index, 0, 1, 0)
        return paint(card, p => 0.4 + 0.6 * Math.min(1, p.y * 1.4))
    }))
}
