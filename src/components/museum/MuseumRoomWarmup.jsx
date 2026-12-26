import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Matrix4 } from 'three'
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
// visitor stands at a print, a stutter while they turn or walk. Moving, only
// one frame in this many does any work.
const MOVING_EVERY = 20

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
        if (!room || !active) return undefined
        let cancelled = false
        let timer = 0
        const begin = () => {
            const target = holder.current?.children.find(child => child.isScene)
            if (!target?.getObjectByName(MUSEUM_ROOM_BUILT)) {
                timer = window.setTimeout(begin, POLL_MS)
                return
            }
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
            prepared.current = target
            for (const texture of museumSceneTextures(target)) {
                next.painting += 1
                void Promise.resolve(texture.userData.ready).then(() => { next.warmer.picture(texture) }, () => {}).then(() => {
                    next.painting -= 1
                    if (!cancelled) requestFrames(2)
                })
            }
            shareRoomPrograms(target)
            // Whoever is in the museum may be in there too: their shaders under this room's lights.
            visitors.current?.dispose()
            visitors.current = museumVisitorStandIns(scene)
            if (visitors.current) target.add(visitors.current.group)
            target.userData.prepareShadows?.(gl, target)
            next.warmer = createRoomWarmer(gl, target, arrival, { shadows: () => target.userData.warmShadows?.(gl, target) ?? true, linked: () => next.compiled })
            void compileInSlices(gl, target, arrival, view, { programsPerSlice: 1, cancelled: () => cancelled, pace: createGraphicsPace(gl) }).then(() => {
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
            job.current?.warmer?.cancel()
            job.current = null
        }
    }, [active, camera, gl, holder, requestFrames, room, scene])
    // A room looked at but never entered ran no effects, so none clean up after
    // it: let go of the GPU copies of its shapes (shared ones upload again).
    const prepared = useRef(null)
    useEffect(() => () => {
        const target = prepared.current
        prepared.current = null
        // Out first: their shapes are the visitors' own.
        visitors.current?.dispose()
        visitors.current = null
        target?.traverse(object => {
            object.geometry?.dispose()
            if (object.isInstancedMesh) object.dispose()
        })
    }, [room])
    const still = useRef({ matrix: new Matrix4(), frame: 0 })
    useFrame(() => {
        const current = job.current
        if (!current) return
        requestFrames(2)
        const pose = still.current
        const moving = pose.matrix.elements.some((value, index) => Math.abs(value - camera.matrixWorld.elements[index]) > 0.002)
        pose.matrix.copy(camera.matrixWorld)
        pose.frame += 1
        if (moving && pose.frame % MOVING_EVERY) return
        // (Some of its pictures may still be being painted.)
        if (current.warmer.step() && !current.painting) job.current = null
    })
    return null
}
