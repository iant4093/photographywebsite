import { isAlbumPositionWalkable, moveInAlbumWing } from './museumAlbumWing'
import { isMuseumPositionWalkable, moveMuseumPosition, MUSEUM_DIMENSIONS, museumVaultHeightAt } from './museumLayout'
import { museumBenchSeat } from './museumBenches'
import { MUSEUM_WHEELCHAIR } from './museumWheelchairs'

export const MUSEUM_VISITOR_RADIUS = 0.35

export function isMuseumVisitorPositionWalkable(world, x, z, radius = MUSEUM_VISITOR_RADIUS) {
    const isWalkable = world.bays ? isAlbumPositionWalkable : isMuseumPositionWalkable
    return Number.isFinite(x) && Number.isFinite(z) && isWalkable(world, x, z, radius)
}

function wheelchairCollisionWorld(world) {
    return { ...world, roundObstacleCorners: true }
}

export function isMuseumWheelchairPositionWalkable(world, x, z) {
    return isMuseumVisitorPositionWalkable(wheelchairCollisionWorld(world), x, z, MUSEUM_WHEELCHAIR.radius)
}

// The emote's measured reach (MUSEUM_EMOTE_SECTORS wedges around the body,
// wedge 0 straight ahead, turning left) has to clear walls and props in the
// direction the visitor faces. Each wedge is checked along its ray with small
// probes, so a wave works with your back to a wall and a point works facing
// across the room. Other visitors may stand close: bodies never block an emote.
const REACH_PROBE = 0.18

export function museumEmoteFits(world, position, emote, riding = false, yaw = 0) {
    if (riding && emote.seated !== true) return false
    const body = riding ? MUSEUM_WHEELCHAIR.radius : MUSEUM_VISITOR_RADIUS
    const reach = riding ? [] : emote.reach ?? []
    const farthest = Math.max(body, ...reach)
    const inGalleryRoom = !world.bays && world.rooms.some(room =>
        Math.abs(position.x - room.centerX) <= room.depth / 2
        && Math.abs(position.z - room.centerZ) <= room.width / 2)
    const ceiling = world.bays ? world.height : inGalleryRoom ? MUSEUM_DIMENSIONS.roomCeilingY
        : museumVaultHeightAt(Math.abs(position.x) + farthest)
    if (emote.height > ceiling) return false
    const walkable = riding
        ? isMuseumWheelchairPositionWalkable(world, position.x, position.z)
        : isMuseumVisitorPositionWalkable(world, position.x, position.z, body)
    if (!walkable) return false
    const wedge = 2 * Math.PI / Math.max(1, reach.length)
    // A probe covers its whole wedge: wider the farther out it sits.
    const spread = Math.tan(wedge / 2)
    return reach.every((distance, index) => {
        if (distance <= body) return true
        const angle = yaw + index * wedge
        const dx = -Math.sin(angle)
        const dz = -Math.cos(angle)
        // Probes reach from the body's edge out to the measured tip.
        let along = body
        for (;;) {
            const radius = Math.max(REACH_PROBE, Math.min(along, distance) * spread)
            const centre = Math.min(along + radius, distance - radius)
            if (!isMuseumVisitorPositionWalkable(world, position.x + dx * centre, position.z + dz * centre, radius)) return false
            if (centre + radius >= distance - 1e-6) return true
            along = centre + radius
        }
    })
}

function clearsVisitorBodies(fromX, fromZ, toX, toZ, radius, visitors) {
    const dx = toX - fromX
    const dz = toZ - fromZ
    const stepSquared = dx * dx + dz * dz
    return visitors.every((visitor) => {
        const offsetX = fromX - visitor.x
        const offsetZ = fromZ - visitor.z
        const approach = offsetX * dx + offsetZ * dz
        // Shared arrival points can overlap. Permit motion away from an
        // overlap, and prevent a step from taking the player further into it.
        if (approach >= 0) return true
        const closest = Math.min(1, -approach / stepSquared)
        const x = offsetX + dx * closest
        const z = offsetZ + dz * closest
        const separation = radius + (visitor.radius ?? MUSEUM_VISITOR_RADIUS)
        return x * x + z * z >= separation * separation
    })
}

