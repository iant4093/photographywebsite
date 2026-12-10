// Browser-side half of tests/browser/museum-collision-sweep.mjs. The Vite dev
// server serves this module, so it shares the app's three.js and collision
// code. It measures the rendered scene's triangles against the layout colliders.
import * as THREE from 'three'
import { isMuseumVisitorPositionWalkable, isMuseumWheelchairPositionWalkable, museumEmoteFits, MUSEUM_VISITOR_RADIUS } from '../../src/utils/museumVisitorMotion.js'
import { museumWheelchairCollisionLayout, MUSEUM_WHEELCHAIR } from '../../src/utils/museumWheelchairs.js'
import { MUSEUM_EMOTES, museumEmoteReach } from '../../src/utils/museumEmotes.js'
import { MUSEUM_DIMENSIONS } from '../../src/utils/museumLayout.js'
import { MUSEUM_CROUCH } from '../../src/utils/museumMovement.js'

export { MUSEUM_EMOTES, MUSEUM_VISITOR_RADIUS, MUSEUM_WHEELCHAIR }

// Rugs, runners, thresholds and fringe are stood on, not walked into.
export const FLOOR_CUT = 0.07
// Body envelopes are measured in 5 cm height bands up to 2.6 m.
export const BAND = 0.05
export const BANDS = 52
const CELL = 0.5

const matrix = new THREE.Matrix4()
const instance = new THREE.Matrix4()
const point = new THREE.Vector3()

function visible(object) {
    for (let node = object; node; node = node.parent) if (!node.visible) return false
    return true
}

function ancestry(object, depth = 4) {
    const names = []
    for (let node = object; node && names.length < depth; node = node.parent) if (node.name) names.push(node.name)
    return names.join('<')
}

function describe(mesh, extra = '') {
    const material = [mesh.material].flat()[0]
    const color = material?.color ? `#${material.color.getHexString()}` : ''
    return `${ancestry(mesh) || mesh.type}${extra}:${mesh.geometry.type}${color ? ':' + color : ''}`
}

function nonPhysical(mesh) {
    const materials = [mesh.material].flat()
    return materials.every(material => !material || material.visible === false
        || (material.transparent && material.depthWrite === false)
        || material.blending === THREE.AdditiveBlending)
}

// Every opaque, visible triangle in world space, bucketed on a 0.5 m XZ grid.
// Skinned meshes (visitors), the gallery cat (it walks out of the way) and
// anything under `skip` names are left out.
export function indexScene(root, { skip = /^(visitor-model|contact-shadows|museum-cat)$/, maxY = 4.6 } = {}) {
    root.updateMatrixWorld(true)
    const tris = []
    const owners = []
    const ownerIds = new Map()
    const ownerOf = (key) => {
        if (!ownerIds.has(key)) { ownerIds.set(key, owners.length); owners.push(key) }
        return ownerIds.get(key)
    }
    const addGeometry = (geometry, world, owner, start = 0, count = Infinity) => {
        const position = geometry.getAttribute('position')
        if (!position) return
        const index = geometry.index
        const total = Math.min(count, index ? index.count : position.count)
        for (let i = start; i < start + total - 2; i += 3) {
            const triangle = []
            for (let corner = 0; corner < 3; corner += 1) {
                const vertex = index ? index.getX(i + corner) : i + corner
                point.fromBufferAttribute(position, vertex).applyMatrix4(world)
                triangle.push(point.x, point.y, point.z)
            }
            const top = Math.max(triangle[1], triangle[4], triangle[7])
            const bottom = Math.min(triangle[1], triangle[4], triangle[7])
            if (top < FLOOR_CUT || bottom > maxY) continue
            tris.push(...triangle)
            ownerIndexes.push(owner)
        }
    }
    const ownerIndexes = []
    const stack = [root]
    while (stack.length) {
        const object = stack.pop()
        if (!object.visible || skip.test(object.name)) continue
        stack.push(...object.children)
        if (!object.isMesh || object.isSkinnedMesh || nonPhysical(object)) continue
        const chair = ancestry(object, 64).match(/wheelchair-\d+/)?.[0] ?? null
        if (object.isBatchedMesh) {
            for (let id = 0; id < object._instanceInfo.length; id += 1) {
                const info = object._instanceInfo[id]
                if (!info?.active || !info.visible) continue
                const geometryId = object.getGeometryIdAt(id)
                const range = object.getGeometryRangeAt(geometryId)
                object.getMatrixAt(id, instance)
                matrix.multiplyMatrices(object.matrixWorld, instance)
                const indexed = Boolean(object.geometry.index)
                addGeometry(object.geometry, matrix, ownerOf(describe(object, `#g${geometryId}`) + (chair ? `@${chair}` : '')),
                    indexed ? range.indexStart : range.vertexStart, indexed ? range.indexCount : range.vertexCount)
            }
        } else if (object.isInstancedMesh) {
            for (let id = 0; id < object.count; id += 1) {
                object.getMatrixAt(id, instance)
                matrix.multiplyMatrices(object.matrixWorld, instance)
                addGeometry(object.geometry, matrix, ownerOf(describe(object, '#i') + (chair ? `@${chair}` : '')))
            }
        } else {
            const range = object.geometry.drawRange
            addGeometry(object.geometry, object.matrixWorld, ownerOf(describe(object) + (chair ? `@${chair}` : '')),
                range.start, range.count)
        }
    }
    const count = ownerIndexes.length
    const data = Float32Array.from(tris)
    const bounds = new Float32Array(count * 6)
    const cells = new Map()
    for (let t = 0; t < count; t += 1) {
        const o = t * 9
        const b = t * 6
        bounds[b] = Math.min(data[o], data[o + 3], data[o + 6])
        bounds[b + 1] = Math.max(data[o], data[o + 3], data[o + 6])
        bounds[b + 2] = Math.min(data[o + 1], data[o + 4], data[o + 7])
        bounds[b + 3] = Math.max(data[o + 1], data[o + 4], data[o + 7])
        bounds[b + 4] = Math.min(data[o + 2], data[o + 5], data[o + 8])
        bounds[b + 5] = Math.max(data[o + 2], data[o + 5], data[o + 8])
        for (let ix = Math.floor(bounds[b] / CELL); ix <= Math.floor(bounds[b + 1] / CELL); ix += 1) {
            for (let iz = Math.floor(bounds[b + 4] / CELL); iz <= Math.floor(bounds[b + 5] / CELL); iz += 1) {
                const key = ix * 100003 + iz
                let list = cells.get(key)
                if (!list) cells.set(key, list = [])
                list.push(t)
            }
        }
    }
    return { data, bounds, cells, owner: Int32Array.from(ownerIndexes), owners, count }
}

