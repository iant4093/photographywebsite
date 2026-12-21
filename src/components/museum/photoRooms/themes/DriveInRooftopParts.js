import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { glowTexture, seeded } from '../kit'
import { surface } from './roomSurfaces'

// Modelling helpers shared by the Starlight Drive-In and the Neon Rooftop:
// an asset is built from many small parts (rounded boxes, lathed shells,
// tubes) placed in its own frame, merged into one geometry per material so
// a detailed prop still draws in a handful of calls.

const scratch = { matrix: new THREE.Matrix4(), quaternion: new THREE.Quaternion(), euler: new THREE.Euler() }

// A transform from a position, Euler angles and a scale (number or [x, y, z]).
export function transform(position = [0, 0, 0], rotation = [0, 0, 0], scale = 1) {
    scratch.euler.set(rotation[0], rotation[1], rotation[2], rotation[3] ?? 'XYZ')
    scratch.quaternion.setFromEuler(scratch.euler)
    const s = Array.isArray(scale) ? scale : [scale, scale, scale]
    return new THREE.Matrix4().compose(new THREE.Vector3(...position), scratch.quaternion, new THREE.Vector3(...s))
}

// Collects parts by material key; `build()` returns { key: merged geometry }.
// Every part is made non-indexed with position, normal and uv, so any mix
// of three's primitives merges. An optional colour tints that part (vertex
// colours: give the material `vertexColors: true`).
export function partsBuilder() {
    const groups = new Map()
    const colour = new THREE.Color()
    const api = {
        add(key, geometry, position, rotation, scale, tint = null) {
            return api.addMatrix(key, geometry, transform(position, rotation, scale), tint)
        },
        addMatrix(key, geometry, matrix, tint = null) {
            const part = geometry.index ? geometry.toNonIndexed() : geometry.clone()
            const own = part.getAttribute('color')
            for (const name of Object.keys(part.attributes)) if (!['position', 'normal', 'uv'].includes(name)) part.deleteAttribute(name)
            if (!part.getAttribute('uv')) part.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(part.getAttribute('position').count * 2), 2))
            if (!part.getAttribute('normal')) part.computeVertexNormals()
            part.applyMatrix4(matrix)
            colour.set(tint ?? '#ffffff')
            const count = part.getAttribute('position').count
            const colours = new Float32Array(count * 3)
            for (let index = 0; index < count; index += 1) {
                colour.toArray(colours, index * 3)
                if (own) for (let axis = 0; axis < 3; axis += 1) colours[index * 3 + axis] *= own.getComponent(index, axis)
            }
            part.setAttribute('color', new THREE.BufferAttribute(colours, 3))
            if (!groups.has(key)) groups.set(key, [])
            groups.get(key).push(part)
            return api
        },
        // Parts placed inside a parent's frame (a matrix from `transform`).
        within(parent) {
            return {
                add: (key, geometry, position, rotation, scale, tint = null) => api.addMatrix(key, geometry, parent.clone().multiply(transform(position, rotation, scale)), tint),
            }
        },
        build() {
            const result = {}
            for (const [key, parts] of groups) {
                result[key] = mergeGeometries(parts)
                // Each part's bounds, for clipping checks in development.
                result[key].userData.parts = parts.map(part => {
                    part.computeBoundingBox()
                    return part.boundingBox
                })
                parts.forEach(part => part.dispose())
            }
            groups.clear()
            return result
        },
    }
    return api
}

// ----------------------------------------------------------- primitives

const cache = new Map()
const cached = (key, make) => {
    if (!cache.has(key)) cache.set(key, make())
    return cache.get(key)
}

// A unit box with rounded edges (radius as a fraction of 1), scaled per part.
export const roundedBox = (width, height, depth, radius = 0.02, segments = 1) => cached(`rb:${width}:${height}:${depth}:${radius}:${segments}`,
    () => new RoundedBoxGeometry(width, height, depth, segments, Math.min(radius, width / 2 - 1e-4, height / 2 - 1e-4, depth / 2 - 1e-4)))
export const box = (width, height, depth) => cached(`b:${width}:${height}:${depth}`, () => new THREE.BoxGeometry(width, height, depth))
export const cylinder = (top, bottom, height, segments = 12, open = false) => cached(`c:${top}:${bottom}:${height}:${segments}:${open}`,
    () => new THREE.CylinderGeometry(top, bottom, height, segments, 1, open))
