import * as THREE from 'three'
import { museumPhotoThemeFor } from '../../utils/museumPhotoRooms'
import { speedTestAlbum, speedTestPrints, speedTestRooms, speedTestStand, speedTestWay, summariseFrames } from '../../utils/museumSpeedTest'

// Walks through the gallery by itself, as a visitor would (MuseumSpeedTest): the same
// pictures, doors and passages, and the camera goes where theirs would, at their pace.
// `stage.current` is what the page has to hand just now.
const [WALK, RUN] = [3.25, 5.3]
const LOOK_RATE = 2.4
const PATIENCE_MS = 20000
const wrapped = angle => Math.atan2(Math.sin(angle), Math.cos(angle))

export class SpeedTestStopped extends Error {}

export function createSpeedWalk(stage, { onPart = () => {}, signal } = {}) {
    const look = new THREE.Euler()
    const before = { at: new THREE.Vector3(), turn: new THREE.Quaternion(), ready: false }
    const parts = []
    const entries = []
    let frames = null
    const camera = () => stage.current.three().camera
    const heading = () => look.setFromQuaternion(camera().quaternion, 'YXZ').y
    // Looks there through the same input a hand does, no faster than one.
    const face = (yaw, seconds, rate = LOOK_RATE) => {
        const { input, lookScale } = stage.current
        const left = wrapped(yaw - heading())
        input.current.lookX -= THREE.MathUtils.clamp(left * 7, -rate, rate) * seconds / lookScale
        input.current.lookY += THREE.MathUtils.clamp(look.x * 4, -1, 1) * seconds / lookScale
        return Math.abs(left)
    }
    // Calls `each(seconds)` in every frame until it says true.
    const until = (each, patience = PATIENCE_MS) => new Promise((resolve, reject) => {
        const begun = performance.now()
        let last = null
        let away = 0
        const tick = now => {
            if (signal?.aborted) return reject(new SpeedTestStopped('stopped'))
            const ms = last === null ? 0 : now - last
            last = now
            const { position, quaternion } = camera()
            if (frames && ms && before.ready) frames.push({ ms, went: position.distanceTo(before.at), turned: quaternion.angleTo(before.turn) })
            before.at.copy(position)
            before.turn.copy(quaternion)
            before.ready = true
            // (Paused, or in another tab: what was seen since means nothing.)
            away = stage.current.walking && !document.hidden ? 0 : away + 1
            if (away > 3) return reject(new SpeedTestStopped('interrupted'))
            if (each(Math.min(ms, 50) / 1000)) return resolve(true)
            if (performance.now() - begun > patience) return resolve(false)
            requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
    })
    const wait = ms => {
        const from = performance.now()
        return until(() => performance.now() - from >= ms)
    }
    const turnTo = yaw => until(seconds => face(yaw, seconds) < 0.03, 4000)
    const turnRound = async () => {
        let left = Math.PI * 2
        let was = heading()
        await until(seconds => {
            const now = heading()
            left -= Math.abs(wrapped(now - was))
            was = now
            face(now + 1, seconds, 1.7)
            return left <= 0
        }, 9000)
    }
    // Along `points`, looking where it goes, and at the last one's `yaw` if it has one.
    const walk = async (points, pace = WALK) => {
        const list = [...points]
        await until(seconds => {
            const { position } = camera()
            let step = pace * seconds
            while (list.length && step > 0) {
                const [next] = list
                const [dx, dz] = [next.x - position.x, next.z - position.z]
                const far = Math.hypot(dx, dz)
                const share = far > step ? step / far : 1
                position.x += dx * share
                position.z += dz * share
                step -= far * share
                if (far > 0.05) face(list.length === 1 && next.yaw !== undefined && far < 1.6 ? next.yaw : Math.atan2(-dx, -dz), seconds)
                if (share < 1) break
                list.shift()
            }
            return !list.length
        }, 60000)
        if (points.at(-1).yaw !== undefined) await turnTo(points.at(-1).yaw)
    }
    const part = async (name, run) => {
        onPart(name, parts.length)
        frames = []
        await run()
        parts.push({ name, ...summariseFrames(frames), shaders: stage.current.three().gl.info.programs?.length ?? 0 })
        frames = null
    }
    // Through a picture, and how long until they can walk about on the other side.
    const stepInto = async (name, painting) => {
        const from = performance.now()
        const { world } = stage.current
        stage.current.openAlbum(painting)
        const there = await until(() => stage.current.world !== world && !stage.current.busy)
        entries.push({ name, ms: performance.now() - from, there })
        return there
    }
    const lookBefore = async () => { await wait(700) }

    return async () => {
        const { world: hall } = stage.current
        const goal = speedTestAlbum(hall)
        if (!goal) throw new SpeedTestStopped('empty')
        const way = speedTestWay(hall, goal)
        await part('Looking round the entrance', turnRound)
        await part('Down the hall', () => walk(way.hall))
        await part('Into a room', async () => {
            await walk([way.door])
            const from = performance.now()
            const waited = !stage.current.doors.current.has(goal.room.id)
            await until(() => stage.current.doors.current.has(goal.room.id))
            if (waited) entries.push({ name: 'Waiting at the curtain', ms: performance.now() - from })
            await walk(way.inside)
            await lookBefore()
        })
        let inside = false
        await part('Into an album', async () => { inside = await stepInto('The album', goal.painting) })
        if (inside) {
            const wing = stage.current.world
            await part('Along the photographs', async () => {
                const end = Math.max(wing.bays.at(-1).back + 3, wing.spawn[2] - 16)
                await walk([{ x: 0, z: end }])
                await walk([{ x: 0, z: wing.spawn[2] - 4 }], RUN)
            })
            const prints = speedTestPrints(wing, print => museumPhotoThemeFor(wing.album.albumId, print).id, speedTestRooms())
            for (const [index, print] of prints.entries()) {
                const stand = speedTestStand(print)
                await part(`Photo room ${index + 1}`, async () => {
                    await walk([{ x: 0, z: stand.z }, stand])
                    await wait(300)
                    if (!await stepInto(`Photo room ${index + 1}`, print)) return
                    await turnRound()
                    await stepInto(`Back from photo room ${index + 1}`, stage.current.world.portals[0])
                })
            }
            await part('Back to the hall', async () => {
                await walk([{ x: 0, z: wing.spawn[2] }], RUN)
                await stepInto('The museum', wing.portals[0])
            })
        }
        await part('Seen from behind, running', async () => {
            const { thirdPerson, showThirdPerson } = stage.current
            const own = thirdPerson.current.wanted
            showThirdPerson(true)
            try {
                await wait(900)
                await walk([...way.inside.slice(0, -1).reverse(), way.door, { x: 0, z: goal.room.centerZ }], RUN)
                await walk([{ x: 0, z: Math.max(hall.hallBackZ + 3, goal.room.centerZ - 16) }], RUN)
            } finally {
                showThirdPerson(own)
            }
        })
        return { parts, entries }
    }
}