function candidates(index, x, z, reach) {
    const found = new Set()
    for (let ix = Math.floor((x - reach) / CELL); ix <= Math.floor((x + reach) / CELL); ix += 1) {
        for (let iz = Math.floor((z - reach) / CELL); iz <= Math.floor((z + reach) / CELL); iz += 1) {
            const list = index.cells.get(ix * 100003 + iz)
            if (list) for (const t of list) found.add(t)
        }
    }
    return found
}

export function clipSlab(polygon, y0, y1) {
    const clip = (points, keep, intersect) => {
        const result = []
        for (let i = 0; i < points.length; i += 1) {
            const a = points[i]
            const b = points[(i + 1) % points.length]
            const inA = keep(a)
            const inB = keep(b)
            if (inA) result.push(a)
            if (inA !== inB) result.push(intersect(a, b))
        }
        return result
    }
    const lerpAt = y => (a, b) => {
        const t = (y - a[1]) / (b[1] - a[1])
        return [a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t]
    }
    const above = clip(polygon, p => p[1] >= y0, lerpAt(y0))
    return above.length ? clip(above, p => p[1] <= y1, lerpAt(y1)) : above
}

// Horizontal distance from the vertical line at (x, z) to a convex XZ polygon,
// and the polygon's closest point (written to `closestOut` when given).
export function planarDistance(points, x, z, closestOut = null) {
    let inside = points.length >= 3
    let sign = 0
    let best = Infinity
    for (let i = 0; i < points.length; i += 1) {
        const [ax, ay, az] = points[i]
        const [bx, by, bz] = points[(i + 1) % points.length]
        const ex = bx - ax
        const ez = bz - az
        const cross = ex * (z - az) - ez * (x - ax)
        if (Math.abs(cross) > 1e-9) {
            if (sign && Math.sign(cross) !== sign) inside = false
            sign ||= Math.sign(cross)
        }
        const length = ex * ex + ez * ez
        const t = length ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / length)) : 0
        const distance = Math.hypot(ax + ex * t - x, az + ez * t - z)
        if (distance < best) {
            best = distance
            if (closestOut) closestOut.splice(0, 3, ax + ex * t, ay + (by - ay) * t, az + ez * t)
        }
    }
    // A sliver clipped at a band edge has no area to contain the point.
    let area = 0
    for (let i = 0; i < points.length; i += 1) {
        const [ax, , az] = points[i]
        const [bx, , bz] = points[(i + 1) % points.length]
        area += ax * bz - bx * az
    }
    if (inside && sign && Math.abs(area) > 1e-8) {
        if (closestOut) closestOut.splice(0, 3, x, points[0][1], z)
        return 0
    }
    return best
}

// Deepest overlap of a stack of vertical cylinder bands ({ y0, y1, r }) with
// the indexed triangles. Positive depth means a visible body inside geometry.
export function profilePenetration(index, x, z, bands, { lift = 0, ignore = null } = {}) {
    const reach = Math.max(...bands.map(band => band.r))
    const top = Math.max(...bands.map(band => band.y1)) + lift
    const bottom = Math.min(...bands.map(band => band.y0)) + lift
    let worst = { depth: -Infinity, owner: null, y: null, at: null }
    for (const t of candidates(index, x, z, reach)) {
        const b = t * 6
        if (index.bounds[b + 3] < bottom || index.bounds[b + 2] > top) continue
        if (ignore && ignore.test(index.owners[index.owner[t]])) continue
        const dx = Math.max(index.bounds[b] - x, 0, x - index.bounds[b + 1])
        const dz = Math.max(index.bounds[b + 4] - z, 0, z - index.bounds[b + 5])
        if (Math.hypot(dx, dz) > reach) continue
        const o = t * 9
        const triangle = [[index.data[o], index.data[o + 1], index.data[o + 2]],
            [index.data[o + 3], index.data[o + 4], index.data[o + 5]], [index.data[o + 6], index.data[o + 7], index.data[o + 8]]]
        for (const band of bands) {
            const y0 = band.y0 + lift
            const y1 = band.y1 + lift
            if (index.bounds[b + 3] < y0 || index.bounds[b + 2] > y1) continue
            const clipped = clipSlab(triangle, y0, y1)
            if (!clipped.length) continue
            const near = []
            const depth = band.r - planarDistance(clipped, x, z, near)
            if (depth > worst.depth) {
                worst = { depth, owner: index.owners[index.owner[t]], y: (y0 + y1) / 2, at: near.map(v => Math.round(v * 1000) / 1000) }
            }
        }
    }
    return worst
}