// A player can end up overlapping a parked wheelchair without walking into it:
// arriving through a portal or reloading onto a spot where someone else has
// just parked one. Stepping against the chair there finds no clear direction
// and freezes the player, so ignore parked chairs (keeping walls and fixed
// furniture) until the player is clear of them.
export function museumMovementWorld(withChairs, withoutChairs, position, riding = false) {
    const clear = (world) => riding
        ? isMuseumWheelchairPositionWalkable(world, position.x, position.z)
        : isMuseumVisitorPositionWalkable(world, position.x, position.z)
    return withChairs !== withoutChairs && !clear(withChairs) && clear(withoutChairs) ? withoutChairs : withChairs
}

// Doorway funnel. Pushing straight into the edge of an opening (an album
// arch, a gallery doorway, a prop) would otherwise stop dead until the
// visitor steers, which a wide wheelchair that cannot sidestep feels most.
// When forward motion is mostly blocked, look sideways for the nearest spot
// where the way ahead is open and slide toward it, at most `slip` of the
// forward speed. A flat wall has no such spot, so it still stops you.
export const MUSEUM_DOORWAY_FUNNEL = Object.freeze({ reach: 1.2, probe: 0.05, slip: 0.7, blocked: 0.25, stair: 0.03 })

export function moveMuseumVisitor(world, position, delta, radius = MUSEUM_VISITOR_RADIUS, passableRoomIds = null, visitors = null) {
    const canStep = visitors?.length
        ? (fromX, fromZ, toX, toZ) => clearsVisitorBodies(fromX, fromZ, toX, toZ, radius, visitors)
        : null
    const move = (from, step) => world.bays
        ? moveInAlbumWing(world, from, step, radius, canStep)
        : moveMuseumPosition(world, from, step, radius, passableRoomIds, canStep)
    const next = move(position, delta)
    const length = Math.hypot(delta.x, delta.z)
    if (length < 1e-5) return next
    const forwardX = delta.x / length
    const forwardZ = delta.z / length
    const progress = (next.x - position.x) * forwardX + (next.z - position.z) * forwardZ
    if (progress >= length * MUSEUM_DOORWAY_FUNNEL.blocked) return next
    const walkable = (x, z) => isMuseumVisitorPositionWalkable(world, x, z, radius)
    // Held by something the floor plan does not hold (a closed curtain,
    // another visitor): do not slide along it.
    if (walkable(position.x + forwardX * length, position.z + forwardZ * length)) return next
    const { reach, probe, slip } = MUSEUM_DOORWAY_FUNNEL
    let best = null
    for (const side of [1, -1]) {
        const sideX = -forwardZ * side
        const sideZ = forwardX * side
        for (let offset = probe; offset <= reach + 1e-9; offset += probe) {
            const x = position.x + sideX * offset
            const z = position.z + sideZ * offset
            // The way across must be clear; stop looking on this side at a wall.
            if (!walkable(x, z)) break
            if (walkable(x + forwardX * length, z + forwardZ * length)) {
                if (!best || offset < best.offset) best = { offset, sideX, sideZ }
                break
            }
        }
    }
    if (!best) return next
    const slide = Math.min(length * slip, best.offset)
    // Slide and keep pushing ahead in the same frame. Sliding alone lets the
    // next frame's plain step undo part of it (a face turned slightly off
    // square), and the two alternate into a visible shudder. One diagonal
    // step would scrape along the face instead, and a whole slide then a
    // whole push cuts the corner of the path on a long frame, so the frame
    // is taken in short stair steps. Together they are no faster than the
    // push itself.
    const ahead = Math.sqrt(Math.max(0, length * length - slide * slide)) / length
    const stairs = Math.max(1, Math.ceil(length / MUSEUM_DOORWAY_FUNNEL.stair))
    let slid = position
    for (let stair = 0; stair < stairs; stair += 1) {
        slid = move(slid, { x: best.sideX * slide / stairs, z: best.sideZ * slide / stairs })
        slid = move(slid, { x: delta.x * ahead / stairs, z: delta.z * ahead / stairs })
    }
    return Math.hypot(slid.x - position.x, slid.z - position.z) > 1e-6 ? slid : next
}

