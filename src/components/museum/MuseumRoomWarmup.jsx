import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { museumStandsStill, museumTaken } from '../../utils/museumStill'
import { museumPhotoRoomWarmup } from './photoRooms/museumPhotoThemeLoader'
import { shareRoomPrograms } from './photoRooms/sharePrograms'
import { compileInSlices, museumSceneTextures } from './museumCompileSlices'
import { museumVisitorStandIns } from './museumVisitorPrograms'
import { createGraphicsPace } from './photoRooms/graphicsPace'
import { createRoomWarmer } from './photoRooms/roomWarmer'

// The marker a photo room mounts beside its theme once the theme is built.
export const MUSEUM_ROOM_BUILT = 'museum-room-built'
// How often to look for it while React builds the hidden room.
const POLL_MS = 120
// A first-visit draw can take a few frames' worth of time: unseen while the
// visitor stands at a print, a stutter while they turn or walk. So none then:
// what is left when they step in is done on the way, in smaller steps.
const STILL_MS = 120
const STEPS_MS = 4
const HURRIED = { line: 1, hurried: true }

// Prepares the graphics side of the photo room kept hidden beside its album
// (useMuseumRoomRehearsal): its shader programs, textures, and the first draw
// of every object, which is when drivers finish building a program. React runs
// no effects or frame callbacks inside a hidden <Activity>, so the room cannot
// do this itself until it is shown, which put a second or more of first-visit
// compiling into the passage. `holder` is the group around the hidden room.
// Whatever is left when the visitor steps in, the room finishes on the way.
export default function MuseumRoomWarmup({ holder, room, active, requestFrames }) {
    const gl = useThree(state => state.gl)
    const scene = useThree(state => state.scene)
    const camera = useThree(state => state.camera)
    const job = useRef(null)
    // The visitors' stand-ins, whose programs last as long as the room does.
    const visitors = useRef(null)
    useEffect(() => {
        // (One they have been in is ready, all of it.)
        if (!room || !active || museumPhotoRoomWarmup.ready.has(room)) return undefined
        let cancelled = false
        let timer = 0
        museumTaken('rehearsal', true)
        const begin = () => {
            const target = holder.current?.children.find(child => child.isScene)
            if (!target?.getObjectByName(MUSEUM_ROOM_BUILT)) {
                timer = window.setTimeout(begin, POLL_MS)
                return
            }
            museumPhotoRoomWarmup.built.add(room)
            // The page's environment and fog, which the room takes on when shown: they decide the shader variants.
            target.environment = scene.environment
            target.environmentIntensity = scene.environmentIntensity
            target.fog = scene.fog
            const arrival = camera.clone()
            arrival.position.set(...room.spawn)
            arrival.rotation.set(0, 0, 0)
            const view = arrival.clone()
            view.updateMatrixWorld()
            arrival.fov = 110
            arrival.updateProjectionMatrix()
            const next = { painting: 0, compiled: false, warmer: null }
            job.current = next
            for (const texture of museumSceneTextures(target)) {
                next.painting += 1
                void Promise.resolve(texture.userData.ready).then(() => { next.warmer.picture(texture) }, () => {}).then(() => {
                    next.painting -= 1
                    if (!cancelled) requestFrames(2)
                })
            }
            shareRoomPrograms(target, 'room')
            // Whoever is in the museum may be in there too: their shaders under this room's lights.
            visitors.current?.dispose()
            visitors.current = museumVisitorStandIns(scene)
            if (visitors.current) target.add(visitors.current.group)
            target.userData.prepareShadows?.(gl, target)
            // (What waits for which: as in MuseumPhotoRoom.)
            const [pace, links] = [createGraphicsPace(gl), createGraphicsPace(gl)]
            next.warmer = createRoomWarmer(gl, target, arrival, { shadows: () => target.userData.warmShadows?.(gl, target) ?? true, linked: () => next.compiled, pace })
            void compileInSlices(gl, target, arrival, view, { programsPerSlice: 1, cancelled: () => cancelled, pace: { mark: links.mark, behind: () => next.warmer.making() || links.behind() } }).then(() => {
                if (cancelled) return
                next.compiled = true
                requestFrames(2)
            }, () => {})
            requestFrames(2)
        }
        timer = window.setTimeout(begin, 0)
        return () => {
            cancelled = true
            window.clearTimeout(timer)
            museumTaken('rehearsal', false)
            job.current?.warmer?.cancel()
            job.current = null
        }
    }, [active, camera, gl, holder, requestFrames, room, scene])
    // (The room lets go of its own shapes: MuseumStage.)
    useEffect(() => () => {
        visitors.current?.dispose()
        visitors.current = null
    }, [room])
    useFrame(() => {
        const current = job.current
        if (!current) return
        requestFrames(2)
        if (!museumStandsStill(STILL_MS)) return
        // As many steps as fit in, and the shaders first of all: they are what takes
        // long, and whoever steps in before they are made waits for them.
        const started = performance.now()
        let done
        do done = current.warmer.step(HURRIED)
        while (!done && !current.warmer.busy() && performance.now() - started < STEPS_MS)
        // (Some of its pictures may still be being painted.)
        if (!done || current.painting) return
        job.current = null
        museumPhotoRoomWarmup.ready.add(room)
        museumTaken('rehearsal', false)
    })
    return null
}
