import { use, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
// The deep path: drei's barrel pulls in VideoTexture's dynamic hls.js import,
// which drags Vite's preload helper (and three and hls with it) into the site entry.
import { useGLTF } from '@react-three/drei/core/Gltf.js'
import { AnimationMixer, Box3, MathUtils, Quaternion, Vector3 } from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { museumAvatarSeed } from '../../utils/museumAvatars'
import { museumLaughFrame } from '../../utils/museumEmotes'
import { createMuseumAvatarIdle } from './museumAvatarIdle'
import { createMuseumAvatarPose } from './museumAvatarPose'
import { createMuseumAvatarPostures } from './museumAvatarPostures'
import { createMuseumAvatarEmotes } from './museumAvatarEmotes'
import { createMuseumEmoteBlend, museumEmoteCutShort, museumEmoteOnFloor } from './museumEmoteMotion'
import { prepareMuseumVisitor, restMuseumBounds } from './museumVisitorPrograms'
import { museumInPlaceClip } from './museumAvatarClips'
import { createMuseumHairMotion } from './museumHairMotion'
import { createMuseumClothMotion } from './museumClothMotion'
import { createMuseumAvatarLocomotion } from './museumAvatarLocomotion'
import { createMuseumPoseChange } from './museumAvatarChange'
import { createMuseumAvatarCrouch } from './museumAvatarCrouch'
import { createMuseumAvatarFootfalls } from './museumAvatarFootfalls'
import { createMuseumAvatarStance } from './museumAvatarStance'
import { createMuseumAvatarSteps } from './museumAvatarSteps'
import { createMuseumAvatarBenchPose } from './museumAvatarBench'
import { createMuseumAvatarJump } from './museumAvatarJump'
import { createMuseumPace, MUSEUM_AVATAR_JOG, museumGaitRate, museumJogWeight, museumRunClip, museumRunWeight } from './museumAvatarRun'
import { museumLooseWalk, museumRelaxedClip, museumRelaxedFingers } from './museumAvatarWalk'
import { createMuseumAvatarRider } from './museumAvatarRider'
import { createMuseumAvatarRunMotion } from './museumAvatarRunMotion'
import { addMuseumEyeGlints, tuneMuseumAvatarMaterials } from './museumAvatarLook'
import { museumEmoteFace } from './museumGestures'

const SIDES = ['Left', 'Right']
// Phones get each avatar's textures at no more than this many pixels a side:
// a quarter of the GPU memory for 1536 px heads and hair, which a crowd of
// ten different avatars otherwise pushes past 300 MB.
const LIGHT_TEXTURE_SIZE = 768
const lightened = new WeakMap()

async function resizeTexture(texture, transparent) {
    const image = texture.image
    const largest = Math.max(image?.width ?? 0, image?.height ?? 0)
    if (largest <= LIGHT_TEXTURE_SIZE) return
    const width = Math.round(image.width * LIGHT_TEXTURE_SIZE / largest)
    const height = Math.round(image.height * LIGHT_TEXTURE_SIZE / largest)
    let resized
    try {
        // Keeps straight alpha, which a 2D canvas would premultiply.
        resized = await createImageBitmap(image, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high',
            premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'none' })
        if (resized.width !== width) {
            resized.close()
            resized = null
        }
    } catch {
        resized = null
    }
    if (!resized && !transparent) {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        canvas.getContext('2d')?.drawImage(image, 0, 0, width, height)
        resized = canvas
    }
    if (!resized) return
    image.close?.()
    texture.image = resized
    texture.needsUpdate = true
}

// Runs once per loaded model, before any instance first draws it.
function lightenAvatarTextures(gltf) {
    if (!lightened.has(gltf)) {
        const textures = new Map()
        gltf.scene.traverse(object => {
            if (!object.isMesh) return
            for (const material of [object.material].flat()) {
                for (const value of Object.values(material)) {
                    if (!value?.isTexture || !value.image) continue
                    const known = textures.get(value.source)
                    textures.set(value.source, { texture: value, transparent: Boolean(known?.transparent || material.transparent) })
                }
            }
        })
        lightened.set(gltf, Promise.all([...textures.values()].map(({ texture, transparent }) => resizeTexture(texture, transparent)))
            .catch(() => {}))
    }
    return lightened.get(gltf)
}
// A foot leaves the floor about this share of a stride after it landed.
const SET_OFF = .38
const GESTURES = new Set(['wave', 'laugh', 'point', 'clap'])
const FACE_MORPHS = ['eyeBlinkLeft', 'eyeBlinkRight', 'mouthSmileLeft', 'mouthSmileRight', 'cheekSquintLeft', 'cheekSquintRight', 'jawOpen']

