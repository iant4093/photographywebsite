import { describe, expect, it } from 'vitest'
import { Box3, Matrix4, Vector3 } from 'three'
import {
    ALBUM_ARCH,
    ALBUM_CROWN,
    BASE_PROFILE_TOP,
    HALL_ARCHIVOLT,
    HALL_CORNICE,
    HALL_PILASTER,
    HALL_WALL_SURFACE,
    MEDALLION,
    MUSEUM_DOORCASE,
    ROOM_CROWN,
    ROSETTE,
    museumAlbumMoldingLayout,
    museumHallMoldingLayout,
    museumMoldingBounds,
    museumMoldingGeometry,
    museumMoldingMatrix,
    museumRoomMedallions,
    museumRoomMoldingLayout,
    museumRoomSalonXs,
    museumVaultColumnAngles,
} from './museumMoldings'
import {
    MUSEUM_ARTWORK_SURFACES,
    MUSEUM_DIMENSIONS,
    MUSEUM_FRAME_SIZE,
    MUSEUM_PORTAL,
    MUSEUM_VAULT,
    buildMuseumCatalog,
    buildMuseumLayout,
    isMuseumPositionWalkable,
    museumDoorAssemblyPose,
    museumRoomCeilingFixtureXs,
    museumRoomRibXs,
    museumVaultHeightAt,
} from './museumLayout'
import { museumHallSconcePlacements } from './museumSupport'
import { museumRoomSkylights, museumSkylightCeilingFixtureXs } from './museumSkylights'
import { ALBUM_DOOR_HALF_WIDTH, ALBUM_HANG_HEIGHT, albumPrintWidth, buildMuseumAlbumWing, isAlbumPositionWalkable } from './museumAlbumWing'
import { MUSEUM_CHANDELIER } from './museumChandeliers'
import { MUSEUM_PLANT_FORM, museumPlantLeafVertices, museumPlantLeaves } from './museumPlants'
import { MUSEUM_PLAQUE } from './museumFixtureGeometry'

const EPSILON = 1e-4
// Camera-height band (wheelchair eye 1.12 m to a jump) plus the near plane.
const CAMERA_BAND = [0.95, 2.8]
const NEAR_CLEARANCE = 0.09

function fixtureLayout() {
    // Mirrors the development fixture: 26 + 6 albums in two galleries.
    return buildMuseumLayout(buildMuseumCatalog(Array.from({ length: 32 }, (_, index) => ({
        albumId: `fixture-${index}`,
        type: 'photo',
        category: index < 26 ? 'Hikes' : 'Portraits',
        coverImageUrl: '/fixture.jpg',
        galleryCategoryOrder: index < 26 ? 0 : 1,
    }))))
}

function largeLayout() {
    // Eleven galleries of mixed sizes, including an archive-scale room.
    const counts = [1, 2, 3, 6, 7, 12, 19, 33, 70, 4, 9]
    const albums = counts.flatMap((count, category) => Array.from({ length: count }, (_, index) => ({
        albumId: `generated-${category}-${index}`,
        type: 'photo',
        category: `Category ${category}`,
        coverImageUrl: '/fixture.jpg',
    })))
    return buildMuseumLayout(buildMuseumCatalog(albums))
}

const LAYOUTS = [['fixture', fixtureLayout()], ['large', largeLayout()]]

function boxesFor(parts) {
    return Object.entries(parts).flatMap(([geometry, items]) => museumMoldingBounds(geometry, items).map(box => ({ geometry, box, item: items })))
        .map(entry => ({ geometry: entry.geometry, box: entry.box }))
}

// Bounds of only the part of each instance inside the camera band, from its
// transformed vertices (a pilaster's capital is not at eye level).
function bandBoxes(parts, band = CAMERA_BAND) {
    const result = []
    const vertex = new Vector3()
    const matrix = new Matrix4()
    for (const [geometry, items] of Object.entries(parts)) {
        const positions = museumMoldingGeometry(geometry).getAttribute('position')
        // Arches are two disjoint halves either side of their opening.
        const split = geometry.endsWith('Archivolt')
        for (const item of items) {
            museumMoldingMatrix(item, matrix)
            const boxes = [new Box3(), new Box3()]
            for (let index = 0; index < positions.count; index += 1) {
                const half = split && positions.getX(index) > 0 ? 1 : 0
                vertex.fromBufferAttribute(positions, index).applyMatrix4(matrix)
                if (vertex.y >= band[0] && vertex.y <= band[1]) boxes[half].expandByPoint(vertex)
            }
            for (const box of boxes) if (!box.isEmpty()) result.push({ geometry, box })
        }
    }
    return result
}

