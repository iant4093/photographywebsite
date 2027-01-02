import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { museumMoved, museumTaken } from '../../utils/museumStill'
import MuseumRoomsAhead from './MuseumRoomsAhead'

const at = vi.hoisted(() => ({ camera: { position: { x: 0, z: 0 } }, loads: [], known: new Set(), left: false, sparing: false }))
vi.mock('@react-three/fiber', () => ({ useThree: pick => pick(at) }))
vi.mock('../../utils/museumPhotoRooms', () => ({ museumPhotoThemeFor: (album, print) => ({ id: print.room }) }))
vi.mock('../../utils/museumAhead', () => ({ museumSparing: () => at.sparing }))
vi.mock('./photoRooms/themes/roomPrebuild', () => ({ prebuildsLeft: () => at.left }))
vi.mock('./photoRooms/museumPhotoThemeLoader', () => ({
    museumPhotoThemeKnown: room => at.known.has(room),
    preloadMuseumPhotoTheme: room => { at.loads.push(room); at.known.add(room); return Promise.resolve() },
}))

// Four photographs along a room, two of them opening on to the same place.
const print = (z, room) => ({ position: [0, 1.6, z], room })
const wing = { album: { albumId: 'one' }, bays: [{ prints: [print(-2, 'reef'), print(-4, 'zen')] }, { prints: [print(-9, 'reef'), print(-12, 'lair')] }] }

describe('the rooms behind an album’s photographs', () => {
    beforeEach(() => {
        Object.assign(at, { loads: [], known: new Set(), left: false, sparing: false })
        at.camera.position.z = 0
        vi.useFakeTimers()
        vi.advanceTimersByTime(5000)
    })
    afterEach(() => {
        museumTaken('photograph', false)
        vi.useRealTimers()
    })

    it('are got ready one after the other, the nearest first, each kind once', async () => {
        at.camera.position.z = -11
        render(<MuseumRoomsAhead wing={wing} />)
        await vi.advanceTimersByTimeAsync(400)
        expect(at.loads).toEqual([])
        await vi.advanceTimersByTimeAsync(320)
        expect(at.loads).toEqual(['lair'])
        // Not the next before the last is made.
        at.left = true
        await vi.advanceTimersByTimeAsync(2000)
        expect(at.loads).toEqual(['lair'])
        at.left = false
        await vi.advanceTimersByTimeAsync(2000)
        expect(at.loads).toEqual(['lair', 'reef', 'zen'])
    })

    it('are only those nearby, and more as somebody walks on', async () => {
        at.camera.position.z = 6
        render(<MuseumRoomsAhead wing={wing} />)
        await vi.advanceTimersByTimeAsync(3000)
        expect(at.loads).toEqual(['reef'])
        at.camera.position.z = 3
        await vi.advanceTimersByTimeAsync(1000)
        expect(at.loads).toEqual(['reef', 'zen'])
    })

    it('on the move, are only what they are walking up to', async () => {
        at.camera.position.z = 6
        render(<MuseumRoomsAhead wing={wing} />)
        // Down the room, two metres a second, and looking round at its end.
        const walk = window.setInterval(() => { museumMoved(); at.camera.position.z = Math.max(1.5, at.camera.position.z - 0.1) }, 50)
        await vi.advanceTimersByTimeAsync(1200)
        expect(at.loads).toEqual([])
        await vi.advanceTimersByTimeAsync(600)
        expect(at.loads).toEqual(['reef'])
        await vi.advanceTimersByTimeAsync(3000)
        window.clearInterval(walk)
        expect(at.loads).toEqual(['reef'])
    })

    it('wait for somebody who wanders, or who stands at a photograph', async () => {
        at.camera.position.z = 2
        render(<MuseumRoomsAhead wing={wing} />)
        const walk = window.setInterval(museumMoved, 50)
        await vi.advanceTimersByTimeAsync(3000)
        window.clearInterval(walk)
        at.camera.position.z = 0
        museumTaken('photograph', true)
        await vi.advanceTimersByTimeAsync(3000)
        expect(at.loads).toEqual([])
        museumTaken('photograph', false)
        await vi.advanceTimersByTimeAsync(200)
        expect(at.loads).toEqual(['reef'])
    })

    it('are left alone on a sparing connection, and once somebody has gone', async () => {
        at.sparing = true
        render(<MuseumRoomsAhead wing={wing} />)
        await vi.advanceTimersByTimeAsync(3000)
        at.sparing = false
        render(<MuseumRoomsAhead wing={wing} />).unmount()
        const left = render(<MuseumRoomsAhead wing={wing} />)
        await vi.advanceTimersByTimeAsync(600)
        left.unmount()
        await vi.advanceTimersByTimeAsync(3000)
        expect(at.loads).toEqual([])
    })
})