// First point along the 2D segment (x, z) -> (x + dx, z + dz) inside a
// convex XZ polygon, as a share of the segment, or Infinity (Cyrus-Beck).
function segmentEntry(points, x, z, dx, dz) {
    let area = 0
    for (let i = 0; i < points.length; i += 1) {
        const [ax, , az] = points[i]
        const [bx, , bz] = points[(i + 1) % points.length]
        area += ax * bz - bx * az
    }
    if (points.length < 3 || Math.abs(area) < 1e-8) return Infinity
    let enter = 0
    let leave = 1
    for (let i = 0; i < points.length; i += 1) {
        const [ax, , az] = points[i]
        const [bx, , bz] = points[(i + 1) % points.length]
        // Inward normal of edge a->b for this winding.
        const nx = -(bz - az) * Math.sign(area)
        const nz = (bx - ax) * Math.sign(area)
        const along = nx * dx + nz * dz
        const offset = nx * (x - ax) + nz * (z - az)
        if (Math.abs(along) < 1e-12) {
            if (offset < 0) return Infinity
            continue
        }
        const t = -offset / along
        if (along > 0) enter = Math.max(enter, t)
        else leave = Math.min(leave, t)
        if (enter > leave) return Infinity
    }
    return enter
}

// Deepest intrusion of geometry into an emote's directional reach: `sectors`
// holds the reach (m) in equal wedges around the body (wedge 0 ahead, turning
// left) for a body facing `yaw`. Three rays per wedge, from the floor cut up to
// `top`. Positive depth means the move would put a hand or foot through it.
export function sectorPenetration(index, x, z, sectors, yaw, { top = 2.6, floor = FLOOR_CUT, ignore = null } = {}) {
    const reach = Math.max(...sectors)
    const wedge = 2 * Math.PI / sectors.length
    let worst = { depth: -Infinity, owner: null, y: null, at: null }
    const polygons = []
    for (const t of candidates(index, x, z, reach)) {
        const b = t * 6
        if (index.bounds[b + 3] < floor || index.bounds[b + 2] > top) continue
        if (ignore && ignore.test(index.owners[index.owner[t]])) continue
        const dx = Math.max(index.bounds[b] - x, 0, x - index.bounds[b + 1])
        const dz = Math.max(index.bounds[b + 4] - z, 0, z - index.bounds[b + 5])
        if (Math.hypot(dx, dz) > reach) continue
        const o = t * 9
        const clipped = clipSlab([[index.data[o], index.data[o + 1], index.data[o + 2]],
            [index.data[o + 3], index.data[o + 4], index.data[o + 5]], [index.data[o + 6], index.data[o + 7], index.data[o + 8]]], floor, top)
        if (clipped.length) polygons.push([t, clipped])
    }
    sectors.forEach((length, index_) => {
        for (const offset of [-1 / 3, 0, 1 / 3]) {
            const angle = yaw + (index_ + offset) * wedge
            const dx = -Math.sin(angle) * length
            const dz = -Math.cos(angle) * length
            for (const [t, polygon] of polygons) {
                const entry = segmentEntry(polygon, x, z, dx, dz)
                if (!Number.isFinite(entry)) continue
                const depth = length * (1 - entry)
                if (depth > worst.depth) {
                    worst = { depth, owner: index.owners[index.owner[t]], y: null,
                        at: [x + dx * entry, z + dz * entry].map(v => Math.round(v * 1000) / 1000) }
                }
            }
        }
    })
    return worst
}

const ab = new THREE.Vector3()
const ac = new THREE.Vector3()
const ap = new THREE.Vector3()
const closest = new THREE.Vector3()
const triangle3 = new THREE.Triangle()

// Distance from a point (the camera) to the nearest indexed triangle.
export function nearestSurface(index, x, y, z, reach = 0.6, ignore = null) {
    let best = { distance: Infinity, owner: null }
    const target = new THREE.Vector3(x, y, z)
    for (const t of candidates(index, x, z, reach)) {
        const b = t * 6
        if (index.bounds[b + 3] < y - reach || index.bounds[b + 2] > y + reach) continue
        if (ignore && ignore.test(index.owners[index.owner[t]])) continue
        const o = t * 9
        triangle3.a.set(index.data[o], index.data[o + 1], index.data[o + 2])
        triangle3.b.set(index.data[o + 3], index.data[o + 4], index.data[o + 5])
        triangle3.c.set(index.data[o + 6], index.data[o + 7], index.data[o + 8])
        ab.subVectors(triangle3.b, triangle3.a)
        ac.subVectors(triangle3.c, triangle3.a)
        ap.crossVectors(ab, ac)
        if (ap.lengthSq() < 1e-14) continue
        triangle3.closestPointToPoint(target, closest)
        const distance = closest.distanceTo(target)
        if (distance < best.distance) best = { distance, owner: index.owners[index.owner[t]], at: closest.toArray().map(v => Math.round(v * 1000) / 1000) }
    }
    return best
}

