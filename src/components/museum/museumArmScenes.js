import { Group, Quaternion, Vector3 } from 'three'
import { museumEmote } from '../../utils/museumEmotes'
import { advanceMuseumJump, createMuseumJumpState, museumJumpWindup, pressMuseumJump } from '../../utils/museumMovement'
import { createMuseumArmDepth } from './museumArmDepth'
import { createMuseumAvatarPose } from './museumAvatarPose'
import { assembleAvatarRig } from './museumAvatarRig'
import { createMuseumCompany } from './museumAvatarCompany'
import { museumAvatarSeed } from '../../utils/museumAvatars'

// Everything a visitor can be seen doing, for measuring where their arms go
// (museumArmDepth). For tests: nothing in the gallery loads this.

const ramp = (t, from, to) => Math.min(1, Math.max(0, (t - from) / (to - from)))
const steady = speed => ({ warm: 1.6, seconds: 2.6, at: () => ({ speed }) })
const emoting = (id, seconds, more = {}) => ({ warm: 0.6, seconds, at: t => (t < 0 ? more : { ...more, emote: t < seconds - 0.6 ? { id, seconds: t } : null }) })
const picture = { x: 0, y: 1.75, z: -1.9 }
const acting = (act, seconds, draw = 0.3, friend = null) => ({ warm: 0.8, seconds: seconds + 1, at: t => ({ art: picture, friend,
    act: t >= 0 && t < seconds ? { act, seconds: t, draw } : { act: null, seconds: 0, draw } }) })
const beside = { x: 0.9, y: 1.6, z: 0, kind: 'visitor' }
const catAt = (x, z, sitting) => ({ x, z, yaw: 0.6, art: { x, y: sitting ? 0.42 : 0.3, z, sitting } })
const SPRINT = 5.3
// Into a sprint and back out of it, in the middle of something.
const andRun = inner => ({ warm: 0.6, seconds: 5.4, at: t => (t < 1.4 ? inner(t) : t < 3.2 ? { speed: SPRINT * ramp(t, 1.4, 1.75) } : { ...inner(t - 3.2), speed: SPRINT * (1 - ramp(t, 3.2, 3.55)) }) })

