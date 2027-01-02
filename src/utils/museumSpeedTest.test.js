import { describe, expect, it } from 'vitest'
import { buildMuseumAlbumWing } from './museumAlbumWing'
import { developmentMuseumFixtureAlbums } from './museumFixtureAlbums'
import { buildMuseumCatalog, buildMuseumLayout, isMuseumPositionWalkable } from './museumLayout'
import { browserName, chipName, museumSpeedTestWanted, speedTestEntries, speedTestAlbum, speedTestPrints, speedTestReport, speedTestRooms, speedTestStand, speedTestVerdict, speedTestWay, summariseFrames } from './museumSpeedTest'

const layoutOf = kind => buildMuseumLayout(buildMuseumCatalog(developmentMuseumFixtureAlbums(kind)))
const frame = (ms, went = 0.03, turned = 0) => ({ ms, went, turned })
const part = (frames, name = 'Hall') => ({ name, shaders: 40, ...summariseFrames(frames) })

describe('the gallery speed test', () => {
    it('only runs where the address asks for it', () => {
        expect(museumSpeedTestWanted('?speed-test')).toBe(true)
        expect(museumSpeedTestWanted('?speed-test=1')).toBe(true)
        expect(museumSpeedTestWanted('')).toBe(false)
        expect(speedTestRooms('?speed-test')).toBe(3)
        expect(speedTestRooms('?speed-test=8')).toBe(8)
    })

    it.each(['1', 'one', 'many', 'names'])('finds an album and a way to it that nothing stands in (%s)', kind => {
        const layout = layoutOf(kind)
        const goal = speedTestAlbum(layout)
        expect(goal.room.paintings).toContain(goal.painting)
        const { hall, door, inside } = speedTestWay(layout, goal)
        let from = { x: layout.spawn[0], z: layout.spawn[2] }
        for (const to of [...hall, door, ...inside]) {
            const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.25)
            for (let step = 1; step <= steps; step += 1) {
                const [x, z] = [from.x + (to.x - from.x) * step / steps, from.z + (to.z - from.z) * step / steps]
                // (The doorway itself has a curtain: that opens.)
                if (Math.abs(Math.abs(x) - Math.abs(goal.room.innerX)) > 0.9) expect(isMuseumPositionWalkable(layout, x, z), `${kind}: ${x.toFixed(2)}, ${z.toFixed(2)}`).toBe(true)
            }
            from = to
        }
    })

    it('takes the largest album where none is large, and copes with none at all', () => {
        const painting = (imageCount, x) => ({ album: { imageCount }, position: [x, 2, 0], normal: [0, 0, 1] })
        const rooms = [{ centerZ: -7, paintings: [painting(2, 5), painting(7, 9)] }, { centerZ: -24, paintings: [painting(3, 5)] }]
        expect(speedTestAlbum({ rooms, spawn: [0, 2, 11] }).painting.album.imageCount).toBe(7)
        expect(speedTestAlbum({ rooms: [], spawn: [0, 2, 11] })).toBeNull()
    })

    it('stands before a picture and looks at it', () => {
        expect(speedTestStand({ position: [5, 2, -7], normal: [-1, 0, 0] }, 2)).toEqual({ x: 3, z: -7, yaw: -Math.PI / 2 })
    })

    it('steps into a different kind of room each time', () => {
        const wing = buildMuseumAlbumWing({ albumId: 'any', title: 'Any' }, Array.from({ length: 12 }, () => 'picture.jpg'))
        const prints = speedTestPrints(wing, print => ['lake', 'lake', 'hill', 'wood'][print.index % 4], 8)
        expect(prints.map(print => print.index)).toEqual([0, 2, 3])
        expect(speedTestPrints(wing, print => print.index, 2)).toHaveLength(2)
    })

    it('counts what is seen to catch, and what nobody can see apart from it', () => {
        const seen = summariseFrames([...Array.from({ length: 95 }, () => frame(16.7)), frame(40), frame(50), frame(180), frame(120, 0, 0.1), frame(150, 0, 0)])
        expect(seen).toMatchObject({ freezes: 2, hitches: 2, worst: 180, typical: 16.7, resting: 150 })
        expect(summariseFrames([])).toMatchObject({ fps: 0, freezes: 0, worst: 0 })
    })

    it('says in a sentence how it went', () => {
        const smooth = Array.from({ length: 100 }, () => frame(16.7))
        expect(speedTestVerdict([part(smooth)])).toBe('Smooth from start to finish.')
        expect(speedTestVerdict([part([...smooth, frame(40)])])).toBe('Smooth, with hardly a hitch.')
        expect(speedTestVerdict([part([...smooth, frame(140)])])).toBe('It froze once while moving.')
        expect(speedTestVerdict([part([...smooth, frame(140), frame(200)])])).toBe('It froze twice while moving.')
        expect(speedTestVerdict([part(Array.from({ length: 100 }, () => frame(29)))])).toBe('The picture is a little slow throughout. It never froze.')
        expect(speedTestVerdict([part(Array.from({ length: 100 }, () => frame(60)))])).toMatch(/^The picture is slow throughout/)
        expect(speedTestVerdict([])).toMatch(/slow/)
    })

    it('writes it all down without anything personal', () => {
        const text = speedTestReport({ device: { graphics: 'Some chip', browser: 'Chrome 1 on Windows', screen: '1728 × 1000', picture: '3456 × 2000', cores: 8, memory: 8 },
            loading: 2600, parts: [part([frame(16.7)])], entries: [{ name: 'First photo room', ms: 1900 }], version: 'abc' })
        expect(text).toContain('Ready to enter after: 2.6 s')
        expect(text).toContain('First photo room: in after 1.9 s')
        expect(text).toContain('Build: abc')
    })

    it('says how long stepping in took', () => {
        expect(speedTestEntries([{ name: 'The album', ms: 1550 }, { name: 'Photo room 1', ms: 2000 }, { name: 'Back from photo room 1', ms: 9 }, { name: 'Photo room 2', ms: 1840 }]))
            .toBe('Stepping into the album took 1.6 s, into the photo rooms 2.0, 1.8 s.')
        expect(speedTestEntries([{ name: 'Waiting at the curtain', ms: 700 }])).toBe('The curtain opened after 0.7 s.')
        expect(speedTestEntries([])).toBe('')
    })

    it.each([
        ['ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)', 'Apple M3 Max'],
        ['ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel Iris Xe Graphics'],
        ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA GeForce RTX 3060'],
        ['Apple GPU', 'Apple GPU'],
        ['Adreno (TM) 740', 'Adreno (TM) 740'],
    ])('names the graphics chip', (renderer, name) => expect(chipName(renderer)).toBe(name))

    it.each([
        ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0', 'Edge 159 on Windows'],
        ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36', 'Chrome 159 on Mac'],
        ['Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1', 'Safari 27 on iPhone'],
        ['Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0', 'Firefox 150 on Linux'],
        ['something else', 'Unknown browser'],
    ])('names the browser', (agent, name) => expect(browserName(agent)).toBe(name))
})
