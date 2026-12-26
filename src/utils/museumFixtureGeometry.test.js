import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { MUSEUM_ARTWORK_SURFACES, MUSEUM_DIMENSIONS, buildMuseumLayout } from './museumLayout'
import {
    MUSEUM_GALLERY_FRAME, MUSEUM_PICTURE_LIGHT, MUSEUM_PLAQUE,
    createMuseumCeilingFixtureGeometry, createMuseumGalleryFrameGeometry, createMuseumGalleryMountGeometry,
    createMuseumPictureLightGeometry, createMuseumSignFrameGeometry, createMuseumPlaqueMountParts,
} from './museumFixtureGeometry'
import { createMuseumBenchGeometry, museumBenchForm, museumBenchTufts } from './museumFurnitureGeometry'
import { MUSEUM_RUG, createMuseumRugGeometry, museumRugSize } from './museumRugs'
import { buildMuseumAlbumWing } from './museumAlbumWing'
import { createMuseumWheelchairs } from './museumWheelchairs'
import { museumReadingProps } from './museumDecor'
import { createMuseumReadingPartGeometry } from './museumDisplayGeometry'
import { createMuseumReceptionDesk } from './museumReceptionDesk'
import { createMuseumReceptionDetailGeometry } from './museumReceptionDeskGeometry'
import { museumPlaqueLines } from './museumPlaqueText'
import { MUSEUM_PLANT_FORM, museumPlantDetailVertices, museumPlantFoliageRadius, museumPlantInnerLeaves, museumPlantLeaves } from './museumPlants'

function vertices(geometry) {
    const position = geometry.getAttribute('position')
    return Array.from({ length: position.count }, (_, index) => new THREE.Vector3().fromBufferAttribute(position, index))
}

function bounds(geometry) {
    geometry.computeBoundingBox()
    return geometry.boundingBox
}

function layoutFor(counts) {
    return buildMuseumLayout(counts.map((count, index) => ({
        id: `room-${index}`, name: `Room ${index}`,
        albums: Array.from({ length: count }, (_, albumIndex) => ({ albumId: `${index}-${albumIndex}`, title: `Album ${albumIndex}` })),
    })))
}

// Oriented rectangles on the floor plane: { center: [x, z], half: [hx, hz], yaw }.
function corners({ center, half, yaw = 0 }) {
    const cos = Math.cos(yaw)
    const sin = Math.sin(yaw)
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
        const x = a * half[0]
        const z = b * half[1]
        return [center[0] + x * cos + z * sin, center[1] - x * sin + z * cos]
    })
}

function rectanglesOverlap(first, second, margin = 0) {
    const a = corners(first)
    const b = corners(second)
    for (const polygon of [a, b]) {
        for (let index = 0; index < 4; index += 1) {
            const [x0, z0] = polygon[index]
            const [x1, z1] = polygon[(index + 1) % 4]
            const axis = [z1 - z0, x0 - x1]
            const length = Math.hypot(...axis)
            const project = points => points.map(([x, z]) => (x * axis[0] + z * axis[1]) / length)
            const pa = project(a)
            const pb = project(b)
            if (Math.max(...pa) + margin <= Math.min(...pb) || Math.max(...pb) + margin <= Math.min(...pa)) return false
        }
    }
    return true
}

function rugRectangle(bench) {
    const [width, length] = museumRugSize(bench)
    return {
        center: [bench.position[0], bench.position[2]],
        half: [width / 2 + MUSEUM_RUG.bindingReach, length / 2 + MUSEUM_RUG.bindingReach + MUSEUM_RUG.fringeLength],
        yaw: bench.rotationY || 0,
    }
}

function obstacleRectangle(obstacle) {
    return { center: [obstacle.position[0], obstacle.position[2]], half: [obstacle.size[0] / 2, obstacle.size[2] / 2], yaw: obstacle.rotationY || 0 }
}

