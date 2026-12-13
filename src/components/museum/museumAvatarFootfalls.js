import { Vector3 } from 'three'

const SAMPLES = 48
const contactTimes = new WeakMap()
const point = new Vector3()

// Heel strike in the in-place walk is where a foot stops reaching forward
// (the source rig faces +Z) and starts sliding back under the body.
function measureContacts(scene, mixer, idle, walk, feet) {
    const clip = walk.getClip()
    if (contactTimes.has(clip)) return contactTimes.get(clip)
    const duration = clip.duration
    const idleWeight = idle.getEffectiveWeight()
    const walkWeight = walk.getEffectiveWeight()
    idle.setEffectiveWeight(0)
    walk.setEffectiveWeight(1)
    const reach = feet.map(() => [])
    for (let index = 0; index < SAMPLES; index++) {
        walk.time = duration * index / SAMPLES
        mixer.update(0)
        scene.updateMatrixWorld(true)
        feet.forEach((foot, side) => reach[side].push(scene.worldToLocal(foot.getWorldPosition(point)).z))
    }
    walk.time = 0
    idle.setEffectiveWeight(idleWeight)
    walk.setEffectiveWeight(walkWeight)
    const times = reach.map(values => {
        // Refine the furthest sample with a parabola through its neighbours.
        const most = values.indexOf(Math.max(...values))
        const [before, at, after] = [-1, 0, 1].map(step => values[(most + step + SAMPLES) % SAMPLES])
        const curve = before - 2 * at + after
        const offset = curve < 0 ? Math.max(-.5, Math.min(.5, (before - after) / (2 * curve))) : 0
        return ((most + offset + SAMPLES) % SAMPLES) * duration / SAMPLES
    })
    contactTimes.set(clip, times)
    return times
}

// Reports each foot that lands as the walk clip plays: `events` holds the
// sides (0 left, 1 right) that touched down during the last update.
export function createMuseumAvatarFootfalls(scene, mixer, idle, walk, bones) {
    const feet = [bones.LeftFoot, bones.RightFoot]
    const times = feet.every(Boolean) ? measureContacts(scene, mixer, idle, walk, feet) : []
    const duration = walk.getClip().duration
    const events = []
    return {
        events,
        // When each foot (left, right) lands, in seconds into the walk.
        contacts: times,
        clear() {
            events.length = 0
        },
        // `before` is the walk clip's time ahead of the mixer update.
        update(before) {
            const travelled = walk.time - before
            if (!travelled || !duration) return
            // The clip wraps; a step never spans more than one loop.
            const forward = ((travelled % duration) + duration) % duration
            const span = walk.timeScale < 0 ? duration - forward : forward
            const from = walk.timeScale < 0 ? walk.time : before
            times.forEach((time, side) => {
                const ahead = ((time - from) % duration + duration) % duration
                if (ahead > 0 && ahead <= span) events.push(side)
            })
        },
    }
}