// Each page renders the other a few hundred ms late, so two players who walk
// into each other both stop against an old image and can end up overlapping
// where they really are. Each side eases itself out of the other's newest
// reported body ({ x, z, radius } in `latest`) at its overlap per second, at
// most 1 m/s. The other page does the same, so they part symmetrically and
// both settle on the same resting spots.
export const MUSEUM_VISITOR_SEPARATION = Object.freeze({ rate: 1, maxSpeed: 1, slack: 0.01 })

export function museumVisitorSeparation(position, radius, visitors, delta) {
    const push = { x: 0, z: 0 }
    for (const visitor of visitors ?? []) {
        const latest = visitor.latest
        if (!latest) continue
        const overlap = radius + latest.radius - Math.hypot(position.x - latest.x, position.z - latest.z)
        if (overlap <= MUSEUM_VISITOR_SEPARATION.slack) continue
        let dx = position.x - latest.x
        let dz = position.z - latest.z
        if (Math.hypot(dx, dz) < 0.001) {
            // Exactly on top of each other (a shared spawn): the pages must
            // pick opposite ways, so `order` (±1 from the two ids) decides.
            dx = visitor.order ?? 1
            dz = 0
        }
        const length = Math.hypot(dx, dz)
        const step = Math.min(overlap * MUSEUM_VISITOR_SEPARATION.rate, MUSEUM_VISITOR_SEPARATION.maxSpeed) * delta
        push.x += dx / length * step
        push.z += dz / length * step
    }
    return push
}

export function rollMuseumWheelchair(world, position, delta, passableRoomIds = null, visitors = null) {
    // Keep unblocked movement along a wall or around a prop's corner.
    return moveMuseumVisitor(wheelchairCollisionWorld(world), position, delta, MUSEUM_WHEELCHAIR.radius, passableRoomIds, visitors)
}

export function museumVisitorSpace(world) {
    if (world.kind === 'photo') return `photo:${world.album.albumId}:${world.print.index}:${world.theme}`
    if (world.bays) return `album:${world.album.albumId}:${world.count}`

    // A reordered catalog can put the same coordinates inside a different room.
    const catalog = JSON.stringify(world.rooms.map(room => [room.id, room.paintings.map(painting => painting.id)]))
    let hash = 2166136261
    for (let index = 0; index < catalog.length; index += 1) {
        hash = Math.imul(hash ^ catalog.charCodeAt(index), 16777619)
    }
    return `museum:${(hash >>> 0).toString(36)}`
}

const LAYOUT_KEYS = new Set(['rooms', 'paintings', 'benches', 'plants', 'displays', 'obstacles', 'bays', 'prints', 'portals',
    'spawn', 'desk', 'dressing', 'lobbyPlants', 'hallPlants', 'stanchions', 'position', 'size', 'normal', 'rotationY',
    'centerX', 'centerZ', 'width', 'depth', 'length', 'front', 'back', 'height', 'count', 'id', 'side', 'isExit'])

function fnv(text, seed) {
    let hash = seed
    for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619)
    return (hash >>> 0).toString(36)
}

// Deterministic fingerprint of the walkable geometry and wall contents a
// client built. Visitors only see each other when it matches, so a stale
// catalog or a different build never puts someone inside another's wall.
export function museumVisitorLayout(world) {
    const parts = []
    const visit = (value) => {
        if (typeof value === 'number') parts.push(Number.isFinite(value) ? String(Math.round(value * 1000)) : 'x')
        else if (typeof value === 'string' || typeof value === 'boolean') parts.push(JSON.stringify(value))
        else if (Array.isArray(value)) {
            parts.push('[')
            value.forEach(visit)
            parts.push(']')
        } else if (value && typeof value === 'object') {
            parts.push('{')
            for (const key of Object.keys(value).sort()) {
                if (!LAYOUT_KEYS.has(key)) continue
                parts.push(key)
                visit(value[key])
            }
            parts.push('}')
        }
    }
    visit(world)
    if (world.bays) parts.push(String(world.album?.albumId))
    const text = parts.join(',')
    return fnv(text, 2166136261) + fnv(text, 0x811c9dc5 ^ 0x5bd1e995)
}