describe('gallery frame mouldings', () => {
    const { gilt, liner } = createMuseumGalleryFrameGeometry()
    const mount = createMuseumGalleryMountGeometry(liner)
    const surfaces = MUSEUM_ARTWORK_SURFACES

    it('keeps the gilt moulding and carved shells outside the glazing and photograph', () => {
        const [sightX, sightY] = MUSEUM_GALLERY_FRAME.sight
        for (const point of vertices(gilt)) {
            const inside = Math.abs(point.x) < sightX - 1e-6 && Math.abs(point.y) < sightY - 1e-6
            expect(inside).toBe(false)
            expect(Math.abs(point.x)).toBeLessThanOrEqual(MUSEUM_GALLERY_FRAME.halfWidth + 1e-6)
            expect(Math.abs(point.y)).toBeLessThanOrEqual(MUSEUM_GALLERY_FRAME.halfHeight + 1e-6)
            expect(point.z).toBeGreaterThanOrEqual(MUSEUM_GALLERY_FRAME.back - 1e-6)
            expect(point.z).toBeLessThanOrEqual(MUSEUM_GALLERY_FRAME.maxZ)
        }
        // A centimetre of air on every side of the 2.70 x 1.80 m glazing.
        expect(sightX - 2.7 / 2).toBeGreaterThanOrEqual(0.01 - 1e-9)
        expect(sightY - 1.8 / 2).toBeGreaterThanOrEqual(0.01 - 1e-9)
    })

    it('puts nothing in front of the photograph and seats a solid floor under its edge', () => {
        const ray = new THREE.Raycaster()
        const meshes = [gilt, mount].map(geometry => new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })))
        for (const x of [-1.329, -0.6, 0, 0.9, 1.329]) {
            for (const y of [-0.879, 0, 0.879]) {
                ray.set(new THREE.Vector3(x, y, 2), new THREE.Vector3(0, 0, -1))
                const hits = ray.intersectObjects(meshes)
                expect(hits.length).toBeGreaterThan(0)
                // First surface behind the print: the mount floor or backing.
                expect(2 - hits[0].distance).toBeLessThan(surfaces.placeholder)
            }
        }
        // The photograph's edge rests on the floor rather than over a gap.
        ray.set(new THREE.Vector3(1.325, 0.2, 2), new THREE.Vector3(0, 0, -1))
        expect(2 - ray.intersectObjects(meshes)[0].distance).toBeCloseTo(MUSEUM_GALLERY_FRAME.floorZ, 5)
        // Its mount stands forward of it, up to its very edge.
        ray.set(new THREE.Vector3(1.337, 0.2, 2), new THREE.Vector3(0, 0, -1))
        expect(2 - ray.intersectObjects(meshes)[0].distance).toBeGreaterThan(surfaces.detail)
        expect(2 - ray.intersectObjects(meshes)[0].distance).toBeLessThan(surfaces.glass)
        expect(MUSEUM_GALLERY_FRAME.floor[0]).toBeLessThan(2.66 / 2)
        expect(MUSEUM_GALLERY_FRAME.floor[1]).toBeLessThan(1.76 / 2)
        meshes.forEach(mesh => mesh.material.dispose())
    })

    it('mounts the frame on its backing and the backing and label clear of the wallpaper', () => {
        const wallpaper = -(MUSEUM_DIMENSIONS.artworkWallOffset - MUSEUM_DIMENSIONS.roomWallThickness / 2 - MUSEUM_DIMENSIONS.wallSurfaceGap)
        expect(bounds(mount).min.z).toBeGreaterThanOrEqual(wallpaper - 1e-6)
        expect(bounds(gilt).min.z).toBeCloseTo(surfaces.backing + surfaces.backingDepth / 2, 6)
    })

    it('holds the label board off the wall on a hidden spacer, behind its printed face', () => {
        const [board, spacer] = createMuseumPlaqueMountParts()
        const boardBox = bounds(board)
        const spacerBox = bounds(spacer)
        expect(boardBox.max.z).toBeLessThan(surfaces.plaque)
        expect(boardBox.min.z).toBeCloseTo(MUSEUM_PLAQUE.boardBack, 6)
        expect(spacerBox.min.z).toBeCloseTo(MUSEUM_PLAQUE.wall, 6)
        expect(spacerBox.max.z).toBeCloseTo(boardBox.min.z, 6)
        expect(boardBox.max.x).toBeCloseTo(MUSEUM_PLAQUE.size[0] / 2, 6)
        expect(boardBox.max.y - surfaces.plaqueY).toBeCloseTo(MUSEUM_PLAQUE.size[1] / 2, 6)
        // Hidden behind the board on every side.
        expect(spacerBox.max.x).toBeLessThan(boardBox.max.x - 0.05)
        expect(spacerBox.max.y).toBeLessThan(boardBox.max.y - 0.05)
        // The label stays below the frame and backing.
        expect(boardBox.max.y).toBeLessThan(bounds(gilt).min.y)
        expect(boardBox.max.y).toBeLessThan(-0.025 - 2.52 / 2)
        board.dispose()
        spacer.dispose()
    })

    it('stays within a bounded per-painting triangle cost', () => {
        const triangles = geometry => geometry.getAttribute('position').count / 3
        expect(triangles(gilt)).toBeLessThan(800)
        expect(triangles(mount)).toBeLessThan(400)
    })
})