function createFaceMotion(head, eyeBones, meshes, seed) {
    const inverse = head.getWorldQuaternion(new Quaternion()).invert()
    const eyes = eyeBones.filter(Boolean).map(bone => {
        const toEye = bone.getWorldQuaternion(new Quaternion()).invert()
        return { bone, yawAxis: new Vector3(0, 1, 0).applyQuaternion(toEye), pitchAxis: new Vector3(1, 0, 0).applyQuaternion(toEye),
            applied: new Quaternion(), turn: new Quaternion() }
    })
    let eyeYaw = 0
    let eyePitch = 0
    let dartYaw = 0
    let dartPitch = 0
    let nextDart = 1 + seed
    const yawAxis = new Vector3(0, 1, 0).applyQuaternion(inverse)
    const pitchAxis = new Vector3(1, 0, 0).applyQuaternion(inverse)
    const rollAxis = new Vector3(0, 0, 1).applyQuaternion(inverse)
    const rollOffset = new Quaternion()
    const yawOffset = new Quaternion()
    const pitchOffset = new Quaternion()
    const appliedOffset = new Quaternion()
    const inverseOffset = new Quaternion()
    const channels = meshes.map(mesh => ({
        weights: mesh.morphTargetInfluences,
        indices: FACE_MORPHS.map(name => mesh.morphTargetDictionary[name]),
    }))
    const phase = seed * Math.PI * 2
    let time = 0
    let nextBlink = 0.85 + 2.15 * seed
    let nextGlance = 0.55 + 1.8 * seed
    let glanceYaw = 0
    let glancePitch = 0
    let yaw = 0
    let pitch = 0
    let smile = .18
    let squint = 0
    let jaw = 0
    return {
        blink: 0,
        closed: 0,
        clearHeadOffset() {
            head.quaternion.multiply(inverseOffset.copy(appliedOffset).conjugate())
            for (const eye of eyes) eye.bone.quaternion.multiply(eye.turn.copy(eye.applied).conjugate())
        },
        update(delta, motion, reach, reducedMotion, emote, gazeYaw = 0, gazePitch = 0, posture = null) {
            time += delta
            if (time > nextBlink + 0.19) {
                const variation = Math.sin(time * 3.76 + phase) * 0.5 + 0.5
                nextBlink = time + 2.2 + 2.6 * variation
            }
            const blinkAge = time - nextBlink
            this.blink = MathUtils.smoothstep(blinkAge, 0, 0.066) * (1 - MathUtils.smoothstep(blinkAge, 0.087, 0.19))
            const laugh = emote?.emote.id === 'laugh' ? museumLaughFrame(emote.seconds) : null
            const laughTail = laugh ? museumLaughFrame(emote.seconds - .075).release : 0
            const expression = museumEmoteFace(emote)
            const restingSmile = (0.17 + 0.075 * Math.sin(time * 0.49 + phase)) * (1 - 0.45 * motion) * (1 - 0.55 * reach)
            // These smile shapes move a mouth corner about four millimetres, so an
            // expression has to drive them well past one to read across a room.
            smile = MathUtils.damp(smile, restingSmile + 3.5 * expression.smile
                + 2.3 * (laugh?.settle ?? 0) + .45 * (laugh?.release ?? 0), 15, delta)
            squint = MathUtils.damp(squint, expression.squint + .22 * (laugh?.settle ?? 0) + .42 * (laugh?.release ?? 0), 22, delta)
            jaw = MathUtils.damp(jaw, expression.jaw
                + (laugh ? .12 * laugh.inhale + .20 * laugh.settle + .60 * laugh.release : 0), 24, delta)
            const laughingBlink = MathUtils.smoothstep(laugh?.release ?? 0, .35, .84) * .52
            const followingBlink = MathUtils.smoothstep(laughTail, .31, .84) * .47
            this.closed = Math.max(this.blink, Math.min(laughingBlink, followingBlink))
            for (const { weights, indices } of channels) {
                weights[indices[0]] = Math.max(this.blink, laughingBlink)
                weights[indices[1]] = Math.max(this.blink, followingBlink)
                weights[indices[2]] = smile * .88 + .071 * laughTail
                weights[indices[3]] = smile
                weights[indices[4]] = Math.min(.95, smile * .30 + squint)
                weights[indices[5]] = Math.min(.95, smile * .27 + .74 * squint + .09 * laughTail)
                weights[indices[6]] = jaw
            }

            if (time >= nextGlance) {
                glanceYaw = 0.22 * Math.sin(time * 1.39 + phase)
                glancePitch = 0.052 * Math.cos(time * 1.77 + phase)
                nextGlance = time + 1.9 + 1.6 * (0.5 + 0.5 * Math.sin(time * 2.1 + phase))
            }
            const attention = reducedMotion || emote ? 0 : (1 - 0.78 * motion) * (1 - reach)
            // The eyes get there first and the head follows part of the way.
            const lookYaw = reducedMotion || emote ? 0 : gazeYaw
            const lookPitch = reducedMotion || emote ? 0 : gazePitch
            yaw = MathUtils.damp(yaw, glanceYaw * attention + MathUtils.clamp(lookYaw * .7, -.85, .85), 3.8, delta)
            pitch = MathUtils.damp(pitch, glancePitch * attention + lookPitch * .55, 3.8, delta)
            if (time >= nextDart) {
                dartYaw = .07 * Math.sin(time * 5.3 + phase)
                dartPitch = .035 * Math.cos(time * 4.1 + phase)
                nextDart = time + .6 + 1.4 * (0.5 + 0.5 * Math.sin(time * 1.7 + phase))
            }
            const calm = reducedMotion || emote ? 0 : 1
            eyeYaw = MathUtils.damp(eyeYaw, calm * MathUtils.clamp(lookYaw + glanceYaw * attention - yaw + dartYaw, -.42, .42), 24, delta)
            eyePitch = MathUtils.damp(eyePitch, calm * MathUtils.clamp(lookPitch + glancePitch * attention - pitch + dartPitch, -.25, .25), 24, delta)
            for (const eye of eyes) {
                eye.applied.setFromAxisAngle(eye.yawAxis, eyeYaw).multiply(eye.turn.setFromAxisAngle(eye.pitchAxis, eyePitch))
                eye.bone.quaternion.multiply(eye.applied)
            }
            yawOffset.setFromAxisAngle(yawAxis, yaw)
            pitchOffset.setFromAxisAngle(pitchAxis, pitch)
            appliedOffset.copy(yawOffset).multiply(pitchOffset)
            if (posture?.weight) appliedOffset.multiply(rollOffset.setFromAxisAngle(rollAxis, posture.roll))
                .multiply(rollOffset.setFromAxisAngle(pitchAxis, posture.pitch))
            head.quaternion.multiply(appliedOffset)
        },
    }
}