export const sphere = (radius, width = 10, height = 8) => cached(`s:${radius}:${width}:${height}`, () => new THREE.SphereGeometry(radius, width, height))
export const torus = (radius, tube, radial = 6, tubular = 20, arc = Math.PI * 2) => cached(`t:${radius}:${tube}:${radial}:${tubular}:${arc}`,
    () => new THREE.TorusGeometry(radius, tube, radial, tubular, arc))

// A box whose UVs run in metres on every face, so a tiling texture (brick,
// planks) keeps its true size whatever the box's proportions.
export const metricBox = (width, height, depth) => cached(`mb:${width}:${height}:${depth}`, () => {
    const geometry = new THREE.BoxGeometry(width, height, depth)
    const uv = geometry.getAttribute('uv')
    // Faces in order +x, -x, +y, -y, +z, -z; four vertices each.
    const spans = [[depth, height], [depth, height], [width, depth], [width, depth], [width, height], [width, height]]
    spans.forEach(([u, v], face) => {
        for (let vertex = face * 4; vertex < face * 4 + 4; vertex += 1) uv.setXY(vertex, uv.getX(vertex) * u, uv.getY(vertex) * v)
    })
    return geometry
})

// A tube along points (a cable, a rail, a bent pipe).
export function tube(points, radius = 0.01, segments = 24, radial = 6) {
    const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)))
    return new THREE.TubeGeometry(curve, segments, radius, radial, false)
}

// A round bar between two points.
export function rod(from, to, radius = 0.02, segments = 8) {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const direction = b.clone().sub(a)
    const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), segments, 1)
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()))
    geometry.translate(...a.add(b).multiplyScalar(0.5).toArray())
    return geometry
}

// A square bar (angle iron, timber) between two points.
export function bar(from, to, width = 0.04, depth = width) {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const direction = b.clone().sub(a)
    const geometry = new THREE.BoxGeometry(width, direction.length(), depth)
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()))
    geometry.translate(...a.add(b).multiplyScalar(0.5).toArray())
    return geometry
}

// A turned shell from a profile of [radius, height] points.
export const lathe = (key, profile, segments = 24) => cached(`l:${key}:${segments}`,
    () => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments))

// A leafy clump: lumpy blobs merged, shaded darker underneath (vertex colours).
export function shrubGeometry(seed, { blobs = 6, radius = 0.5, height = 0.9, spread = 0.4, detail = 1 } = {}) {
    return cached(`shrub:${seed}:${blobs}:${radius}:${height}:${spread}:${detail}`, () => {
        const random = seeded(seed)
        const parts = []
        for (let index = 0; index < blobs; index += 1) {
            const r = radius * (0.55 + random() * 0.45)
            const solid = new THREE.IcosahedronGeometry(r, detail)
            solid.deleteAttribute('normal')
            solid.deleteAttribute('uv')
            const geometry = mergeVertices(solid)
            solid.dispose()
            const position = geometry.getAttribute('position')
            const point = new THREE.Vector3()
            const phase = [random() * 6, random() * 6, random() * 6]
            for (let vertex = 0; vertex < position.count; vertex += 1) {
                point.fromBufferAttribute(position, vertex)
                const n = point.clone().normalize()
                const bump = 1 + 0.18 * Math.sin(n.x * 5 + phase[0]) * Math.sin(n.y * 6 + phase[1]) + 0.12 * Math.sin(n.z * 9 + phase[2])
                point.multiplyScalar(bump)
                position.setXYZ(vertex, point.x, point.y, point.z)
            }
            const angle = random() * Math.PI * 2
            const out = index ? spread * (0.4 + random() * 0.6) : 0
            geometry.translate(Math.cos(angle) * out, r * 0.8 + random() * (height - r * 1.6), Math.sin(angle) * out)
            geometry.computeVertexNormals()
            geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(position.count * 2), 2))
            parts.push(geometry.toNonIndexed())
            geometry.dispose()
        }
        const merged = mergeGeometries(parts)
        parts.forEach(part => part.dispose())
        // Darker in the shaded heart and underneath, lighter at the tips.
        const position = merged.getAttribute('position')
        const colours = new Float32Array(position.count * 3)
        for (let vertex = 0; vertex < position.count; vertex += 1) {
            const y = position.getY(vertex) / height
            const out = Math.hypot(position.getX(vertex), position.getZ(vertex)) / (radius + spread)
            const shade = 0.45 + 0.4 * Math.min(1, y) + 0.25 * Math.min(1, out) + (random() - 0.5) * 0.15
            colours.set([shade, shade * (0.95 + random() * 0.1), shade], vertex * 3)
        }
        merged.setAttribute('color', new THREE.BufferAttribute(colours, 3))
        return merged
    })
}