// Plants are their pot plus their real leaf vertices, not a square AABB.
function plantBoxes(plant) {
    const scale = plant.renderScale || 1
    const pot = MUSEUM_PLANT_FORM.potTopRadius * scale
    const boxes = [new Box3(
        new Vector3(plant.position[0] - pot, 0, plant.position[2] - pot),
        new Vector3(plant.position[0] + pot, MUSEUM_PLANT_FORM.potHeight * scale, plant.position[2] + pot),
    )]
    const rotation = Number(plant.rotationY) || 0
    for (const leaf of museumPlantLeaves(plant.renderVariant || 0)) {
        for (const [x, y, z] of museumPlantLeafVertices(leaf)) {
            const worldX = plant.position[0] + (((x * Math.cos(rotation)) + (z * Math.sin(rotation))) * scale)
            const worldZ = plant.position[2] + (((-x * Math.sin(rotation)) + (z * Math.cos(rotation))) * scale)
            boxes.push(new Box3(new Vector3(worldX, y * scale, worldZ), new Vector3(worldX, y * scale, worldZ)).expandByScalar(0.01))
        }
    }
    const bound = new Box3()
    for (const box of boxes) bound.union(box)
    return { bound, parts: boxes }
}

function roomParts(room) {
    const layout = museumRoomMoldingLayout(room)
    return {
        base: layout.base,
        panel: layout.panels,
        roomCrown: layout.crown,
        doorcase: layout.doorcase,
        block: [...layout.blocks, ...layout.overdoor],
        flatMedallion: museumRoomMedallions(room, museumSkylightCeilingFixtureXs(room, 4)),
    }
}

function roomBoxes(room) {
    return boxesFor(roomParts(room))
}

function hallParts(layout) {
    const parts = museumHallMoldingLayout(layout)
    return {
        hallCornice: parts.cornice,
        pilaster: parts.pilasters,
        skirting: parts.skirting,
        base: parts.base,
        panel: parts.panels,
        hallArchivolt: parts.archivolts,
        vaultMedallion: parts.medallions,
    }
}

function hallBoxes(layout) {
    return boxesFor(hallParts(layout))
}

function footprintBox(item, height = item.size?.[1] ?? 1) {
    const [width, , depth] = item.size
    const rotation = Number(item.rotationY) || 0
    const halfX = (Math.abs(Math.cos(rotation)) * width / 2) + (Math.abs(Math.sin(rotation)) * depth / 2)
    const halfZ = (Math.abs(Math.sin(rotation)) * width / 2) + (Math.abs(Math.cos(rotation)) * depth / 2)
    return new Box3(
        new Vector3(item.position[0] - halfX, 0, item.position[2] - halfZ),
        new Vector3(item.position[0] + halfX, height, item.position[2] + halfZ),
    )
}

function overlaps(a, b, margin = 0) {
    // A plant is a bound around its pot and leaf points: test the bound
    // first so thousands of panel pieces stay cheap.
    if (b.parts) return overlaps(a, b.bound, margin) && b.parts.some(part => overlaps(a, part, margin))
    return a.min.x < b.max.x - margin && a.max.x > b.min.x + margin
        && a.min.y < b.max.y - margin && a.max.y > b.min.y + margin
        && a.min.z < b.max.z - margin && a.max.z > b.min.z + margin
}

// No camera position the visitor can reach comes within the near plane of a
// moulding at camera height.
function expectClearOfCamera(boxes, walkable) {
    for (const { geometry, box } of boxes) {
        if (box.max.y < CAMERA_BAND[0] || box.min.y > CAMERA_BAND[1]) continue
        const step = 0.04
        for (let x = box.min.x - NEAR_CLEARANCE; x <= box.max.x + NEAR_CLEARANCE; x += step) {
            for (let z = box.min.z - NEAR_CLEARANCE; z <= box.max.z + NEAR_CLEARANCE; z += step) {
                if (walkable(x, z)) throw new Error(`${geometry} at ${box.min.toArray()}–${box.max.toArray()} is within reach of a camera at ${x.toFixed(2)}, ${z.toFixed(2)}`)
            }
        }
    }
}