// Points where the collider is pressed against something: walkable grid
// points whose axis neighbour is blocked, refined to 1 mm along that axis.
export function pressedPositions(walkable, { minX, maxX, minZ, maxZ }, step = 0.05) {
    const result = []
    const refine = (x, z, dx, dz) => {
        let low = 0
        let high = 1
        for (let i = 0; i < 12; i += 1) {
            const mid = (low + high) / 2
            if (walkable(x + dx * mid, z + dz * mid)) low = mid
            else high = mid
        }
        return [x + dx * low, z + dz * low]
    }
    const columns = Math.ceil((maxX - minX) / step)
    const rows = Math.ceil((maxZ - minZ) / step)
    let previousRow = null
    let row = new Uint8Array(columns + 1)
    for (let j = 0; j <= rows; j += 1) {
        const z = minZ + j * step
        for (let i = 0; i <= columns; i += 1) row[i] = walkable(minX + i * step, z) ? 1 : 0
        for (let i = 0; i <= columns; i += 1) {
            const x = minX + i * step
            if (i > 0 && row[i] !== row[i - 1]) {
                result.push(row[i] ? refine(x, z, -step, 0) : refine(x - step, z, step, 0))
            }
            if (previousRow && row[i] !== previousRow[i]) {
                result.push(row[i] ? refine(x, z, 0, -step) : refine(x, z - step, 0, step))
            }
        }
        previousRow = row
        row = new Uint8Array(columns + 1)
    }
    return result
}

export function interiorPositions(walkable, { minX, maxX, minZ, maxZ }, step = 0.3) {
    const result = []
    for (let x = minX; x <= maxX; x += step) for (let z = minZ; z <= maxZ; z += step) if (walkable(x, z)) result.push([x, z])
    return result
}

export function worldBounds(world) {
    if (world.bays) {
        const width = Math.max(...world.bays.map(bay => bay.width))
        return { minX: -width / 2, maxX: width / 2, minZ: world.bays.at(-1).back, maxZ: world.bays[0].front }
    }
    const rooms = world.rooms.map(room => room.bounds)
    return {
        minX: Math.min(-MUSEUM_DIMENSIONS.hallHalfWidth, ...rooms.map(room => room.minX)),
        maxX: Math.max(MUSEUM_DIMENSIONS.hallHalfWidth, ...rooms.map(room => room.maxX)),
        minZ: world.hallBackZ,
        maxZ: MUSEUM_DIMENSIONS.lobbyFrontZ,
    }
}

// Per-height horizontal reach of the skinned meshes under `object`, measured
// from (x, z) in bands of `step` metres from the floor. With `axis` (a yaw),
// only the reach across that heading (left-right) is measured. Vertices
// below FLOOR_CUT are skipped, as the scene's floor-level triangles are.
// `sectors` holds the horizontal reach in SECTORS equal wedges around the
// object's own facing (wedge 0 straight ahead, then turning left), which is
// the directional footprint museumEmoteFits checks.
export const SECTORS = 16
const facing = new THREE.Quaternion()
const local = new THREE.Vector3()

export function measureSkinnedProfile(object, x, z, { floorY = 0, step = BAND, bands = BANDS, axis = null, include = /(^|<)(body|wheelchair(-\d+)?)(<|$)/ } = {}) {
    object.updateWorldMatrix(true, true)
    const radii = new Array(bands).fill(0)
    const sectors = new Array(SECTORS).fill(0)
    object.getWorldQuaternion(facing).invert()
    let top = -Infinity
    object.traverse((mesh) => {
        // Additive glows (the boost rockets' flames) are light, not a body.
        if (!mesh.isMesh || !visible(mesh) || nonPhysical(mesh) || !include.test(ancestry(mesh, 64))) return
        mesh.skeleton?.update()
        const position = mesh.geometry.getAttribute('position')
        for (let i = 0; i < position.count; i += 1) {
            mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld)
            top = Math.max(top, point.y - floorY)
            if (point.y - floorY < FLOOR_CUT) continue
            const band = Math.floor((point.y - floorY) / step)
            const reach = axis === null ? Math.hypot(point.x - x, point.z - z)
                : Math.abs((point.x - x) * Math.cos(axis) - (point.z - z) * Math.sin(axis))
            if (band >= 0 && band < bands) radii[band] = Math.max(radii[band], reach)
            local.set(point.x - x, 0, point.z - z).applyQuaternion(facing)
            const wedge = Math.round(Math.atan2(-local.x, -local.z) / (2 * Math.PI / SECTORS) + SECTORS) % SECTORS
            sectors[wedge] = Math.max(sectors[wedge], Math.hypot(local.x, local.z))
        }
    })
    return { radii, top, sectors }
}