describe('gallery picture lights', () => {
    const { brass, diffuser } = createMuseumPictureLightGeometry()
    const frameTop = MUSEUM_GALLERY_FRAME.halfHeight

    it('clears the frame, its carving and the photograph with every arm and hood part', () => {
        const wallpaper = -(MUSEUM_DIMENSIONS.artworkWallOffset - MUSEUM_DIMENSIONS.roomWallThickness / 2 - MUSEUM_DIMENSIONS.wallSurfaceGap)
        for (const point of [...vertices(brass), ...vertices(diffuser)]) {
            expect(point.z).toBeGreaterThan(wallpaper)
            // Everything is above the frame top by at least 9 cm, or in front
            // of the deepest carving by a comfortable margin.
            expect(point.y > frameTop + 0.09 || point.z > MUSEUM_GALLERY_FRAME.maxZ + 0.2).toBe(true)
            expect(Math.abs(point.x)).toBeLessThan(MUSEUM_GALLERY_FRAME.halfWidth)
            // Below the room's picture rail band (4.4 m on a 2.65 m hang).
            expect(point.y).toBeLessThan(1.75)
        }
    })

    it('starts every arm on its wall rosette and ends it inside the hood shell', () => {
        const rosettes = vertices(brass).filter(point => point.z < -0.1)
        expect(rosettes.length).toBeGreaterThan(0)
        for (const point of rosettes) {
            expect(Math.abs(Math.abs(point.x) - MUSEUM_PICTURE_LIGHT.armX)).toBeLessThan(MUSEUM_PICTURE_LIGHT.rosette.radius + 0.01)
        }
    })

    it('keeps the warm strip inside the hood and at the baked wash height', () => {
        const box = bounds(diffuser)
        const { hood } = MUSEUM_PICTURE_LIGHT
        for (const point of vertices(diffuser)) {
            expect(Math.hypot(point.y - hood.y, point.z - hood.z)).toBeLessThan(hood.radius - hood.thickness)
        }
        // The architectural wall wash assumes a lamp at 3.92 m and 0.52 m out.
        expect(2.65 + (box.min.y + box.max.y) / 2).toBeCloseTo(3.92, 1)
        expect((box.min.z + box.max.z) / 2).toBeCloseTo(0.5, 1)
        expect(brass.getAttribute('position').count / 3).toBeLessThan(900)
    })
})

describe('gallery benches', () => {
    for (const size of [[1.86, 0.42, 3.2], [0.78, 0.42, 1.85]]) {
        it(`keeps every ${size[0]} m bench part inside its collider footprint`, () => {
            const form = museumBenchForm(size)
            const geometry = createMuseumBenchGeometry(size)
            for (const part of Object.values(geometry)) {
                for (const point of vertices(part)) {
                    expect(Math.abs(point.x)).toBeLessThanOrEqual(size[0] / 2 + 1e-6)
                    expect(Math.abs(point.z)).toBeLessThanOrEqual(size[2] / 2 + 1e-6)
                    expect(point.y).toBeGreaterThanOrEqual(form.foot - 1e-6)
                    expect(point.y).toBeLessThanOrEqual(form.top + 1e-6)
                }
            }
            // Feet stand on the rug's woven top, not through it.
            expect(0.42 + form.foot).toBeGreaterThanOrEqual(MUSEUM_RUG.top)
            expect(bounds(geometry.upholstery).max.y).toBeCloseTo(form.top, 6)
            const tufts = museumBenchTufts(size)
            expect(tufts.buttons.length).toBeGreaterThan(2)
            for (const [x, z] of tufts.buttons) {
                expect(Math.abs(x)).toBeLessThanOrEqual(tufts.halfX - 0.09)
                expect(Math.abs(z)).toBeLessThanOrEqual(tufts.halfZ - 0.09)
            }
        })
    }

    it('rests the reading books on the tufted crowns', () => {
        const layout = layoutFor([6, 26])
        for (const room of layout.rooms) {
            const bench = room.benches[0]
            const form = museumBenchForm(bench.size)
            const props = museumReadingProps(layout).filter(part => part.support.id === bench.id)
            expect(props.length).toBeGreaterThan(0)
            for (const prop of props) {
                const geometry = createMuseumReadingPartGeometry(prop)
                expect(bounds(geometry).min.y).toBeGreaterThanOrEqual(bench.position[1] + form.top - 1e-6)
                geometry.dispose()
            }
        }
    })
})

