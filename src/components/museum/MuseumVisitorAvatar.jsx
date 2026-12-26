import { use, useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
// The deep path: drei's barrel pulls in VideoTexture's dynamic hls.js import,
// which drags Vite's preload helper (and three and hls with it) into the site entry.
import { useGLTF } from '@react-three/drei/core/Gltf.js'
import { AnimationMixer, Box3, MathUtils, Vector3 } from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { MUSEUM_AVATARS, museumAvatarSeed } from '../../utils/museumAvatars'
import { createMuseumAvatarIdle } from './museumAvatarIdle'
import { createMuseumAvatarPose } from './museumAvatarPose'
import { createMuseumAvatarPostures } from './museumAvatarPostures'
import { createMuseumAvatarEmotes } from './museumAvatarEmotes'
import { createMuseumEmoteBlend, museumEmoteCutShort, museumEmoteOnFloor } from './museumEmoteMotion'
import { museumGroundShadowSwatch } from './museumGroundShadows'
import { createMuseumQuietMoments, museumLightsOf } from './museumQuietMoments'
import { prepareMuseumVisitor, restMuseumBounds } from './museumVisitorPrograms'
import { museumSceneTextures } from './museumCompileSlices'
import { museumInPlaceClip } from './museumAvatarClips'
import { createMuseumHairMotion } from './museumHairMotion'
import { createMuseumClothMotion } from './museumClothMotion'
import { createMuseumAvatarLocomotion } from './museumAvatarLocomotion'
import { createMuseumPoseChange } from './museumAvatarChange'
import { createMuseumAvatarCrouch } from './museumAvatarCrouch'
import { createMuseumAvatarFootfalls } from './museumAvatarFootfalls'
import { laceMuseumClothes, stepMuseumLacing } from './museumAvatarFolds'
import { createMuseumAvatarPhoto } from './museumAvatarPhoto'
import { quietMuseumBones, restMuseumObject, shareMuseumSkeleton } from './museumAvatarRest'
import { createMuseumAvatarStroke } from './museumAvatarStroke'
import { createMuseumAvatarViewing } from './museumAvatarViewing'
import { createMuseumAvatarFingers, MUSEUM_BENCH_GRIPS, museumPostureGrip } from './museumAvatarFingers'
import { createMuseumCurtainHand } from './museumAvatarDoorway'
import { createMuseumAvatarStance } from './museumAvatarStance'
import { createMuseumAvatarSteps } from './museumAvatarSteps'
import { createMuseumAvatarBenchPose } from './museumAvatarBench'
import { createMuseumAvatarJump } from './museumAvatarJump'
import { createMuseumPace, MUSEUM_AVATAR_JOG, museumGaitRate, museumJogWeight, museumRunClip, museumRunWeight } from './museumAvatarRun'
import { museumLooseWalk, MUSEUM_WALKERS, museumRelaxedClip, museumRelaxedFingers, museumTallIdle } from './museumAvatarWalk'
import { createMuseumAvatarRider } from './museumAvatarRider'
import { createMuseumAvatarRunMotion } from './museumAvatarRunMotion'
import { tuneMuseumAvatarMaterials } from './museumAvatarLook'
import { createMuseumWinterWear } from './museumAvatarWinter'
import { createMuseumAvatarFace, MUSEUM_FACE_MORPHS } from './museumAvatarFace'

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
// How low each model stands in its own units: every point of it, so once.
const floors = new WeakMap()

// A body, made a step at a time: every `yield` is a place to leave off until the
// next frame. All at once it was a thirtieth of a second, just as somebody walked in.
function* assembleAvatarRig(gltf, eyeHeight, visitorId, avatarId) {
    const scene = clone(gltf.scene)
    const bones = {}
    const faceMeshes = []
    quietMuseumBones(scene)
    shareMuseumSkeleton(scene)
    scene.traverse(object => {
        if (object.isBone) bones[object.name.replace(/^mixamorig:?/, '')] = object
        if (object.isSkinnedMesh) {
            if (MUSEUM_FACE_MORPHS.every(name => object.morphTargetDictionary?.[name] != null)) faceMeshes.push(object)
            // Rest-pose bounds miss limbs in the chair and during a portal stretch.
            object.frustumCulled = false
            restMuseumBounds(object)
        }
    })
    scene.updateMatrixWorld(true)
    const seed = museumAvatarSeed(visitorId) / 0x100000000
    const face = createMuseumAvatarFace(bones, faceMeshes, seed)
    tuneMuseumAvatarMaterials(scene)
    yield
    laceMuseumClothes(scene, bones)
    const winter = createMuseumWinterWear(gltf, scene, bones, seed, museumAvatarSeed(avatarId ?? visitorId))
    yield
    const hair = createMuseumHairMotion(scene, bones, { seed })
    yield
    const cloth = createMuseumClothMotion(scene, bones, { seed })
    // Everybody's heads one after another, then everybody's clothes, then the
    // hair: changing shaders is what costs, and three goes person by person.
    scene.traverse(mesh => {
        if (mesh.isSkinnedMesh && !mesh.material.transparent) mesh.renderOrder = /_head$/.test(mesh.material.name) ? .1 : mesh.material.userData.clothSway ? .3 : /_body$/.test(mesh.material.name) ? .2 : .4
    })
    yield
    const pose = createMuseumAvatarPose(scene)
    const idleDetail = createMuseumAvatarIdle(pose, bones, seed)
    if (!floors.has(gltf)) floors.set(gltf, new Box3().setFromObject(scene, true).min.y)
    const floor = floors.get(gltf)
    yield
    const meshPoint = new Vector3()
    const eyes = pose.position(bones.LeftEye).lerp(pose.position(bones.RightEye), 0.5)
    const standScale = eyeHeight / (eyes.y - floor)
    const emoteDetail = createMuseumAvatarEmotes(scene, pose, bones, floor, standScale, seed)
    const emoteBlend = createMuseumEmoteBlend(bones)
    yield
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
    yield

    const mixer = new AnimationMixer(scene)
    const modelSeed = museumAvatarSeed(avatarId ?? visitorId)
    const character = MUSEUM_WALKERS[avatarId]
    const heldArms = SIDES.map(side => Boolean(character && (character.behind || character.pocket === side)))
    const hands = { scene, pose, bones, seed: modelSeed }
    const walking = museumInPlaceClip(gltf.animations.find(clip => clip.name === 'Walk'))
    const [idleClip, walkClip] = [museumInPlaceClip(gltf.animations.find(clip => clip.name === 'Idle')).clip, walking.clip]
        .map(clip => museumRelaxedClip(clip, hands))
    yield
    const bentIdle = mixer.clipAction(idleClip).play()
    const tallIdle = museumTallIdle({ mixer, idle: bentIdle, bones, pose, standScale })
    if (tallIdle !== idleClip) {
        bentIdle.stop()
        mixer.uncacheAction(idleClip)
    }
    const idle = mixer.clipAction(tallIdle).play()
    // The captured walk, loosened up once per model over the same footsteps (museumAvatarWalk).
    yield
    const captured = mixer.clipAction(walkClip).setEffectiveWeight(0).play()
    const capturedContacts = createMuseumAvatarFootfalls(scene, mixer, idle, captured, bones).contacts
    yield
    const looseWalk = capturedContacts.length === 2
        ? museumLooseWalk({ scene, mixer, idle, walk: captured, bones, pose, standScale, contacts: capturedContacts, seed: modelSeed, character }) : walkClip
    if (looseWalk !== walkClip) {
        captured.stop()
        mixer.uncacheAction(walkClip)
    }
    yield
    const walk = mixer.clipAction(looseWalk).setEffectiveWeight(0).play()
    // Play the stride at the visitor's real speed so the planted foot stays put.
    const strideSpeed = walking.stride * bones.Hips.parent.getWorldScale(new Vector3()).x * standScale || 1.2
    const footfalls = createMuseumAvatarFootfalls(scene, mixer, idle, walk, bones)
    const stance = createMuseumAvatarStance(scene, mixer, idle, walk, bones)
    yield
    // A real jog and run (museumAvatarRun), each model's own, blended in by
    // speed on the walk's own cycle. They hold two strides, so the clips are
    // placed by a running count of strides rather than played by the mixer.
    const walkDuration = walk.getClip().duration
    const contacts = footfalls.contacts.length === 2 ? footfalls.contacts : [0, walkDuration / 2]
    const gait = { scene, mixer, idle, walk, bones, pose, floor, standScale, contacts, seed: modelSeed, character }
    const running = museumRunClip(gait)
    yield
    const jogging = museumRunClip({ ...gait, config: MUSEUM_AVATAR_JOG })
    yield
    const [run, jog] = [running, jogging].map(({ clip }) => mixer.clipAction(clip).setEffectiveWeight(0).setEffectiveTimeScale(0).play())
    const runStride = running.clip.duration / running.cycles
    const jogStride = jogging.clip.duration / jogging.cycles
    // Metres one walk cycle covers when played at its own pace.
    const walkCycle = strideSpeed * walkDuration
    idle.time = idle.getClip().duration * seed
    mixer.update(0)
    // Pushing off, leaning, banking and settling over both gaits (from the idle pose).
    const runMotion = createMuseumAvatarRunMotion(pose, bones, { seed, held: heldArms, phases: contacts.map(time => time / walkDuration) })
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

    yield
    const locomotion = createMuseumAvatarLocomotion(scene, pose, bones, seed)
    const viewing = createMuseumAvatarViewing(scene, pose, bones, standScale, seed)
    // The head's part in a posture and in what they are doing before a picture.
    const carriage = { weight: 1, pitch: 0, roll: 0 }
    const steps = createMuseumAvatarSteps(scene, pose, bones, standScale, { seed, character, phases: contacts.map(time => time / walkDuration) })
    const postures = createMuseumAvatarPostures(pose, bones, standScale, seed, { pockets: Boolean(character?.pocket) || avatarId === 'arjun' || avatarId === 'luca' })
    yield
    const crouchDetail = createMuseumAvatarCrouch(pose, bones, standScale)
    const jumpDetail = createMuseumAvatarJump(pose, bones, standScale, seed)
    const curtainHand = createMuseumCurtainHand(pose, bones, standScale, seed)
    const photo = createMuseumAvatarPhoto(scene, pose, bones, standScale)
    const stroke = createMuseumAvatarStroke(scene, pose, bones, standScale, seed)
    const fingers = createMuseumAvatarFingers(pose, bones, seed)
    const benchGrip = MUSEUM_BENCH_GRIPS[Math.min(MUSEUM_BENCH_GRIPS.length - 1, Math.floor(seed * MUSEUM_BENCH_GRIPS.length))]
    // What a hand is about just now.
    const gripOf = (index, bench) => {
        if (bench) return benchGrip[index]
        if (photo.state.weight > .3) return 'pinch'
        if (stroke.state.weight > .3 && stroke.state.side === index) return 'flat'
        if (viewing.state.showing > .3 && viewing.state.side === index) return 'point'
        if (curtainHand.state.weight > .3 && curtainHand.state.side === index) return 'push'
        if (windedWeight > .4) return 'edge'
        return postures.state.weight > .35 ? museumPostureGrip(postures.state.name, postures.state.leads === index) : 'rest'
    }
    const poseChange = createMuseumPoseChange(scene, bones, pose)
    const riderMotion = { forwardSpeed: 0, yawRate: 0, acceleration: 0, amount: 1 }
    let crouchWeight = 0
    let windedWeight = 0
    // Not everyone bends over to get their breath back.
    const stoops = seed * 7 % 1 < .7
    let walkWeight = 0
    let runWeight = 0
    let jogWeight = 0
    const easePace = createMuseumPace()
    // The stride holds still in the air, so a running jump keeps its split.
    let airHold = 0
    let shorten = 1
    let emoteWeight = 0
    let lastEmote = null
    let recentPace = 0
    let clipOwed = 0
    let lastPace = 0
    let braking = false
    let onFloor = 0
    const footing = { standing: 1, braking: false, vx: 0, vz: 0, cycle: 0 }
    let wasSitting = null
    let seen = false
    let hadSecondary = true
    let wasAfar = false
    const quiet = restMuseumObject(scene)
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
        // Left as they are this frame (nobody sees them, or they were only just posed).
        rest: quiet.rest,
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
            emote, canBlendEmote, tightSpace, company = null, art = null, crouch = 0, bench = null, secondary = true, cold = false, groundAt = null, ground = 0, curtain = Infinity, brush = 1, distant = false, afar = false, act = null, friend = null, stroking = null }) {
            // A wheelchair rider or a visitor sitting on a bench holds a seated pose.
            stepMuseumLacing()
            if (afar !== wasAfar) {
                wasAfar = afar
                hair.soften(!afar)
            }
            const sitting = riding ? 'chair' : bench ? 'bench' : null
            if (portal || reducedMotion) poseChange.cancel()
            else if (seen && sitting !== wasSitting) poseChange.capture({ seat: sitting ? 'down' : 'up', chair: (sitting || wasSitting) === 'chair' })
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
            fingers.clear()
            curtainHand.clear()
            photo.clear()
            viewing.clear()
            stroke.clear()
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
                // Creeping and backing away are done in smaller steps.
                shorten = MathUtils.damp(shorten, (1 - .4 * Math.min(1, crouch)) * (locomotion.state.backward ? .8 : 1) * (1 - .3 * Math.abs(Math.sin(locomotion.state.slide))), 8, delta)
                // One shared cycle: the cadence and stride both grow with speed, so a planted foot keeps pace with the floor.
                const pace = (locomotion.state.backward ? -1 : 1)
                    * Math.min(museumGaitRate(speed, walkCycle, runWeight, 0.45 / walkDuration, running.cycle, jogWeight, jogging.cycle) / steps.stride(onFloor * walkWeight, shorten), 3.2) * (1 - airHold)
                const rate = easePace(pace, delta)
                walk.setEffectiveWeight(walkWeight * (1 - jogWeight) * (1 - runWeight)).setEffectiveTimeScale(rate * walkDuration)
                jog.setEffectiveWeight(walkWeight * jogWeight * (1 - runWeight))
                run.setEffectiveWeight(walkWeight * runWeight)
                strides += rate * delta
                const strideTime = ((strides % running.cycles) + running.cycles) % running.cycles
                run.time = strideTime * runStride
                jog.time = strideTime * jogStride
                const walkTime = walk.time
                // Standing, the clip only breathes: every other frame shows as much of it.
                clipOwed += delta
                if (walkWeight > .002 || clipOwed > .024) {
                    mixer.update(clipOwed)
                    clipOwed = 0
                }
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
            // Put onto the seat or off it: not a sudden dash.
            if (changedSeat) locomotion.reset()
            wasSitting = sitting
            const seatedPose = Boolean(sitting)
            const bodyMotion = MathUtils.smoothstep(speed, 0.08, riding ? 1.7 : 0.63)
            const idleWeight = !emote ? 1 : GESTURES.has(emote.emote.id) ? .28 : 0
            // Breathing, weight shifts and the hair spring only read up close.
            if (secondary) idleDetail.update(delta, reducedMotion || portal || airborne || tightSpace ? 0 : idleWeight * (1 - bodyMotion) ** 2, seatedPose, speed, locomotion.state.beside)
            compact = tightSpace && !portal ? Math.min(1, compact + delta * 12) : Math.max(0, compact - delta * 7)
            emoteWeight = MathUtils.damp(emoteWeight, emote ? (GESTURES.has(emote.emote.id) ? .6 : 1) : 0, 8, delta)
            const seatedEyes = riding ? seatEyeHeight : bench ? benchPose.eyeHeight(bench.seatY) : eyeHeight
            locomotion.update(delta, { slides: secondary && crouch < .5, riding: seatedPose, emoteWeight, portal, company: reducedMotion ? null : company, art: reducedMotion ? null : art, eyeHeight: seatedEyes })
            // Hips face the travel direction; the spine and head turn back to the view.
            scene.rotation.y = locomotion.state.stride + locomotion.state.facing
            stroke.update(delta, secondary && !seatedPose && !portal && !emote && !airborne && !reducedMotion ? stroking : null)
            // Before a picture: back a step, in to look, head on one side.
            const doing = act?.act && !stroking && secondary && !seatedPose && !portal && !emote && !airborne && !tightSpace && !reducedMotion && speed < .2 ? act.act : null
            viewing.update(delta, doing, act?.seconds, act?.draw, friend)
            scene.position.z = seatedPose || portal ? 0 : -viewing.state.back
            // Shoes keep their place on the floor, mid-stride and standing, and step to catch up.
            onFloor = secondary && !seatedPose && !portal && !emote && !airborne && airHold < .3
                ? Math.min(1, onFloor + delta * 8) : 0
            footing.standing = 1 - walkWeight
            footing.braking = braking
            footing.cycle = strides
            footing.shorten = shorten
            footing.slide = locomotion.state.slide
            footing.floor = groundAt
            footing.ground = ground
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
                // Rockets lit: the face shows it.
                const thrill = reducedMotion ? 0 : riderDetail.state.drive.brace
                if (company && thrill > .05) {
                    company.smile = Math.max(company.smile, thrill)
                    company.brow = Math.max(company.brow, .9 * thrill)
                }
            }
            // An emote, a seat or a portal stands the body up.
            crouchWeight = seatedPose || portal ? 0 : Math.max(crouch, stroke.state.crouch) * (1 - emoteWeight)
            // Hands behind the back, to the chin: what a visitor does while they look.
            postures.update(delta, (secondary || distant) && doing !== 'photo' && doing !== 'point' && !seatedPose && !portal && !emote && !airborne && !windup && !tightSpace && !reducedMotion
                ? (1 - bodyMotion) * (1 - crouchWeight) * (1 - emoteWeight) : 0, company?.talk ?? 0, !secondary, viewing.state.want)
            // Wind-up, take-off, flight and landing (museumAvatarJump).
            // A picture is leapt into and out of: the legs do as in a jump, the arms reach ahead.
            const jumpCrouch = jumpDetail.update(delta, { airborne: airborne || portal, windup, speed, enabled: !seatedPose && !emote })
            // Stopping after a long sprint: hands on the knees until the worst is over.
            windedWeight = MathUtils.damp(windedWeight, stoops && secondary && !seatedPose && !portal && !emote && !airborne && !reducedMotion && speed < .25
                ? MathUtils.smoothstep(idleDetail.state.effort, .58, .74) : 0, speed < .25 ? 4.5 : 12, delta)
            const stooped = .4 * windedWeight
            // The jump's crouch swings its own arms rather than resting the hands on the knees; so does creeping along.
            const crouchDrop = crouchDetail.update(Math.max(crouchWeight, jumpCrouch, stooped), compact,
                jumpCrouch > Math.max(crouchWeight, stooped) ? 0 : stooped > crouchWeight ? windedWeight * 2.4 : 1 - walkWeight,
                jumpCrouch > crouchWeight ? 0 : walkWeight, Math.max(.42 * windedWeight, .62 * stroke.state.crouch))
            jumpDetail.pose(height, compact, portal ? 0 : 1)
            photo.update(delta, doing === 'photo' ? act.seconds : null)
            viewing.point(art, act?.seconds ?? 0)
            stroke.reach()
            curtainHand.update(delta, seatedPose || portal || emote || airborne ? Infinity : curtain, brush)
            // Run, and they are fists already; push a wheel, and the rider's drive has them.
            if (secondary) fingers.update(delta, reducedMotion || portal || emote || (riding && speed > .15) ? 0 : 1 - runWeight * walkWeight,
                gripOf(0, bench), gripOf(1, bench), seatedPose ? 0 : walkWeight)
            if (emote?.emote.speed) {
                danceVelocity.set(
                    MathUtils.damp(danceVelocity.x, motionX, 19, delta), 0,
                    MathUtils.damp(danceVelocity.z, motionZ, 19, delta),
                ).clampLength(0, emote.emote.speed)
            } else danceVelocity.set(0, 0, 0)
            if (emote) emoteDetail.update(emote, riding, danceVelocity, delta)
            // Hemmed in, the arms hang close; on the move they swing along whatever
            // hems them in, a wall or a friend, and never into it. (Held down there
            // too, everybody ran like a tin soldier through each door and beside anyone.)
            else if (!riding && !portal) emoteDetail.compact(compact * (1 - walkWeight))
            emoteBlend.update(emote, delta, canBlendEmote && !changedSeat)
            carriage.pitch = postures.state.pitch + viewing.state.pitch
            carriage.roll = postures.state.roll + viewing.state.roll
            face.update(delta, riding ? MathUtils.smoothstep(speed, 0.4, 5) : walkWeight, portalReach, reducedMotion, emote,
                locomotion.state.gazeYaw, locomotion.state.gazePitch, carriage, reducedMotion ? null : company, secondary)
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
            poseChange.update(delta, sitting ? 0 : speed)
            seen = true
            winter.update(delta, cold, speed, idleDetail.state.effort, secondary && !portal && !reducedMotion)
            return seatedPose ? seatedEyes : eyeHeight - crouchDrop
        },
        contacts: ['LeftToeBase', 'RightToeBase', 'Hips', 'Spine2', 'Head', 'LeftHand', 'RightHand'].map(name => bones[name]),
        dispose() {
            hair.dispose()
            winter.dispose()
            photo.dispose()
            cloth.dispose()
            scene.traverse(object => object.skeleton?.dispose())
        },
    }
}

