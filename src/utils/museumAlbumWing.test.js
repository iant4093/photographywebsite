import { describe, expect, it } from 'vitest'
import { Box3, Matrix4, Vector3 } from 'three'
import { ALBUM_DOOR_HALF_WIDTH, ALBUM_END_DEPTH, RETURN_PRINT_ASPECT, albumBayAt, albumPrintWidth, buildMuseumAlbumWing, isAlbumPositionWalkable, moveInAlbumWing } from './museumAlbumWing'
import { albumFrameGeometry } from './museumAlbumFrame'
import { museumAlbumMoldingLayout, museumMoldingBounds } from './museumMoldings'
import { museumGalleryDisplayParts } from './museumDecor'
import { createMuseumDisplayPartGeometry } from './museumDisplayGeometry'

const album = { albumId: 'coast', title: 'Coast' }
const photos = Array.from({ length: 221 }, (_, i) => ({ id: 'print-' + i, width: i % 3 === 0 ? 800 : 1400, height: 1100 }))

describe('album wing generation', () => {
    it('hangs the full album in order, with a stable and album-specific floor plan', () => {
        const wing = buildMuseumAlbumWing(album, photos)
        expect(wing.bays.flatMap(bay => bay.prints.map(print => print.image))).toEqual(photos)
        expect(buildMuseumAlbumWing(album, photos)).toEqual(wing)
        expect(buildMuseumAlbumWing({ albumId: 'desert' }, photos).bays).not.toEqual(wing.bays)
        for (const bay of wing.bays.slice(1, -2)) {
            expect(bay.prints).toHaveLength(6)
            expect(bay.prints.filter(print => print.position[0] < 0)).toHaveLength(3)
        }
        expect(wing.bays.at(-2).prints).toHaveLength(photos.length % 6)
    })

    it.each([1, 3, 11, 221])('centers the hanging and reserves both exit rooms for %i prints', count => {
        const wing = buildMuseumAlbumWing(album, photos.slice(0, count))
        const exit = wing.bays.at(-1)
        expect(exit.prints).toEqual([])
        expect(wing.bays[0].prints).toEqual([])
        expect(wing.portals).toHaveLength(2)
        expect(wing.portals[0].position[2]).toBeGreaterThan(wing.bays[0].back + 6)
        expect(wing.portals[0].position[0]).toBe(wing.spawn[0])
        expect(wing.portals[1].position[2]).toBeLessThan(exit.front - 6)
        for (const bay of wing.bays.slice(0, -1)) {
            for (const side of [-1, 1]) {
                const prints = bay.prints.filter(print => Math.sign(print.position[0]) === side)
                if (!prints.length) continue
                expect(prints[0].position[0]).toBeCloseTo(side * (bay.width / 2 - 0.055))
                const rows = Math.ceil(bay.prints.length / 2)
                const middle = (bay.front + bay.back) / 2
                for (let i = 0; i < prints.length; i++) {
                    expect(prints[i].position[2]).toBeCloseTo(middle + ((rows - 1) / 2 - i) * 4.15)
                    if (!i) continue
                    const edgeGap = prints[i - 1].position[2] - prints[i].position[2]
                        - (prints[i - 1].frameWidth + prints[i].frameWidth) / 2
                    expect(edgeGap).toBeGreaterThan(1.25)
                }
                expect(prints.at(-1).position[2]).toBeGreaterThan(exit.front + 2)
            }
        }
    })

    it('keeps a continuous, bidirectional walking path through every arch and seals both end walls', () => {
        const wing = buildMuseumAlbumWing(album, photos)
        let position = { x: 0, z: wing.spawn[2] }
        const visited = new Set()
        const length = Math.ceil(-wing.bays.at(-1).back)
        for (const step of [-0.2, 0.2]) {
            for (let i = 0; i < (length + 2) / Math.abs(step); i++) {
                position = moveInAlbumWing(wing, position, { x: 0, z: step })
                visited.add(albumBayAt(wing.bays, position.z))
            }
            expect(position.z).toBeCloseTo(step < 0 ? wing.bays.at(-1).back + ALBUM_END_DEPTH + 0.35 : -ALBUM_END_DEPTH - 0.35)
        }
        expect(visited.size).toBe(wing.bays.length)
    })

    it('keeps a visitor\'s body off the frames, return paintings and arch plinths', () => {
        // Floor trim to head height: rugs stay below it, picture lights above.
        const band = [0.07, 2.1]
        const reach = 0.35
        const boxes = []
        const placed = (geometry, position, rotationY) => {
            const matrix = new Matrix4().makeRotationY(rotationY).setPosition(...position)
            const positions = geometry.getAttribute('position')
            const vertex = new Vector3()
            const box = new Box3()
            for (let index = 0; index < positions.count; index += 1) {
                vertex.fromBufferAttribute(positions, index).applyMatrix4(matrix)
                if (vertex.y >= band[0] && vertex.y <= band[1]) box.expandByPoint(vertex)
            }
            if (!box.isEmpty()) boxes.push(box)
        }
        for (const count of [0, 1, 7, 25]) {
            const wing = buildMuseumAlbumWing(album, photos.slice(0, count))
            boxes.length = 0
            for (const print of wing.bays.flatMap(bay => bay.prints)) {
                const aspect = print.image.width / print.image.height
                const width = albumPrintWidth(aspect)
                placed(albumFrameGeometry(width, width / aspect), print.position, print.rotationY)
            }
            for (const portal of wing.portals) {
                const width = albumPrintWidth(RETURN_PRINT_ASPECT)
                placed(albumFrameGeometry(width, width / RETURN_PRINT_ASPECT), portal.position, portal.rotationY)
            }
            const arches = museumAlbumMoldingLayout(wing).arches
            // The archivolt's foot: plinth blocks either side of the opening.
            boxes.push(...museumMoldingBounds('albumArchivolt', arches).flatMap(box => [-1, 1].map(side => new Box3(
                new Vector3(side < 0 ? box.min.x : ALBUM_DOOR_HALF_WIDTH, 0, box.min.z),
                new Vector3(side < 0 ? -ALBUM_DOOR_HALF_WIDTH : box.max.x, 0.3, box.max.z)))))
            expect(boxes.length).toBeGreaterThan(count)
            for (const box of boxes) {
                for (let x = box.min.x - reach; x <= box.max.x + reach; x += 0.03) {
                    for (let z = box.min.z - reach; z <= box.max.z + reach; z += 0.03) {
                        const gap = Math.hypot(Math.max(box.min.x - x, 0, x - box.max.x), Math.max(box.min.z - z, 0, z - box.max.z))
                        if (gap < reach - 0.005) expect(isAlbumPositionWalkable(wing, x, z), `${x.toFixed(2)}, ${z.toFixed(2)}`).toBe(false)
                    }
                }
            }
        }
    })

    it('keeps the aisle clear and gives the furnishings solid footprints', () => {
        const wing = buildMuseumAlbumWing(album, photos)
        const bay = wing.bays[1]
        expect(bay.benches).toHaveLength(4)
        for (const side of [-1, 1]) {
            const wall = bay.prints.filter(p => Math.sign(p.position[0]) === side)
            const seats = bay.benches.filter(b => Math.sign(b.position[0]) === side)
            expect(seats).toHaveLength(2)
            seats.forEach((bench, i) => {
                const gap = (wall[i].position[2] + wall[i + 1].position[2]) / 2
                expect(bench.position[2]).toBeCloseTo(gap)
            })
        }
        for (const prop of [...bay.plants, ...bay.benches]) {
            const [x, , z] = prop.position
            const start = { x: x - Math.sign(x) * (prop.size[0] / 2 + 0.4), z }
            expect(moveInAlbumWing(wing, start, { x: Math.sign(x) * 0.12, z: 0 })).toEqual(start)
        }
    })

    it.each([1, 2, 7, 23, 221])('stands two exhibits in each bay\'s free corners, clear of the aisle, prints and benches (%i prints)', count => {
        const wing = buildMuseumAlbumWing(album, photos.slice(0, count))
        const footprint = item => {
            const yaw = item.rotationY || 0
            return {
                x: item.position[0], z: item.position[2],
                rx: (Math.abs(Math.cos(yaw)) * item.size[0] + Math.abs(Math.sin(yaw)) * item.size[2]) / 2,
                rz: (Math.abs(Math.sin(yaw)) * item.size[0] + Math.abs(Math.cos(yaw)) * item.size[2]) / 2,
            }
        }
        const overlap = (a, b) => Math.abs(a.x - b.x) < a.rx + b.rx && Math.abs(a.z - b.z) < a.rz + b.rz
        const point = new Vector3()
        for (const bay of wing.bays.slice(1, -1)) {
            expect(bay.displays).toHaveLength(2)
            expect(new Set(bay.displays.map(display => display.kind)).size).toBe(2)
            for (const display of bay.displays) {
                const box = footprint(display)
                // Against a side wall, inside the bay and off the arch walls.
                expect(Math.abs(box.x) - box.rx).toBeGreaterThan(ALBUM_DOOR_HALF_WIDTH + 0.8)
                expect(Math.abs(box.x) + box.rx).toBeLessThan(bay.width / 2 - 0.16)
                expect(box.z + box.rz).toBeLessThan(bay.front - 0.3)
                expect(box.z - box.rz).toBeGreaterThan(bay.back + 0.3)
                for (const other of [...bay.benches, ...bay.plants]) expect(overlap(box, footprint(other))).toBe(false)
                // Beside a print's frame, never under it.
                for (const print of bay.prints) {
                    if (Math.sign(print.position[0]) !== Math.sign(box.x)) continue
                    expect(Math.abs(print.position[2] - box.z)).toBeGreaterThan(print.frameWidth / 2 + box.rz)
                }
                // A solid footprint, and every rendered vertex inside it.
                const inward = { x: box.x - Math.sign(box.x) * (box.rx + 0.4), z: box.z }
                expect(moveInAlbumWing(wing, inward, { x: Math.sign(box.x) * 0.12, z: 0 })).toEqual(inward)
                const yaw = display.rotationY
                for (const part of museumGalleryDisplayParts(display)) {
                    const geometry = createMuseumDisplayPartGeometry(part)
                    const vertices = geometry.getAttribute('position')
                    // Gather the part's extremes, then assert once: an expect per
                    // vertex made this case outgrow the CI timeout under coverage.
                    let across = 0
                    let deep = 0
                    let low = Infinity
                    let high = -Infinity
                    for (let index = 0; index < vertices.count; index += 1) {
                        point.fromBufferAttribute(vertices, index)
                        const dx = point.x - display.position[0]
                        const dz = point.z - display.position[2]
                        across = Math.max(across, Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)))
                        deep = Math.max(deep, Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)))
                        low = Math.min(low, point.y)
                        high = Math.max(high, point.y)
                    }
                    const label = `${part.shape} ${part.position.map(v => v.toFixed(2))}`
                    expect(across, label).toBeLessThanOrEqual(display.size[0] / 2 + 1e-5)
                    expect(deep, label).toBeLessThanOrEqual(display.size[2] / 2 + 1e-5)
                    expect(low, label).toBeGreaterThanOrEqual(-1e-5)
                    expect(high, label).toBeLessThanOrEqual(display.size[1] + 1e-5)
                    geometry.dispose()
                }
            }
        }
        // The centre aisle stays walkable end to end.
        for (let z = -0.6; z > wing.bays.at(-1).back + 0.6; z -= 0.25) expect(isAlbumPositionWalkable(wing, 0, z)).toBe(true)
    })

    it.each([0.1, 2 / 3, 1.5])('leaves exposed floor between paired bench rugs at aspect %f', aspect => {
        const images = Array.from({ length: 11 }, () => ({ width: 1200 * aspect, height: 1200 }))
        const { bays } = buildMuseumAlbumWing(album, images)
        for (const bay of bays.slice(1, -1)) {
            for (const side of [-1, 1]) {
                const [a, b] = bay.benches.filter(bench => Math.sign(bench.position[0]) === side)
                if (!b) continue
                const clearance = Math.abs(a.position[2] - b.position[2]) - (a.rugLength + b.rugLength) / 2
                expect(clearance).toBeGreaterThanOrEqual(0.75 - 1e-8)
                expect(a.rugLength).toBeGreaterThan(a.size[2])
            }
        }
    })

    it('aligns both bench rows across the aisle in a mixed 23-photo album', () => {
        const images = Array.from({ length: 23 }, (_, i) => ({ width: i % 5 < 2 ? 600 : 1600, height: 1000 }))
        for (const bay of buildMuseumAlbumWing(album, images).bays.slice(1, -1)) {
            const left = bay.benches.filter(b => b.position[0] < 0)
            const right = bay.benches.filter(b => b.position[0] > 0)
            for (let i = 0; i < Math.min(left.length, right.length); i++) {
                expect(left[i].position[2]).toBe(right[i].position[2])
                expect(right[i].position[0]).toBe(-left[i].position[0])
            }
            for (const row of [left, right]) {
                if (row.length === 2) expect(row[0].position[2] - row[1].position[2] - row[0].rugLength).toBeCloseTo(1.9)
            }
        }
    })

    it('slides along the solid wall beside each doorway', () => {
        const wing = buildMuseumAlbumWing(album, photos)
        for (const bay of wing.bays.slice(0, -1)) {
            const start = { x: 2.0, z: bay.back + 0.6 }
            const next = moveInAlbumWing(wing, start, { x: -0.1, z: -1 })
            expect(next.x).toBeCloseTo(1.9)
            expect(next.z).toBeGreaterThan(bay.back + 0.35)
        }
    })

    it('creates a walkable gallery with both exits even before the first photograph is added', () => {
        const wing = buildMuseumAlbumWing(album, [])
        expect(wing.bays).toHaveLength(2)
        expect(wing.bays[0].prints).toHaveLength(0)
        expect(wing.portals.every(portal => portal.isExit)).toBe(true)
        expect(moveInAlbumWing(wing, { x: 0, z: wing.spawn[2] }, { x: 0, z: -1 }).z).toBeCloseTo(wing.spawn[2] - 1)
    })
})