function createAvatarRig(gltf, eyeHeight, visitorId, avatarId) {
    const scene = clone(gltf.scene)
    const bones = {}
    const skeletons = new Set()
    const faceMeshes = []
    scene.traverse(object => {
        if (object.isBone) bones[object.name.replace(/^mixamorig:?/, '')] = object
        if (object.isSkinnedMesh) {
            skeletons.add(object.skeleton)
            if (FACE_MORPHS.every(name => object.morphTargetDictionary?.[name] != null)) faceMeshes.push(object)
            // Rest-pose bounds miss limbs in the chair and during a portal stretch.
            object.frustumCulled = false
            restMuseumBounds(object)
        }
    })
    scene.updateMatrixWorld(true)
    const seed = museumAvatarSeed(visitorId) / 0x100000000
    const face = createFaceMotion(bones.Head, [bones.LeftEye, bones.RightEye], faceMeshes, seed)
    tuneMuseumAvatarMaterials(scene)
    const hair = createMuseumHairMotion(scene, bones, { seed })
    const cloth = createMuseumClothMotion(scene, bones, { seed })
    const glints = addMuseumEyeGlints(bones, scene)
    const pose = createMuseumAvatarPose(scene)
    const idleDetail = createMuseumAvatarIdle(pose, bones, seed)
    const floor = new Box3().setFromObject(scene, true).min.y
    const meshPoint = new Vector3()
    const eyes = pose.position(bones.LeftEye).lerp(pose.position(bones.RightEye), 0.5)
    const standScale = eyeHeight / (eyes.y - floor)
    const emoteDetail = createMuseumAvatarEmotes(scene, pose, bones, floor, standScale)
    const emoteBlend = createMuseumEmoteBlend(bones)
    const danceVelocity = new Vector3()
    const seatScale = Math.min(standScale, 1.1)
    const hip = pose.position(bones.Hips)
    const seatOffset = 0.69 - hip.y * seatScale
    const seatEyeHeight = eyes.y * seatScale + seatOffset
    const atChair = (x, y, z) => new Vector3(x / seatScale, (y - seatOffset) / seatScale, z / seatScale)
    const relaxed = museumRelaxedFingers(pose, bones)
    const relaxHands = pairs => relaxed.forEach(([bone, fold]) => pairs.find(([other]) => other === bone)?.[1].multiply(fold))
    const savedBones = Object.values(bones).map(bone => [bone, bone.quaternion.clone()])

    // The source rig faces +Z. The chair and the gallery avatar both face -Z.
    // Fit the wrists and shoes to the chair in source space before mounting the rig.
    for (const side of SIDES) {
        const { [side + 'Arm']: arm, [side + 'ForeArm']: forearm, [side + 'Hand']: hand,
            [side + 'HandMiddle1']: fingers, [side + 'UpLeg']: thigh, [side + 'Leg']: knee,
            [side + 'Foot']: foot, [side + 'ToeBase']: toe } = bones
        const sign = Math.sign(pose.position(arm).x)
        pose.bendLimb(thigh, knee, foot, atChair(sign * 0.16, 0.26, 0.53), new Vector3(sign * 0.05, 0, 1))
        pose.aimBone(foot, toe, new Vector3(0, -0.24, 1))
        pose.bendLimb(arm, forearm, hand, atChair(sign * 0.367, 0.973, 0.24), new Vector3(sign * 0.67, -0.68, -0.34))
        pose.aimBone(hand, fingers, new Vector3(0, -0.075, 1))
    }
    const seated = savedBones.map(([bone]) => [bone, bone.quaternion.clone()])
    relaxHands(seated)
    savedBones.forEach(([bone, rotation]) => bone.quaternion.copy(rotation))
    const riderDetail = createMuseumAvatarRider(pose, bones, { seatScale, seatOffset, seated, seed })
    const benchPose = createMuseumAvatarBenchPose(pose, bones, standScale, savedBones, undefined, seed)
    relaxHands(benchPose.quaternions)
    const restHip = bones.Hips.position.clone()

    const mixer = new AnimationMixer(scene)
    const modelSeed = museumAvatarSeed(avatarId ?? visitorId)
    const hands = { scene, pose, bones, seed: modelSeed }
    const walking = museumInPlaceClip(gltf.animations.find(clip => clip.name === 'Walk'))
    const [idleClip, walkClip] = [museumInPlaceClip(gltf.animations.find(clip => clip.name === 'Idle')).clip, walking.clip]
        .map(clip => museumRelaxedClip(clip, hands))
    const idle = mixer.clipAction(idleClip).play()
    // The captured walk, loosened up once per model over the same footsteps (museumAvatarWalk).
    const captured = mixer.clipAction(walkClip).setEffectiveWeight(0).play()
    const capturedContacts = createMuseumAvatarFootfalls(scene, mixer, idle, captured, bones).contacts
    const looseWalk = capturedContacts.length === 2
        ? museumLooseWalk({ scene, mixer, idle, walk: captured, bones, pose, standScale, contacts: capturedContacts, seed: modelSeed }) : walkClip
    if (looseWalk !== walkClip) {
        captured.stop()
        mixer.uncacheAction(walkClip)
    }
    const walk = mixer.clipAction(looseWalk).setEffectiveWeight(0).play()
    // Play the stride at the visitor's real speed so the planted foot stays put.
    const strideSpeed = walking.stride * bones.Hips.parent.getWorldScale(new Vector3()).x * standScale || 1.2
    const footfalls = createMuseumAvatarFootfalls(scene, mixer, idle, walk, bones)
    const stance = createMuseumAvatarStance(scene, mixer, idle, walk, bones)
    // A real jog and run (museumAvatarRun), each model's own, blended in by
    // speed on the walk's own cycle. They hold two strides, so the clips are
    // placed by a running count of strides rather than played by the mixer.
    const walkDuration = walk.getClip().duration
    const contacts = footfalls.contacts.length === 2 ? footfalls.contacts : [0, walkDuration / 2]
    const gait = { scene, mixer, idle, walk, bones, pose, floor, standScale, contacts, seed: modelSeed }
    const running = museumRunClip(gait)
    const jogging = museumRunClip({ ...gait, config: MUSEUM_AVATAR_JOG })
    const [run, jog] = [running, jogging].map(({ clip }) => mixer.clipAction(clip).setEffectiveWeight(0).setEffectiveTimeScale(0).play())
    const runStride = running.clip.duration / running.cycles
    const jogStride = jogging.clip.duration / jogging.cycles
    // Metres one walk cycle covers when played at its own pace.
    const walkCycle = strideSpeed * walkDuration
    idle.time = idle.getClip().duration * seed
    mixer.update(0)
    // Pushing off, leaning, banking and settling over both gaits (from the idle pose).
    const runMotion = createMuseumAvatarRunMotion(pose, bones, { seed, phases: contacts.map(time => time / walkDuration) })
    // Everyone starts out on their own foot, so two visitors never march in step.
    let strides = seed * running.cycles
    walk.time = (strides % 1) * walkDuration
    const reach = []
    for (const side of SIDES) {
        const arm = bones[side + 'Arm']
        const forearm = bones[side + 'ForeArm']
        const hand = bones[side + 'Hand']
        const sign = Math.sign(pose.position(arm).x)
        pose.aimBone(arm, forearm, new Vector3(sign * 0.27, -0.12, 1))
        pose.aimBone(forearm, hand, new Vector3(sign * 0.09, 0.34, 1))
        reach.push([arm, arm.quaternion.clone()], [forearm, forearm.quaternion.clone()])
    }
    mixer.update(0)

    const locomotion = createMuseumAvatarLocomotion(scene, pose, bones, seed)
    const steps = createMuseumAvatarSteps(scene, pose, bones, standScale, { seed, phases: contacts.map(time => time / walkDuration) })
    const postures = createMuseumAvatarPostures(pose, bones, standScale, seed)
    const crouchDetail = createMuseumAvatarCrouch(pose, bones, standScale)
    const jumpDetail = createMuseumAvatarJump(pose, bones, standScale)
    const poseChange = createMuseumPoseChange(scene, bones)
    const riderMotion = { forwardSpeed: 0, yawRate: 0, acceleration: 0, amount: 1 }
    let crouchWeight = 0
    let walkWeight = 0
    let runWeight = 0
    let jogWeight = 0
    const easePace = createMuseumPace()
    // The stride holds still in the air, so a running jump keeps its split.
    let airHold = 0
    let emoteWeight = 0
    let lastEmote = null
    let recentPace = 0
    let lastPace = 0
    let braking = false
    let onFloor = 0
    const footing = { standing: 1, braking: false, vx: 0, vz: 0, cycle: 0 }
    let wasSitting = null
    let seen = false
    let hadSecondary = true
    let compact = 0
    return {
        scene,
        face,
        hair: hair.state,
        cloth: cloth.state,
        locomotion: locomotion.state,
        crouch: crouchDetail.state,
        idle: idleDetail.state,
        posture: postures.state,
        // Feet (0 left, 1 right) that touched the floor in the last update,
        // with how much of the body is walking and crouched.
        footfalls: footfalls.events,
        get walkWeight() { return walkWeight },
        get crouchWeight() { return crouchWeight },
        get emoteFootprint() { return emoteBlend.footprint },
        get releasingEmote() { return emoteBlend.releasing },
        measure(position) {
            scene.parent.updateWorldMatrix(true, false)
            scene.updateMatrixWorld(true)
            let radius = 0
            let lowest = Infinity
            let top = -Infinity
            scene.traverse(object => {
                if (!object.isMesh) return
                for (let i = 0; i < object.geometry.attributes.position.count; i++) {
                    object.getVertexPosition(i, meshPoint).applyMatrix4(object.matrixWorld)
                    radius = Math.max(radius, Math.hypot(meshPoint.x - position.x, meshPoint.z - position.z))
                    lowest = Math.min(lowest, meshPoint.y)
                    top = Math.max(top, meshPoint.y)
                }
            })
            return { radius, lowest, top }
        },
        update(delta, { speed, motionX, motionZ, riding, reach: portalReach, portal, airborne, height = 0, windup = 0, reducedMotion,
            emote, canBlendEmote, tightSpace, viewer, art = null, crouch = 0, bench = null, secondary = true }) {
            // A wheelchair rider or a visitor sitting on a bench holds a seated pose.
            const sitting = riding ? 'chair' : bench ? 'bench' : null
            if (portal || reducedMotion) poseChange.cancel()
            else if (seen && sitting !== wasSitting) poseChange.capture()
            else if (seen && lastEmote && !sitting && museumEmoteCutShort(lastEmote, emote)) {
                // Off the floor (or out of a flip) in one scramble; otherwise the legs come back as the arms do.
                if (museumEmoteOnFloor(lastEmote.emote)) poseChange.capture({ seconds: .46, dip: 0 })
                else if (canBlendEmote) poseChange.capture({ seconds: .3, dip: .02, lowerOnly: true })
            }
            lastEmote = emote ? { emote: emote.emote, seconds: emote.seconds } : null
            poseChange.clear()
            face.clearHeadOffset()
            emoteBlend.clear()
            emoteDetail.clear()
            jumpDetail.clear()
            crouchDetail.clear()
            riderDetail.clear()
            postures.clear()
            steps.clear()
            locomotion.clear()
            idleDetail.clear()
            runMotion.clear()
            footfalls.clear()
            stance.clear()
            if (riding) {
                if (wasSitting !== 'chair') {
                    scene.scale.setScalar(seatScale)
                    scene.position.y = seatOffset
                    bones.Hips.position.copy(restHip)
                    seated.forEach(([bone, rotation]) => bone.quaternion.copy(rotation))
                }
            } else if (bench) {
                if (wasSitting !== 'bench') {
                    scene.scale.setScalar(standScale)
                    bones.Hips.position.copy(restHip)
                    benchPose.quaternions.forEach(([bone, rotation]) => bone.quaternion.copy(rotation))
                }
                scene.position.y = benchPose.offset(bench.seatY)
            } else {
                scene.scale.setScalar(standScale)
                scene.position.y = -floor * standScale
                if (wasSitting) savedBones.forEach(([bone, rotation]) => bone.quaternion.copy(rotation))
                // Set off with the foot that is further back, from the moment it leaves the floor.
                if (!emote && walkWeight < .04 && speed > .2 && lastPace < .2) {
                    const phase = contacts[steps.trailing()] / walkDuration + SET_OFF
                    strides = Math.floor(strides) + phase % 1
                    walk.time = (strides % 1) * walkDuration
                }
                // Coming to a stop: the pace falls well below what it just was.
                recentPace = Math.max(speed, MathUtils.damp(recentPace, speed, 5, delta))
                braking = speed < 2.8 && speed < recentPace * (braking ? .8 : .56) && recentPace > .5
                lastPace = speed
                walkWeight = MathUtils.damp(walkWeight, emote ? 0 : MathUtils.smoothstep(speed, 0.08, 0.85), 9, delta)
                airHold = MathUtils.damp(airHold, airborne && !portal ? 1 : 0, 24, delta)
                idle.setEffectiveWeight(1 - walkWeight)
                // Walking backwards or crouched stays a walk.
                const walkOnly = Boolean(emote) || locomotion.state.backward || crouch > 0.3
                runWeight = MathUtils.damp(runWeight, walkOnly ? 0 : museumRunWeight(speed), 5, delta)
                // Slowing right down keeps the jog's stride until the feet settle, rather than breaking into a walk for two frames.
                if (walkOnly || speed > 0.85) jogWeight = MathUtils.damp(jogWeight, walkOnly ? 0 : museumJogWeight(speed), 8, delta)
                // One shared cycle: the cadence and stride both grow with speed, so a planted foot keeps pace with the floor.
                const pace = (locomotion.state.backward ? -1 : 1)
                    * Math.min(museumGaitRate(speed, walkCycle, runWeight, 0.45 / walkDuration, running.cycle, jogWeight, jogging.cycle) / steps.stride(onFloor * walkWeight), 3.2) * (1 - airHold)
                const rate = easePace(pace, delta)
                walk.setEffectiveWeight(walkWeight * (1 - jogWeight) * (1 - runWeight)).setEffectiveTimeScale(rate * walkDuration)
                jog.setEffectiveWeight(walkWeight * jogWeight * (1 - runWeight))
                run.setEffectiveWeight(walkWeight * runWeight)
                strides += rate * delta
                const strideTime = ((strides % running.cycles) + running.cycles) % running.cycles
                run.time = strideTime * runStride
                jog.time = strideTime * jogStride
                const walkTime = walk.time
                mixer.update(delta)
                // Keep the count on the walk's own phase, which footfalls follow.
                const drift = walk.time / walkDuration - (((strides % 1) + 1) % 1)
                strides += drift - Math.round(drift)
                stance.apply(1 - walkWeight)
                runMotion.update(delta, { speed, gait: walkWeight, run: runWeight, jog: jogWeight, cycle: strides,
                    forwardSpeed: locomotion.state.forwardSpeed, yawRate: locomotion.state.yawRate,
                    enabled: !emote && !portal && airHold < .5 })
                // A shuffle into an emote or a faded-out stride makes no sound.
                if (!emote && !airborne && !portal && walkWeight > .35) footfalls.update(walkTime)
                if (portalReach > 0) reach.forEach(([bone, rotation]) => bone.quaternion.slerp(rotation, portalReach))
            }
            const changedSeat = wasSitting !== sitting
            if (changedSeat) riderDetail.reset()
            if (changedSeat || portal) runMotion.reset()
            wasSitting = sitting
            const seatedPose = Boolean(sitting)
            const bodyMotion = MathUtils.smoothstep(speed, 0.08, riding ? 1.7 : 0.63)
            const idleWeight = !emote ? 1 : GESTURES.has(emote.emote.id) ? .28 : 0
            // Breathing, weight shifts and the hair spring only read up close.
            if (secondary) idleDetail.update(delta, reducedMotion || portal || airborne || tightSpace ? 0 : idleWeight * (1 - bodyMotion) ** 2, seatedPose)
            compact = tightSpace && !portal ? Math.min(1, compact + delta * 12) : Math.max(0, compact - delta * 7)
            emoteWeight = MathUtils.damp(emoteWeight, emote ? (GESTURES.has(emote.emote.id) ? .6 : 1) : 0, 8, delta)
            const seatedEyes = riding ? seatEyeHeight : bench ? benchPose.eyeHeight(bench.seatY) : eyeHeight
            locomotion.update(delta, { riding: seatedPose, emoteWeight, portal, viewer, art: reducedMotion ? null : art, eyeHeight: seatedEyes })
            // Hips face the travel direction; the spine and head turn back to the view.
            scene.rotation.y = locomotion.state.stride
            // Shoes keep their place on the floor, mid-stride and standing, and step to catch up.
            onFloor = secondary && !seatedPose && !portal && !emote && !airborne && airHold < .3
                ? Math.min(1, onFloor + delta * 8) : 0
            footing.standing = 1 - walkWeight
            footing.braking = braking
            footing.cycle = strides
            footing.vx = locomotion.state.vx
            footing.vz = locomotion.state.vz
            steps.update(delta, onFloor * (1 - emoteWeight), footing)
            // Pushing the wheels, braced under boost, swayed by the ride.
            if (riding && !portal) {
                riderMotion.forwardSpeed = locomotion.state.forwardSpeed
                riderMotion.yawRate = locomotion.state.yawRate
                riderMotion.acceleration = locomotion.state.acceleration
                riderMotion.amount = (1 - emoteWeight) * (emote ? 0 : 1)
                riderDetail.update(delta, riderMotion)
            }
            // An emote, a seat or a portal stands the body up.
            crouchWeight = seatedPose || portal ? 0 : crouch * (1 - emoteWeight)
            // Hands behind the back, to the chin: what a visitor does while they look.
            postures.update(delta, secondary && !seatedPose && !portal && !emote && !airborne && !windup && !tightSpace && !reducedMotion
                ? (1 - bodyMotion) * (1 - crouchWeight) * (1 - emoteWeight) : 0)
            // Wind-up, take-off, flight and landing (museumAvatarJump).
            const jumpCrouch = jumpDetail.update(delta, { airborne, windup, speed, enabled: !seatedPose && !portal && !emote })
            // The jump's crouch swings its own arms rather than resting the hands on the knees; so does creeping along.
            const crouchDrop = crouchDetail.update(Math.max(crouchWeight, jumpCrouch), compact, jumpCrouch > crouchWeight ? 0 : 1 - .85 * walkWeight)
            jumpDetail.pose(height, compact)
            if (emote?.emote.speed) {
                danceVelocity.set(
                    MathUtils.damp(danceVelocity.x, motionX, 19, delta), 0,
                    MathUtils.damp(danceVelocity.z, motionZ, 19, delta),
                ).clampLength(0, emote.emote.speed)
            } else danceVelocity.set(0, 0, 0)
            if (emote) emoteDetail.update(emote, riding, danceVelocity, delta)
            else if (!riding && !portal) emoteDetail.compact(compact)
            emoteBlend.update(emote, delta, canBlendEmote && !changedSeat)
            face.update(delta, riding ? MathUtils.smoothstep(speed, 0.4, 5) : walkWeight, portalReach, reducedMotion, emote,
                locomotion.state.gazeYaw, locomotion.state.gazePitch, postures.state)
            const releasedRenegade = emoteBlend.releasing?.id === 'renegade'
            if (!riding && (releasedRenegade || (emote?.emote.id === 'renegade' && emoteBlend.releasing))) {
                emoteDetail.clearDanceTransition(releasedRenegade ? emoteBlend.releaseWeight : 0)
            }
            if (changedSeat || portal) emoteDetail.resetTwists()
            emoteDetail.settle(emote?.emote, riding, delta)
            if (secondary) {
                if (changedSeat || portal || !hadSecondary) hair.reset()
                hair.update(delta, { still: speed < .2 && !emote })
            } else if (hadSecondary) {
                // Let the hair fall to rest instead of freezing mid-swing.
                hair.reset()
                hair.update(1e-4)
            }
            hadSecondary = secondary
            // Skirt and tunic hems swing only while standing up close: a crouch,
            // a seat or an emote folds the legs into the cloth.
            if (changedSeat || portal) cloth.reset()
            cloth.update(delta, secondary && !seatedPose && !portal
                ? (1 - MathUtils.smoothstep(crouchWeight, 0, .6)) * (1 - emoteWeight) : 0)
            poseChange.update(delta)
            seen = true
            // Catchlights are sub-pixel past full detail; skip their draws.
            glints.update(secondary ? face.closed ?? 0 : 1)
            return seatedPose ? seatedEyes : eyeHeight - crouchDrop
        },
        contacts: ['LeftToeBase', 'RightToeBase', 'Hips', 'Spine2', 'Head', 'LeftHand', 'RightHand'].map(name => bones[name]),
        dispose() {
            hair.dispose()
            cloth.dispose()
            skeletons.forEach(skeleton => skeleton.dispose())
        },
    }
}

