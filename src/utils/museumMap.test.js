import { describe, expect, it } from 'vitest'
import { buildMuseumAlbumWing, ALBUM_DOOR_HALF_WIDTH } from './museumAlbumWing'
import { buildMuseumCatalog, buildMuseumLayout, MUSEUM_DIMENSIONS } from './museumLayout'
import { developmentMuseumFixtureAlbums } from './museumFixtureAlbums'
import { buildMuseumPhotoRoom, MUSEUM_PHOTO_THEMES } from './museumPhotoRooms'
import {
    MUSEUM_MAP_MIN_AREA, museumMapBlobs, museumMapHeading, museumMapNeedsRecentre, museumMapProject, museumMapSpace, museumMapView,
    museumMapVisitorStyle, museumMapYawForward, placeMuseumMapLabels,
} from './museumMap'

const photos = count => Array.from({ length: count }, (_, index) => ({ id: `p-${index}`, width: index % 3 ? 1600 : 1000, height: 1000 }))
const inside = (bounds, x, z) => x >= bounds.minX - 1e-9 && x <= bounds.maxX + 1e-9 && z >= bounds.minZ - 1e-9 && z <= bounds.maxZ + 1e-9
const labelled = map => map.doors.filter(door => door.label).map(door => door.label)
// Even-odd point in a merged outline (all its loops), and the area it encloses.
const within = (blob, x, z) => blob.loops.reduce((odd, loop) => loop.reduce((flip, [x1, z1], index) => {
    const [x2, z2] = loop[(index + 1) % loop.length]
    return (z1 > z) !== (z2 > z) && x < x1 + (z - z1) * (x2 - x1) / (z2 - z1) ? !flip : flip
}, odd), false)
const area = blob => blob.loops.reduce((sum, loop) => sum + Math.abs(loop.reduce((twice, [x1, z1], index) => {
    const [x2, z2] = loop[(index + 1) % loop.length]
    return twice + x1 * z2 - x2 * z1
}, 0)) / 2, 0)
const box = (x, z, width, depth, rotationY = 0) => ({ position: [x, 0.5, z], size: [width, 1, depth], rotationY })