// A visitor's body is the 0.35 m walk collider from the floor trim (rugs
// and thresholds stay below 7 cm) to head height: no position the controller
// allows may put a moulding inside it. Multiplayer makes every body visible.
const BODY_BAND = [0.07, 2.1]
const BODY_RADIUS = 0.35

function expectClearOfBody(parts, walkable) {
    // Walk a ring 1 cm inside the body's reach around each box: a walkable
    // point there would put the moulding more than 1 cm into the body.
    const reach = BODY_RADIUS - 0.01
    for (const { geometry, box } of bandBoxes(parts, BODY_BAND)) {
        const ring = []
        for (let x = box.min.x; x <= box.max.x + 1e-9; x += 0.02) ring.push([x, box.min.z - reach], [x, box.max.z + reach])
        for (let z = box.min.z; z <= box.max.z + 1e-9; z += 0.02) ring.push([box.min.x - reach, z], [box.max.x + reach, z])
        for (let angle = 0; angle < Math.PI / 2; angle += 0.1) {
            for (const [cx, cz, sx, sz] of [[box.min.x, box.min.z, -1, -1], [box.max.x, box.min.z, 1, -1], [box.min.x, box.max.z, -1, 1], [box.max.x, box.max.z, 1, 1]]) {
                ring.push([cx + sx * reach * Math.cos(angle), cz + sz * reach * Math.sin(angle)])
            }
        }
        for (const [x, z] of ring) {
            if (walkable(x, z)) throw new Error(`${geometry} at ${box.min.toArray()}–${box.max.toArray()} is inside the body of a visitor at ${x.toFixed(3)}, ${z.toFixed(3)}`)
        }
    }
}

describe('moulding geometry', () => {
    it('builds every profile with finite, outward geometry', () => {
        for (const name of ['base', 'skirting', 'panel', 'roomCrown', 'hallCornice', 'albumCrown', 'doorcase', 'cofferRib', 'pilaster', 'hallRib', 'vaultCofferRib', 'hallArchivolt', 'albumArchivolt', 'rosette', 'vaultMedallion', 'flatMedallion', 'block']) {
            const geometry = museumMoldingGeometry(name)
            const normals = geometry.getAttribute('normal')
            for (let index = 0; index < normals.count; index += 1) {
                expect(Math.hypot(normals.getX(index), normals.getY(index), normals.getZ(index))).toBeGreaterThan(0.5)
            }
            expect(geometry.getAttribute('color')).toBeTruthy()
            expect(geometry.boundingBox.isEmpty()).toBe(false)
            // Instancing the same geometry is the point: keep each one small.
            expect((geometry.index?.count ?? geometry.getAttribute('position').count) / 3).toBeLessThan(2200)
        }
        // Wall mouldings never cut behind the surface they are fixed to.
        for (const name of ['base', 'skirting', 'panel', 'roomCrown', 'hallCornice', 'albumCrown', 'doorcase', 'pilaster']) {
            expect(museumMoldingGeometry(name).boundingBox.min.z).toBeGreaterThanOrEqual(-EPSILON)
        }
        expect(museumMoldingGeometry('base').boundingBox.max.y).toBeCloseTo(BASE_PROFILE_TOP)
    })

    it('shares one cached geometry per profile', () => {
        expect(museumMoldingGeometry('base')).toBe(museumMoldingGeometry('base'))
    })
})

