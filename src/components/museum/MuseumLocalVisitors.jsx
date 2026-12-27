import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { MUSEUM_VISITOR_FADE_MS, openMuseumRoom } from '../../multiplayer/client'
import { museumFollowSpot } from '../../utils/museumFollow'
import { createMuseumThirdPersonRig } from '../../utils/museumThirdPerson'
import { parseMuseumJoin } from '../../utils/museumRoomStatus'
import { museumMultiplayerTarget, parseNetworkSimulation } from '../../multiplayer/options'
import {
    advanceMuseumVisitorDisplay,
    isMuseumVisitorPositionWalkable,
    isMuseumWheelchairPositionWalkable,
    moveMuseumVisitor,
    museumArtInView,
    MUSEUM_VISITOR_RADIUS,
    museumEmoteFits,
    museumVisitorAngle,
    museumVisitorLayout,
    museumVisitorPoseAt,
    museumVisitorSpace,
    updateMuseumVisitorVisibility,
} from '../../utils/museumVisitorMotion'
import { MUSEUM_WHEELCHAIR, museumWheelchairCollisionLayout, museumWheelchairThrust, museumWheelTurnOffset } from '../../utils/museumWheelchairs'
import { MuseumWheelchairChassis } from './MuseumWheelchairs'
import MuseumVisitorAvatar, { MuseumVisitorRehearsal } from './MuseumVisitorAvatar'
import { museumCurtainAhead, museumGroundHeight } from './museumAvatarDoorway'
import { createMuseumGroundShadows, museumGroundShadowSwatch } from './museumGroundShadows'
import { restMuseumObject } from './museumAvatarRest'
import { useOneShaderPage, wearOneShader } from './museumOneShader'
import { createMuseumViewing, MUSEUM_VIEWING, showMuseumFriend } from './museumAvatarViewing'
import { museumRoomIsCold } from './museumAvatarWinter'
import { createMuseumCompany, leaveMuseumCompany, museumCompanion, museumStroking, nameMuseumPlayer, reportMuseumCompany } from './museumAvatarCompany'
import { museumRiderView } from './museumRiderDrive'
import { MUSEUM_AVATARS, museumAvatarForRosterVisitor, museumAvatarPreviewView, museumAvatarSeed } from '../../utils/museumAvatars'
import { museumCrowdDetail, museumCrowdLodProfile, museumCrowdUpdateDue, museumVisitorInView, planMuseumCrowdLod } from '../../utils/museumCrowdLod'
import { museumEmoteAt, museumEmoteEffect } from '../../utils/museumEmotes'
import { createMuseumEmoteAudio } from './museumEmoteAudio'
import { museumFootstepAudio, playMuseumFootstep } from './museumFootstepAudio'
import { museumFloorSurface } from '../../utils/museumLayout'
import { receiveMuseumProp, setMuseumPropRelay } from '../../utils/museumProps'
import { advanceMuseumJumpReplay, createMuseumJumpReplay, MUSEUM_CROUCH, resetMuseumJumpReplay } from '../../utils/museumMovement'
import { createMuseumDemoCrowd } from '../../utils/museumCrowdDemo'
import { museumBenchSeat, museumBenchSitterCentre } from '../../utils/museumBenches'
import {
    findMuseumPassagePainting, firstMuseumPainting, MUSEUM_VISITOR_ARRIVAL_MS, MUSEUM_VISITOR_PASSAGE_MS,
    museumVisitorArrivalFrame, museumVisitorPassageFrame,
} from '../../utils/museumVisitorPassage'

const PORTAL_RIPPLE = new THREE.RingGeometry(0.955, 1, 48)
// Soft contact blobs under the shoes, hands, hips, chest and head. They fade
// with height, so a body lying in the Worm or landing a flip grounds itself.
const CONTACT_SIZES = [.30, .30, .62, .58, .44, .20, .20]
const CONTACT_REACH = [.20, .20, .55, .65, .55, .22, .22]
const CONTACT_DARKNESS = [.52, .52, .30, .34, .30, .32, .32]
// The soft edges of somebody's hair are drawn up to this far off (m).
const SOFT_HAIR = 8
// And the wide one beneath the body: across, along and how dark.
const BODY_SHADOW = [.94, .94 * .86, .36]
const PORTAL_DEMO_WAIT_MS = 1250
const PORTAL_DEMO_RETURN_MS = 3075
const PORTAL_DEMO_TURN_MS = 4400
const PORTAL_DEMO_CYCLE_MS = 5200
// A join link into an album waits this long for the visitor to get there.
const FOLLOW_TIMEOUT_MS = 120_000
// Other visitors' footsteps fade out by 8 m, and only the nearest few walkers
// are voiced so a crowd stays quiet and cheap.
const FOOTSTEP_RANGE = 8
const FOOTSTEP_VOICES = 3
const FOOTSTEP_MEMORY_MS = 1200
const listenerRight = new THREE.Vector3()

function playVisitorFootsteps(models, audio, camera, world, volume, now) {
    if (!models.some(({ model }) => model.userData.footfalls?.length)) return
    const walkers = []
    if (audio) {
        for (const { model } of models) {
            const stepping = model.userData.stepping
            if (!model.userData.inSpace || !stepping || now - stepping.at > FOOTSTEP_MEMORY_MS) continue
            const distance = Math.hypot(model.position.x - camera.position.x, model.position.z - camera.position.z)
            if (distance < FOOTSTEP_RANGE) walkers.push({ model, distance })
        }
        walkers.sort((a, b) => a.distance - b.distance)
        walkers.length = Math.min(walkers.length, FOOTSTEP_VOICES)
        listenerRight.set(1, 0, 0).applyQuaternion(camera.quaternion)
    }
    for (const { model, distance } of walkers) {
        const { x, z } = model.position
        const across = distance > 0.05 ? ((x - camera.position.x) * listenerRight.x + (z - camera.position.z) * listenerRight.z) / distance : 0
        const { speed, crouch } = model.userData.stepping
        const falloff = (1 - distance / FOOTSTEP_RANGE) ** 2
        if (falloff < .01) continue
        const loudness = volume * 0.85 * falloff * THREE.MathUtils.lerp(1, MUSEUM_CROUCH.footstepVolume, crouch)
        const surface = world.bays ? 'wood' : museumFloorSurface(world, model.position)
        for (const side of model.userData.footfalls) playMuseumFootstep(audio, side, speed / 3.25, loudness, surface, across * 0.7)
    }
    for (const { model } of models) {
        if (model.userData.footfalls) model.userData.footfalls.length = 0
    }
}