describe('museum map geometry', () => {
    const layout = buildMuseumLayout(buildMuseumCatalog(developmentMuseumFixtureAlbums('archive')))
    const gallery = museumMapSpace(layout)

    it('shows the whole gallery at once on a short desktop window', () => {
        // A 900 px tall browser leaves a map canvas of about 540 x 1150 px.
        const view = museumMapView(gallery.bounds, 1150, 540, { x: 0, z: 9 }, { minScale: gallery.minScale })
        expect(view).toMatchObject({ windowedX: false, windowedZ: false })
        // Fourteen rooms (three bays more than this fixture's seven) still fit a 700 px window.
        const longer = { ...gallery.bounds, minZ: gallery.bounds.minZ - 3 * MUSEUM_DIMENSIONS.baySpacing }
        expect(museumMapView(longer, 1150, 360, { x: 0, z: 9 }, { minScale: gallery.minScale }).windowedZ).toBe(false)
    })

    it('draws the main gallery from its layout: hall, rooms, doorways and album doors', () => {
        expect(gallery).toMatchObject({ kind: 'gallery', title: 'Main gallery', subtitle: `${layout.rooms.length} rooms` })
        expect(gallery.floors).toHaveLength(1 + layout.rooms.length)
        expect(gallery.bounds).toEqual({
            minX: Math.min(-MUSEUM_DIMENSIONS.hallHalfWidth, ...layout.rooms.map(room => room.bounds.minX)),
            maxX: Math.max(MUSEUM_DIMENSIONS.hallHalfWidth, ...layout.rooms.map(room => room.bounds.maxX)),
            minZ: layout.hallBackZ,
            maxZ: MUSEUM_DIMENSIONS.lobbyFrontZ,
        })
        const roomDoors = gallery.doors.filter(door => door.kind === 'room')
        expect(roomDoors.map(door => door.label)).toEqual(layout.rooms.map(room => room.name))
        // Albums are marked on the walls, unlabelled: only the sections are named.
        const albumDoors = gallery.doors.filter(door => door.kind === 'album')
        expect(albumDoors).toHaveLength(layout.rooms.flatMap(room => room.paintings).length)
        expect(albumDoors.filter(door => door.label)).toEqual([])
        expect(labelled(gallery)).toEqual(layout.rooms.map(room => room.name))
        expect(gallery.labels.map(label => label.text)).toEqual(['Reception'])
        // Every doorway is a gap in the hall wall: no wall segment crosses one.
        const half = MUSEUM_DIMENSIONS.doorwayWidth / 2
        const blocked = roomDoors.filter(door => gallery.walls.some(([x1, z1, x2, z2]) => x1 === x2 && x1 === door.x
            && Math.min(z1, z2) < door.z + half - 1e-6 && Math.max(z1, z2) > door.z - half + 1e-6))
        expect(blocked).toEqual([])
    })

    it('keeps the big furniture and drops plants, small props and the architecture colliders', () => {
        const kinds = new Set(gallery.furniture.map(item => item.kind))
        expect(kinds.has('desk')).toBe(true)
        expect(kinds.has('console')).toBe(true)
        expect([...kinds].filter(kind => /plant|sculpture|camera|easel|chair|reading|hall-door|portal-curtain|room-wall/.test(kind))).toEqual([])
        expect(gallery.furniture.filter(item => item.width * item.depth < MUSEUM_MAP_MIN_AREA)).toEqual([])
        const benches = layout.rooms.flatMap(room => room.benches)
        expect(gallery.furniture.filter(item => item.shape === 'rect' && benches.some(bench => bench.position[0] === item.x
            && bench.position[2] === item.z))).toHaveLength(benches.length)
        expect(gallery.furniture.filter(item => !inside(gallery.bounds, item.x, item.z))).toEqual([])
    })

    it('draws a one-print album wing: bays, arches, the print and both exits', () => {
        const wing = buildMuseumAlbumWing({ albumId: 'solo', title: 'Solo' }, photos(1))
        const map = museumMapSpace(wing)
        expect(map).toMatchObject({ kind: 'wing', title: 'Solo', subtitle: '1 photograph' })
        expect(map.floors).toHaveLength(3)
        expect(map.bounds.maxZ).toBe(0)
        expect(map.bounds.minZ).toBe(wing.bays.at(-1).back)
        // The print is marked, unnumbered; only the exits are named.
        expect(map.doors.filter(door => door.kind === 'print')).toHaveLength(1)
        expect(labelled(map)).toEqual(['Return to gallery', 'Return to gallery'])
        // The arch between the entrance room and the bay is open.
        const arch = wing.bays[0].back
        expect(map.walls.some(([x1, z1, x2, z2]) => z1 === arch && z2 === arch && Math.min(x1, x2) < 0 && Math.max(x1, x2) > 0)).toBe(false)
        expect(map.walls.some(([x1, z1, , z2]) => z1 === arch && z2 === arch && Math.abs(x1) === wing.bays[0].width / 2)).toBe(true)
        expect(map.furniture.filter(item => item.kind === 'bench')).toHaveLength(1)
        expect(map.furniture.filter(item => item.kind !== 'bench' && item.width * item.depth < MUSEUM_MAP_MIN_AREA)).toEqual([])
    })

    it('draws a 221-print album wing in full', () => {
        const wing = buildMuseumAlbumWing({ albumId: 'archive', title: 'Archive' }, photos(221))
        const map = museumMapSpace(wing)
        const prints = map.doors.filter(door => door.kind === 'print')
        expect(prints).toHaveLength(221)
        expect(labelled(map)).toEqual(['Return to gallery', 'Return to gallery'])
        expect(map.floors).toHaveLength(wing.bays.length)
        expect(map.subtitle).toBe('221 photographs')
        expect(prints.filter(door => !inside(map.bounds, door.x, door.z))).toEqual([])
        // Interior arches leave a door-wide gap; the two end walls are solid.
        const across = map.walls.filter(([, z1, , z2]) => z1 === z2)
        const open = wing.bays.slice(1).filter(bay => across.some(([x1, z1, x2]) => z1 === bay.front
            && Math.min(x1, x2) < ALBUM_DOOR_HALF_WIDTH && Math.max(x1, x2) > -ALBUM_DOOR_HALF_WIDTH))
        expect(open).toEqual([])
        expect(across.some(([x1, z1, x2]) => z1 === 0 && Math.min(x1, x2) < 0 && Math.max(x1, x2) > 0)).toBe(true)
    })

    it('draws every photo room theme from its bounds and colliders', () => {
        const wing = buildMuseumAlbumWing({ albumId: 'rooms', title: 'Rooms' }, photos(6))
        const print = wing.bays[1].prints[2]
        const maps = MUSEUM_PHOTO_THEMES.map(theme => [theme, museumMapSpace(buildMuseumPhotoRoom(wing, print, theme.id))])
        for (const [theme, map] of maps) {
            expect(map).toMatchObject({ kind: 'photo', title: theme.name, subtitle: 'Rooms · photo 3',
                bounds: { minX: -theme.width / 2, maxX: theme.width / 2, minZ: -theme.length, maxZ: 0 } })
            expect(map.walls).toHaveLength(4)
            expect(map.doors.find(door => door.kind === 'exit').label).toBe('Back to Rooms')
            expect(map.doors.find(door => door.kind === 'screen').z).toBe(theme.screen.position[2])
            expect(labelled(map)).toEqual(['Back to Rooms', 'The photograph'])
            // Colliders are merged into at most one outline each for furniture and no-go ground.
            expect(map.furniture.length).toBeLessThanOrEqual(1)
            expect(map.voids.length).toBeLessThanOrEqual(1)
            // The exit portal's plinth is the exit marker, not furniture.
            const exit = map.doors.find(door => door.kind === 'exit')
            expect(map.furniture.some(blob => within(blob, exit.x, exit.z))).toBe(false)
        }
        // Zones (lava, water, the glass's curve) become part of the outline.
        expect(maps.find(([theme]) => theme.id === 'lair')[1].voids.length).toBe(1)
        expect(maps.find(([theme]) => theme.id === 'reef')[1].voids.length).toBe(1)
    })

    it('merges collider boxes into smooth outlines and drops the tiny ones', () => {
        // A 2 × 1 m box keeps its place and size, its corners rounded off.
        const [single] = museumMapBlobs([box(3, -4, 2, 1)])
        expect(single.loops).toHaveLength(1)
        expect(area(single)).toBeGreaterThan(1.6)
        expect(area(single)).toBeLessThan(2.2)
        expect([within(single, 3, -4), within(single, 3.9, -4), within(single, 4.3, -4), within(single, 3, -4.7)]).toEqual([true, true, false, false])
        // Overlapping segments become one shape; a post is too small to show.
        const merged = museumMapBlobs([box(0, 0, 3, 1), box(1.6, 0.4, 1.4, 1, 0.5), box(8, 0, 0.3, 0.3)])[0]
        expect(merged.loops).toHaveLength(1)
        expect(within(merged, 8, 0)).toBe(false)
        expect(museumMapBlobs([box(0, 0, 0.3, 0.3), box(2, 2, 0.5, 0.5)])).toEqual([])
        // A long thin rail still shows.
        expect(museumMapBlobs([box(0, 0, 0.15, 4)])[0].loops).toHaveLength(1)
        // Stepped blocks along a curve trace as one shape that cuts the steps'
        // inner corners: the outline is smoother than the blocks.
        const steps = [box(0, 0, 3, 0.6), box(-0.35, 0.6, 2.3, 0.6), box(-0.65, 1.2, 1.7, 0.6), box(-0.95, 1.8, 1.1, 0.6)]
        const [stair] = museumMapBlobs(steps, { minArea: 0.5 })
        expect(stair.loops).toHaveLength(1)
        expect(steps.every(step => within(stair, step.position[0], step.position[2]))).toBe(true)
        const corners = steps.slice(1).map(step => [step.position[0] + step.size[0] / 2 + 0.05, step.position[2] - 0.25])
        expect(corners.filter(([x, z]) => within(stair, x, z)).length).toBeGreaterThan(0)
        expect(museumMapBlobs([])).toEqual([])
    })

    it('has no plan for nothing', () => {
        expect(museumMapSpace(null)).toBe(null)
    })
})