export function museumVisitorAngle(from, to, amount) {
    const angle = to - from
    return from + Math.atan2(Math.sin(angle), Math.cos(angle)) * amount
}

const lerp = (from, to, fraction) => from + (to - from) * fraction

// Snapshot interpolation for remote visitors. Samples carry room-time stamps
// (t) and are rendered a little in the past so there is usually a newer
// sample to blend toward. The playout delay is measured per visitor from how
// late samples arrive (local receive time minus room stamp), so the constant
// difference between the two clocks cancels out and only jitter matters.
export const MUSEUM_VISITOR_INTERPOLATION = Object.freeze({
    wallSlack: 0.01,
    historyMs: 2000,
    maxSamples: 40,
    latenessWindow: 40,
    latenessQuantile: 0.95,
    latenessSettled: 10,
    unsettledMarginMs: 100,
    minIntervalMs: 33,
    // A walker going straight speaks only every 200 ms (poseMaxIntervalMs) and
    // a frame: plan for less and they stop dead five times a second.
    maxIntervalMs: 210,
    // With less than this left to play of a moving visitor, playback slows
    // down as it runs out, so lost packets make them ease up where they were
    // last known to be. (Running on past the news instead took them past any
    // turn they had made, and then back at twice their speed.)
    easeOutMs: 40,
    // The delay grows by as much as that takes, up to this far beyond its target.
    maxStretchMs: 900,
    // Nobody on the move is silent for longer than this: samples further apart
    // have lost some between them. Those may still be on their way (packets
    // overtake each other), so playback eases up before such a hole and waits
    // this long for them, rather than cut the corner and be corrected halfway.
    holeMs: 260,
    holeWaitMs: 150,
    // Playback may run up to 8% fast or slow while the delay adapts, and after
    // a longer wait a little faster per millisecond still to win back.
    delaySlew: 0.08,
    catchUpAfterMs: 40,
    catchUpRate: 0.0008,
    maxCatchUp: 0.3,
    walkFollowSpeed: 8 * 1.35,
    // A late correction (a lost turn the buffered path cut across) glides in
    // at the visitor's own speed plus this much, and a little more per metre
    // still to close (up to a limit: nobody walking breaks into a run for it),
    // rather than snapping in one frame.
    correctionSpeed: 1.2,
    correctionRate: 3,
    maxCorrection: 0.5,
})

export function createMuseumVisitorTimeline() {
    return { samples: [], lateness: [], interval: 100, target: null, delay: null, renderedAt: null, restingAt: null, hole: null }
}

function quantile(values, fraction) {
    const sorted = [...values].sort((a, b) => a - b)
    return sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))]
}

// The last place in the path where samples are missing, { t: the one before, until }.
function holeIn(samples, known, receivedAt) {
    const { holeMs, holeWaitMs } = MUSEUM_VISITOR_INTERPOLATION
    for (let index = samples.length - 1; index > 0; index -= 1) {
        const before = samples[index - 1]
        if (samples[index].t - before.t <= holeMs || (before.pose.speed ?? 0) < 0.05) continue
        return known?.t === before.t ? known : { t: before.t, until: receivedAt + holeWaitMs }
    }
    return null
}

