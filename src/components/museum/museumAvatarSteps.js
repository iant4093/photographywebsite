import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { createMuseumSpring, museumRunRandom } from './museumAvatarRun'

const { clamp, damp, lerp, smoothstep, smootherstep } = MathUtils

// Feet that stay where they were put. The clips only know a steady straight
// stride and a standing pose, so between them the shoes used to skate: through
// a stop, round a bend, turning on the spot. Here a shoe that touches down keeps
// its place on the floor. Striding, the clip says when it lifts again, and the
// swing takes up the difference in the air. Standing or braking, it stays until
// the body has moved too far for it, then lifts and steps there, one foot at a
// time, the weight going over the other leg.
export const MUSEUM_AVATAR_STEPS = Object.freeze({
    // How far (m) and how much turned (radians) a planted foot may be from
    // where the pose wants it: while moving, and once things have settled.
    slack: [0.13, 0.5],
    settledSlack: [0.03, 0.12],
    settleAfter: 0.3,
    // The same mid-stride, before the shoe is let go rather than wring the leg.
    strideSlack: [0.24, 0.75],
    // Setting off (this long, s), a foot is picked up sooner, if the other is there to stand on.
    setOff: 0.7,
    setOffSlack: 0.12,
    // A shoe this near the floor (m) has landed; this far off it has lifted.
    touch: [0.016, 0.028],
    // How fast a swinging foot makes up the difference (per second).
    catchUp: 9,
    // A step takes this long (s), quicker when the body is getting away.
    duration: 0.36,
    quickest: 0.19,
    // Lift of the ankle (m), the heel peeling off first and the toes up to land (radians).
    lift: 0.055,
    heelOff: 0.5,
    toeUp: 0.16,
    // How far the heel is behind the ankle (m).
    heel: 0.055,
    // The hips go over the standing foot (m) and dip into the step.
    shift: 0.034,
    dip: 0.012,
    // Braking: how much further the body runs (s at its present speed), how far
    // ahead of it the stopping foot lands (m), how deep the knees take it (m).
    runOn: 0.088,
    brace: 0.13,
    brakeDip: 0.075,
    // Most the hips come down for a leg at full stretch (m).
    mostDrop: 0.11,
    // Stepping sideways, how far before and behind each other the feet pass (m).
    crossing: 0.075,
    // Standing, the leg that bears the weight is all but straight (share of its
    // length); the captures stand with both knees bent. Most it lifts the hips (m).
    tall: 0.986,
    mostRise: 0.075,
    // Beyond this a foot is let go of altogether (a teleport, a shove).
    lost: 1.1,
})

// How one visitor sets their feet, from their seed: two people in the same
// model stride long or short, on a line or wide, toes out or straight, feet
// picked up or barely, bouncing or gliding, rolling their hips or not.
export function museumFootingStyle(seed = 0) {
    const random = museumRunRandom(Math.floor(seed * 0x100000000) ^ 0x2545f491)
    const between = (low, high) => lerp(low, high, random())
    return {
        stride: between(0.88, 1.1),
        width: between(-0.022, 0.03),
        toeOut: between(-0.05, 0.22),
        lift: between(0.75, 1.35),
        bounce: between(-0.012, 0.022),
        sway: between(-0.008, 0.03),
    }
}

const landed = foot => foot.step >= 1
const inStep = foot => foot.step < 1
const atRest = foot => foot.carry < 0.01 && Math.abs(foot.turned) < 0.01
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle))