describe.each(LAYOUTS)('gallery mouldings (%s layout)', (_, layout) => {
    it('stay inside each gallery shell', () => {
        for (const room of layout.rooms) {
            const parts = museumRoomMoldingLayout(room)
            const minX = Math.min(parts.entranceSurfaceX, parts.outerSurfaceX) - EPSILON
            const maxX = Math.max(parts.entranceSurfaceX, parts.outerSurfaceX) + EPSILON
            for (const { geometry, box } of roomBoxes(room)) {
                expect(box.min.x, geometry).toBeGreaterThanOrEqual(minX)
                expect(box.max.x, geometry).toBeLessThanOrEqual(maxX)
                expect(box.min.z, geometry).toBeGreaterThanOrEqual(room.centerZ - parts.sideSurface - EPSILON)
                expect(box.max.z, geometry).toBeLessThanOrEqual(room.centerZ + parts.sideSurface + EPSILON)
                expect(box.min.y, geometry).toBeGreaterThanOrEqual(-EPSILON)
                expect(box.max.y, geometry).toBeLessThanOrEqual(MUSEUM_DIMENSIONS.roomCeilingY - 0.09 + EPSILON)
            }
        }
    })

    it('clear every painting, plaque and picture light', () => {
        const [frameWidth] = MUSEUM_FRAME_SIZE
        for (const room of layout.rooms) {
            const boxes = roomBoxes(room)
            for (const painting of room.paintings) {
                const [x, y, z] = painting.position
                const direction = painting.normal[2]
                // Frame, plaque (MUSEUM_PLAQUE tall at plaqueY) and the light's arm
                // and hood, out to 0.8 m from the wall.
                const plaqueBottom = y + MUSEUM_ARTWORK_SURFACES.plaqueY - MUSEUM_PLAQUE.size[1] / 2
                const envelope = new Box3(
                    new Vector3(x - (frameWidth / 2) - 0.2, plaqueBottom - 0.01, Math.min(z - (direction * 0.3), z + (direction * 0.8))),
                    new Vector3(x + (frameWidth / 2) + 0.2, 4.45, Math.max(z - (direction * 0.3), z + (direction * 0.8))),
                )
                for (const { geometry, box } of boxes) {
                    expect(overlaps(box, envelope), `${geometry} crosses painting ${painting.id}`).toBe(false)
                }
            }
        }
    })

    it('leave the doorway, curtain and rod clear', () => {
        for (const room of layout.rooms) {
            const halfOpening = MUSEUM_DIMENSIONS.doorwayWidth / 2
            const wallBack = room.side * (MUSEUM_DIMENSIONS.hallHalfWidth + (MUSEUM_DIMENSIONS.hallWallThickness / 2))
            // Curtain panels (±2.41 m incl. folds) and rod (top 4.28 m), 0.18 m deep.
            const gate = new Box3(
                new Vector3(Math.min(wallBack, wallBack + room.side * 0.2), 0, room.centerZ - 2.42),
                new Vector3(Math.max(wallBack, wallBack + room.side * 0.2), 4.3, room.centerZ + 2.42),
            )
            const passage = new Box3(
                new Vector3(Math.min(room.innerX - room.side * 0.5, room.innerX + room.side * 1.2), 0, room.centerZ - halfOpening),
                new Vector3(Math.max(room.innerX - room.side * 0.5, room.innerX + room.side * 1.2), MUSEUM_PORTAL.springHeight + MUSEUM_PORTAL.rise, room.centerZ + halfOpening),
            )
            for (const { geometry, box } of roomBoxes(room)) {
                expect(overlaps(box, gate), `${geometry} crosses the curtain`).toBe(false)
                expect(overlaps(box, passage), `${geometry} narrows the doorway`).toBe(false)
            }
            expect(MUSEUM_DOORCASE.halfOpening).toBeGreaterThan(2.42)
            expect(MUSEUM_DOORCASE.headBottom).toBeGreaterThan(4.3)
        }
    })

    it('clear benches, plants, consoles and reading stands', { timeout: 30000 }, () => {
        for (const room of layout.rooms) {
            const furniture = [
                ...[...room.benches, ...(room.displays || [])].map(item => footprintBox(item, item.size[1] + 0.2)),
                ...room.plants.map(plantBoxes),
            ]
            for (const { geometry, box } of roomBoxes(room)) {
                for (const item of furniture) expect(overlaps(box, item), geometry).toBe(false)
            }
        }
    })

    it('keep the near plane outside every moulding at camera height', { timeout: 30000 }, () => {
        for (const room of layout.rooms) {
            expectClearOfCamera(bandBoxes(roomParts(room)), (x, z) => isMuseumPositionWalkable(layout, x, z))
        }
    })

    it('keep every moulding out of a visitor\'s body', { timeout: 60000 }, () => {
        for (const room of layout.rooms) expectClearOfBody(roomParts(room), (x, z) => isMuseumPositionWalkable(layout, x, z))
    })

    it('ring visible fixtures with medallions clear of ribs and skylights', () => {
        for (const room of layout.rooms) {
            const fixtureXs = museumSkylightCeilingFixtureXs(room, 4)
            const medallions = museumRoomMedallions(room, fixtureXs)
            // Only a fixture with a hanging rib within reach goes without.
            const beams = [...museumRoomSalonXs(room), ...museumRoomRibXs(room)]
            for (const x of fixtureXs) {
                const ringed = medallions.some(({ position }) => position[0] === x)
                expect(ringed || beams.some(beam => Math.abs(x - beam) <= MEDALLION.outer + 0.2)).toBe(true)
            }
            for (const { position: [x, y] } of medallions) {
                // Seated under the coffer inset, never above the surround.
                expect(y).toBeLessThan(5.99 - 0.02)
                for (const rib of museumRoomRibXs(room)) expect(Math.abs(x - rib)).toBeGreaterThan(MEDALLION.outer + 0.1)
                for (const skylight of museumRoomSkylights(room)) {
                    expect(Math.abs(x - skylight.position[0])).toBeGreaterThan((skylight.size[0] / 2) + MEDALLION.outer)
                }
                for (const rib of museumRoomSalonXs(room)) expect(Math.abs(x - rib)).toBeGreaterThan(MEDALLION.outer + 0.18)
            }
            // The fixture housing (0.31 m) sits in the medallion's clear centre.
            expect(MEDALLION.inner).toBeGreaterThan(0.31 + 0.02)
            expect(museumRoomCeilingFixtureXs(room, 4).length).toBeGreaterThan(0)
            expect(medallions.every(({ position: [x] }) => fixtureXs.includes(x))).toBe(true)
        }
    })

    it('keep the crown above every light and the base below every plaque', () => {
        const lowestPlaque = 2.65 + MUSEUM_ARTWORK_SURFACES.plaqueY - MUSEUM_PLAQUE.size[1] / 2
        expect(BASE_PROFILE_TOP).toBeLessThan(lowestPlaque - 0.1)
        expect(ROOM_CROWN.top - ROOM_CROWN.height).toBeGreaterThan(4.68 + 0.4)
    })
})