// Adds a sample. `t` is the room-time stamp, `receivedAt` a local monotonic
// time (performance.now()). Returns false for duplicates and stale packets.
// Samples whose age says nothing about the link (a room snapshot) pass
// measure = false. A lost sample recovered from a later packet's history is
// measured by when it arrived, so the delay also covers packet loss.
export function addMuseumVisitorSample(timeline, t, pose, receivedAt, { measure = true } = {}) {
    const config = MUSEUM_VISITOR_INTERPOLATION
    const { samples } = timeline
    const newest = samples.at(-1)
    if (!Number.isFinite(t) || (newest && t < newest.t - config.historyMs) || samples.some(sample => sample.t === t)) return false
    let index = samples.length
    while (index > 0 && samples[index - 1].t > t) index -= 1
    samples.splice(index, 0, { t, pose })
    if (measure && index === samples.length - 1 && index > 0) {
        const gap = t - samples[index - 1].t
        // Heartbeats while standing still are not the motion update rate.
        if (gap >= config.minIntervalMs && gap <= config.maxIntervalMs * 2) {
            // Believed at once when it grows, and only slowly when it shrinks.
            timeline.interval += (Math.min(gap, config.maxIntervalMs) - timeline.interval) * (gap > timeline.interval ? 0.6 : 0.1)
        }
    }
    const latest = samples.at(-1).t
    while (samples.length > config.maxSamples || (samples.length > 2 && samples[1].t < latest - config.historyMs)) samples.shift()
    timeline.hole = holeIn(samples, timeline.hole, receivedAt)
    if (!measure) return true
    timeline.lateness.push(receivedAt - t)
    if (timeline.lateness.length > config.latenessWindow) timeline.lateness.shift()
    // A handful of samples cannot tell the 95th percentile from the luckiest
    // packets, and starting low would extrapolate past turns (then glide back)
    // while the delay slews up. Until then, play out behind the latest one
    // seen plus an allowance for jitter not yet measured.
    const settled = timeline.lateness.length >= config.latenessSettled
    timeline.target = quantile(timeline.lateness, settled ? config.latenessQuantile : 1) + timeline.interval + 10
        + (settled ? 0 : config.unsettledMarginMs)
    return true
}

const chairOf = pose => pose.wheelchair?.id ?? null

function continuous(from, to) {
    if (from.space !== to.space || from.layout !== to.layout || chairOf(from) !== chairOf(to)
        || (from.seat ?? null) !== (to.seat ?? null)) return false
    const seconds = Math.max(0.001, (to.t - from.t) / 1000)
    const limit = to.wheelchair ? MUSEUM_WHEELCHAIR.boostSpeed + 1 : 8
    // Anything faster than a sprint between two samples is a teleport.
    return Math.hypot(to.x - from.x, to.z - from.z) <= limit * 1.5 * seconds + 0.5
}

function blendPoses(from, to, fraction) {
    const pose = { ...to, x: lerp(from.x, to.x, fraction), z: lerp(from.z, to.z, fraction),
        yaw: museumVisitorAngle(from.yaw, to.yaw, fraction), height: lerp(from.height ?? 0, to.height ?? 0, fraction),
        speed: lerp(from.speed ?? 0, to.speed ?? 0, fraction), crouch: lerp(from.crouch ?? 0, to.crouch ?? 0, fraction) }
    if (to.wheelchair && from.wheelchair) {
        pose.wheelchair = { id: to.wheelchair.id,
            wheelAngle: lerp(from.wheelchair.wheelAngle, to.wheelchair.wheelAngle, fraction),
            turnAngle: lerp(from.wheelchair.turnAngle ?? 0, to.wheelchair.turnAngle ?? 0, fraction) }
    }
    if (fraction < 0.5) pose.emote = from.emote
    return pose
}

// How much of the next `go` milliseconds to play with `left` still buffered:
// all of it while there is plenty, and less and less over the last `ease`.
function playable(left, go, ease) {
    if (left <= 0) return 0
    const steady = Math.min(go, Math.max(0, left - ease))
    return steady + Math.min(left, ease) * (1 - Math.exp((steady - go) / ease))
}