export function profileBands(radii, step = BAND, floor = FLOOR_CUT) {
    return radii.map((r, band) => ({ y0: Math.max(floor, band * step), y1: (band + 1) * step, r }))
        .filter(band => band.r > 0 && band.y1 > floor)
}

export function collision(api) {
    const { world, chairs, ride } = api
    return museumWheelchairCollisionLayout(world, chairs, ride)
}

export const walkers = {
    visitor: (layout, radius = MUSEUM_VISITOR_RADIUS) => (x, z) => isMuseumVisitorPositionWalkable(layout, x, z, radius),
    wheelchair: layout => (x, z) => isMuseumWheelchairPositionWalkable(layout, x, z),
    emote: (layout, emote, yaw = 0) => (x, z) => museumEmoteFits(layout, { x, z }, emote, false, yaw),
}

function keep(list, entry, limit = 12) {
    list.push(entry)
    list.sort((a, b) => b.depth - a.depth)
    if (list.length > limit) list.length = limit
}

const round = value => Math.round(value * 1000) / 1000

// One sweep over a region of the current world. `profiles` holds the measured
// avatar envelopes as band lists; `region` limits the XZ rectangle tested.
export function sweepRegion(index, api, region, profiles, { step = 0.05, interiorStep = 0.35, camera = { near: 0.2 } } = {}) {
    const results = {}
    const add = (category, x, z, hit, extra = {}) => {
        const result = results[category] ??= { tested: 0, over: 0, max: -Infinity, worst: [] }
        result.tested += 1
        if (!(hit.depth > -Infinity)) return
        if (hit.depth > 0.01) result.over += 1
        result.max = Math.max(result.max, hit.depth)
        if (hit.depth > -0.02) keep(result.worst, { depth: round(hit.depth), x: round(x), z: round(z), owner: hit.owner, y: hit.y && round(hit.y), at: hit.at, ...extra })
        // The deepest overlap per mesh, so one offender cannot hide the rest.
        if (hit.depth > 0.01) {
            const owners = result.owners ??= {}
            const key = hit.owner
            if (!owners[key] || owners[key].depth < hit.depth) owners[key] = { depth: round(hit.depth), x: round(x), z: round(z), y: hit.y && round(hit.y), at: hit.at, ...extra }
        }
    }
    const walking = collision(api)
    // A closed curtain stops visitors from the hall side; the room behind it
    // is out of reach until it opens.
    const gated = (walkable, radius) => (x, z) => walkable(x, z) && !(api.world.rooms || []).some(room => !api.passableRoomIds.has(room.id)
        && Math.abs(z - room.centerZ) <= room.width / 2 && (x - room.innerX) * room.side > MUSEUM_DIMENSIONS.portalGateDepth - radius)
    const visitorWalkable = gated(walkers.visitor(walking), MUSEUM_VISITOR_RADIUS)
    const walkPoints = [...pressedPositions(visitorWalkable, region, step), ...interiorPositions(visitorWalkable, region, interiorStep)]
    for (const [x, z] of walkPoints) {
        add('collider', x, z, profilePenetration(index, x, z, profiles.collider))
        add('body', x, z, profilePenetration(index, x, z, profiles.standing))
        for (const lift of [0.16, 0.32, 0.48]) add('jump', x, z, profilePenetration(index, x, z, profiles.standing, { lift }), { lift })
        if (profiles.crouch) add('crouch', x, z, profilePenetration(index, x, z, profiles.crouch))
        // Standing (with head bob), at the top of a jump, and crouched; then the
        // third-person camera, which looks up from as low as knee height.
        for (const eye of [1.88, 1.94, 2.0, 1.94 + 0.48, 1.94 - MUSEUM_CROUCH.eyeDrop, 0.6, 0.8, 1.0, 1.2, 1.4, 1.7, 2.2]) {
            const surface = nearestSurface(index, x, eye, z, camera.near + 0.05)
            add('camera', x, z, { depth: camera.near - surface.distance, owner: surface.owner, y: eye, at: surface.at })
        }
    }
    const rider = api.chairs[0]
    if (rider) {
        const ownChair = new RegExp(`@${rider.id}$`)
        const riding = museumWheelchairCollisionLayout(api.world, api.chairs, rider.id)
        const chairWalkable = gated(walkers.wheelchair(riding), MUSEUM_WHEELCHAIR.radius)
        for (const [x, z] of [...pressedPositions(chairWalkable, region, step), ...interiorPositions(chairWalkable, region, interiorStep)]) {
            add('wheelchair', x, z, profilePenetration(index, x, z, profiles.seated, { ignore: ownChair }))
            const surface = nearestSurface(index, x, MUSEUM_WHEELCHAIR.eyeHeight, z, camera.near + 0.05, ownChair)
            add('camera-chair', x, z, { depth: camera.near - surface.distance, owner: surface.owner, y: MUSEUM_WHEELCHAIR.eyeHeight, at: surface.at })
        }
        for (const emote of MUSEUM_EMOTES.filter(emote => emote.seated && profiles[`seated-${emote.id}`])) {
            const fits = gated((x, z) => museumEmoteFits(riding, { x, z }, emote, true), MUSEUM_WHEELCHAIR.radius)
            for (const [x, z] of [...pressedPositions(fits, region, step * 2), ...interiorPositions(fits, region, interiorStep * 2)]) {
                add(`emote-seated-${emote.id}`, x, z, profilePenetration(index, x, z, profiles[`seated-${emote.id}`], { ignore: ownChair }))
            }
        }
    }
    // Each emote facing four ways: wherever museumEmoteFits lets it start,
    // its measured directional reach must clear the geometry.
    for (const emote of MUSEUM_EMOTES.filter(emote => profiles.sectors?.[emote.id])) {
        for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
            const fits = gated(walkers.emote(walking, emote, yaw), museumEmoteReach(emote))
            for (const [x, z] of [...pressedPositions(fits, region, step * 2), ...interiorPositions(fits, region, interiorStep * 2)]) {
                add(`emote-${emote.id}`, x, z, sectorPenetration(index, x, z, profiles.sectors[emote.id], yaw), { yaw })
            }
        }
    }
    return results
}