// Blades of grass or fronds fanning from a point (vertex colours: dark at the root).
export function bladesGeometry(seed, { count = 18, height = 0.6, width = 0.035, lean = 0.5, spread = 0.12 } = {}) {
    return cached(`blades:${seed}:${count}:${height}:${width}:${lean}:${spread}`, () => {
        const random = seeded(seed)
        const positions = []
        const colours = []
        const normals = []
        for (let index = 0; index < count; index += 1) {
            const angle = random() * Math.PI * 2
            const h = height * (0.6 + random() * 0.4)
            const tilt = lean * (0.3 + random() * 0.7)
            const ox = Math.cos(angle) * spread * random()
            const oz = Math.sin(angle) * spread * random()
            const dx = Math.cos(angle)
            const dz = Math.sin(angle)
            const side = [-dz * width, dx * width]
            const segs = 3
            for (let s = 0; s < segs; s += 1) {
                const t0 = s / segs
                const t1 = (s + 1) / segs
                const at = t => [ox + dx * tilt * h * t * t, h * t, oz + dz * tilt * h * t * t]
                const w0 = 1 - t0
                const w1 = 1 - t1
                const a = at(t0)
                const b = at(t1)
                const quad = [
                    [a[0] - side[0] * w0, a[1], a[2] - side[1] * w0], [a[0] + side[0] * w0, a[1], a[2] + side[1] * w0],
                    [b[0] + side[0] * w1, b[1], b[2] + side[1] * w1], [b[0] - side[0] * w1, b[1], b[2] - side[1] * w1],
                ]
                for (const vertex of [0, 1, 2, 0, 2, 3]) {
                    positions.push(...quad[vertex])
                    const shade = 0.35 + 0.65 * (vertex === 2 || vertex === 3 ? t1 : t0)
                    colours.push(shade, shade, shade)
                    normals.push(dx * 0.3, 0.9, dz * 0.3)
                }
            }
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2))
        return geometry
    })
}

// A flat panel shape with rounded corners (for sign backers and plates), extruded with a bevel.
export function plateGeometry(width, height, depth, radius = 0.04, bevel = 0.01) {
    return cached(`plate:${width}:${height}:${depth}:${radius}:${bevel}`, () => {
        const w = width / 2 - bevel
        const h = height / 2 - bevel
        const r = Math.min(radius, w, h)
        const shape = new THREE.Shape()
        shape.moveTo(-w + r, -h)
        shape.lineTo(w - r, -h)
        shape.quadraticCurveTo(w, -h, w, -h + r)
        shape.lineTo(w, h - r)
        shape.quadraticCurveTo(w, h, w - r, h)
        shape.lineTo(-w + r, h)
        shape.quadraticCurveTo(-w, h, -w, h - r)
        shape.lineTo(-w, -h + r)
        shape.quadraticCurveTo(-w, -h, -w + r, -h)
        const geometry = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, depth - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel,
            bevelSize: bevel, bevelSegments: 2, curveSegments: 4 })
        geometry.translate(0, 0, -depth / 2 + bevel)
        // UVs 0..1 across the face.
        const position = geometry.getAttribute('position')
        const uv = geometry.getAttribute('uv')
        for (let index = 0; index < position.count; index += 1) uv.setXY(index, position.getX(index) / width + 0.5, position.getY(index) / height + 0.5)
        return geometry
    })
}