// Pose to render at local monotonic time `now`. Visitors without a timeline
// (local demos and previews) render their latest pose directly.
export function museumVisitorPoseAt(visitor, now) {
    const timeline = visitor.timeline
    const samples = timeline?.samples
    if (!samples?.length) return visitor.pose
    const config = MUSEUM_VISITOR_INTERPOLATION
    const newest = samples.at(-1)
    const moving = Math.max(newest.pose.speed ?? 0, samples.at(-2)?.pose.speed ?? 0) >= 0.05
    if (timeline.delay == null || timeline.renderedAt == null) timeline.delay = timeline.target
    else {
        const elapsed = Math.max(0, now - timeline.renderedAt)
        const played = timeline.renderedAt - timeline.delay
        const excess = timeline.delay - timeline.target
        const faster = Math.min(config.maxCatchUp, config.delaySlew + Math.max(0, excess - config.catchUpAfterMs) * config.catchUpRate)
        timeline.delay += Math.max(-elapsed * faster, Math.min(elapsed * config.delaySlew, -excess))
        // A late packet from a visitor who is (or was just) moving, say through
        // a turn: rather than run ahead of the data, ease up towards the end of
        // it. The delay then slews back to its target.
        const go = now - timeline.delay - played
        const { hole } = timeline
        const end = hole && now < hole.until && hole.t >= played ? hole.t : newest.t
        if (moving && timeline.restingAt == null && go > 0) {
            timeline.delay = Math.min(now - played - playable(end - played, go, config.easeOutMs),
                Math.max(timeline.delay, timeline.target + config.maxStretchMs))
        }
    }
    const stretch = (behind) => {
        if (behind > 0) timeline.delay = Math.min(timeline.delay + behind, Math.max(timeline.delay, timeline.target + config.maxStretchMs))
    }
    // Until a sample's lateness is measured there is no delay to adjust.
    if (timeline.delay != null && timeline.restingAt != null && newest.t > timeline.restingAt) {
        // A visitor standing still set off again, and playback had run on past
        // their resting sample while nothing new arrived. Rewind to just before
        // the move began (within the stretch limit) so its start plays out
        // instead of being skipped in one jump.
        const resumed = samples.find(sample => sample.t > timeline.restingAt)
        stretch(now - timeline.delay - Math.max(timeline.restingAt, resumed.t - timeline.interval))
        timeline.restingAt = null
    }
    timeline.restingAt = timeline.delay != null && !moving && now - timeline.delay > newest.t ? newest.t : null
    timeline.renderedAt = now
    const renderTime = now - timeline.delay
    let pose
    const upcoming = samples.findIndex(sample => sample.t > renderTime)
    if (timeline.delay == null) pose = samples.at(-1).pose
    else if (upcoming === 0) pose = samples[0].pose
    else if (upcoming > 0) {
        const from = samples[upcoming - 1]
        const to = samples[upcoming]
        const a = { ...from.pose, t: from.t }
        const b = { ...to.pose, t: to.t }
        // A visitor standing still keeps the stamp of when they stopped, so
        // the gap before their next move can be seconds long. Hold them until
        // one update interval before it rather than creep across the gap.
        const resting = (from.pose.speed ?? 0) < 0.05 && to.t - from.t > 2 * timeline.interval
        const start = resting ? to.t - timeline.interval : from.t
        pose = continuous(a, b) ? blendPoses(from.pose, to.pose, Math.max(0, (renderTime - start) / (to.t - start))) : from.pose
    } else pose = newest.pose
    const emote = pose.emote
    if (emote && visitor.clock) pose = { ...pose, emote: { id: emote.id, startedAt: visitor.clock.toLocal(emote.startedAt) } }
    return pose
}

// The image never enters the viewer, but the real visitor may have ended up
// beside or behind them (both stopped against late images and walked on).
// Rather than stay in front as a ghost, an image the viewer blocks circles
// them toward the visitor's real bearing at its usual speed. A visitor inside
// the viewer's reach is then held at arm's length on that side until
// museumVisitorSeparation moves the two apart.
function aroundViewer(display, step, target, radius, viewer) {
    if (!viewer || clearsVisitorBodies(display.x, display.z, display.x + step.x, display.z + step.z, radius, [viewer])) return null
    const offsetX = display.x - viewer.x
    const offsetZ = display.z - viewer.z
    const distance = Math.hypot(offsetX, offsetZ)
    const targetX = target.x - viewer.x
    const targetZ = target.z - viewer.z
    const turn = Math.atan2(offsetX * targetZ - offsetZ * targetX, offsetX * targetX + offsetZ * targetZ)
    const angle = Math.sign(turn) * Math.min(Math.hypot(step.x, step.z) / distance, Math.abs(turn))
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    return { x: offsetX * cos - offsetZ * sin - offsetX, z: offsetX * sin + offsetZ * cos - offsetZ }
}