describe.each(LAYOUTS)('hall mouldings (%s layout)', (_, layout) => {
    it('stay on the hall walls and below the vault', () => {
        for (const { geometry, box } of hallBoxes(layout)) {
            if (geometry === 'vaultMedallion') continue
            expect(Math.abs(box.min.x) >= HALL_WALL_SURFACE - 0.33 || Math.abs(box.max.x) >= HALL_WALL_SURFACE - 0.33, geometry).toBe(true)
            expect(Math.max(Math.abs(box.min.x), Math.abs(box.max.x))).toBeLessThanOrEqual(HALL_WALL_SURFACE + 0.02 + EPSILON)
            expect(box.max.z).toBeLessThanOrEqual(MUSEUM_DIMENSIONS.lobbyFrontZ + EPSILON)
            expect(box.min.z).toBeGreaterThanOrEqual(layout.hallBackZ + 0.12 - EPSILON)
        }
    })

    it('clear sconces, door piers, panels, signs and hall furniture', { timeout: 30000 }, () => {
        const boxes = hallBoxes(layout)
        const sconces = museumHallSconcePlacements(layout).map(({ side, z }) => new Box3(
            new Vector3(Math.min(side * 4.62, side * 4.12), 3.4, z - 0.3),
            new Vector3(Math.max(side * 4.62, side * 4.12), 4.06, z + 0.3),
        ))
        const plants = [...layout.dressing.lobbyPlants, ...layout.dressing.hallPlants]
        const obstacles = layout.obstacles
            .filter(item => item.kind !== 'room-wall-presentation' && item.size && !plants.includes(item))
            .map((item) => {
                const box = footprintBox(item, item.kind?.startsWith('hall-') ? item.position[1] + item.size[1] / 2 : item.size[1] + 0.2)
                // Colliders reach the floor; the DoorWall panel's lowest rail
                // starts at 0.29 m and FarDoorWall's slab at 0.29 m.
                if (item.kind === 'hall-door-wall-panel' || item.kind === 'hall-far-wall-panel') box.min.y = 0.29
                return box
            })
            .concat(plants.map(plantBoxes))
        const signs = layout.rooms.map(room => {
            const pose = museumDoorAssemblyPose(room.side, room.centerZ)
            const halfWidth = MUSEUM_PORTAL.signSurroundWidth / 2
            const bottom = MUSEUM_PORTAL.signHeight - (MUSEUM_PORTAL.signSurroundHeight / 2)
            return new Box3(
                new Vector3(Math.min(pose.trim[0], pose.sign[0] - room.side * 0.12), bottom, room.centerZ - halfWidth),
                new Vector3(Math.max(pose.trim[0], pose.sign[0] - room.side * 0.12), bottom + MUSEUM_PORTAL.signSurroundHeight, room.centerZ + halfWidth),
            )
        })
        for (const { geometry, box } of boxes) {
            for (const sconce of sconces) expect(overlaps(box, sconce), `${geometry} crosses a sconce`).toBe(false)
            for (const sign of signs) expect(overlaps(box, sign), `${geometry} crosses a door sign`).toBe(false)
            if (geometry === 'hallArchivolt' || geometry === 'vaultMedallion') continue
            for (const obstacle of obstacles) expect(overlaps(box, obstacle), `${geometry} crosses an obstacle at ${(obstacle.bound || obstacle).min.toArray()}`).toBe(false)
        }
    })

    it('keep the near plane outside every moulding at camera height', { timeout: 30000 }, () => {
        // Archivolts sit on the door piers, whose colliders keep the camera
        // 0.3 m away; they are checked against those piers below.
        const { hallArchivolt, ...parts } = hallParts(layout)
        expect(hallArchivolt.length).toBeGreaterThan(0)
        expectClearOfCamera(bandBoxes(parts), (x, z) => Math.abs(x) < MUSEUM_DIMENSIONS.hallHalfWidth && isMuseumPositionWalkable(layout, x, z))
        expectClearOfCamera(bandBoxes({ hallArchivolt }), (x, z) => Math.abs(x) < MUSEUM_DIMENSIONS.hallHalfWidth && isMuseumPositionWalkable(layout, x, z))
    })

    it('keep every moulding, pilaster plinth included, out of a visitor\'s body', { timeout: 60000 }, () => {
        expectClearOfBody(hallParts(layout), (x, z) => Math.abs(x) < MUSEUM_DIMENSIONS.hallHalfWidth && isMuseumPositionWalkable(layout, x, z))
    })

    it('keep the cornice above the door signs and the keystone below them', () => {
        const signBottom = MUSEUM_PORTAL.signHeight - (MUSEUM_PORTAL.signSurroundHeight / 2)
        const signTop = signBottom + MUSEUM_PORTAL.signSurroundHeight
        expect(HALL_CORNICE.bottom - signTop).toBeGreaterThan(0.03)
        expect(signBottom - HALL_ARCHIVOLT.keystoneTop).toBeGreaterThan(0.075)
        // The keystone's face stays behind the sign's gilt frame (0.29 m).
        expect(HALL_ARCHIVOLT.keystoneDepth).toBeLessThan(0.33)
        const archivolt = museumMoldingGeometry('hallArchivolt').boundingBox
        expect(archivolt.max.y).toBeCloseTo(HALL_ARCHIVOLT.keystoneTop)
        // The moulded edge stays radially inside the existing band.
        expect(archivolt.max.x).toBeLessThanOrEqual((MUSEUM_DIMENSIONS.doorwayWidth / 2) + MUSEUM_PORTAL.bandWidth + EPSILON)
        expect(archivolt.min.y).toBeGreaterThanOrEqual(MUSEUM_PORTAL.springHeight - EPSILON)
        // Cornice sits under the vault where it projects into the hall.
        const front = HALL_WALL_SURFACE - HALL_CORNICE.depth
        expect(museumVaultHeightAt(front)).toBeGreaterThan(HALL_CORNICE.top + 0.1)
    })

    it('lands pilasters at the bay ribs between the door panels', () => {
        const parts = museumHallMoldingLayout(layout)
        expect(parts.pilasters.length).toBe(2 * parts.ribs.main.slice(1, -1).length)
        for (const pilaster of parts.pilasters) {
            expect(parts.ribs.main.some(z => Math.abs(z - pilaster.position[2]) < EPSILON)).toBe(true)
        }
        expect(HALL_PILASTER.projection).toBeLessThan(0.07)
    })

    it('centres every chandelier in a coffer with a clear medallion', () => {
        const parts = museumHallMoldingLayout(layout)
        const angles = museumVaultColumnAngles()
        const ribHalfWidth = 0.09
        for (const z of parts.chandelierZs) {
            for (const rib of [...parts.ribs.coffer, ...parts.ribs.main]) {
                expect(Math.abs(rib - z), `rib at ${rib} vs chandelier ${z}`).toBeGreaterThan(MEDALLION.outer + 0.25)
            }
            for (const rosette of parts.rosettes.filter(item => Math.abs(item.matrix.elements[14] - z) < 1.5)) {
                const x = rosette.matrix.elements[12]
                expect(Math.hypot(x, rosette.matrix.elements[14] - z)).toBeGreaterThan(MEDALLION.outer + ROSETTE.radius)
            }
        }
        for (const angle of angles) {
            const arc = Math.abs(angle - (Math.PI / 2)) * MUSEUM_VAULT.radius
            expect(arc - ribHalfWidth).toBeGreaterThan(MEDALLION.outer + 0.05)
        }
        expect(MEDALLION.inner).toBeGreaterThan(MUSEUM_CHANDELIER.mountRadius + 0.05)
    })
})