// The models' geometry and animation are meshopt-compressed (EXT_meshopt_compression).
// drei's own meshopt switch would use three-stdlib's older decoder; hand the
// loader three's, which ships in this lazy gallery chunk rather than the site entry.
const withMeshopt = loader => loader.setMeshoptDecoder(MeshoptDecoder)

export default function MuseumVisitorAvatar({ avatar, eyeHeight, visitorId, actorRef, lightTextures = false, requestFrames }) {
    const gltf = useGLTF(`/assets/museum/avatars/${avatar.id}.glb?v=4`, false, false, withMeshopt)
    // Every visitor shares the cached model, so its textures shrink once.
    if (lightTextures) use(lightenAvatarTextures(gltf))
    const actor = useMemo(() => createAvatarRig(gltf, eyeHeight, visitorId, avatar.id), [gltf, eyeHeight, visitorId, avatar.id])
    // Handed over, and so shown, once drawing them holds up no frame (museumVisitorPrograms).
    const preparing = useRef(null)
    const gl = useThree(state => state.gl)
    const camera = useThree(state => state.camera)
    const world = useThree(state => state.scene)
    useLayoutEffect(() => {
        const visitor = prepareMuseumVisitor(gl, world, camera, actor.scene)
        preparing.current = visitor
        requestFrames(2)
        return () => {
            preparing.current = null
            visitor.dispose()
            actorRef.current = null
            actor.dispose()
        }
    }, [actor, actorRef, camera, gl, requestFrames, world])
    useFrame(() => {
        if (!preparing.current) return
        requestFrames(2)
        if (!preparing.current.step()) return
        preparing.current = null
        actorRef.current = actor
    })
    return <group rotation-y={Math.PI}>
        <primitive object={actor.scene} />
    </group>
}