// ------------------------------------------------------------------ walking

// Samples the camera (the collider centre) every animation frame together
// with the collider state the controller used. Kept on window: Vite can load
// a second copy of this module after an edit elsewhere in the checkout.
export function startRecorder() {
    const { camera } = window.museumPerfThree()
    if (window.__museumSweepRecording) window.__museumSweepRecording.running = false
    const current = window.__museumSweepRecording = { samples: [], running: true }
    const tick = () => {
        if (!current.running) return
        const api = window.museumPerfWorld()
        current.samples.push({ x: camera.position.x, z: camera.position.z, t: performance.now(), world: api.world,
            layout: collision(api), ride: api.ride, passable: new Set(api.passableRoomIds) })
        requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
}

function walkableFor(sample) {
    const layout = sample.ride ? { ...sample.layout, roundObstacleCorners: true } : sample.layout
    return (x, z, radius) => isMuseumVisitorPositionWalkable(layout, x, z, radius)
}

export function stopRecorder() {
    const recording = window.__museumSweepRecording
    if (!recording) throw new Error('The recorder was lost: the page reloaded')
    const { samples } = recording
    recording.running = false
    const result = { frames: samples.length, inside: 0, maxInside: 0, tunnels: 0, gateBreaches: 0, jitter: 0, maxFrameMs: 0, events: [] }
    const event = (kind, sample, extra = {}) => {
        if (result.events.length < 6) result.events.push({ kind, x: round(sample.x), z: round(sample.z), ...extra })
    }
    for (let i = 0; i < samples.length; i += 1) {
        const sample = samples[i]
        const walkable = walkableFor(sample)
        const radius = sample.ride ? MUSEUM_WHEELCHAIR.radius : MUSEUM_VISITOR_RADIUS
        if (!walkable(sample.x, sample.z, radius - 1e-6)) {
            let low = 0
            let high = radius
            for (let step = 0; step < 14; step += 1) {
                const mid = (low + high) / 2
                if (walkable(sample.x, sample.z, mid)) low = mid
                else high = mid
            }
            result.inside += 1
            result.maxInside = Math.max(result.maxInside, radius - low)
            event('inside', sample, { depth: round(radius - low), ride: sample.ride })
        }
        const previous = samples[i - 1]
        if (!previous) continue
        result.maxFrameMs = Math.max(result.maxFrameMs, sample.t - previous.t)
        const distance = Math.hypot(sample.x - previous.x, sample.z - previous.z)
        // Boarding or leaving a chair moves the camera; the harness never teleports while recording.
        if (previous.ride !== sample.ride || previous.world !== sample.world) continue
        // A frame's path is axis-separated, so its straight chord may cut a
        // convex corner by a few centimetres. Passing through a body cannot.
        const steps = Math.ceil(distance / 0.02)
        for (let step = 1; step < steps; step += 1) {
            const x = previous.x + (sample.x - previous.x) * step / steps
            const z = previous.z + (sample.z - previous.z) * step / steps
            if (!walkable(x, z, radius - 0.04)) {
                result.tunnels += 1
                event('tunnel', sample, { from: [round(previous.x), round(previous.z)] })
                break
            }
        }
        if (!sample.world.bays) {
            for (const room of sample.world.rooms) {
                const before = (previous.x - room.innerX) * room.side
                const after = (sample.x - room.innerX) * room.side
                const stop = MUSEUM_DIMENSIONS.portalGateDepth - radius
                if (Math.abs(sample.z - room.centerZ) <= MUSEUM_DIMENSIONS.doorwayWidth / 2 - radius
                    && before <= stop && after > stop + 1e-6 && !previous.passable.has(room.id) && !sample.passable.has(room.id)) {
                    result.gateBreaches += 1
                    event('gate', sample, { room: room.id })
                }
            }
        }
        const next = samples[i + 1]
        if (next && next.ride === sample.ride) {
            const a = [sample.x - previous.x, sample.z - previous.z]
            const b = [next.x - sample.x, next.z - sample.z]
            const back = samples[i - 2]
            const c = back ? [previous.x - back.x, previous.z - back.z] : null
            const moving = vector => Math.hypot(...vector) > 0.0001
            // A reversal that immediately reverses again is a bounce off a collider.
            if (c && moving(a) && moving(b) && moving(c) && a[0] * b[0] + a[1] * b[1] < 0 && c[0] * a[0] + c[1] * a[1] < 0) {
                result.jitter += 1
                event('jitter', sample)
            }
        }
    }
    window.__museumSweepRecording = null
    return result
}

function random(seed) {
    let state = seed >>> 0
    return () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296)
}