function createDemoVisitors(world, space) {
    const wing = Boolean(world.bays)
    const z = world.spawn[2] - (wing ? 1.25 : 3.05)
    const paths = wing
        ? [[[-0.72, z], [-0.44, z - 0.8]], [[0.96, z - 0.3], [0.72, z + 0.55]]]
        : [[[-1.38, z], [-0.76, z + 0.8]], [[1.52, z + 0.22], [1.03, z + 1.2]]]
    return paths.flatMap((path, index) => {
        if (!path.every(([x, z]) => isMuseumVisitorPositionWalkable(world, x, z))) return []
        const [x, startZ] = path[0]
        return [{ id: `demo-${index + 1}`, avatar: MUSEUM_AVATARS[index], path, waypoint: 1, wait: 0.35 + index * 0.55,
            pose: { space, x, z: startZ, yaw: index === 0 ? -2.7 : 2.66, height: 0, speed: 0 } }]
    })
}

function createPortalDemo(world, space) {
    if (world.bays) return null
    const painting = firstMuseumPainting(world)
    if (!painting) return null
    const [x, , z] = painting.position
    const [nx, , nz] = painting.normal
    return { id: 'demo-3', avatar: MUSEUM_AVATARS[7], paintingId: painting.id,
        pose: { space, x: x + nx * 2.35, z: z + nz * 2.35, yaw: Math.atan2(nx, nz), height: 0, speed: 0 } }
}

function createAvatarPreview(world, space, avatar, seated, emote) {
    if (world.bays) return null
    const painting = firstMuseumPainting(world)
    if (!painting) return null
    const { avatarX: x, avatarZ: z, yaw } = museumAvatarPreviewView(painting)
    // ?museum-avatar-crouch=0.5 previews (and measures) a crouch in development.
    const crouch = import.meta.env.DEV ? Number(new URLSearchParams(window.location.search).get('museum-avatar-crouch')) || 0 : 0
    const turn = import.meta.env.DEV ? Number(new URLSearchParams(window.location.search).get('museum-avatar-turn')) || 0 : 0
    return { id: 'avatar-preview', avatar, pose: { space, x, z, yaw: yaw + turn, height: 0, speed: 0, emote, crouch,
        wheelchair: seated ? { id: 'wheelchair-99', wheelAngle: 0, turnAngle: 0 } : null } }
}

// ?museum-demo-crouch=1 has the development crowd walk crouched.
const DEMO_CROUCH = import.meta.env.DEV && typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('museum-demo-crouch') === '1' ? 1 : 0

function stepDemoVisitor(visitor, world, delta, viewer) {
    const { pose, path } = visitor
    pose.crouch = DEMO_CROUCH
    if (visitor.wait > 0) {
        visitor.wait -= delta
        pose.speed = 0
        return
    }

    const [x, z] = path[visitor.waypoint]
    const dx = x - pose.x
    const dz = z - pose.z
    const distance = Math.hypot(dx, dz)
    const stride = Math.min(1, delta * 0.92 / Math.max(distance, 0.0001))
    const next = moveMuseumVisitor(world, pose, { x: dx * stride, z: dz * stride }, undefined, null, [viewer])
    const travelled = Math.hypot(next.x - pose.x, next.z - pose.z)
    pose.yaw = museumVisitorAngle(pose.yaw, Math.atan2(-dx, -dz), Math.min(1, delta * 7))
    pose.x = next.x
    pose.z = next.z
    pose.speed = travelled / delta
    if (distance < 0.045 || travelled < 0.0001) {
        visitor.waypoint = 1 - visitor.waypoint
        visitor.wait = 0.9
    }
}

// What the others know the player by, so that the player's own body does by the
// shared clock what they see it do.
const ownName = { id: null, showing: null }

function besideAnother(positions, id, viewer, shown) {
    if (viewer && Math.hypot(viewer.x - shown.x, viewer.z - shown.z) < 0.44 + viewer.radius) return true
    if (positions) for (const other of positions) if (other.id !== id && Math.hypot(other.x - shown.x, other.z - shown.z) < 0.44 + other.radius) return true
    return false
}

// Shared per-frame detail state: the camera frustum and each visitor's level.
function createCrowdLod() {
    // Development A/B switch for measurements: ?museum-lod=0 draws everyone at full detail.
    const enabled = !import.meta.env.DEV || new URLSearchParams(window.location.search).get('museum-lod') !== '0'
    return { enabled, frame: 0, frustumFrame: -1, frustum: new THREE.Frustum(), matrix: new THREE.Matrix4(),
        plan: new Map(), entries: new Map(), profile: museumCrowdLodProfile(false), shadows: createMuseumGroundShadows() }
}

// 1 while a visitor is fully here; shrinks to 0 as they fade out when the
// shared room goes away, and grows from 0 as they fade back in on a rejoin.
function visitorPresence(visitor, now) {
    const smooth = value => THREE.MathUtils.smoothstep(value, 0, 1)
    if (visitor.fadingSince != null) return 1 - smooth((now - visitor.fadingSince) / MUSEUM_VISITOR_FADE_MS)
    if (visitor.fadeIn != null) return smooth((now - visitor.fadeIn) / MUSEUM_VISITOR_FADE_MS)
    return 1
}

// Metres; see MuseumVisitorAvatar's `near`.
const CLOSE_BY = 5