// A dish (satellite bowl, pan): a thin turned shell, concave side up, with a
// rolled lip, solid from both sides. Radius, depth and wall thickness.
export const dishGeometry = (radius, depth, thickness = 0.012, segments = 28) => cached(`dish:${radius}:${depth}:${thickness}:${segments}`, () => {
    const profile = []
    const steps = 8
    for (let step = 0; step <= steps; step += 1) {
        const r = Math.max(0.001, radius * step / steps)
        profile.push(new THREE.Vector2(r, depth * (r / radius) ** 2))
    }
    profile.push(new THREE.Vector2(radius + thickness * 1.5, depth + thickness * 0.5), new THREE.Vector2(radius + thickness, depth + thickness * 2))
    for (let step = steps; step >= 0; step -= 1) {
        const r = Math.max(0.001, radius * step / steps)
        profile.push(new THREE.Vector2(r, depth * (r / radius) ** 2 + thickness))
    }
    return new THREE.LatheGeometry(profile, segments)
})

// Repeated parts as one BatchedMesh per material: a single draw each, and
// (with `cull`) the instances out of view skipped. `items` are
// { geometry, matrix } or { geometry, position, rotation, scale }, with an
// optional `color`. Geometries keep only `attributes`, all indexed.
const batchable = new WeakMap()
function batchGeometry(geometry, attributes) {
    const key = attributes.join()
    let own = batchable.get(geometry)
    if (!own) batchable.set(geometry, own = {})
    if (own[key]) return own[key]
    const result = new THREE.BufferGeometry()
    const count = geometry.getAttribute('position').count
    for (const name of attributes) {
        result.setAttribute(name, geometry.getAttribute(name) ?? new THREE.Float32BufferAttribute(new Float32Array(count * (name === 'uv' ? 2 : 3)), name === 'uv' ? 2 : 3))
    }
    result.setIndex(geometry.index ?? Array.from({ length: count }, (_, index) => index))
    return own[key] = result
}

export function makeBatch(material, items, { attributes = ['position', 'normal', 'uv'], cull = true, sort = material.transparent, renderOrder } = {}) {
    const shapes = new Map(items.map(({ geometry }) => [geometry, batchGeometry(geometry, attributes)]))
    let vertices = 0
    let indices = 0
    for (const shape of shapes.values()) {
        vertices += shape.getAttribute('position').count
        indices += shape.index.count
    }
    const mesh = new THREE.BatchedMesh(items.length, vertices, indices, material)
    const ids = new Map([...shapes].map(([geometry, shape]) => [geometry, mesh.addGeometry(shape)]))
    const colour = new THREE.Color()
    const tinted = items.some(item => item.color)
    for (const item of items) {
        const id = mesh.addInstance(ids.get(item.geometry))
        mesh.setMatrixAt(id, item.matrix ?? transform(item.position, item.rotation, item.scale))
        if (tinted) mesh.setColorAt(id, colour.set(item.color ?? '#ffffff'))
    }
    mesh.perObjectFrustumCulled = cull
    mesh.sortObjects = sort
    mesh.renderOrder = renderOrder ?? (material.transparent ? 2 : 0)
    mesh.computeBoundingBox()
    mesh.computeBoundingSphere()
    return mesh
}

// Frees a batch's GPU copies; drawn again, it uploads them again.
export function releaseBatch(mesh) {
    mesh.geometry.dispose()
    for (const texture of [mesh._matricesTexture, mesh._indirectTexture, mesh._colorsTexture]) texture?.dispose()
}

// Materials both rooms share: vertex-coloured metal mirroring `env`, a glow
// sprite whose opacity is set every frame, and halos drawn as points.
// Metal carries surface detail (roomSurfaces.js, on kit surfaceDetail): bright polished metal
// reads as chrome, bare metal as worn steel, the rest as painted steel;
// `kind` picks another and `detail` overrides its numbers.
export const metalKind = (roughness, metalness) => (metalness >= 0.95 && roughness <= 0.25 ? 'chrome' : metalness >= 0.6 ? 'steel' : 'paint')
export const metal = (color, roughness, metalness, env, { kind = metalKind(roughness, metalness), detail, ...extra } = {}) => surface(
    new THREE.MeshStandardMaterial({ color, roughness, metalness, envMap: env, envMapIntensity: 1, vertexColors: true, ...extra }), kind, detail)
export const glowSprite = (color, softness = 1.6) => new THREE.SpriteMaterial({ map: glowTexture(softness), color, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false })
export const glowPointsMaterial = (size, opacity) => new THREE.PointsMaterial({ size, map: glowTexture(1.4), vertexColors: true, transparent: true, opacity,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true })