const yawToward = (dx, dz) => Math.atan2(-dx, -dz)

// Scripted approaches: every obstacle head-on and at an angle, every wall,
// corner, doorway jamb and album arch.
export function walkTargets() {
    const api = window.museumPerfWorld()
    const layout = collision(api)
    const walkable = walkers.visitor(layout)
    const targets = []
    const roomAt = (x, z) => api.world.rooms?.find(room => x >= room.bounds.minX && x <= room.bounds.maxX
        && z >= room.bounds.minZ && z <= room.bounds.maxZ)?.id ?? null
    const add = (label, from, toward) => {
        if (!walkable(...from)) return
        const room = roomAt(...from)
        targets.push({ label, from, yaw: yawToward(toward[0] - from[0], toward[1] - from[1]), room, waitRoom: Boolean(room) })
    }
    const obstacles = layout.obstacles || []
    const seen = new Map()
    for (const [index, obstacle] of obstacles.entries()) {
        const name = obstacle.id || obstacle.kind || `obstacle-${index}`
        const kind = (obstacle.kind || name).replace(/-?\d+$/, '').replace(/^category-[^-]+-\d+-/, '')
        const repeat = seen.get(kind) ?? 0
        seen.set(kind, repeat + 1)
        if (kind === 'room-wall-presentation' && repeat % 3) continue
        const [ox, , oz] = obstacle.position
        const [width, , depth] = obstacle.size
        const yaw = Number(obstacle.rotationY) || 0
        // Inverse of intersectsObstacle's world-to-local rotation (Three's rotation.y).
        const world = (lx, lz) => [ox + lx * Math.cos(yaw) + lz * Math.sin(yaw), oz - lx * Math.sin(yaw) + lz * Math.cos(yaw)]
        const faces = [[1, 0, width / 2], [-1, 0, width / 2], [0, 1, depth / 2], [0, -1, depth / 2]]
        const open = faces.filter(([nx, nz, half]) => walkable(...world(nx * (half + 1.6), nz * (half + 1.6))))
        // Every face of the first two of each kind, then one approach each.
        const chosen = repeat < 2 ? open : open.slice(0, 1)
        for (const [face, [nx, nz, half]] of chosen.entries()) {
            const target = world(nx * half, nz * half)
            if (face % 2 === 0) add(`${name} head-on`, world(nx * (half + 1.6), nz * (half + 1.6)), target)
            else {
                // 35 degrees off the face normal, aimed at the face centre.
                const side = 1.6 * Math.tan(35 * Math.PI / 180)
                add(`${name} angled`, world(nx * (half + 1.6) + nz * side, nz * (half + 1.6) + nx * side), target)
            }
        }
    }
    if (api.world.bays) {
        for (const [index, bay] of api.world.bays.entries()) {
            const z = (bay.front + bay.back) / 2
            add(`bay ${index} wall +x`, [0, z], [bay.width, z - 0.6])
            add(`bay ${index} wall -x`, [0, z], [-bay.width, z + 0.6])
            if (index > 0) {
                add(`bay ${index} arch jamb`, [2.6, bay.front - 1.6], [2.4, bay.front])
                add(`bay ${index} arch edge`, [0.6, bay.front - 1.8], [1.9, bay.front + 0.6])
                add(`bay ${index} arch corner`, [-bay.width / 2 + 0.6, bay.front - 1.8], [-bay.width / 2, bay.front])
            }
        }
        add('far end wall', [0, api.world.bays.at(-1).back + 2.5], [0.4, api.world.bays.at(-1).back - 1])
        add('near end wall', [0, -2.5], [-0.4, 1])
        return targets
    }
    add('hall wall +x', [0, -12], [5, -11])
    add('hall wall -x', [0, -14], [-5, -15])
    add('lobby front wall', [0, 11], [0.5, 15])
    add('lobby corner +x', [2.2, 11.2], [5, 14])
    add('lobby corner -x', [-2.2, 11.2], [-5, 14])
    add('hall back wall', [0, api.world.hallBackZ + 2.5], [0.4, api.world.hallBackZ - 1])
    add('hall back corner', [1.5, api.world.hallBackZ + 2.5], [5, api.world.hallBackZ])
    for (const room of api.world.rooms) {
        const half = MUSEUM_DIMENSIONS.doorwayWidth / 2
        add(`${room.id} jamb from hall`, [room.innerX - room.side * 2.4, room.centerZ + half - 0.2], [room.innerX + room.side, room.centerZ + half + 0.5])
        add(`${room.id} doorway`, [room.innerX - room.side * 2.4, room.centerZ - 0.3], [room.innerX + room.side * 3, room.centerZ])
        add(`${room.id} jamb from room`, [room.innerX + room.side * 2.2, room.centerZ - half - 1], [room.innerX - room.side, room.centerZ - half + 0.1])
        add(`${room.id} outer wall`, [room.outerX - room.side * 2, room.centerZ + 1.2], [room.outerX + room.side, room.centerZ + 1.6])
        add(`${room.id} corner`, [room.outerX - room.side * 2.5, room.centerZ + 2], [room.outerX, room.centerZ + room.width / 2])
        add(`${room.id} long wall`, [room.centerX, room.centerZ - 2.5], [room.centerX + room.side * 0.8, room.bounds.minZ - 1])
    }
    // Rooms load as the visitor arrives: group targets so each room is prepared once.
    const order = new Map()
    return targets.sort((a, b) => {
        for (const target of [a, b]) if (!order.has(target.room)) order.set(target.room, order.size)
        return order.get(a.room) - order.get(b.room)
    })
}

