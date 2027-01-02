import { render } from '@testing-library/react'
import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { museumFree, museumTaken } from '../../utils/museumStill'
import { museumPhotoRoomWarmup } from './photoRooms/museumPhotoThemeLoader'
import MuseumRoomWarmup, { MUSEUM_ROOM_BUILT } from './MuseumRoomWarmup'

const stage = vi.hoisted(() => ({ gl: {}, scene: null, camera: null, frame: null, asked: [], steps: 0, met: 0 }))
vi.mock('@react-three/fiber', () => ({ useThree: pick => pick(stage), useFrame: run => { stage.frame = run } }))
vi.mock('./museumVisitorPrograms', () => ({ museumVisitorStandIns: () => null }))
vi.mock('./museumCompileSlices', () => ({ compileInSlices: (gl, target) => { stage.asked.push(target); return Promise.resolve() }, museumSceneTextures: () => [], museumMeetPrograms: () => () => { stage.met += 1; return stage.met < 3 } }))
vi.mock('./photoRooms/sharePrograms', () => ({ shareRoomPrograms() {} }))
vi.mock('./photoRooms/roomWarmer', () => ({ createRoomWarmer: () => ({ steps: () => { stage.steps += 1; return stage.steps >= 2 }, making: () => false, cancel() {} }) }))

describe('the room kept beside its album', () => {
    const room = { spawn: [0, 1.7, 0] }
    let holder
    beforeEach(() => {
        Object.assign(stage, { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), asked: [], steps: 0, met: 0 })
        holder = { current: new THREE.Group().add(new THREE.Scene()) }
        vi.useFakeTimers()
        vi.advanceTimersByTime(5000)
    })
    afterEach(() => {
        museumPhotoRoomWarmup.ready.delete(room)
        museumPhotoRoomWarmup.built.delete(room)
        museumTaken('rehearsal', false)
        vi.useRealTimers()
    })
    const build = () => holder.current.children[0].add(Object.assign(new THREE.Group(), { name: MUSEUM_ROOM_BUILT }))
    const show = props => render(<MuseumRoomWarmup holder={holder} room={room} active requestFrames={() => {}} {...props} />)

    it('is got ready once it is whole, and nothing else meanwhile', async () => {
        show()
        await vi.advanceTimersByTimeAsync(400)
        expect([stage.asked.length, museumPhotoRoomWarmup.built.has(room), museumFree()]).toEqual([0, false, false])
        build()
        await vi.advanceTimersByTimeAsync(40)
        expect([stage.asked, museumPhotoRoomWarmup.built.has(room)]).toEqual([[holder.current.children[0]], true])
        stage.frame()
        expect(museumPhotoRoomWarmup.ready.has(room)).toBe(false)
        stage.frame()
        expect([museumPhotoRoomWarmup.ready.has(room), museumFree()]).toEqual([true, true])
    })

    it('is left alone after a visit: it is ready', async () => {
        build()
        museumPhotoRoomWarmup.ready.add(room)
        show()
        await vi.advanceTimersByTimeAsync(400)
        stage.frame()
        expect([stage.asked.length, stage.steps, museumFree()]).toEqual([0, 0, true])
    })

    it('only has its shaders asked for while somebody is on their way into it', async () => {
        build()
        show({ onTheWay: true })
        await vi.advanceTimersByTimeAsync(40)
        for (let frame = 0; frame < 5; frame += 1) stage.frame()
        // (And asked about, for as long as there are any.)
        expect([stage.asked.length, stage.steps, stage.met, museumPhotoRoomWarmup.ready.has(room)]).toEqual([1, 0, 3, false])
    })
})