// `standScale` turns rig units into metres. The rig faces its own +Z and must
// be standing in its idle pose, which is what the feet come back to.
export function createMuseumAvatarSteps(scene, pose, bones, standScale, { seed = null, phases = [0, 0.5], character = null } = {}) {
    const config = MUSEUM_AVATAR_STEPS
    const style = seed == null ? null : museumFootingStyle(seed)
    if (style && character?.stride) {
        style.stride *= character.stride
        style.width += character.width
        style.toeOut += character.toeOut
    }
    const hips = bones.Hips
    const feet = ['Left', 'Right'].map(side => ({
        thigh: bones[side + 'UpLeg'], knee: bones[side + 'Leg'], foot: bones[side + 'Foot'], toe: bones[side + 'ToeBase'],
        sign: 1, length: 1,
        // Standing: the ankle and sole in the rig, the way to the ball of the foot, and which way it points.
        restAnkle: new Vector3(), restSole: new Quaternion(), restToe: new Vector3(), restBall: new Vector3(), restHeading: 0,
        // This frame's pose: ankle in the rig and on the gallery's floor, the ball, its heading.
        ankle: new Vector3(), ball: new Vector3(), wanted: new Vector3(), wantedBall: new Vector3(), heading: 0, sole: new Quaternion(), plane: new Vector3(),
        // Where a step should land, seen from a body that is about to stop.
        home: new Vector3(), homeHeading: 0,
        // Where it is: planted (on its ball or its heel), stepping, or swinging with the clip.
        placed: new Vector3(), pin: new Vector3(), onBall: true, facing: 0, planted: true, tired: false, hop: 0,
        from: new Vector3(), fromFacing: 0, step: 1, reached: 1, duration: config.duration, brace: 0,
        away: 0, turned: 0, under: 0, cleared: 0,
        // What was drawn last, eased out of when the rules change.
        drawnY: 0, drawnSole: new Quaternion(), carry: 0, goal: new Vector3(),
    }))
    const available = Boolean(hips) && feet.every(foot => foot.thigh && foot.knee && foot.foot && foot.toe)
    const saved = feet.flatMap(({ thigh, knee, foot }) => [thigh, knee, foot]).map(bone => [bone, new Quaternion()])
    const hipsPosition = new Vector3()
    const toHipsParent = available ? pose.orientation(hips.parent).invert() : null
    const start = available ? pose.position(hips) : null
    const point = new Vector3()
    const goal = new Vector3()
    const offset = new Vector3()
    const inverse = new Matrix4()
    const turn = new Quaternion()
    const target = new Quaternion()
    const up = new Vector3(0, 1, 0)
    const side = new Vector3(1, 0, 0)
    let unit = 1
    if (available) {
        for (const foot of feet) {
            foot.sign = Math.sign(pose.position(foot.thigh).x) || 1
            pose.position(foot.foot, foot.restAnkle)
            pose.orientation(foot.foot, foot.restSole)
            pose.position(foot.toe, foot.restToe).sub(foot.restAnkle)
            foot.restHeading = Math.atan2(foot.restToe.x, foot.restToe.z)
            foot.fromRest = foot.restSole.clone().invert()
            foot.restBall.copy(foot.restToe)
            foot.restToe.applyAxisAngle(up, -foot.restHeading)
            foot.length = pose.position(foot.thigh).distanceTo(pose.position(foot.knee)) + pose.position(foot.knee).distanceTo(foot.restAnkle)
        }
        const { y } = hips.position
        hips.position.y = y + 1
        unit = pose.position(hips).distanceTo(start) || 1
        hips.position.y = y
        pose.position(hips)
    }
    const state = { stepping: -1, steps: 0, weight: 0, slip: 0, standing: true, drop: 0, rise: 0 }
    // (Only a rig that would otherwise stand on bent knees needs solving while it is still.)
    const standsTall = available && feet.every(foot => pose.position(foot.thigh).distanceTo(foot.restAnkle) < foot.length * (config.tall - 0.004))
    const sink = createMuseumSpring(120, 0.55)
    let held = false
    let applied = false
    let still = 0
    let striding = 1
    let last = 1
    let drop = 0
    let rise = 0

    // Which way a shoe points, in the rig, from its line across: that holds at any
    // pitch. (From heel to toe, one kicked up behind and hanging straight down
    // points nowhere, and the next moment backwards: the foot spun round and back.)
    function pointing(foot) {
        turn.copy(foot.sole).multiply(foot.fromRest)
        point.set(Math.cos(foot.restHeading), 0, -Math.sin(foot.restHeading)).applyQuaternion(turn)
        return Math.atan2(-point.z, point.x)
    }

    // Where the pose has this foot, in the rig and on the gallery's floor.
    function read(foot, lead) {
        pose.position(foot.foot, foot.ankle)
        pose.position(foot.toe, foot.ball)
        pose.orientation(foot.foot, foot.sole)
        if (style && lead.still < 1) {
            // This visitor's own way of setting it down.
            const own = 1 - lead.still
            const raised = Math.max(0, Math.min(heelUp(foot), ballUp(foot)) - 0.02)
            point.set(foot.sign * style.width * own / standScale, raised * (style.lift - 1) * own / standScale, (foot.ankle.z - foot.restAnkle.z) * (style.stride * lead.shorten - 1) * own)
            foot.ankle.add(point)
            foot.ball.add(point).sub(foot.ankle)
            turn.setFromAxisAngle(up, foot.sign * style.toeOut * own)
            foot.ball.applyQuaternion(turn).add(foot.ankle)
            foot.sole.premultiply(turn)
        }
        if (lead.slide) {
            // Stepping sideways, the stride is laid out along the way the body is
            // going, under hips that face ahead: the feet cross, the left one
            // passing in front and the right behind.
            const own = 1 - lead.still
            const reach = foot.ankle.z - foot.restAnkle.z
            const sine = Math.sin(lead.slide)
            const passing = Math.abs(sine) * (feet[0] === foot ? 1 : -1) * config.crossing / standScale
            point.set(reach * sine, 0, reach * (Math.cos(lead.slide) - 1) + passing).multiplyScalar(own)
            foot.ankle.add(point)
            foot.ball.add(point)
            // Set down flat, not rolled from heel to toe.
            turn.setFromAxisAngle(up, pointing(foot) - foot.restHeading).multiply(foot.restSole)
            foot.sole.slerp(turn, 0.75 * Math.abs(sine) * own)
            // (And so the ball of it is somewhere else: held by where it was, the
            // shoe crept along the floor under it.)
            foot.ball.copy(foot.restBall).applyQuaternion(turn.copy(foot.sole).multiply(foot.fromRest)).add(foot.ankle)
        }
        foot.wanted.copy(foot.ankle).applyMatrix4(scene.matrixWorld)
        foot.wantedBall.copy(foot.ball).applyMatrix4(scene.matrixWorld)
        foot.heading = wrap(pointing(foot) + lead.yaw)
        // Out of a stride, the feet come home to the standing pose.
        const eased = smoothstep(lead.still, 0.6, 1)
        foot.home.copy(foot.restAnkle).applyMatrix4(scene.matrixWorld).lerp(foot.wanted, eased)
        foot.homeHeading = foot.heading + wrap(foot.restHeading + lead.yaw - foot.heading) * (1 - eased)
        foot.home.x += lead.x + foot.brace * lead.aheadX
        foot.home.z += lead.z + foot.brace * lead.aheadZ
        foot.away = Math.hypot(foot.home.x - foot.placed.x, foot.home.z - foot.placed.z)
        foot.turned = wrap(foot.homeHeading - foot.facing)
    }

    // The heel up by `pitch` about the ball: how much higher the ankle is (`rolled`),
    // and `share` of how much further on.
    let rolled = 0
    function peel(foot, pitch, facing, share) {
        const back = foot.restToe.z
        const high = -foot.restToe.y
        const swung = Math.atan2(high, back) + pitch
        const length = Math.hypot(back, high)
        rolled = length * Math.sin(swung) - high
        const forward = (back - length * Math.cos(swung)) * share
        goal.x += forward * Math.sin(facing)
        goal.z += forward * Math.cos(facing)
    }

    const astray = foot => Math.hypot(foot.wanted.x - foot.placed.x, foot.wanted.z - foot.placed.z) > config.lost

    // How far the lowest part of the shoe is off the floor (m), from the standing pose.
    const heelUp = foot => (foot.ankle.y - foot.restAnkle.y) * standScale
    const ballUp = foot => (foot.ball.y - foot.restAnkle.y - foot.restToe.y) * standScale

    function lift(foot, index, duration) {
        foot.from.copy(foot.placed)
        foot.fromFacing = foot.facing
        foot.step = 0
        foot.reached = 0
        foot.duration = duration
        foot.planted = false
        state.steps += 1
        last = index
    }

    function stand(dropped) {
        state.standing = true
        still = 0
        // Whatever was in the air comes down ahead to stop on; if both feet
        // were (mid-run), one catches the body and the other follows.
        const airborne = feet.filter(foot => !foot.planted)
        const ahead = foot => foot.ankle.z
        const first = airborne.length > 1 ? (ahead(airborne[0]) > ahead(airborne[1]) ? airborne[0] : airborne[1]) : airborne[0]
        for (const foot of feet) {
            foot.carry = 1
            foot.brace = 0
            if (foot.planted) continue
            foot.brace = foot === first ? dropped : 0
            lift(foot, feet.indexOf(foot), foot === first ? 0.2 : 0.34)
        }
        if (first) last = feet.indexOf(first)
    }

    function stride() {
        state.standing = false
        striding = 0
        for (const foot of feet) {
            foot.carry = 1
            foot.step = 1
            foot.brace = 0
            // One caught just as it was being picked up goes on up from there, and
            // over to where the stride wants it once it is clear of the floor.
            foot.tired = !foot.planted
            if (foot.planted) pin(foot, ballUp(foot) <= heelUp(foot))
            else foot.hop = foot.cleared
        }
    }

    // Holds the shoe by the part that carries the weight.
    function pin(foot, onBall) {
        foot.onBall = onBall
        foot.pin.copy(foot.placed)
        if (!onBall) return
        point.subVectors(foot.wantedBall, foot.wanted).applyAxisAngle(up, wrap(foot.facing - foot.heading))
        foot.pin.add(point)
    }

    function followClip(foot, delta) {
        const other = feet[0] === foot ? feet[1] : feet[0]
        const heel = heelUp(foot)
        const ball = ballUp(foot)
        const low = Math.min(heel, ball)
        if (foot.planted) {
            // Rolls from the heel onto the ball, from where the shoe is now.
            const onBall = foot.onBall ? ball < config.touch[1] : ball < config.touch[0] || heel > config.touch[1]
            if (onBall !== foot.onBall) pin(foot, onBall)
            foot.placed.copy(foot.pin)
            if (foot.onBall) foot.placed.sub(point.subVectors(foot.wantedBall, foot.wanted).applyAxisAngle(up, wrap(foot.facing - foot.heading)))
            const reach = Math.hypot(foot.placed.x - foot.wanted.x, foot.placed.z - foot.wanted.z)
            const strained = reach > config.strideSlack[0] || (striding < config.setOff && other.planted && reach > config.setOffSlack)
                || Math.abs(wrap(foot.heading - foot.facing)) > config.strideSlack[1]
            if (low > config.touch[1] || strained) {
                foot.planted = false
                foot.tired = strained
            }
            return
        }
        // (One let go of while the clip still has it down is off the floor before it goes anywhere.)
        const keep = Math.exp(-config.catchUp * (foot.tired ? 2.4 * smoothstep(foot.hop, config.lift * 0.3, config.lift * 0.8) : 1) * delta)
        const grounded = foot.tired ? 1 - smoothstep(foot.hop, config.lift * 0.3, config.lift * 0.8) : 0
        const [heldX, heldZ] = [foot.placed.x, foot.placed.z]
        foot.placed.x = lerp(foot.wanted.x + (foot.placed.x - foot.last.x) * keep, heldX, grounded)
        foot.placed.z = lerp(foot.wanted.z + (foot.placed.z - foot.last.z) * keep, heldZ, grounded)
        foot.facing = foot.heading - wrap(foot.lastHeading - foot.facing) * keep
        const behind = Math.hypot(foot.placed.x - foot.wanted.x, foot.placed.z - foot.wanted.z)
        if (low > config.touch[1]) foot.tired = false
        // Let go of while the clip still has it down: it hops over to catch up.
        foot.hop = damp(foot.hop, foot.tired ? 1.25 * config.lift * smoothstep(behind, 0.015, 0.07) : 0, foot.tired ? 34 : 24, delta)
        if (low < config.touch[0] && (!foot.tired || behind < 0.03) && foot.hop < 0.012) {
            foot.planted = true
            foot.tired = false
            foot.hop = 0
            pin(foot, ball <= heel)
        }
    }

    function stepUp(foot, delta) {
        if (foot.step >= 1) return
        foot.step = Math.min(1, foot.step + delta / foot.duration)
        // Lands where the body will want it by then, not where that was.
        // It gets there while still in the air and comes straight down.
        // (Not before the heel has come up, nor after the shoe is down.)
        const t = smootherstep(foot.step, 0.12, 0.86)
        if (t < 1 || foot.reached < 1) {
            foot.placed.lerpVectors(foot.from, foot.home, t)
            foot.facing = foot.fromFacing + wrap(foot.homeHeading - foot.fromFacing) * t
        }
        foot.reached = t
        if (foot.step < 1) return
        foot.planted = true
        still = 0
    }

    function chooseStep(setOff) {
        const left = feet[0]
        const right = feet[1]
        const moved = Math.max(left.away, right.away)
        const turned = Math.max(Math.abs(left.turned), Math.abs(right.turned))
        const settled = still > config.settleAfter
        const loose = settled ? config.settledSlack : config.slack
        const slack = loose[0]
        const twist = loose[1]
        const a = left.planted ? Math.max(left.away / slack, Math.abs(left.turned) / twist) : 0
        const b = right.planted ? Math.max(right.away / slack, Math.abs(right.turned) / twist) : 0
        if (setOff || Math.max(a, b) <= 1) return
        // Alternate when both want to go; the inside foot opens a turn.
        const next = a > 1 && b > 1 && Math.abs(a - b) < 0.6 ? 1 - last : a > b ? 0 : 1
        const hurry = settled ? 0 : clamp(Math.max(moved / 0.35, turned / 1.3) - 0.25, 0, 1)
        // The other foot is still in the air: only a leg that has run out of length goes too.
        if (feet[1 - next].step < 1 && feet[next].away < 0.42) return
        feet[next].brace = 0
        lift(feet[next], next, lerp(config.duration, config.quickest, hurry))
    }

    const lead = { x: 0, z: 0, aheadX: 0, aheadZ: 0, still: 1, yaw: 0, shorten: 1, slide: 0 }

    return {
        state,
        // Share of the usual stride this visitor's covers, `striding` 0..1.
        // `shorten`: smaller steps still, creeping or going backwards.
        stride: (striding, shorten = 1) => (style ? 1 + (style.stride * shorten - 1) * striding : 1),
        // The foot (0 left, 1 right) that is further back, to set off with.
        trailing() {
            return feet[0].away > feet[1].away + 0.02 ? 0 : feet[1].away > feet[0].away + 0.02 ? 1 : 1 - last
        },
        reset() {
            held = false
            state.stepping = -1
        },
        clear() {
            if (!applied) return
            hips.position.copy(hipsPosition)
            for (const [bone, rotation] of saved) bone.quaternion.copy(rotation)
            applied = false
        },
        // `amount` is how much the feet are on the floor at all (0 seated, in
        // the air, dancing); `standing` how much of the pose is standing rather
        // than striding. `braking` has the visitor coming to a stop, `vx`, `vz`
        // are its speed across the floor (m/s), `cycle` its count of strides. Runs once the rig is posed and turned.
        update(delta, amount, { standing = 1, braking = false, vx = 0, vz = 0, cycle = 0, shorten = 1, slide = 0, floor = null, ground = 0 } = {}) {
            lead.slide = Math.abs(slide) > 0.02 ? slide : 0
            lead.shorten = shorten
            state.weight = amount
            if (!available || amount < 0.02 || !(delta > 0)) {
                held = false
                state.stepping = -1
                sink.reset()
                drop = 0
                rise = 0
                return
            }
            scene.updateWorldMatrix(true, false)
            const speed = Math.hypot(vx, vz)
            const stopping = braking || standing > 0.5
            lead.still = standing
            lead.yaw = Math.atan2(scene.matrixWorld.elements[8], scene.matrixWorld.elements[10])
            lead.x = braking ? vx * config.runOn : 0
            lead.z = braking ? vz * config.runOn : 0
            if (speed > 0.6) {
                lead.aheadX = vx / speed
                lead.aheadZ = vz / speed
            }
            for (const foot of feet) {
                (foot.last ??= new Vector3()).copy(foot.wanted)
                foot.lastHeading = foot.heading
                read(foot, lead)
            }
            if (!held || feet.some(astray)) {
                // Take hold of the feet where they are now. One that was
                // swinging finishes its step.
                held = true
                still = 0
                for (const foot of feet) {
                    foot.placed.copy(foot.wanted)
                    foot.facing = foot.heading
                    foot.last.copy(foot.wanted)
                    foot.lastHeading = foot.heading
                    foot.step = 1
                    foot.brace = 0
                    foot.carry = 0
                    foot.drawnY = foot.ankle.y
                    foot.drawnSole.copy(foot.sole)
                    foot.planted = Math.min(heelUp(foot), ballUp(foot)) < 0.035
                }
                if (stopping) stand(0)
                else stride()
                for (const foot of feet) if (foot.planted) foot.carry = 0
                for (const foot of feet) read(foot, lead)
            } else if (stopping !== state.standing) {
                if (stopping) stand(config.brace * smoothstep(speed, 0.8, 3))
                else stride()
                for (const foot of feet) read(foot, lead)
            }
            still += delta
            if (state.standing) {
                for (const foot of feet) stepUp(foot, delta)
                if (feet.every(landed) || braking) chooseStep(!braking && standing < 0.97 && speed > 0.25)
            } else {
                striding += delta
                for (const foot of feet) followClip(foot, delta)
            }
            state.stepping = feet.findIndex(inStep)
            state.slip = Math.max(feet[0].away, feet[1].away)
            // The knees take a stop, and give a little for a leg at full stretch.
            const sunk = sink.step(state.standing && braking ? config.brakeDip * smoothstep(speed, 0.3, 2.6) : 0, delta)
            // What each shoe stands on, or is about to, against what the body does.
            let uneven = false
            for (const foot of feet) {
                const under = floor ? Math.max(floor(foot.placed.x, foot.placed.z), floor(foot.placed.x + foot.wantedBall.x - foot.wanted.x, foot.placed.z + foot.wantedBall.z - foot.wanted.z)) - ground : 0
                foot.under = foot.planted ? under : damp(foot.under, under, under > foot.under ? 30 : 12, delta)
                uneven ||= Math.abs(foot.under) > 0.001
            }
            // (Nor while the hips are held up over straight legs: let go of for a frame
            // and taken up again, somebody standing still twitched by a hand's breadth.)
            const quiet = !uneven && state.standing && state.stepping < 0 && standing > 0.995 && Math.abs(sunk) + drop + rise < 0.0005
            if (quiet && !standsTall && state.slip < 0.0015 && feet.every(atRest)) return

            applied = true
            hipsPosition.copy(hips.position)
            for (const [bone, rotation] of saved) rotation.copy(bone.quaternion)
            inverse.copy(scene.matrixWorld).invert()
            const moving = state.standing ? feet[state.stepping] ?? null : null
            const arc = moving ? Math.sin(Math.PI * moving.step) : 0
            const upright = smoothstep(standing, 0.6, 1)
            let short = 0
            let room = config.mostRise / standScale
            for (const foot of feet) {
                pose.position(foot.knee, foot.plane).sub(pose.position(foot.thigh, point))
                foot.plane.z += 0.16
                goal.copy(foot.placed).applyMatrix4(inverse)
                const facing = wrap(foot.facing - lead.yaw)
                target.copy(foot.sole).premultiply(turn.setFromAxisAngle(up, wrap(foot.facing - foot.heading)))
                let height = foot.ankle.y
                if (state.standing) {
                    // Flat on the floor, whatever the stride it came out of was doing.
                    turn.setFromAxisAngle(up, wrap(facing - foot.restHeading)).multiply(foot.restSole)
                    target.slerp(turn, 1 - upright)
                    height = lerp(foot.restAnkle.y, foot.ankle.y, upright)
                }
                if (foot.carry > 0.001) {
                    target.slerp(foot.drawnSole, foot.carry)
                    height = lerp(height, foot.drawnY, foot.carry)
                    foot.carry *= Math.exp(-15 * delta)
                } else foot.carry = 0
                foot.drawnY = height
                foot.drawnSole.copy(target)
                let pitch = 0
                if (!state.standing) height += foot.hop / standScale
                else foot.hop = 0
                if (state.standing && foot.step < 1) {
                    const s = foot.step
                    const reach = clamp(Math.hypot(foot.home.x - foot.from.x, foot.home.z - foot.from.z) / 0.25 + Math.abs(wrap(foot.homeHeading - foot.fromFacing)) * 0.8, 0.35, 2.3)
                    pitch = config.heelOff * reach * smoothstep(s, 0, 0.32) * (1 - smoothstep(s, 0.34, 0.74))
                        - config.toeUp * reach * smoothstep(s, 0.5, 0.75) * (1 - smoothstep(s, 0.8, 1))
                    // Whichever end of the shoe is lower clears the floor by the
                    // arc: the heel peels off about a ball that stays where it is,
                    // and nothing is dragged along.
                    foot.cleared = config.lift * reach * Math.sin(Math.PI * smoothstep(s, 0.06, 1))
                    height += foot.cleared / standScale
                    if (pitch > 0) peel(foot, pitch, facing, 1 - foot.reached)
                    else rolled = Math.sin(-pitch) * config.heel / standScale
                    height += rolled
                } else if (state.standing) {
                    // Left behind by the body, the heel comes up about the ball.
                    const behind = (foot.restAnkle.z - goal.z) * standScale
                    pitch = 0.75 * smoothstep(behind, 0.1, 0.5) * (1 - upright)
                    peel(foot, pitch, facing, 1)
                    height += rolled
                }
                if (pitch) {
                    // Peel about the shoe's own side-to-side line.
                    offset.copy(side).applyAxisAngle(up, facing)
                    target.premultiply(turn.setFromAxisAngle(offset, pitch))
                }
                height += foot.under / standScale
                foot.goal.set(goal.x, height, goal.z).lerp(foot.ankle, 1 - amount)
                foot.sole.slerp(target, amount)
                pose.position(foot.thigh, point)
                const across = Math.hypot(foot.goal.x - point.x, foot.goal.z - point.z)
                const most = foot.length * 0.992
                short = Math.max(short, point.y - foot.goal.y - Math.sqrt(Math.max(0, most * most - across * across)))
                const straight = foot.length * config.tall
                if (foot !== moving) room = Math.min(room, foot.goal.y + Math.sqrt(Math.max(0, straight * straight - across * across)) - point.y)
            }
            drop = damp(drop, clamp(short, 0, config.mostDrop / standScale), 26, delta)
            rise = damp(rise, state.standing ? Math.max(0, room) * upright * (1 - smoothstep(sunk, 0.004, 0.03)) : 0, 9, delta)
            state.rise = rise * standScale
            state.drop = (drop + sunk / standScale) * standScale
            offset.set(moving ? -moving.sign * config.shift * arc / standScale : 0,
                -config.dip * arc / standScale - drop - sunk / standScale + rise, 0).multiplyScalar(amount / unit)
            hips.position.add(offset.applyQuaternion(toHipsParent))
            if (style && !state.standing) {
                // Up and over each standing foot, more or less than the clip has it.
                const over = Math.PI * 2 * (cycle - phases[0]) - Math.PI * 0.3
                const own = amount * (1 - standing) / standScale / unit
                hips.position.add(offset.set(feet[0].sign * style.sway * Math.cos(over) * own, -style.bounce * (Math.cos(2 * over) + 0.7) * own, 0).applyQuaternion(toHipsParent))
            }
            for (const foot of feet) {
                pose.bendLimb(foot.thigh, foot.knee, foot.foot, foot.goal, foot.plane)
                pose.setOrientation(foot.foot, foot.sole)
            }
        },
    }
}

// The hips of someone turning on the spot hang back until the feet follow:
// given the hip offset from the view, this frame's turn and how long the view
// has been still, returns the new offset (radians).
export function museumHipLag(offset, turned, still, delta, most = 0.72) {
    const lagged = clamp(offset - turned, -most, most)
    // Follow at once near the limit, and all the way once the turn is over.
    const pull = Math.max(smoothstep(Math.abs(lagged), 0.3, most) * 5, smoothstep(still, 0.12, 0.5) * 7)
    return damp(lagged, 0, pull, delta)
}