// `self` (the third-person view state) draws the player's own avatar: never
// a collider, never voiced, always full detail, and shown only when the view
// camera is clear of the player's head. `view` alone lets other visitors hide
// and pick detail from where the frame is drawn.
function VisitorModel({ visitor, world, chairs, space, active, travelling, reducedMotion, viewer, contacts, lod, lightTextures, requestFrames, self = null, view = null }) {
    const root = useRef(null)
    const body = useRef(null)
    const actorRef = useRef(null)
    // Close enough to be walked into before they have been got ready at leisure.
    const closeBy = useRef(false)
    const ripple = useRef(null)
    const rippleMaterial = useRef(null)
    const setRipple = useCallback(finish => { rippleMaterial.current = finish && wearOneShader(finish, 'museum-ripple') }, [])
    const chair = useRef(null)
    const leftWheel = useRef(null)
    const chairThrust = useRef(0)
    const chairRest = useRef(null)
    const about = useRef({ world: null, x: 0, z: 0, yaw: 0, idle: false, strolling: false, wall: 0, now: 0 })
    const rightWheel = useRef(null)
    const demoStartedAt = useRef(null)
    const measuredAt = useRef(-Infinity)
    const display = useRef({ x: 0, z: 0, yaw: 0, height: 0, speed: 0, space: null, visible: false })
    // Others' jumps replay from their rising edge; the player's own is drawn as is.
    const jumpReplay = useRef(null)
    // Detail level bookkeeping: skeleton time owed since the last sample, and
    // this visitor's slot so reduced-rate updates spread over frames.
    const lodDetail = useRef(null)
    useEffect(() => () => {
        lod.current?.entries.delete(visitor.id)
        leaveMuseumCompany(visitor.id)
    }, [lod, visitor.id])
    // Who is about and what this visitor makes of them.
    const company = useMemo(() => createMuseumCompany(self ? 'player' : visitor.id, museumAvatarSeed(visitor.id) / 0x100000000), [self, visitor.id])
    useEffect(() => (self ? () => { museumRiderView.selfShown = false } : undefined), [self])
    const avatar = museumAvatarForRosterVisitor(visitor)
    const swatch = useMemo(() => museumGroundShadowSwatch(), [])
    const cold = useMemo(() => museumRoomIsCold(world), [world])
    const floor = useMemo(() => (x, z) => museumGroundHeight(world, x, z), [world])
    // The floor under the body, and how fast it is crossing the hall.
    const footing = useRef({ ground: 0, vx: 0 })

    useFrame(({ camera }, frameDelta) => {
        const delta = Math.max(0, Math.min(frameDelta, 0.05))
        const shown = display.current
        const wallTime = Date.now()
        const now = performance.now()
        let livePose = museumVisitorPoseAt(visitor, now)
        let passage = visitor.passage
        let arrival = visitor.arrival
        if (visitor.paintingId && (active || demoStartedAt.current != null)) {
            demoStartedAt.current ??= wallTime
            const elapsed = (wallTime - demoStartedAt.current) % PORTAL_DEMO_CYCLE_MS
            const cycleStart = wallTime - elapsed
            if (elapsed >= PORTAL_DEMO_RETURN_MS) {
                const turn = THREE.MathUtils.smoothstep(elapsed, PORTAL_DEMO_TURN_MS, PORTAL_DEMO_CYCLE_MS)
                livePose = { ...visitor.pose, yaw: visitor.pose.yaw + Math.PI * (1 - turn) }
                arrival = { paintingId: visitor.paintingId, pose: livePose, startedAt: cycleStart + PORTAL_DEMO_RETURN_MS }
            } else if (elapsed >= PORTAL_DEMO_WAIT_MS) {
                passage = { paintingId: visitor.paintingId, pose: visitor.pose, startedAt: cycleStart + PORTAL_DEMO_WAIT_MS }
            }
        }
        const crossing = passage?.pose.space === space ? passage : null
        const departureProgress = crossing ? Math.max(0, (wallTime - crossing.startedAt) / MUSEUM_VISITOR_PASSAGE_MS) : null
        const arrivalProgress = arrival?.pose.space === space ? Math.max(0, (wallTime - arrival.startedAt) / MUSEUM_VISITOR_ARRIVAL_MS) : 1
        const arriving = !crossing && !reducedMotion && arrivalProgress < 1
        const painting = crossing && departureProgress < 1
            ? findMuseumPassagePainting(world, crossing.paintingId)
            : arriving ? findMuseumPassagePainting(world, arrival.paintingId) : null
        const swallowed = crossing && (departureProgress >= (reducedMotion ? 0.35 : 1) || !painting)
        const pose = travelling || swallowed ? null : crossing?.pose ?? livePose
        const previousX = shown.x
        const previousZ = shown.z
        const sameRoom = shown.space === pose?.space
        // (All of a long frame: it is the pose's own time that has passed.)
        advanceMuseumVisitorDisplay(shown, pose, world, space, Math.max(0, frameDelta), viewer.current)
        let warp = null
        if (shown.space && painting && !reducedMotion) {
            warp = crossing ? museumVisitorPassageFrame(crossing.pose, painting, departureProgress)
                : museumVisitorArrivalFrame(shown, painting, arrivalProgress)
        }
        // Third person draws from behind the shoulder: hide and level from there.
        const drawnFrom = view?.current?.active && view.current.camera ? view.current.camera : camera
        // (Behind the shoulder the rig knows best, but for a passage: museumThirdPerson.)
        if (self) shown.visible = Boolean(shown.space && self.current?.active && (self.current.passage ? self.current.selfVisible : self.current.bodyShown ?? self.current.selfVisible))
        else updateMuseumVisitorVisibility(shown, drawnFrom.position, warp ?? shown)
        const actor = actorRef.current
        closeBy.current = Boolean(shown.space) && Math.hypot(shown.x - camera.position.x, shown.z - camera.position.z) < CLOSE_BY
        root.current.visible = Boolean(shown.visible && actor)
        if (self) museumRiderView.selfShown = root.current.visible
        const presence = visitorPresence(visitor, now)
        // A fading visitor is no longer in anyone's way.
        root.current.userData.inSpace = Boolean(actor && shown.space && !crossing && !(arriving && warp) && visitor.fadingSince == null)
        root.current.userData.passageProgress = crossing && !swallowed ? departureProgress : null
        root.current.userData.arrivalProgress = arriving && warp ? arrivalProgress : null
        root.current.userData.portalId = warp ? painting.id : null
        root.current.userData.emote = null
        root.current.userData.radius = MUSEUM_VISITOR_RADIUS
        ripple.current.visible = Boolean(warp && warp.glow > 0.01)
        if (!warp && presence < 1 && shown.space) {
            // A soft ring on the floor while the body shrinks away or grows in.
            if (presence > 0) requestFrames(2)
            ripple.current.visible = presence > 0
            ripple.current.position.set(shown.x, 0.02, shown.z)
            ripple.current.rotation.set(-Math.PI / 2, 0, 0)
            ripple.current.scale.setScalar(0.45 + (1 - presence) * 0.5)
            rippleMaterial.current.opacity = 0.55 * Math.sin(presence * Math.PI)
        }
        if (warp) {
            const [x, y, z] = painting.position
            const [nx, , nz] = painting.normal
            ripple.current.position.set(x + nx * 0.10, y, z + nz * 0.10)
            ripple.current.rotation.set(0, painting.rotationY, 0)
            ripple.current.scale.set(warp.ripple * 1.2, warp.ripple * 0.76, 1)
            rippleMaterial.current.opacity = warp.glow
        }
        // (The player's own patches are nobody else's to put away.)
        if (self) lod.current?.shadows.finish()
        if (!shown.space || !actor) return

        // Keep the collider at the rendered position even when two arrivals
        // briefly overlap and the body is hidden from the first-person camera.
        root.current.userData.poseAt = now
        root.current.position.set(warp?.x ?? shown.x, warp?.y ?? 0, warp?.z ?? shown.z)
        root.current.rotation.set(warp?.pitch ?? 0, warp?.yaw ?? shown.yaw, warp?.roll ?? 0, 'YXZ')
        root.current.scale.set(warp?.width ?? 1, warp?.height ?? 1, warp?.length ?? 1)
        if (presence < 1) root.current.scale.multiplyScalar(Math.max(0.001, presence))
        const riding = Boolean(shown.wheelchair)

        // Level of detail: cull against a generous sphere (the skinned meshes
        // themselves skip three's culling) and sample distant skeletons less.
        const detail = lodDetail.current ??= { owed: 0, sampled: false, slot: museumAvatarSeed(visitor.id) % 8,
            sphere: new THREE.Sphere(), entry: { id: visitor.id, distance: 0, inView: true, pinned: false } }
        const crowd = lod.current ??= createCrowdLod()
        if (crowd.frustumFrame !== crowd.frame) {
            drawnFrom.updateMatrixWorld()
            crowd.frustum.setFromProjectionMatrix(crowd.matrix.multiplyMatrices(drawnFrom.projectionMatrix, drawnFrom.matrixWorldInverse))
            crowd.frustumFrame = crowd.frame
        }
        const { x: rootX, y: rootY, z: rootZ } = root.current.position
        const entry = detail.entry
        entry.distance = Math.hypot(rootX - drawnFrom.position.x, rootZ - drawnFrom.position.z)
        entry.inView = museumVisitorInView(crowd.frustum, detail.sphere, rootX, rootY, rootZ,
            Math.max(root.current.scale.x, root.current.scale.y, root.current.scale.z))
        entry.pinned = Boolean(warp) || visitor.id === 'avatar-preview' || Boolean(self)
        crowd.entries.set(visitor.id, entry)
        const tier = entry.pinned || !crowd.enabled ? 'full' : entry.inView ? crowd.plan.get(visitor.id) ?? 'full' : 'culled'
        detail.afar = !entry.pinned && entry.distance > SOFT_HAIR - (detail.afar ? .8 : 0)
        const level = crowd.enabled ? museumCrowdDetail(tier, entry.distance, crowd.profile) : { secondary: true, contactShadows: true }
        body.current.visible = tier !== 'culled'
        root.current.userData.lod = tier
        detail.owed += delta
        const sample = !detail.sampled || museumCrowdUpdateDue(tier, crowd.frame, detail.slot, crowd.profile)
        // Unseen, or between two samples further off, the whole of the body stays as it is.
        actor.rest(tier === 'culled' || (!sample && tier !== 'full'))
        const emote = !warp ? museumEmoteAt(pose?.emote, wallTime) : null
        const currentContacts = contacts.current?.world === world ? contacts.current : null
        const footprint = actor.emoteFootprint
        const collisionWorld = (emote || footprint) && riding ? museumWheelchairCollisionLayout(world, chairs, shown.wheelchair.id)
            : currentContacts?.collisionWorld ?? world
        // Same footprint test as the dancer's own page, so a move that started
        // plays here too; neighbours never stop it, and the Griddy travels freely.
        const fits = item => item.speed || museumEmoteFits(collisionWorld, shown, item, riding, shown.yaw)
        const playing = emote && fits(emote.emote) ? emote : null
        const jump = jumpReplay.current ??= createMuseumJumpReplay()
        if (warp || riding || shown.seat) resetMuseumJumpReplay(jump, shown.height)
        else if (self) Object.assign(jump, { height: shown.height, airborne: shown.height > 0, windup: livePose?.windup ?? 0 })
        else advanceMuseumJumpReplay(jump, shown.height, delta)
        const canBlendEmote = footprint && sameRoom && !warp && jump.height < .025 && !jump.windup && fits(footprint)
        root.current.userData.wheelchair = shown.wheelchair
        root.current.userData.avatar = avatar.id
        root.current.userData.emote = playing ? pose.emote : null
        // A fading rider leaves the chair behind, parked where they were.
        // The player's own chair is the real one, already in the scene.
        chair.current.visible = riding && visitor.fadingSince == null && !self
        chairRest.current ??= restMuseumObject(chair.current)
        chairRest.current.rest(!chair.current.visible)
        chairThrust.current = chair.current.visible && !warp ? museumWheelchairThrust(shown.speed ?? 0) : 0
        if (riding) {
            const turn = museumWheelTurnOffset(shown.wheelchair.turnAngle ?? 0)
            leftWheel.current.rotation.z = shown.wheelchair.wheelAngle + turn
            rightWheel.current.rotation.z = shown.wheelchair.wheelAngle - turn
        }

        const under = footing.current
        const stands = warp || shown.seat ? 0 : floor(shown.x, shown.z)
        under.ground = sameRoom && !warp ? THREE.MathUtils.damp(under.ground, stands, 11, delta) : stands
        under.vx = sameRoom && delta > 0 ? THREE.MathUtils.damp(under.vx, (shown.x - previousX) / delta, 9, delta) : 0
        body.current.position.y = warp ? 0 : jump.height + under.ground
        body.current.userData.ground = under.ground
        chair.current.position.y = under.ground
        const reach = !warp ? 0 : crossing ? departureProgress : Math.sin(arrivalProgress * Math.PI) * 0.72
        let motionX = 0
        let motionZ = 0
        if (playing?.emote.speed && sameRoom && delta > 0) {
            const dx = (shown.x - previousX) / delta
            const dz = (shown.z - previousZ) / delta
            const cos = Math.cos(shown.yaw)
            const sin = Math.sin(shown.yaw)
            // Visitor models face the opposite way in their own rig space.
            motionX = -cos * dx + sin * dz
            motionZ = -sin * dx - cos * dz
        }
        // On a bench: others bump into the legs, not the shared cushion.
        const benchSeat = !warp && shown.seat ? museumBenchSeat(world, shown.seat) : null
        root.current.userData.seatCentre = benchSeat ? museumBenchSitterCentre(benchSeat) : null
        // The picture they stand before, looked up a few times a second.
        const looking = shown.speed < 0.35 && !riding && !warp && level.secondary
        if (!looking) detail.art = null
        else if (now > (detail.artAt ?? 0)) {
            detail.artAt = now + 400
            detail.art = museumArtInView(world, shown.x, shown.z, shown.yaw)
        }
        // Before a picture long enough to do something about it. (Somebody who was
        // there already when this page first saw them has been there long enough.)
        if (shown.speed > 0.2 || !detail.art) detail.stoodSince = detail.sampled ? now : -Infinity
        const viewing = detail.viewing ??= createMuseumViewing()
        const friend = detail.art && museumCompanion(self ? 'player' : visitor.id, world, shown.x, shown.z, MUSEUM_VIEWING.beside, now)
        const act = viewing.update(museumAvatarSeed(self ? ownName.id ?? visitor.id : visitor.id), wallTime,
            detail.art && !playing ? (now - (detail.stoodSince ?? -Infinity)) / 1000 : 0, Boolean(friend))
        // Those beside them look where they point.
        const showing = act.act === 'point' && act.seconds > 0.6 && act.seconds < 4.6 ? 'show' : null
        if (self) ownName.showing = showing && detail.art
        // Everybody can see everybody else; the player's own report comes from the room (below).
        if (!self && !warp && visitor.fadingSince == null) {
            reportMuseumCompany(visitor.id, world, 'visitor', shown.x, jump.height + (body.current.userData.eyeHeight ?? 1.6), shown.z,
                shown.yaw, shown.speed, playing?.emote.id ?? showing, now, detail.art ?? null)
        }
        // Down to the cat, if theirs is the hand it purrs under.
        detail.stroking = level.secondary && shown.speed < .25 && !riding && !warp && !benchSeat ? museumStroking(self ? 'player' : visitor.id, world, shown.x, shown.z, now) : null
        const place = about.current
        place.world = world
        place.x = shown.x
        place.z = shown.z
        place.yaw = shown.yaw
        // Those a little further off turn their heads too; only the small bones of the face are saved for close by.
        place.idle = (level.secondary || tier === 'mid') && !warp && !jump.airborne && shown.speed < 2.6 && !reducedMotion
        place.strolling = shown.speed > 0.6 && !riding
        place.wall = wallTime
        place.now = now
        // Hemmed in, looked into a few times a second (they or somebody else may have moved).
        if (riding || benchSeat) detail.tight = false
        else if (sample && now > (detail.tightAt ?? 0)) {
            detail.tightAt = now + 120
            detail.tight = !isMuseumVisitorPositionWalkable(collisionWorld, shown.x, shown.z, 0.60) || besideAnother(currentContacts?.positions, visitor.id, viewer.current, shown)
        }
        const made = sample ? company.update(Math.min(detail.owed, 0.1), place) : null
        if (made && act.act === 'point' && friend && place.idle) showMuseumFriend(made, friend, act.seconds)
        if (sample) body.current.userData.eyeHeight = actor.update(Math.min(detail.owed, 0.1), { secondary: level.secondary, distant: tier === 'mid', afar: detail.afar, act, stroking: detail.stroking, friend, cold, groundAt: floor, ground: under.ground,
            curtain: level.secondary && !warp ? museumCurtainAhead(world, shown.x, shown.z, under.vx, now, Boolean(self)) : Infinity, brush: self ? 0.7 : 1,
            speed: shown.speed, motionX, motionZ, riding, reach, portal: Boolean(warp), airborne: jump.airborne, height: jump.height, windup: jump.windup, reducedMotion,
            crouch: warp ? 0 : shown.crouch ?? 0, bench: benchSeat ? { seatY: benchSeat.seatY } : null,
            emote: playing, canBlendEmote, company: made, art: detail.art, tightSpace: detail.tight,
        })
        if (sample) {
            detail.owed = 0
            detail.sampled = true
            // Landed feet wait for the room's footstep mixer, which voices the nearest walkers.
            // The player's own steps already play from the controller.
            if (actor.footfalls.length && !self) {
                const footfalls = root.current.userData.footfalls ??= []
                footfalls.push(...actor.footfalls)
                root.current.userData.stepping = { at: now, speed: shown.speed, crouch: actor.crouchWeight }
            }
        }
        // Dancing visitors keep their walking body: others may step close.
        root.current.userData.radius = riding ? MUSEUM_WHEELCHAIR.radius : MUSEUM_VISITOR_RADIUS
        body.current.userData.blink = actor.face.blink
        body.current.userData.hair = actor.hair
        body.current.userData.locomotion = actor.locomotion
        const { shadows } = crowd
        if (root.current.visible && tier !== 'culled' && !(warp?.y >= 0.045)) {
            const { position, scale } = root.current
            shadows.add(position.x, position.y + .012 + under.ground, position.z, BODY_SHADOW[0] * (riding ? 1.56 : 1) * scale.x,
                BODY_SHADOW[1] * (riding ? 1.75 / .86 : 1) * scale.z, root.current.rotation.y, BODY_SHADOW[2])
        }
        if (root.current.visible && !warp && level.contactShadows) {
            const floorY = root.current.position.y + under.ground
            const movedX = root.current.position.x - (detail.drawnX ?? root.current.position.x)
            const movedZ = root.current.position.z - (detail.drawnZ ?? root.current.position.z)
            for (let index = 0; index < actor.contacts.length; index += 1) {
                // Where it was drawn last, carried along with the body since.
                const { elements } = actor.contacts[index].matrixWorld
                const height = Math.max(0, elements[13] - floorY)
                const strength = 1 - THREE.MathUtils.smoothstep(height, .02, CONTACT_REACH[index])
                const size = CONTACT_SIZES[index] * (1 + .6 * height / CONTACT_REACH[index])
                if (strength > .01) shadows.add(elements[12] + movedX, floorY + .013 + index * .0004, elements[14] + movedZ, size, size, 0, CONTACT_DARKNESS[index] * strength * (riding ? .55 : 1))
            }
        }
        if (self) {
            if (!shadows.mesh.parent) root.current.parent.add(shadows.mesh)
            shadows.finish()
        }
        detail.drawnX = root.current.position.x
        detail.drawnZ = root.current.position.z
        body.current.userData.idle = actor.idle
        if (visitor.id === 'avatar-preview' && (playing || shown.crouch) && now - measuredAt.current > 145) {
            measuredAt.current = now
            body.current.userData.emoteBounds = actor.measure(shown)
        } else if (!playing && !shown.crouch) body.current.userData.emoteBounds = null
    })

    return (
        <group name={visitor.id}>
            <mesh ref={ripple} geometry={PORTAL_RIPPLE} visible={false}>
                <meshBasicMaterial ref={setRipple} color="#e7c58e" opacity={0} transparent depthWrite={false}
                    side={THREE.DoubleSide} blending={THREE.AdditiveBlending} toneMapped={false} />
            </mesh>
            <group ref={root} name="visitor-model" visible={false} dispose={null}>
                <primitive object={swatch} />
                <group ref={chair} name="wheelchair" visible={false}>
                    <MuseumWheelchairChassis leftWheel={leftWheel} rightWheel={rightWheel} thrust={chairThrust} />
                </group>
                <group ref={body} name="body">
                    <Suspense fallback={null}>
                        <MuseumVisitorAvatar avatar={avatar} eyeHeight={world.spawn[1]} visitorId={visitor.id}
                            actorRef={actorRef} lightTextures={lightTextures} requestFrames={requestFrames} patience={self ? 0 : undefined} near={closeBy} />
                    </Suspense>
                </group>
            </group>
        </group>
    )
}