// The models' geometry and animation are meshopt-compressed (EXT_meshopt_compression).
// drei's own meshopt switch would use three-stdlib's older decoder; hand the
// loader three's, which ships in this lazy gallery chunk rather than the site entry.
const withMeshopt = loader => loader.setMeshoptDecoder(MeshoptDecoder)

// However many walk in together, a frame gives them this long (ms) between them,
// and sends one picture at most to the graphics card.
const ASSEMBLY_MS = 4
const assembly = { frame: -1, until: 0, sent: false }

function assemblyTurn(clock) {
    if (assembly.frame !== clock.elapsedTime) {
        assembly.frame = clock.elapsedTime
        assembly.until = performance.now() + ASSEMBLY_MS
        assembly.sent = false
    }
    return assembly
}

// The very first draw of each of their shaders holds the page for a tenth of a
// second on a first visit, however it is sliced. Nobody notices that standing
// still, so those draws wait for such a moment, one at a time.
const firstDraws = createMuseumQuietMoments()

// `patience`: how long (s) this one may be kept waiting for a quiet moment
// before it is drawn regardless (forever for a rehearsal, not at all for oneself).
// Not long: whoever walks on meanwhile may walk into somebody they cannot see.
export default function MuseumVisitorAvatar({ avatar, eyeHeight, visitorId, actorRef, lightTextures = false, requestFrames, patience = 0.8 }) {
    const gltf = useGLTF(`/assets/museum/avatars/${avatar.id}.glb?v=4`, false, false, withMeshopt)
    // Every visitor shares the cached model, so its textures shrink once.
    if (lightTextures) use(lightenAvatarTextures(gltf))
    const mount = useRef(null)
    // Handed over, and so shown, once drawing them holds up no frame (museumVisitorPrograms).
    const arriving = useRef(null)
    const gl = useThree(state => state.gl)
    const camera = useThree(state => state.camera)
    const world = useThree(state => state.scene)
    useLayoutEffect(() => {
        const arrival = arriving.current = { building: assembleAvatarRig(gltf, eyeHeight, visitorId, avatar.id), actor: null, visitor: null, waited: 0, linking: false, again: 0,
            pictures: museumSceneTextures(gltf.scene) }
        requestFrames(2)
        return () => {
            arriving.current = null
            actorRef.current = null
            arrival.visitor?.dispose()
            arrival.actor?.scene.removeFromParent()
            arrival.actor?.dispose()
        }
    }, [actorRef, avatar.id, eyeHeight, gltf, requestFrames, visitorId])
    useFrame(({ clock }, delta) => {
        const arrival = arriving.current
        if (!arrival || arrival.shown) return
        requestFrames(2)
        const turn = assemblyTurn(clock)
        if (!arrival.actor) {
            while (performance.now() < turn.until) {
                const step = arrival.building.next()
                if (!step.done) continue
                arrival.actor = step.value
                mount.current.add(arrival.actor.scene)
                break
            }
        }
        // Their pictures, so that the first draw of them finds them there.
        while (arrival.pictures.length && !turn.sent) {
            const picture = arrival.pictures.pop()
            if (gl.properties?.get(picture).__version === picture.version) continue
            gl.initTexture(picture)
            turn.sent = true
        }
        if (!arrival.actor || arrival.pictures.length) return
        if (arrival.linking) {
            arrival.waited += delta
            if (!firstDraws.may(clock.elapsedTime, camera, arrival.waited > patience)) return
        }
        // (Not for ever: somewhere with lamps coming and going, as they are will do.)
        const lights = museumLightsOf(world)
        if (arrival.visitor && arrival.lights !== lights && arrival.again < 12) {
            arrival.again += 1
            arrival.visitor.dispose()
            arrival.visitor = null
        }
        arrival.lights = lights
        // With the patch of shade beneath them, which is drawn for everybody at once.
        arrival.visitor ??= prepareMuseumVisitor(gl, world, camera, { traverse(see) {
            arrival.actor.scene.traverse(see)
            see(museumGroundShadowSwatch())
        } })
        // (The first step only asks for the shaders, which is cheap: they are put
        // together in the background, and it is what comes after that waits.)
        arrival.linking = true
        const { frame } = gl.info.render
        const ready = arrival.visitor.step()
        if (gl.info.render.frame !== frame) firstDraws.drew(clock.elapsedTime)
        if (!ready) return
        arrival.shown = true
        actorRef.current = arrival.actor
    })
    return <group ref={mount} rotation-y={Math.PI} />
}

// The ten share four shaders between them: skin, clothes, hair, and clothes with
// a hem that swings. Only Mei and Olivia wear all four.
const REHEARSING = MUSEUM_AVATARS.find(({ id }) => id === 'mei') ?? MUSEUM_AVATARS[0]

// Somebody else is about, though not here yet: one body is put together out of
// sight and its shaders drawn once, whenever this visitor stands still, so that
// whoever then walks in holds up nothing. It stays, or the shaders would go with
// the last one to leave.
export function MuseumVisitorRehearsal({ eyeHeight, lightTextures, requestFrames }) {
    const actor = useRef(null)
    return <group visible={false}>
        <MuseumVisitorAvatar avatar={REHEARSING} eyeHeight={eyeHeight} visitorId="rehearsal" actorRef={actor} lightTextures={lightTextures}
            requestFrames={requestFrames} patience={Infinity} />
    </group>
}