// Boost runs in the wheelchair into walls, furniture, thin stanchions, the
// other chair, door piers, album arches and through doorways.
export function rideTargets() {
    const api = window.museumPerfWorld()
    const layout = museumWheelchairCollisionLayout(api.world, api.chairs, api.ride)
    const walkable = walkers.wheelchair(layout)
    const targets = []
    const add = (label, from, toward) => {
        if (walkable(...from)) targets.push({ label, from, yaw: yawToward(toward[0] - from[0], toward[1] - from[1]) })
    }
    if (api.world.bays) {
        const bays = api.world.bays
        add('into near wall', [0, -2.4], [0.3, 1])
        add('into side wall', [0, -3.5], [5, -3])
        for (const [index, bay] of bays.entries()) {
            if (index === 0) continue
            add(`arch ${index} jamb`, [1.6, bay.front - 2.4], [2.6, bay.front])
            add(`arch ${index} through`, [0, bay.front - 3], [0.2, bay.front + 3])
            for (const [b, bench] of bay.benches.entries()) add(`bay ${index} bench ${b}`, [0, bench.position[2] - 3.4], [bench.position[0], bench.position[2]])
            for (const [p, plant] of bay.plants.entries()) add(`bay ${index} plant ${p}`, [0, plant.position[2] + Math.sign(-plant.position[2] + (bay.front + bay.back) / 2) * 3], [plant.position[0], plant.position[2]])
        }
        add('into far wall', [0, bays.at(-1).back + 2.4], [0.3, bays.at(-1).back - 1])
        return targets
    }
    add('into the desk', [0, 3.6], [0.2, 6.4])
    add('into the other chair', [-0.95, 1.4], [0.95, 3.7])
    add('into the hall wall', [0, -3], [5, -2.5])
    add('into the lobby wall', [-1.2, 1.5], [-5, 13])
    for (const obstacle of layout.obstacles) {
        if (!/hall-(plant|console|sculpture)|hall-door-pier/.test(obstacle.id || obstacle.kind || '')) continue
        const [x, , z] = obstacle.position
        add(`into ${obstacle.id || obstacle.kind} ${Math.round(z)}`, [0, z + 3.2], [x, z])
    }
    for (const room of api.world.rooms.slice(0, 3)) {
        add(`through ${room.id}`, [-room.side * 0.5, room.centerZ + 0.4], [room.outerX, room.centerZ + 1.2])
    }
    return targets
}

export function placeRider([x, z]) {
    const { camera } = window.museumPerfThree()
    camera.position.x = x
    camera.position.z = z
}

export function randomStarts({ count = 4, seed = 11 }) {
    const api = window.museumPerfWorld()
    const walkable = walkers.visitor(collision(api))
    const bounds = worldBounds(api.world)
    const next = random(seed)
    const starts = []
    for (let attempt = 0; starts.length < count && attempt < 5000; attempt += 1) {
        // Favour the hall and lobby, where most visitors are, then the rooms.
        const x = attempt % 3 ? (next() - 0.5) * 9 : bounds.minX + next() * (bounds.maxX - bounds.minX)
        const z = Math.max(bounds.minZ, Math.min(bounds.maxZ, attempt % 2 ? 13 - next() * 40 : bounds.minZ + next() * (bounds.maxZ - bounds.minZ)))
        if (walkable(x, z)) starts.push([x, z])
    }
    return starts
}

// Debug helper: triangles near a point (for reports and investigation).
export function trianglesNear(index, { x, y, z, reach = 0.2, owner = null, all = false }) {
    const found = []
    for (const t of all ? index.owner.keys() : candidates(index, x, z, reach)) {
        if (owner && !index.owners[index.owner[t]].includes(owner)) continue
        const b = t * 6
        if (index.bounds[b + 3] < y - reach || index.bounds[b + 2] > y + reach) continue
        const o = t * 9
        const vertices = [0, 3, 6].map(k => [index.data[o + k], index.data[o + k + 1], index.data[o + k + 2]].map(round))
        const clipped = clipSlab(vertices, y - 0.05, y + 0.05)
        if (!clipped.length || planarDistance(clipped, x, z) > reach) continue
        found.push({ owner: index.owners[index.owner[t]], vertices, distance: round(planarDistance(clipped, x, z)) })
        if (found.length > 12) break
    }
    return found
}