export default function MuseumLocalVisitors({ world, chairs, playerPose, playerArrivalRef, visitorCollidersRef, active, trip, reducedMotion, portalDemo, avatarPreview, avatarPreviewSeated, previewEmote, showDemos, demoCrowd, multiplayerUrl, avatarId, statusOverride, onStatus, onVisitors, touchMode, footstepVolume = 0, requestFrames, view = null }) {
    useOneShaderPage()
    const [visitors, setVisitors] = useState([])
    const [present, setPresent] = useState(0)
    const [expecting, setExpecting] = useState(false)
    // Never before the walk has begun: the start screen waits for nobody's shaders.
    const [begun, setBegun] = useState(false)
    if (active && !begun) setBegun(true)
    const connection = useRef(null)
    const group = useRef(null)
    const audio = useRef(null)
    const viewer = useRef(null)
    const lastReport = useRef({ time: -Infinity, cameraYaw: 0 })
    const parkingRevision = useRef(0)
    const parkedVersions = useRef(new WeakMap())
    const lod = useRef(null)
    const space = useMemo(() => museumVisitorSpace(world), [world])
    // Visitors only meet when they built the same walls: space plus layout hash.
    const place = useMemo(() => ({ space, layout: museumVisitorLayout(world) }), [space, world])
    const statusListener = useRef(onStatus)
    const following = useRef(null)
    const initialAvatar = useRef(avatarId)
    // The world being walked, for prop news from the room (see museumProps.js).
    const propWorld = useRef(world)
    const demoWorld = useMemo(() => museumWheelchairCollisionLayout(world, chairs), [world, chairs])
    const demos = useMemo(() => demoCrowd != null ? createMuseumDemoCrowd(demoWorld, space, demoCrowd)
        : createDemoVisitors(demoWorld, space), [demoCrowd, demoWorld, space])
    const crossingDemo = useMemo(() => portalDemo ? createPortalDemo(world, space) : null, [portalDemo, world, space])
    const preview = useMemo(() => avatarPreview ? createAvatarPreview(world, space, avatarPreview, avatarPreviewSeated, previewEmote) : null,
        [avatarPreview, avatarPreviewSeated, previewEmote, world, space])
    const travelling = Boolean(trip)
    const roster = useMemo(() => new Map(visitors.map(visitor => [visitor.id, visitor])), [visitors])

    useEffect(() => {
        statusListener.current = onStatus
    }, [onStatus])
    useEffect(() => () => {
        lod.current?.shadows.dispose()
        lod.current = null
    }, [])

    useEffect(() => {
        // Development flags: ?museum-multiplayer=1 (tabs on this machine) or
        // =ws://host/room, and ?museum-net=latency:120,jitter:40,loss:0.03.
        const search = import.meta.env.DEV ? window.location.search : ''
        const target = museumMultiplayerTarget(search)
        const simulate = target?.simulate ?? parseNetworkSimulation(new URLSearchParams(search).get('museum-net'))
        // The room's details ride along with each status: which hosted room,
        // this visitor's id (for join links), and when a resting room reopens.
        const details = () => room && { room: room.room, rooms: room.rooms, invite: room.invite, restingUntil: room.restingUntil }
        const report = status => statusListener.current?.(status, details())
        // A join link (?join=<room>-<visitor id>) in any build.
        const join = parseMuseumJoin(window.location.search)
        let room = null
        let settle = null
        if (statusOverride) {
            // Preview a room state for the status UI without connecting.
            report('connecting')
            if (statusOverride !== 'connecting') settle = window.setTimeout(() => report(statusOverride), 350)
        } else {
            room = openMuseumRoom({ url: target?.url ?? multiplayerUrl ?? 'local', simulate, avatarId: initialAvatar.current,
                onRosterChange: setVisitors, requestFrames, onStatus: report,
                // Others exploring now; older rooms only give every connection.
                onPresence: (count, others) => {
                    setPresent(others ?? Math.max(0, count - 1))
                    // Anybody at all, also one still at their start screen.
                    if (count > 1) setExpecting(true)
                },
                onProp: message => {
                    receiveMuseumProp(propWorld.current, message.prop, message)
                    requestFrames()
                },
                follow: join,
                onFollow: (result) => {
                    // Placed beside the friend once this visitor is in the same world (see useFrame).
                    if (result.found) following.current = { ...result, expires: performance.now() + FOLLOW_TIMEOUT_MS }
                    statusListener.current?.(room?.status ?? result.status, { ...details(), follow: result })
                } })
        }
        const playerAudio = createMuseumEmoteAudio()
        audio.current = playerAudio
        connection.current = room
        if (import.meta.env.DEV) {
            window.__museumRoom = room
            // Lets browser checks test rendered bodies against the same walls
            // and the viewer's own reach.
            window.__museumVisitorColliders = visitorCollidersRef
            window.__museumViewer = viewer
        }
        return () => {
            window.clearTimeout(settle)
            room?.close()
            playerAudio.dispose()
            visitorCollidersRef.current = null
            delete document.documentElement.dataset.museumMultiplayer
        }
    }, [requestFrames, visitorCollidersRef, statusOverride, multiplayerUrl])

    useLayoutEffect(() => {
        propWorld.current = world
    }, [world])

    // This visitor's own prop use, told to others in the same world.
    useEffect(() => setMuseumPropRelay((scope, prop, state) => {
        if (scope === propWorld.current) connection.current?.useProp(prop, state)
    }), [])

    useEffect(() => {
        initialAvatar.current = avatarId
        connection.current?.setAvatar(avatarId)
    }, [avatarId])

    useEffect(() => {
        // Before publishing, the roster is empty but the room still reports its head count.
        // `nearby`: others in this very world (the roster), `others`: in any.
        const nearby = visitors.filter(visitor => visitor.fadingSince == null).length
        onVisitors?.({ others: Math.max(nearby, present), nearby })
    }, [visitors, present, onVisitors])

    useEffect(() => {
        if (travelling) {
            visitorCollidersRef.current = null
            if (trip?.phase === 'jump') connection.current?.beginPassage(place, trip.painting.id)
        } else if (!active) connection.current?.idle()
        requestFrames()
    }, [active, travelling, trip, place, requestFrames, showDemos, visitorCollidersRef])

    useEffect(() => {
        if (!active || travelling) audio.current?.update(null)
    }, [active, travelling])

    useFrame((state, frameDelta) => {
        const pose = playerPose.current
        const ownEmote = active && pose?.world === world ? museumEmoteAt(pose.emote) : null
        viewer.current = { x: state.camera.position.x, z: state.camera.position.z,
            radius: pose?.world === world && pose.wheelchair ? MUSEUM_WHEELCHAIR.radius : MUSEUM_VISITOR_RADIUS }
        if (pose?.world === world && !travelling) {
            reportMuseumCompany('player', world, 'player', state.camera.position.x, state.camera.position.y, state.camera.position.z,
                pose.yaw ?? state.camera.rotation.y, pose.speed ?? 0, ownEmote?.emote.id ?? (ownName.showing ? 'show' : null), performance.now(), ownName.showing)
        } else leaveMuseumCompany('player')
        nameMuseumPlayer(connection.current?.id)
        ownName.showing = null
        if (playerArrivalRef.current) {
            const arrival = playerArrivalRef.current
            playerArrivalRef.current = null
            connection.current?.finishPassage(place, arrival.paintingId, arrival)
        }
        const follow = following.current
        if (follow && !travelling) {
            const here = follow.space === space && follow.layout === place.layout
            // Another build of the main gallery, or the album never opened: stay put.
            const unreachable = !here && (!follow.space.startsWith('album:') || performance.now() > follow.expires)
            if (here && !pose?.wheelchair && !pose?.seat) {
                following.current = null
                // Stand beside where the friend is now, if their newer poses have arrived.
                const live = visitors.find(visitor => visitor.id === follow.id && visitor.pose?.space === space)?.pose ?? follow
                const bodies = visitors.filter(visitor => visitor.pose?.space === space && visitor.fadingSince == null)
                    .map(visitor => ({ x: visitor.pose.x, z: visitor.pose.z, radius: visitor.pose.wheelchair ? MUSEUM_WHEELCHAIR.radius : MUSEUM_VISITOR_RADIUS }))
                const spot = museumFollowSpot(museumWheelchairCollisionLayout(world, chairs), live, [...bodies, { x: live.x, z: live.z }])
                if (spot) {
                    state.camera.position.x = spot.x
                    state.camera.position.z = spot.z
                    state.camera.lookAt(live.x, state.camera.position.y, live.z)
                }
                statusListener.current?.(connection.current?.status ?? null, { follow: { ...follow, placed: Boolean(spot) } })
                requestFrames()
            } else if (unreachable) {
                following.current = null
                statusListener.current?.(connection.current?.status ?? null, { follow: { ...follow, placed: false } })
            }
        }
        if (active && pose?.world === world) {
            connection.current?.publish(place, pose)
        }

        const delta = Math.min(frameDelta, 0.05)
        if (active && showDemos && delta > 0) {
            demos.forEach(visitor => visitor.path && stepDemoVisitor(visitor, demoWorld, delta, viewer.current))
        }
        const models = group.current.children.map(holder => ({ id: holder.name, model: holder.getObjectByName('visitor-model') }))
        const riddenChairIds = new Set()
        const seats = connection.current?.wheelchairs
        if (!travelling) {
            // The room owns each chair: whoever it granted is riding, and a
            // released chair stays where its rider parked it.
            for (const chairId of seats?.riders().keys() ?? []) riddenChairIds.add(chairId)
            for (const visitor of visitors) {
                if (visitor.fadingSince != null) continue
                if (visitor.pose?.space === space && visitor.pose.wheelchair) riddenChairIds.add(visitor.pose.wheelchair.id)
            }
            for (const parkedWheelchair of seats?.parked() ?? []) {
                const local = chairs.find(chair => chair.id === parkedWheelchair.id)
                if (!local || parkedWheelchair.seq <= (parkedVersions.current.get(local) ?? 0)) continue
                const ownPose = pose?.world === world ? pose : null
                const { x, z, yaw, wheelAngle, turnAngle } = parkedWheelchair
                const { radius } = MUSEUM_WHEELCHAIR
                // Not onto the player: it lands once they step away.
                if (ownPose?.wheelchair?.id !== local.id && Math.hypot(x - viewer.current.x, z - viewer.current.z) < radius + viewer.current.radius) continue
                parkedVersions.current.set(local, parkedWheelchair.seq)
                if (ownPose?.wheelchair?.id === local.id) continue
                if (Math.hypot(x - local.position[0], z - local.position[2]) < 0.001 && Math.abs(yaw - local.rotationY) < 0.001) continue
                if (!isMuseumWheelchairPositionWalkable(museumWheelchairCollisionLayout(world, chairs, local.id), x, z)) continue
                local.position[0] = x
                local.position[2] = z
                local.rotationY = yaw
                local.wheelAngle = wheelAngle
                local.turnAngle = turnAngle
                parkingRevision.current += 1
            }
        }
        const self = connection.current?.id ?? ''
        ownName.id = self || null
        visitorCollidersRef.current = travelling ? null : {
            world,
            collisionWorld: museumWheelchairCollisionLayout(world, chairs.filter(chair => !riddenChairIds.has(chair.id)
                && chair.id !== pose?.wheelchair?.id)),
            riddenChairIds,
            wheelchairs: seats ?? null,
            parkingRevision: parkingRevision.current,
            positions: models.filter(({ model }) => model.userData.inSpace).map(({ id, model }) => {
                const latest = roster.get(id)?.pose
                return {
                    id,
                    // Read live: the player moves before the bodies do each
                    // frame, so a copy here would be a frame behind the drawing.
                    get x() { return model.userData.seatCentre?.x ?? model.position.x },
                    get z() { return model.userData.seatCentre?.z ?? model.position.z },
                    get radius() { return model.userData.radius },
                    // A bench seat this visitor is on (others cannot sit there).
                    seat: latest?.space === space ? latest.seat ?? null : null,
                    // Where this visitor really is, for museumVisitorSeparation.
                    latest: latest?.space === space ? { x: latest.x, z: latest.z,
                        radius: latest.wheelchair ? MUSEUM_WHEELCHAIR.radius : MUSEUM_VISITOR_RADIUS } : null,
                    order: id < self ? 1 : -1,
                }
            }),
        }
        let audible = museumEmoteEffect(ownEmote?.emote) ? { emote: ownEmote.emote, startedAt: pose.emote.startedAt, volume: .58 } : null
        if (active && !travelling) {
            if (!audible) {
                let nearest = 6
                for (const { model } of models) {
                    const playing = museumEmoteAt(model.userData.emote)
                    if (!museumEmoteEffect(playing?.emote)) continue
                    const distance = Math.hypot(model.position.x - viewer.current.x, model.position.z - viewer.current.z)
                    if (distance >= nearest) continue
                    nearest = distance
                    audible = { emote: playing.emote, startedAt: model.userData.emote.startedAt,
                        volume: .55 * (1 - distance / 6) ** 2 }
                }
            }
            audio.current?.update(audible)
        } else audio.current?.update(null)
        playVisitorFootsteps(models, active && !travelling && footstepVolume > 0 ? museumFootstepAudio() : null,
            state.camera, world, footstepVolume, performance.now())

        // Plan detail levels for the next frame from where everyone stood in this one.
        const crowd = lod.current ??= createCrowdLod()
        crowd.profile = museumCrowdLodProfile(touchMode)
        crowd.plan = planMuseumCrowdLod(crowd.entries.values(), crowd.profile, crowd.plan)
        crowd.frame += 1
        if (!crowd.shadows.mesh.parent) group.current.parent?.add(crowd.shadows.mesh)
        crowd.shadows.finish()

        // Keep the development diagnostics observable without logging frames or
        // asking React to rerender the scene with each position packet.
        const now = performance.now()
        const trace = import.meta.env.DEV ? window.__museumNetTrace : null
        if (Array.isArray(trace) && trace.length < 20000) {
            for (const { id, model } of models) {
                // Stamped with the moment the pose is for: a late frame is not a jump.
                if (model.visible) trace.push({ t: model.userData.poseAt ?? now, id, x: model.position.x, z: model.position.z })
            }
        }
        const cameraYaw = state.camera.rotation.y
        const riderTurned = pose?.wheelchair && cameraYaw !== lastReport.current.cameraYaw
        if (!riderTurned && now - lastReport.current.time < 100) return
        lastReport.current = { time: now, cameraYaw }
        document.documentElement.dataset.museumMultiplayer = JSON.stringify({
            space,
            layout: place.layout,
            connection: connection.current?.status ?? null,
            self: connection.current?.id ?? null,
            travelling,
            player: state.camera.position.toArray(),
            cameraYaw,
            height: active && pose?.world === world ? pose.height : 0,
            wheelchair: pose?.world === world ? pose.wheelchair : null,
            emote: ownEmote?.emote.id ?? null,
            emoteStartedAt: ownEmote ? pose.emote.startedAt : null,
            parkedChairs: chairs.filter(chair => !riddenChairIds.has(chair.id) && chair.id !== pose?.wheelchair?.id)
                .map(chair => ({ id: chair.id, x: chair.position[0], z: chair.position[2] })),
            visitors: models.map(({ id, model }) => {
                const body = model.getObjectByName('body')
                return { id, visible: model.visible, lod: model.userData.lod ?? null, x: model.position.x, z: model.position.z,
                    yaw: model.rotation.y, height: body.position.y - (body.userData.ground ?? 0),
                    eyeHeight: body.position.y - (body.userData.ground ?? 0) + (body.userData.eyeHeight ?? 0),
                    avatar: model.userData.avatar, blink: body.userData.blink, idle: body.userData.idle,
                    emote: model.userData.emote?.id ?? null, emoteStartedAt: model.userData.emote?.startedAt ?? null,
                    radius: model.userData.radius,
                    emoteBounds: body.userData.emoteBounds,
                    passageProgress: model.userData.passageProgress, arrivalProgress: model.userData.arrivalProgress,
                    portalId: model.userData.portalId, scale: model.scale.toArray(),
                    wheelchair: model.userData.inSpace ? model.userData.wheelchair : null }
            }),
        })
    })

    return <><group ref={group}>
        {[...(preview ? [preview] : crossingDemo ? [crossingDemo] : showDemos ? demos : []), ...visitors].map(visitor => (
            <VisitorModel key={visitor.id} visitor={visitor} world={world} chairs={chairs} space={space} active={active} travelling={travelling}
                reducedMotion={reducedMotion} viewer={viewer} contacts={visitorCollidersRef} lod={lod} lightTextures={Boolean(touchMode)}
                requestFrames={requestFrames} view={view} />
        ))}
    </group>
    {begun && expecting && <Suspense fallback={null}>
        <MuseumVisitorRehearsal eyeHeight={world.spawn[1]} lightTextures={Boolean(touchMode)} requestFrames={requestFrames} />
    </Suspense>}</>
}