describe('album wing mouldings', () => {
    const images = (count, portraitEvery = 3) => Array.from({ length: count }, (_, index) => ({
        id: `image-${index}`,
        width: index % portraitEvery === 0 ? 2000 : 3000,
        height: index % portraitEvery === 0 ? 3000 : 2000,
    }))
    const wings = [1, 6, 7, 18, 61].map(count => buildMuseumAlbumWing({ albumId: `album-${count}`, title: 'Album' }, images(count)))

    it('keep the crown above every picture light', () => {
        for (const wing of wings) {
            // Rosettes sit height/2 + 0.48 m above each print's centre.
            const highest = ALBUM_HANG_HEIGHT + (1.88 / 2) + 0.48 + 0.1
            expect(wing.height - ALBUM_CROWN.height).toBeGreaterThan(highest + 0.3)
        }
    })

    it('keep the dado below every photo plaque', () => {
        for (const wing of wings) {
            for (const print of wing.bays.flatMap(bay => bay.prints)) {
                const aspect = print.image.width / print.image.height
                const height = albumPrintWidth(aspect) / aspect
                const plaqueBottom = ALBUM_HANG_HEIGHT - (height / 2) - 0.45 - (0.29 / 2)
                expect(plaqueBottom - BASE_PROFILE_TOP).toBeGreaterThan(0.04)
            }
        }
    })

    it('stay on the bay walls and clear benches and plants', { timeout: 30000 }, () => {
        for (const wing of wings) {
            const parts = museumAlbumMoldingLayout(wing)
            const boxes = boxesFor({ base: parts.base, panel: parts.panels, albumCrown: parts.crown, flatMedallion: parts.medallions, block: parts.blocks })
            const furniture = [
                ...wing.bays.flatMap(bay => bay.benches).map(item => footprintBox(item, item.size[1] + 0.3)),
                ...wing.bays.flatMap(bay => bay.plants).map(plantBoxes),
            ]
            for (const { geometry, box } of boxes) {
                // Ceiling ornaments seat a few millimetres into the ceiling.
                expect(box.max.y).toBeLessThanOrEqual(wing.height + 0.01)
                for (const item of furniture) expect(overlaps(box, item), geometry).toBe(false)
            }
            expectClearOfCamera(bandBoxes({ base: parts.base, panel: parts.panels, albumCrown: parts.crown, albumArchivolt: parts.arches, block: parts.blocks }), (x, z) => isAlbumPositionWalkable(wing, x, z))
            expectClearOfBody({ base: parts.base, panel: parts.panels, albumArchivolt: parts.arches, block: parts.blocks }, (x, z) => isAlbumPositionWalkable(wing, x, z))
        }
    })

    it('keep the arch opening and its walkway clear', () => {
        const geometry = museumMoldingGeometry('albumArchivolt')
        const positions = geometry.getAttribute('position')
        const radius = ALBUM_DOOR_HALF_WIDTH
        for (let index = 0; index < positions.count; index += 1) {
            const x = Math.abs(positions.getX(index))
            const y = positions.getY(index)
            if (x >= radius - EPSILON) continue
            // Nothing enters the opening except the keystone's 3 cm soffit,
            // far above head height.
            const intrados = ALBUM_ARCH.springY + Math.sqrt((radius ** 2) - (x ** 2))
            expect(y).toBeGreaterThanOrEqual(intrados - 0.035)
            if (y < intrados - EPSILON) expect(y).toBeGreaterThan(4.4)
        }
        for (const wing of wings) {
            const parts = museumAlbumMoldingLayout(wing)
            for (const arch of parts.arches) {
                const bay = wing.bays.find(item => Math.abs(item.front - arch.position[2]) < EPSILON)
                expect(bay).toBeTruthy()
                expect(Math.max(...museumMoldingBounds('albumArchivolt', [arch]).map(box => box.max.y))).toBeLessThan(wing.height - 0.46)
            }
        }
    })
})