export const MUSEUM_ARM_SCENES = {
    'walk 0.8': steady(0.8), 'walk 1.4': steady(1.4), 'walk 1.9': steady(1.9), 'jog 2.5': steady(2.5), 'jog 3.25': steady(3.25), 'run 4': steady(4), 'run 4.6': steady(4.6), 'sprint 5.3': steady(SPRINT), 'sprint 6.5': steady(6.5),
    'every speed, up and down': { warm: 0.6, seconds: 13, at: t => ({ speed: 6.5 * Math.min(ramp(t, 0, 6.5), 1 - ramp(t, 6.5, 13)) }) },
    'setting off, sprint': { warm: 0.8, seconds: 1.8, at: t => ({ speed: SPRINT * ramp(t, 0, 0.3) }) },
    'stopping, sprint': { warm: 1.6, seconds: 2.4, at: t => ({ speed: SPRINT * (1 - ramp(t, 0, 0.35)) }) },
    'setting off and stopping, walk': { warm: 0.8, seconds: 3, at: t => ({ speed: 1.5 * Math.min(ramp(t, 0, 0.25), 1 - ramp(t, 1.5, 1.7)) }) },
    'turning left, running': { warm: 1.2, seconds: 2.4, at: t => ({ speed: SPRINT, turn: t > 0 ? 2.6 : 0 }) },
    'turning right, running': { warm: 1.2, seconds: 2.4, at: t => ({ speed: SPRINT, turn: t > 0 ? -2.6 : 0 }) },
    'turning on the spot': { warm: 0.8, seconds: 3.4, at: t => ({ turn: t < 1.2 ? 3.4 : t < 1.6 ? 0 : t < 2.8 ? -3.4 : 0 }) },
    'sideways': { warm: 0.8, seconds: 4, at: t => ({ speed: 3.25 * ramp(t, 0, 0.2), way: t < 2 ? 1.57 : -1.57 }) },
    'sideways, slowly': { warm: 0.8, seconds: 4, at: t => ({ speed: 1.4 * ramp(t, 0, 0.2), way: t < 2 ? 1.57 : -1.57 }) },
    'backwards': { warm: 0.8, seconds: 3.6, at: t => ({ speed: (t < 1.8 ? 1.5 : 3.25) * ramp(t, 0, 0.2), way: Math.PI }) },
    'jump': { warm: 0.8, seconds: 2, at: t => ({ jump: t >= 0 && t < 0.05 }) },
    'running jump': { warm: 1.4, seconds: 2, at: t => ({ speed: SPRINT, jump: t >= 0 && t < 0.05 }) },
    'crouch, and creeping': { warm: 0.6, seconds: 4.4, at: t => ({ crouch: Math.min(ramp(t, 0, 0.35), 1 - ramp(t, 3.6, 3.95)), speed: 1.3 * Math.min(ramp(t, 1, 1.3), 1 - ramp(t, 2.8, 3)) }) },
    'standing about': { warm: 0.4, seconds: 42, slow: 3, at: () => ({}) },
    'talking': { warm: 0.6, seconds: 14, slow: 2, at: t => ({ talk: t < 11 ? 1 : 0 }) },
    'leaning in to a picture': acting('lean', 6.4), 'head on one side': acting('tilt', 6, 0.3), 'stepping back from it': acting('tilt', 6, 0.7), 'showing it, left': acting('point', 6, 0.3, { ...beside, x: -0.9 }), 'showing it, right': acting('point', 6, 0.3, beside),
    'taking a photo': acting('photo', 7.4, 0.3),
    'wave': emoting('wave', 4), 'laugh': emoting('laugh', 3.9), 'point': emoting('point', 3), 'clap': emoting('clap', 3.8), 'backflip': emoting('backflip', 2.5), 'worm': emoting('worm', 6.1),
    'griddy': { ...emoting('griddy', 5), at: t => (t < 0 ? {} : { emote: t < 4.4 ? { id: 'griddy', seconds: t } : null, speed: t < 4.4 ? 1.7 : 0 }) }, 'renegade': { ...emoting('renegade', 15), slow: 1 },
    ...Object.fromEntries(['wave', 'laugh', 'point', 'clap'].flatMap(id => [[`${id}, on a bench`, emoting(id, 4, { bench: { seatY: 0.6636 } })], [`${id}, in the chair`, emoting(id, 4, { riding: true })]])),
    'sitting down, and up': { warm: 0.6, seconds: 7, at: t => ({ bench: t >= 0 && t < 5 ? { seatY: 0.6636 } : null }) },
    'the wheelchair, slowly': { warm: 0.6, seconds: 6, at: t => ({ riding: t >= 0 && t < 5, speed: t > 1 && t < 4 ? 1.6 : 0 }) },
    'the wheelchair, sprinting': { warm: 1, seconds: 4.6, at: t => ({ riding: true, speed: 16 * Math.min(ramp(t, 0, 1.2), 1 - ramp(t, 3.4, 4.2)) }) },
    'the wheelchair, turning': { warm: 1, seconds: 4, at: t => ({ riding: true, speed: 6, turn: t < 2 ? 2 : -2 }) },
    'stroking the cat': { warm: 0.6, seconds: 5.5, slow: 1, at: t => ({ stroking: t >= 0 && t < 4 ? catAt(0.2, -0.52, 0) : null }) }, 'stroking the cat, beside': { warm: 0.6, seconds: 5.5, slow: 1, at: t => ({ stroking: t >= 0 && t < 4 ? catAt(-0.45, -0.28, 1) : null }) },
    'through a curtain': { warm: 1, seconds: 2.2, at: t => ({ speed: 1.5, curtain: 1.3 - 1.5 * t }) }, 'running through a curtain': { warm: 1, seconds: 1.6, at: t => ({ speed: SPRINT, curtain: 2.6 - SPRINT * t }) },
    'a wave, then a run': andRun(t => ({ emote: { id: 'wave', seconds: t % 3.4 } })), 'a clap, then a run': andRun(t => ({ emote: { id: 'clap', seconds: t % 3.2 } })), 'a laugh, then a run': andRun(t => ({ emote: { id: 'laugh', seconds: t % 3.3 } })),
    'a point, then a run': andRun(t => ({ emote: { id: 'point', seconds: t % 2.4 } })), 'the renegade, then a run': andRun(t => ({ emote: { id: 'renegade', seconds: t + 2 } })), 'the griddy, then a run': andRun(t => ({ emote: { id: 'griddy', seconds: t } })), 'the worm, then a run': andRun(t => ({ emote: { id: 'worm', seconds: t } })),
    'a photo, then a run': andRun(t => ({ art: picture, act: { act: 'photo', seconds: t + 1.4, draw: 0.3 } })), 'a lean, then a run': andRun(t => ({ art: picture, act: { act: 'lean', seconds: t + 1, draw: 0.3 } })),
    'a crouch, then a run': andRun(() => ({ crouch: 1 })), 'the cat, then a run': andRun(() => ({ stroking: catAt(0.2, -0.52, 0) })), 'talk, then a run': andRun(() => ({ talk: 1 })),
    'the bench, then a run': andRun(() => ({ bench: { seatY: 0.6636 } })), 'the wheelchair, then a run': andRun(() => ({ riding: true })),
}