describe('museum map transform', () => {
    const bounds = { minX: -10, maxX: 10, minZ: -20, maxZ: 0 }

    it('fits a small space whole and centred, north up', () => {
        const view = museumMapView(bounds, 600, 400, { x: 5, z: -2 }, { padding: 20, minScale: 5, maxScale: 100 })
        expect(view).toMatchObject({ scale: 18, centerX: 0, centerZ: -10, windowedX: false, windowedZ: false })
        expect(museumMapProject(view, 0, -10)).toEqual({ x: 300, y: 200 })
        // Further in (-z) is up, +x is right.
        expect(museumMapProject(view, 0, -20).y).toBe(20)
        expect(museumMapProject(view, 10, -10).x).toBe(480)
    })

    it('follows the player through a space too long to fit, clamped to its ends', () => {
        const long = { minX: -5, maxX: 5, minZ: -500, maxZ: 0 }
        const view = museumMapView(long, 600, 400, { x: 0, z: -250 }, { padding: 20, minScale: 10 })
        expect(view).toMatchObject({ scale: 10, centerX: 0, centerZ: -250, windowedX: false, windowedZ: true })
        expect(museumMapView(long, 600, 400, { x: 0, z: -2 }, { padding: 20, minScale: 10 }).centerZ).toBe(-18)
        expect(museumMapView(long, 600, 400, { x: 0, z: -499 }, { padding: 20, minScale: 10 }).centerZ).toBe(-482)
        expect(museumMapNeedsRecentre(view, 0, -260)).toBe(false)
        expect(museumMapNeedsRecentre(view, 0, -265)).toBe(true)
        expect(museumMapNeedsRecentre(museumMapView(bounds, 600, 400), 9, -19)).toBe(false)
    })

    it('points the arrow where the camera faces', () => {
        const heading = yaw => {
            const forward = museumMapYawForward(yaw)
            return museumMapHeading(forward.x, forward.z)
        }
        expect(heading(0)).toBeCloseTo(-Math.PI / 2)
        expect(Math.abs(heading(Math.PI))).toBeCloseTo(Math.PI / 2)
        // Turning left (positive yaw) faces -x, the left of the plan.
        expect(Math.abs(heading(Math.PI / 2))).toBeCloseTo(Math.PI)
        expect(heading(-Math.PI / 2)).toBeCloseTo(0)
    })

    it('names and colours visitors by avatar', () => {
        expect(museumMapVisitorStyle('mei')).toEqual({ name: 'Mei', color: expect.stringMatching(/^#[0-9a-f]{6}$/) })
        expect(museumMapVisitorStyle('mei').color).not.toBe(museumMapVisitorStyle('luca').color)
        expect(museumMapVisitorStyle('nobody').name).toBe('Visitor')
    })

    it('places labels without overlaps, shortening then dropping crowded ones', () => {
        const measure = text => ({ width: text.length * 6, height: 12 })
        const placed = placeMuseumMapLabels([
            { x: 100, y: 100, text: 'A very long album title here', priority: 3 },
            { x: 100, y: 104, text: 'Room', priority: 0 },
            { x: 300, y: 100, text: 'Elsewhere', priority: 1, nx: 1 },
            { x: 790, y: 100, text: 'Off the edge', priority: 1, nx: 1 },
        ], measure, { width: 800, height: 600, shortLength: 6 })
        expect(placed.map(label => label.text)).toEqual(['Room', 'Elsewhere'])
        expect(placed[1].box.left).toBe(305)
        const crowded = placeMuseumMapLabels([
            { x: 180, y: 100, text: 'Block' },
            { x: 100, y: 100, text: 'Second long label', nx: 1 },
        ], measure, { width: 800, height: 600, shortLength: 4 })
        expect(crowded.map(label => label.text)).toEqual(['Block', 'Sec…'])
    })
})