// Whether there is room at `pose`; the answer is kept for as long as they stand there.
function standsClear(display, world, pose, radius) {
    const kept = display.clear ??= { world: null, x: 0, z: 0, radius: 0, is: false }
    if (kept.world !== world || kept.x !== pose.x || kept.z !== pose.z || kept.radius !== radius) {
        kept.is = isMuseumVisitorPositionWalkable(world, pose.x, pose.z, radius)
        kept.world = world
        kept.x = pose.x
        kept.z = pose.z
        kept.radius = radius
    }
    return kept.is
}

export function advanceMuseumVisitorDisplay(display, pose, world, space, delta, viewer = null) {
    if (pose?.seat && pose.space === space) {
        // Sitting on a bench: inside its collider by design, so place the body
        // on the seat itself. A seat this world does not have is not shown.
        const seat = museumBenchSeat(world, pose.seat)
        if (!seat) {
            display.space = null
            display.visible = false
            return
        }
        if (display.space !== space || display.seat !== seat.id) display.nearCamera = false
        Object.assign(display, { space, x: seat.x, z: seat.z, yaw: seat.yaw, height: 0, speed: 0, crouch: 0,
            wheelchair: null, seat: seat.id, emote: pose.emote })
        return
    }
    const radius = pose?.wheelchair ? MUSEUM_WHEELCHAIR.radius : MUSEUM_VISITOR_RADIUS
    const collisionWorld = pose?.wheelchair ? wheelchairCollisionWorld(world) : world
    // Poses travel rounded to the millimetre, so one sent from right against
    // a wall can land a hair outside it here: allow that much.
    const walkable = pose?.space === space
        && standsClear(display, collisionWorld, pose, radius - MUSEUM_VISITOR_INTERPOLATION.wallSlack)
    if (pose?.space !== space || (!walkable && display.space !== space)) {
        display.space = null
        display.visible = false
        return
    }

    const dx = pose.x - display.x
    const dz = pose.z - display.z
    const distance = Math.hypot(dx, dz)
    // Standing up from a bench is a pose change, not a walk: start from it.
    const stoodUp = Boolean(display.seat)
    const restart = stoodUp || display.space !== space || display.wheelchair?.id !== pose.wheelchair?.id
        || (!pose.wheelchair && distance > 2)
    // A buffered straight line can briefly cut a corner the visitor went
    // around, or end a little inside a prop. Someone already shown stays
    // shown: hold a restart until the pose is clear, and otherwise keep
    // following, sliding along whatever is in the way.
    if (!walkable && restart) return
    display.seat = null
    if (restart) {
        // A join, seat change or portal arrival starts from the new pose,
        // but never inside the viewer: someone who arrives on top of them
        // starts at arm's length on their side while the two ease apart.
        Object.assign(display, pose, { wheelchair: pose.wheelchair ? { ...pose.wheelchair } : null, nearCamera: false,
            crouch: pose.crouch ?? 0 })
        if (!viewer) return
        const offsetX = display.x - viewer.x
        const offsetZ = display.z - viewer.z
        const separation = radius + (viewer.radius ?? MUSEUM_VISITOR_RADIUS)
        const length = Math.hypot(offsetX, offsetZ)
        if (length >= separation) return
        // Exactly on top (a shared spawn): step out behind the visitor's facing.
        const [awayX, awayZ] = length > 0.001 ? [offsetX / length, offsetZ / length] : [Math.sin(pose.yaw), Math.cos(pose.yaw)]
        for (const side of [1, -1]) {
            const x = viewer.x + awayX * separation * side
            const z = viewer.z + awayZ * separation * side
            if (isMuseumVisitorPositionWalkable(collisionWorld, x, z, radius)) return Object.assign(display, { x, z })
        }
        return
    }

    // The pose is already interpolated, so follow it closely. The speed cap
    // turns a late correction into a glide instead of a visible jump.
    // A long frame is followed for all of its length: cut short, the next one
    // would have to rush.
    const dt = Math.min(delta, 0.12)
    const { correctionSpeed, correctionRate, maxCorrection, walkFollowSpeed } = MUSEUM_VISITOR_INTERPOLATION
    const most = pose.wheelchair ? MUSEUM_WHEELCHAIR.boostSpeed * 1.35 : walkFollowSpeed
    const own = (pose.speed ?? 0) * 1.15 + correctionSpeed
    const extra = correctionRate * distance
    const shareAt = speed => Math.min(1, Math.min(most, speed) * dt / Math.max(distance, 0.00001))
    const blend = shareAt(own + (pose.wheelchair ? extra : Math.min(maxCorrection, extra)))
    // Standing where they are meant to be, with the viewer out of the way: nothing to work out.
    const still = distance < 1e-4 && !(viewer && Math.hypot(display.x - viewer.x, display.z - viewer.z) < radius + (viewer.radius ?? MUSEUM_VISITOR_RADIUS))
    // The way round the viewer is a longer one.
    const hurried = shareAt(own + extra)
    const around = still ? null : aroundViewer(display, { x: dx * hurried, z: dz * hurried }, pose, radius, viewer)
    const next = still ? display : around ? moveMuseumVisitor(collisionWorld, display, around, radius)
        : moveMuseumVisitor(collisionWorld, display, { x: dx * blend, z: dz * blend }, radius, null, viewer ? [viewer] : null)
    display.x = next.x
    display.z = next.z
    display.height += (pose.height - display.height) * blend
    display.yaw = museumVisitorAngle(display.yaw, pose.yaw, blend)
    display.speed += (pose.speed - display.speed) * blend
    // The pose is interpolated already; take its crouch as is.
    display.crouch = pose.crouch ?? 0
    if (display.wheelchair) {
        display.wheelchair.wheelAngle = lerp(display.wheelchair.wheelAngle, pose.wheelchair.wheelAngle, blend)
        display.wheelchair.turnAngle = lerp(display.wheelchair.turnAngle ?? 0, pose.wheelchair.turnAngle ?? 0, blend)
    }
}