// One of the ten, built as the gallery builds them. `who` is the visitor, who
// carries themselves in their own way in it.
export function createMuseumArmActor(gltf, avatarId, { who = avatarId, eyeHeight = 1.9391, every = 2 } = {}) {
    const building = assembleAvatarRig(gltf, eyeHeight, who, avatarId)
    let step = building.next()
    while (!step.done) step = building.next()
    const rig = step.value
    const root = new Group()
    const body = new Group()
    const mount = new Group()
    mount.rotation.y = Math.PI
    root.add(body.add(mount.add(rig.scene)))
    const company = createMuseumCompany(who, museumAvatarSeed(who) / 0x100000000)
    const talker = company.state ?? company.update?.(1 / 60, { world: null, x: 0, z: 0, yaw: 0, idle: false, strolling: false, wall: 0, now: 0 }) ?? null
    let jump = createMuseumJumpState()
    const step1 = (delta, { speed = 0, way = 0, turn = 0, jump: jumps = false, talk = 0, emote = null, riding = false, bench = null, crouch = 0, act = null, art = null, friend = null, stroking = null, curtain = Infinity, secondary = true, cold = false } = {}) => {
        root.rotation.y += turn * delta
        const heading = root.rotation.y + way
        root.position.x -= Math.sin(heading) * speed * delta
        root.position.z -= Math.cos(heading) * speed * delta
        if (jumps) pressMuseumJump(jump)
        advanceMuseumJump(jump, delta)
        body.position.y = jump.height
        root.updateMatrixWorld(true)
        const cos = Math.cos(root.rotation.y)
        const sin = Math.sin(root.rotation.y)
        const [dx, dz] = [-Math.sin(heading) * speed, -Math.cos(heading) * speed]
        // What is beside them is beside them wherever they have got to.
        const here = one => one && { ...one, x: root.position.x + one.x * cos + one.z * sin, z: root.position.z - one.x * sin + one.z * cos }
        if (talker) talker.talk = talk
        rig.update(delta, { secondary, distant: false, afar: false, act: act ?? { act: null, seconds: 0, draw: 0 }, stroking: stroking && { ...here(stroking), art: here(stroking.art) }, friend: here(friend), cold, groundAt: null, ground: 0,
            curtain, brush: 1, speed, motionX: -cos * dx + sin * dz, motionZ: -sin * dx - cos * dz, riding, reach: 0, portal: false, airborne: jump.height > 0, height: jump.height, windup: museumJumpWindup(jump), reducedMotion: false,
            crouch, bench, emote: emote && { emote: museumEmote(emote.id), seconds: emote.seconds }, canBlendEmote: Boolean(rig.emoteFootprint), company: talker, art: here(art), tightSpace: false })
        root.updateMatrixWorld(true)
    }
    return { rig, root, step: step1, tool: known => createMuseumArmDepth(rig.scene, { every, known }), fold() {
        const bones = {}
        rig.scene.traverse(bone => { if (bone.isBone) bones[bone.name.replace(/^mixamorig:?/, '')] = bone })
        const pose = createMuseumAvatarPose(rig.scene)
        pose.bendLimb(bones.RightArm, bones.RightForeArm, bones.RightHand, pose.position(bones.Spine1), new Vector3(0, -1, -1))
        root.updateMatrixWorld(true)
    } }
}