describe('salon rugs, fringe and furniture clearances', () => {
    function roomFurnitureChecks(layout) {
        const benches = layout.rooms.flatMap(room => room.benches.map(bench => ({ bench, room })))
        const chairs = createMuseumWheelchairs(layout)
        for (const { bench, room } of benches) {
            const rug = rugRectangle(bench)
            // Inside the room, clear of the wall-hung presentation band.
            for (const [x, z] of corners(rug)) {
                expect(x).toBeGreaterThan(room.bounds.minX + 0.3)
                expect(x).toBeLessThan(room.bounds.maxX - 0.3)
                expect(Math.abs(z - room.centerZ)).toBeLessThan(room.width / 2 - (MUSEUM_DIMENSIONS.artworkWallOffset + MUSEUM_ARTWORK_SURFACES.glass))
            }
            for (const plant of room.plants) expect(rectanglesOverlap(rug, obstacleRectangle(plant))).toBe(false)
            for (const display of room.displays || []) expect(rectanglesOverlap(rug, obstacleRectangle(display))).toBe(false)
            for (const chair of chairs) expect(rectanglesOverlap(rug, obstacleRectangle(chair))).toBe(false)
            for (const { bench: other } of benches) {
                if (other !== bench) expect(rectanglesOverlap(rug, rugRectangle(other))).toBe(false)
            }
        }
    }

    it('keeps rugs, binding and fringe clear in the fixture layout', () => {
        roomFurnitureChecks(layoutFor([26, 6]))
    })

    it('keeps rugs, binding and fringe clear in a large generated layout', () => {
        roomFurnitureChecks(layoutFor([1, 2, 3, 6, 9, 26, 40, 70, 74, 120]))
    })

    it('keeps album-wing rugs inside the bay and clear of plants and parked chairs', () => {
        for (const count of [1, 5, 6, 13, 48]) {
            const images = Array.from({ length: count }, (_, index) => ({ id: `image-${index}`, width: index % 3 ? 1500 : 1000, height: index % 3 ? 1000 : 1500 }))
            const wing = buildMuseumAlbumWing({ albumId: `album-${count}` }, images)
            const chairs = createMuseumWheelchairs(wing)
            for (const bay of wing.bays) {
                for (const bench of bay.benches) {
                    const rug = rugRectangle(bench)
                    for (const [x, z] of corners(rug)) {
                        expect(Math.abs(x)).toBeLessThan(bay.width / 2 - 0.3)
                        expect(z).toBeLessThan(bay.front)
                        expect(z).toBeGreaterThan(bay.back)
                    }
                    for (const plant of bay.plants) expect(rectanglesOverlap(rug, obstacleRectangle(plant))).toBe(false)
                    for (const chair of chairs) expect(rectanglesOverlap(rug, obstacleRectangle(chair))).toBe(false)
                }
            }
        }
    })

    it('lays the field on top, rolls the binding to the floor and keeps every tassel down', () => {
        const layout = layoutFor([6])
        const benches = layout.rooms[0].benches.map(bench => ({ bench, variant: 1 }))
        const geometry = createMuseumRugGeometry(benches)
        for (const point of vertices(geometry)) {
            expect(point.y).toBeGreaterThan(0)
            expect(point.y).toBeLessThanOrEqual(MUSEUM_RUG.top + 1e-6)
        }
        // Every face points up or outward: none can be seen from underneath.
        const normal = geometry.getAttribute('normal')
        for (let index = 0; index < normal.count; index += 1) expect(normal.getY(index)).toBeGreaterThan(0)
        geometry.dispose()
    })
})

describe('reception joinery', () => {
    it('keeps the cornice, bead and panels on the carcass and under the counter', () => {
        const desk = createMuseumReceptionDesk()
        const { wood, brass } = createMuseumReceptionDetailGeometry(desk)
        const counterBottom = desk.countertop.position[1] - desk.countertop.size[1] / 2
        for (const point of [...vertices(wood), ...vertices(brass)]) {
            expect(Math.abs(point.x)).toBeLessThan(desk.countertop.size[0] / 2)
            expect(Math.abs(point.z)).toBeLessThan(desk.countertop.size[2] / 2)
            expect(point.y).toBeLessThan(counterBottom)
            expect(point.y).toBeGreaterThanOrEqual(desk.base.position[1] + desk.base.size[1] / 2 - 1e-6)
        }
        // The fielded panels and stringing stay clear of the name panel.
        const nameEdge = desk.panel.size[0] / 2
        const panelInner = desk.endPanels.xs[1] - desk.endPanels.size[0] / 2 - 0.04
        expect(panelInner).toBeGreaterThan(nameEdge + 0.02)
        wood.dispose()
        brass.dispose()
    })
})