export function updateMuseumVisitorVisibility(display, camera, position = display) {
    // Hysteresis keeps an avatar from flickering around the near clip plane.
    const distance = Math.hypot(position.x - camera.x, position.z - camera.z)
    const hideDistance = display.wheelchair ? 0.75 : 0.42
    display.nearCamera = distance < hideDistance + (display.nearCamera ? 0.13 : 0)
    display.visible = Boolean(display.space && !display.nearCamera)
}

const ART = new WeakMap()

// The picture a visitor standing at (x, z) and facing `yaw` would be looking
// at: the nearest one ahead that faces them. Returns { x, y, z } or null.
export function museumArtInView(world, x, z, yaw, reach = 5.5) {
    if (!ART.has(world)) {
        ART.set(world, [...(world.rooms ?? []).flatMap(room => room.paintings ?? []), ...(world.bays ?? []).flatMap(bay => bay.prints ?? [])]
            .filter(art => art.position && art.normal)
            .map(({ position, normal }) => ({ x: position[0], y: position[1], z: position[2], nx: normal[0], nz: normal[2] })))
    }
    const forwardX = -Math.sin(yaw)
    const forwardZ = -Math.cos(yaw)
    let best = null
    let nearest = Infinity
    for (const art of ART.get(world)) {
        const dx = art.x - x
        const dz = art.z - z
        const distance = Math.hypot(dx, dz)
        if (distance > reach || distance < 0.3) continue
        const ahead = (dx * forwardX + dz * forwardZ) / distance
        // In front of the visitor, on the side the picture hangs on.
        if (ahead < 0.6 || dx * art.nx + dz * art.nz > -0.2) continue
        const score = distance * (2 - ahead)
        if (score < nearest) {
            nearest = score
            best = art
        }
    }
    return best
}