const JOINTS = ['Shoulder', 'Arm', 'ForeArm', 'Hand']

// Plays a scene and says where the arms were deepest, and how fast and how
// suddenly any of their joints turned (radians a second, and that from one
// frame to the next). `standing` is what the model has when it only stands (museumStandingArms).
export function measureMuseumArms(gltf, avatarId, scene, { standing, who = avatarId, fps = 30, every = 2 }) {
    const actor = createMuseumArmActor(gltf, avatarId, { who, every })
    const { warm, seconds, at, slow = 1, folded = false } = scene
    const delta = 1 / fps
    let t = -warm - 0.5
    for (; t < -1e-6; t += delta) actor.step(delta, t < -warm ? {} : at(t))
    const tool = actor.tool(standing)
    const joints = []
    actor.rig.scene.traverse(bone => {
        const name = bone.isBone && bone.name.replace(/^mixamorig:?/, '')
        if (name && /^(Left|Right)/.test(name) && JOINTS.includes(name.replace(/^(Left|Right)/, ''))) joints.push({ bone, name, q: new Quaternion(), was: null, rate: new Vector3(), speed: 0 })
    })
    const worst = { depth: 0, by: {}, during: {}, turning: 0, sudden: 0, suddenAt: null }
    const change = new Quaternion()
    const rate = new Vector3()
    let frame = 0
    for (t = 0; t < seconds; t += delta, frame += 1) {
        actor.step(delta, at(t))
        for (const joint of joints) {
            if (joint.was) {
                change.copy(joint.was).invert().multiply(joint.bone.quaternion)
                if (change.w < 0) change.set(-change.x, -change.y, -change.z, -change.w)
                const angle = 2 * Math.acos(Math.min(1, change.w))
                rate.set(change.x, change.y, change.z).normalize().multiplyScalar(angle / delta)
                worst.turning = Math.max(worst.turning, angle / delta)
                const sudden = rate.distanceTo(joint.rate)
                if (frame > 1 && sudden > worst.sudden) {
                    worst.sudden = sudden
                    worst.suddenAt = `${joint.name} ${t.toFixed(2)} s`
                }
                joint.rate.copy(rate)
            }
            joint.was = (joint.was ?? new Quaternion()).copy(joint.bone.quaternion)
        }
        if (frame % slow) continue
        // (`folded`: an arm put into the chest after everything else, to see that it is noticed.)
        if (folded) actor.fold()
        const found = tool.measure(actor.rig.arms?.pocket)
        for (const [key, depth] of Object.entries(found.by)) worst.by[key] = Math.max(worst.by[key] ?? 0, depth)
        const name = actor.rig.posture.name
        if (name && actor.rig.posture.weight > 0.5) worst.during[name] = Math.max(worst.during[name] ?? 0, found.depth)
        if (found.depth > worst.depth) Object.assign(worst, { depth: found.depth, part: found.part, what: found.what, side: found.side, at: found.at, t, frame })
    }
    actor.rig.dispose()
    return worst
}

// What lies under what when they just stand there, arms hanging.
export function museumStandingArms(gltf, avatarId) {
    const actor = createMuseumArmActor(gltf, avatarId, { every: 1 })
    for (let index = 0; index < 20; index += 1) actor.step(1 / 20, { secondary: false })
    const tool = actor.tool()
    for (let index = 0; index < 24; index += 1) {
        actor.step(1 / 6, { secondary: false })
        tool.stand()
    }
    actor.rig.dispose()
    return tool.known
}