describe('ceiling fixtures and door signs', () => {
    it('keeps the turned downlight within the former housing envelope', () => {
        const { housing, reflector } = createMuseumCeilingFixtureGeometry()
        for (const point of vertices(housing)) {
            expect(Math.hypot(point.x, point.z)).toBeLessThanOrEqual(0.31 + 1e-6)
            expect(Math.abs(point.y)).toBeLessThanOrEqual(0.07 + 1e-6)
        }
        // Reflector hangs 7.5 cm below; the lens sits 14.2 cm below the fixture.
        for (const point of vertices(reflector)) {
            expect(Math.hypot(point.x, point.z)).toBeLessThanOrEqual(0.31)
            expect(point.y - 0.075).toBeLessThan(0.07 - 0.075 + 1e-6)
            expect(point.y - 0.075).toBeGreaterThan(-0.15)
        }
    })

    it('frames the sign field without entering it or the surround behind', () => {
        const geometry = createMuseumSignFrameGeometry()
        for (const point of vertices(geometry)) {
            const inside = Math.abs(point.x) < 1.52 - 1e-6 && Math.abs(point.y) < 0.34 - 1e-6
            expect(inside).toBe(false)
            expect(Math.abs(point.x)).toBeLessThanOrEqual(1.62 + 1e-6)
            expect(Math.abs(point.y)).toBeLessThanOrEqual(0.43 + 1e-6)
            // Surround's front face is at -0.09.
            expect(point.z).toBeGreaterThanOrEqual(-0.09 - 1e-6)
        }
        geometry.dispose()
    })
})

describe('planting detail', () => {
    it('keeps the re-tessellated blades inside the layout envelope', () => {
        for (const variant of [0, 1]) {
            for (const scale of [0.82, 1, 1.06]) {
                const radius = museumPlantFoliageRadius(scale, variant)
                for (const leaf of [...museumPlantLeaves(variant), ...museumPlantInnerLeaves(variant)]) {
                    for (const [x, y, z] of museumPlantDetailVertices(leaf)) {
                        expect(Math.hypot(x, z) * scale).toBeLessThanOrEqual(radius + 1e-9)
                        expect(y * scale).toBeLessThan(1.95 * scale)
                    }
                }
            }
        }
    })

    it('raises the young leaves between the petioles without touching them', () => {
        const distanceToSegment = (point, start, end) => {
            const segment = end.clone().sub(start)
            const t = Math.max(0, Math.min(1, point.clone().sub(start).dot(segment) / segment.lengthSq()))
            return point.distanceTo(start.clone().addScaledVector(segment, t))
        }
        for (const variant of [0, 1]) {
            const stems = museumPlantLeaves(variant).map(leaf => [new THREE.Vector3(...leaf.stemStart), new THREE.Vector3(...leaf.position)])
            for (const leaf of museumPlantInnerLeaves(variant)) {
                for (const vertex of museumPlantDetailVertices(leaf)) {
                    const point = new THREE.Vector3(...vertex)
                    if (point.y < MUSEUM_PLANT_FORM.soilY + 0.03) continue
                    for (const [start, end] of stems) {
                        expect(distanceToSegment(point, start, end)).toBeGreaterThan(MUSEUM_PLANT_FORM.stemRadius * 1.5)
                    }
                    // Mature blades each live in a 19-degree half-sector
                    // (museumPlants.test.js); young leaves stay outside them.
                    const lowestBlade = Math.min(...museumPlantLeaves(variant).flatMap(outer => museumPlantDetailVertices(outer).map(([, y]) => y)))
                    if (point.y < lowestBlade) continue
                    for (const outer of museumPlantLeaves(variant)) {
                        const offset = Math.atan2(Math.sin(Math.atan2(point.x, point.z) - outer.angle), Math.cos(Math.atan2(point.x, point.z) - outer.angle))
                        expect(Math.abs(offset)).toBeGreaterThan(19 * Math.PI / 180)
                    }
                }
            }
        }
    })
})

describe('wall label text', () => {
    it('builds title, date line and caption from existing album data', () => {
        expect(museumPlaqueLines({ title: 'Mt. Rainier', createdAt: '2025-07-04T19:00:00.000Z', imageCount: 24, description: '  Alpine\nmeadows  at dawn ' }))
            .toEqual({ title: 'Mt. Rainier', meta: '2025 · 24 photographs', caption: 'Alpine meadows at dawn' })
        expect(museumPlaqueLines({ title: 'Solo', imageCount: 1 })).toEqual({ title: 'Solo', meta: '1 photograph', caption: '' })
        expect(museumPlaqueLines({})).toEqual({ title: 'Untitled', meta: '', caption: '' })
        expect(museumPlaqueLines({ title: 'x', publishAt: 'not a date' }).meta).toBe('')
    })
})