// The player's own avatar, for the third-person view. It is drawn from the
// controller's pose straight away (no network timeline), in every build.
export function MuseumSelfAvatar({ world, chairs, pose, view, avatarId, reducedMotion, lightTextures, requestFrames }) {
    const space = useMemo(() => museumVisitorSpace(world), [world])
    const avatar = MUSEUM_AVATARS.find(option => option.id === avatarId) ?? MUSEUM_AVATARS[0]
    const visitor = useMemo(() => ({
        id: 'self',
        avatar,
        get pose() {
            const own = pose.current
            if (!own || own.world !== world) {
                // Stepping out of a portal into this world, seen from behind (museumPassageView).
                const out = view?.current?.passage?.arrival
                return out ? { x: out.x, z: out.z, yaw: out.yaw, height: 0, speed: 0, space } : null
            }
            const { world: _world, parkedWheelchair: _parked, ...fields } = own
            return { ...fields, space }
        },
        // A painting passage seen from behind: the same walk in and out others see.
        get passage() {
            const passage = view?.current?.passage
            const own = passage?.phase === 'jump' ? this.pose : null
            return own ? { paintingId: passage.paintingId, pose: own, startedAt: Date.now() - passage.progress * MUSEUM_VISITOR_PASSAGE_MS } : null
        },
        get arrival() {
            const passage = view?.current?.passage
            const out = passage?.phase === 'reveal' ? passage.arrival : null
            return out ? { paintingId: out.paintingId, pose: this.pose, startedAt: Date.now() - passage.progress * MUSEUM_VISITOR_ARRIVAL_MS } : null
        },
    }), [avatar, pose, space, view, world])
    const none = useRef(null)
    const lod = useRef(null)
    useEffect(() => () => {
        lod.current?.shadows.dispose()
        lod.current = null
    }, [])
    // After the controller has placed the view, before the frame is drawn (MuseumViewRenderer is 1).
    const rig = useMemo(() => createMuseumThirdPersonRig(), [])
    useFrame(({ camera }, delta) => {
        const behind = view?.current
        if (behind && rig.update(behind, camera.position, Math.min(delta, 0.1))) requestFrames(2)
    }, 0.5)
    // Shown whenever the view is behind the shoulder, through a passage too.
    return <VisitorModel visitor={visitor} world={world} chairs={chairs} space={space} active travelling={false}
        reducedMotion={reducedMotion} viewer={none} contacts={none} lod={lod} lightTextures={lightTextures}
        requestFrames={requestFrames} self={view} view={view} />
}
