import * as THREE from 'three'
import { seeded } from '../kit'
import { makeBatch, partsBuilder, transform } from './DriveInRooftopParts'
import { prebuilt } from './roomPrebuild'

// The Starlight's crowd: folks in their cars, on the camp chairs and at the
// picnic table, the two behind the snack bar's counter and the ticket seller.
// Each is a few soft shapes (chest, head, hair, arms, legs) in their own
// colours, all of them one batch. They watch the picture, turn to say
// something, laugh, reach into the popcorn; each in their own time.

const { damp, lerp, smoothstep: ease } = THREE.MathUtils

// ------------------------------------------------------------------ shapes

const turned = (profile, segments = 9) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments)
// A limb from the origin along -y, thicker at the top, rounded at both ends.
const limb = (length, top, bottom, segments = 6) => turned([[0.0001, -length - bottom * 0.9], [bottom * 0.75, -length - bottom * 0.6], [bottom, -length], [(top + bottom) / 2 * 1.04, -length * 0.5],
    [top, 0], [top * 0.75, top * 0.6], [0.0001, top * 0.9]], segments)

function buildPeople() {
    const one = make => {
        const add = partsBuilder()
        make(add)
        return add.build().p
    }
    // A chest from the seat (y 0) to the shoulders (0.44), facing -z.
    const chest = one(add => {
        add.add('p', turned([[0.0001, -0.02], [0.105, 0], [0.12, 0.08], [0.108, 0.17], [0.125, 0.3], [0.128, 0.36], [0.1, 0.415], [0.048, 0.445], [0.042, 0.46]], 11), [0, 0, 0], [0, 0, 0], [1.32, 1, 0.86])
        // An open collar.
        for (const side of [-1, 1]) add.add('p', new THREE.BoxGeometry(0.055, 0.012, 0.075), [side * 0.036, 0.437, -0.045], [0.6, side * 0.5, side * -0.3], 1, '#f4f0e8')
    })
    // The head from the top of the neck, with its face to -z.
    const head = one(add => {
        add.add('p', turned([[0.04, -0.075], [0.038, 0.02]], 9))
        add.add('p', new THREE.SphereGeometry(0.1, 12, 8), [0, 0.095, 0], [0, 0, 0], [0.88, 1.08, 0.98])
        add.add('p', new THREE.SphereGeometry(0.056, 8, 5), [0, 0.03, -0.034], [0, 0, 0], [0.98, 0.72, 1])
        add.add('p', new THREE.SphereGeometry(0.015, 6, 4), [0, 0.078, -0.1], [0, 0, 0], [0.85, 1.15, 1.1])
        for (const side of [-1, 1]) {
            add.add('p', new THREE.SphereGeometry(0.021, 6, 4), [side * 0.087, 0.085, 0.008], [0, 0, 0], [0.45, 1.1, 0.8])
            add.add('p', new THREE.SphereGeometry(0.0125, 7, 4), [side * 0.034, 0.102, -0.0885], [0, 0, 0], [1, 1.25, 0.6], '#0c0a0a')
            add.add('p', new THREE.BoxGeometry(0.032, 0.006, 0.01), [side * 0.035, 0.129, -0.089], [0, side * -0.3, side * -0.1], 1, '#3a261c')
        }
        add.add('p', new THREE.TorusGeometry(0.02, 0.0036, 3, 8, Math.PI), [0, 0.05, -0.0945], [0.25, 0, Math.PI], 1, '#7a2420')
    })
    const crown = (add, drop, scale = 1) => add.add('p', new THREE.SphereGeometry(0.108, 12, 5, 0, Math.PI * 2, 0, drop), [0, 0.1, 0.008], [0.32, 0, 0], [0.92 * scale, 1.1 * scale, 1.02 * scale])
    const hair = [
        // Short back and sides under a quiff.
        one(add => {
            crown(add, 1.62)
            add.add('p', new THREE.SphereGeometry(0.05, 9, 6), [0.012, 0.198, -0.068], [0, 0, 0.1], [1.3, 0.62, 0.95])
        }),
        // A bob, curled in at the jaw.
        one(add => {
            crown(add, 1.5, 1.05)
            add.add('p', turned([[0.1, 0.115], [0.114, 0.06], [0.112, 0.01], [0.09, -0.012]], 12), [0, 0, 0.018], [0, 0, 0], [0.94, 1, 0.98])
        }),
        // A ponytail in a scarf.
        one(add => {
            crown(add, 1.62, 1.02)
            add.add('p', limb(0.13, 0.036, 0.018), [0, 0.135, 0.11], [-0.55, 0, 0])
            add.add('p', new THREE.TorusGeometry(0.03, 0.012, 5, 10), [0, 0.142, 0.108], [0.5, 0, 0], 1, '#ff5040')
        }),
        // A paper forage cap, for the stand.
        one(add => {
            crown(add, 1.45, 0.99)
            add.add('p', new THREE.CylinderGeometry(0.082, 0.1, 0.07, 12), [0, 0.19, 0.0], [0.06, 0, 0], [0.78, 1, 1.12], '#ffffff')
            add.add('p', new THREE.CylinderGeometry(0.1015, 0.1015, 0.02, 12, 1, true), [0, 0.166, 0.0], [0.06, 0, 0], [0.79, 1, 1.13], '#ff2a20')
        }),
        // A ball cap.
        one(add => {
            crown(add, 1.4, 1.04)
            add.add('p', new THREE.CylinderGeometry(0.085, 0.085, 0.01, 12, 1, false, Math.PI / 2, Math.PI), [0, 0.152, -0.07], [-0.12, 0, 0], [0.9, 1, 1.1])
        }),
    ]
    return {
        chest, head, hair,
        // Upper arm in its sleeve; forearm and hand.
        sleeve: one(add => add.add('p', limb(0.2, 0.05, 0.042))),
        forearm: one(add => {
            add.add('p', limb(0.19, 0.034, 0.026))
            add.add('p', new THREE.SphereGeometry(0.036, 7, 5), [0, -0.225, 0], [0, 0, 0], [0.75, 1.15, 0.95])
        }),
        thigh: one(add => add.add('p', limb(0.38, 0.078, 0.056, 7))),
        shin: one(add => {
            add.add('p', limb(0.34, 0.054, 0.042, 7))
            add.add('p', new THREE.SphereGeometry(0.052, 9, 6), [0, -0.385, -0.04], [0, 0, 0], [0.85, 0.7, 1.75], '#2c2220')
        }),
        apron: one(add => add.add('p', new THREE.CylinderGeometry(0.148, 0.156, 0.36, 12, 1, true, Math.PI * 0.6, Math.PI * 0.8), [0, 0.12, 0], [0, 0, 0], [1.16, 1, 0.92])),
        // A striped carton of popcorn, heaped.
        carton: one(add => {
            for (let stripe = 0; stripe < 8; stripe += 1) add.add('p', new THREE.CylinderGeometry(0.056, 0.042, 0.14, 2, 1, true, stripe / 8 * Math.PI * 2, Math.PI / 4), [0, 0, 0], [0, 0, 0], 1, stripe % 2 ? '#fff6e6' : '#c81e1c')
            const random = seeded(3)
            for (let kernel = 0; kernel < 11; kernel += 1) add.add('p', new THREE.IcosahedronGeometry(0.02, 0), [(random() - 0.5) * 0.075, 0.072 + random() * 0.018, (random() - 0.5) * 0.075], [random() * 6, random() * 6, 0], 1, '#ffeeb0')
        }),
    }
}
export const peopleShapes = () => prebuilt('drivein-people', buildPeople)

// ----------------------------------------------------------------- casting

const SKIN = ['#e8b898', '#c98f68', '#8a5638', '#f0c8a8', '#6b4029', '#d8a078']
const HAIR = ['#2a1a12', '#5a3418', '#a87838', '#141012', '#7a3418', '#c8a060']
const SHIRTS = ['#d8483a', '#3a7ab8', '#e8c860', '#4a9a78', '#e890a8', '#f0e8d8', '#7a5aa8', '#e07a3a']
const TROUSERS = ['#2e3a56', '#4a3c30', '#38302c', '#5a6a80']

// One person: `seat` is [x, y, z] in the frame of `car` (its index), or of
// the room with a `turn`. `ways` tells them how to pass the time.
export function castPeople(cars, { chairs, table, stand, booth }) {
    const random = seeded(2024)
    const pick = list => list[Math.floor(random() * list.length)]
    const folk = []
    const person = extra => {
        const style = Math.floor(random() * 3)
        folk.push({ skin: pick(SKIN), hairColour: pick(HAIR), hair: style, shirt: pick(SHIRTS), trousers: pick(TROUSERS), size: 0.94 + random() * 0.1,
            seed: random(), partner: 0, popcorn: false, arms: true, legs: false, ...extra })
    }
    cars.forEach((car, index) => {
        // Most came as a pair in front; now and then a full car, or one on their own.
        const back = index % 4 === 1
        const alone = index % 5 === 3
        person({ car: index, seat: [-0.36, 0.685, 0.02], partner: alone ? 0 : 1 })
        if (!alone) person({ car: index, seat: [index % 3 === 0 ? 0.16 : 0.36, 0.685, 0.02], partner: -1, popcorn: random() < 0.6, hair: 1 + Math.floor(random() * 2) })
        if (back) {
            person({ car: index, seat: [-0.34, 0.685, 0.86], partner: 1, size: 0.8, popcorn: true })
            person({ car: index, seat: [0.34, 0.685, 0.86], partner: -1, size: 0.78 })
        }
    })
    // Two in the camp chairs with their backs to the stand, one on their own further over.
    chairs.forEach(([x, z, turn], index) => person({ seat: [x, 0.42, z + 0.07], turn, legs: true, partner: [1, -1, 0][index], popcorn: index !== 1, lean: 0.02, hair: [4, 1, 0][index], ...(index ? {} : { hairColour: '#a82c26' }) }))
    // Face to face over the picnic table.
    const [tx, tz, turn] = table
    for (const side of [-1, 1]) {
        const [lx, lz] = [side * 0.32, side * 0.58]
        person({ seat: [tx + Math.cos(turn) * lx + Math.sin(turn) * lz, 0.5, tz - Math.sin(turn) * lx + Math.cos(turn) * lz], turn: turn + (side < 0 ? Math.PI : 0), legs: true, hair: side < 0 ? 2 : 0,
            popcorn: false, across: true, lean: -0.1 })
    }
    // The stand's cook and counter hand (they stay behind the counter), and the ticket seller.
    for (const [index, home] of [-2.1, 1.1].entries()) person({ staff: stand, home, seat: [home, 1.02, 1.32], turn: Math.PI, size: 1.02, hair: 3, shirt: '#f6f0e4', apron: '#c8302a', seedShift: index, glow: 1.5 })
    person({ staff: booth, still: true, seat: [-0.12, 0.98, -0.05], turn: Math.PI, size: 0.96, hair: 1, shirt: '#b8322c', glow: 1.25 })
    return folk
}

// ------------------------------------------------------------- the company

const V = () => new THREE.Vector3()
// A seeded toss for slot `at` of someone's evening.
const toss = (seed, at) => {
    const value = Math.sin((at + seed * 113.7) * 12.9898) * 43758.5453
    return value - Math.floor(value)
}

// Everyone as one BatchedMesh. `update(t, delta, carPose)` poses them:
// `carPose(index)` is the matrix of a car's body as it stands now, `film` how
// bright the picture is (they mind when it breaks).
export function createCrowd(folk, material) {
    const parts = peopleShapes()
    const items = []
    const add = (geometry, color, glow = 1) => {
        const tint = new THREE.Color(color)
        items.push({ geometry, matrix: transform(), color: glow === 1 ? tint : tint.multiplyScalar(glow) })
        return items.length - 1
    }
    const cast = folk.map(one => {
        const { glow = 1 } = one
        return {
            ...one, yaw: 0, pitch: 0, sway: 0, reach: 0, arms: 0, point: 0, bounce: 0, startle: 0, x: one.seat[0],
            ids: {
                chest: add(parts.chest, one.shirt, glow), head: add(parts.head, one.skin, glow), hair: add(parts.hair[one.hair], one.hairColour, glow),
                sleeves: [0, 1].map(() => add(parts.sleeve, one.shirt, glow)), forearms: [0, 1].map(() => add(parts.forearm, one.skin, glow)),
                thighs: one.legs ? [0, 1].map(() => add(parts.thigh, one.trousers)) : null, shins: one.legs ? [0, 1].map(() => add(parts.shin, one.trousers)) : null,
                apron: one.apron ? add(parts.apron, one.apron, glow) : -1, carton: one.popcorn ? add(parts.carton, '#ffffff') : -1,
            },
        }
    })
    const mesh = makeBatch(material, items, { attributes: ['position', 'normal', 'uv', 'color'] })
    mesh.name = 'crowd'
    mesh.frustumCulled = false
    // Movers: the room's one shadow map would leave their shadows behind.
    mesh.userData.noShadow = true
    const [base, local, chest, neck, joint, scratch] = Array.from({ length: 6 }, () => new THREE.Matrix4())
    const euler = new THREE.Euler()
    const quaternion = new THREE.Quaternion()
    const position = V()
    const scale = V()
    const UP = new THREE.Vector3(0, -1, 0)
    const [from, to, elbow, along, aim, up] = [V(), V(), V(), V(), V(), V()]
    const place = (target, x, y, z, rx, ry, rz, s) => target.compose(position.set(x, y, z), quaternion.setFromEuler(euler.set(rx, ry, rz, 'YXZ')), scale.setScalar(s))
    const between = (target, a, b) => {
        along.subVectors(b, a).normalize()
        return target.compose(a, quaternion.setFromUnitVectors(UP, along), scale.setScalar(1))
    }
    // An arm from the shoulder to a hand at `aim` (chest frame), the elbow falling out and down.
    const arm = (one, side) => {
        const which = side < 0 ? 0 : 1
        from.set(side * 0.158, 0.372, 0)
        along.subVectors(aim, from)
        const reach = Math.min(along.length(), 0.415)
        along.normalize()
        to.copy(from).addScaledVector(along, reach)
        // Two bones of 0.2 and 0.225: how far the elbow stands off the line between.
        const at = (reach * reach + 0.2 ** 2 - 0.225 ** 2) / (2 * reach)
        const off = Math.sqrt(Math.max(0, 0.2 ** 2 - at * at))
        elbow.copy(from).addScaledVector(along, at)
        elbow.x += side * off * 0.55
        elbow.y -= off * 0.8
        elbow.z += off * 0.2
        mesh.setMatrixAt(one.ids.sleeves[which], scratch.multiplyMatrices(chest, between(joint, from, elbow)))
        mesh.setMatrixAt(one.ids.forearms[which], scratch.multiplyMatrices(chest, between(joint, elbow, to)))
    }
    const leg = (one, side) => {
        const which = side < 0 ? 0 : 1
        from.set(side * 0.085, 0.045, -0.02)
        to.set(side * 0.1, 0.03, -0.39)
        mesh.setMatrixAt(one.ids.thighs[which], scratch.multiplyMatrices(base, between(joint, from, to)))
        elbow.set(side * 0.105, -0.34, -0.36)
        mesh.setMatrixAt(one.ids.shins[which], scratch.multiplyMatrices(base, between(joint, to, elbow)))
    }
    const pose = (one, t, delta, carPose, calm, film) => {
        const { seed, partner, ids } = one
        // What they are up to: their evening is cut into spells of 3 to 7 seconds.
        const spell = 3.4 + seed * 3.4
        const slot = Math.floor(t / spell + seed * 10)
        const into = (t / spell + seed * 10 - slot) * spell
        const mood = calm ? 1 : toss(seed, slot)
        // The film breaks: they look round at the booth, and the rowdier half throw their arms up.
        const cross = !calm && !one.staff && !one.across && film < 0.45 && seed > 0.25
        const talking = !cross && partner && mood < 0.42
        const laughing = talking && mood < 0.2
        const eating = !cross && one.popcorn && mood > 0.42 && mood < 0.85
        const glance = mood > 0.92
        const pointing = !cross && !one.staff && !one.popcorn && mood > 0.5 && mood < 0.62
        const stretching = !cross && !one.staff && !one.popcorn && mood > 0.72 && mood < 0.8
        let yaw = 0.05 * Math.sin(t * 0.31 + seed * 20)
        let pitch = one.across ? -0.02 : -0.1 + 0.02 * Math.sin(t * 0.23 + seed * 9)
        if (talking && into < spell - 0.8) {
            yaw = -partner * (0.95 + 0.25 * seed)
            pitch = 0.04 + 0.13 * Math.sin(t * 5.2 + seed * 7) * (Math.sin(t * 1.3 + seed) > 0 ? 1 : 0.2)
        } else if (glance) yaw = (seed > 0.5 ? 1 : -1) * 0.9 * ease(into, 0, 0.5) * (1 - ease(into, 2, 2.6))
        if (cross) {
            yaw = (seed > 0.6 ? 1 : -1) * (1.15 + 0.2 * Math.sin(t * 2.2 + seed * 9))
            pitch = -0.06
        }
        // Both arms: 0 at rest, 1 flung up (a protest, or a good stretch); and one pointing at the picture.
        const fling = cross && seed > 0.5 ? 0.8 + 0.2 * Math.sin(t * 7 + seed * 20) : stretching ? ease(into, 0.2, 0.9) * (1 - ease(into, 2, 2.7)) : 0
        const point = pointing ? ease(into, 0.2, 0.6) * (1 - ease(into, 1.9, 2.5)) : 0
        let hand = 0
        if (eating) {
            // Dip into the carton, up to the mouth, a chew, again.
            const bite = (into / 2.4) % 1
            hand = ease(bite, 0.15, 0.4) * (1 - ease(bite, 0.55, 0.75))
            pitch += 0.09 * hand
        }
        let x = one.x
        let turn = one.turn ?? 0
        let busy = 0
        if (one.staff) {
            // Behind the counter: from the grill at the back to a window and round again.
            const round = 11 + one.seed * 3
            const lap = t / round + one.seed
            const step = Math.floor(lap)
            const u = lap - step
            const spot = number => (one.still ? one.home ?? one.seat[0] : one.home + [-0.75, 0.55, -0.1, 0.8][Math.floor(toss(seed, number) * 4)])
            const walking = ease(u, 0.02, 0.16)
            const goal = calm || one.still ? one.seat[0] : lerp(spot(step - 1), spot(step), walking)
            const pace = goal - one.x
            one.x = goal
            x = goal
            const away = one.still || calm ? 0 : ease(u, 0.52, 0.6) * (1 - ease(u, 0.92, 1))
            // Facing where they walk, then the window, then the work behind them.
            turn = Math.PI * (1 - away) + THREE.MathUtils.clamp(-pace * 40, -1.1, 1.1) * (away < 0.5 ? 1 : -1)
            busy = u > 0.2 && u < 0.5 ? 0.5 + 0.5 * Math.sin(t * 4 + seed * 9) : away * (0.6 + 0.4 * Math.sin(t * 9))
            one.bounce = Math.abs(Math.sin(u * 60)) * 0.018 * Math.min(1, Math.abs(pace) * 90)
            pitch = away > 0.5 ? 0.32 : 0.08 + 0.05 * Math.sin(t * 3)
            yaw = 0.25 * Math.sin(t * 0.7 + seed * 5)
        }
        const step = Math.min(delta, 0.1)
        one.yaw = damp(one.yaw, yaw, 5.5, step)
        one.pitch = damp(one.pitch, pitch, 7, step)
        one.reach = damp(one.reach, one.staff ? busy : hand, 12, step)
        one.arms = damp(one.arms, fling, 9, step)
        one.point = damp(one.point, point, 9, step)
        one.sway = damp(one.sway, (talking ? -partner * 0.13 : 0) + 0.03 * Math.sin(t * 0.4 + seed * 30), 2.5, step)
        one.startle = damp(one.startle, 0, 3, step)
        const breath = 0.004 * Math.sin(t * 1.5 + seed * 40)
        const shake = laughing ? 0.022 * Math.abs(Math.sin(t * 11)) * ease(into, 0.4, 0.9) * (1 - ease(into, spell - 1.6, spell - 1)) : 0
        const y = one.seat[1] + breath + shake + (one.staff ? one.bounce : 0) + one.startle * 0.05
        // The seat in the room: in a car's rocking body, the stand's frame, or on the ground.
        place(local, x, y, one.seat[2], 0, turn, 0, one.size)
        if (one.car !== undefined) base.multiplyMatrices(carPose(one.car), local)
        else if (one.staff) base.multiplyMatrices(one.staff, local)
        else base.copy(local)
        chest.multiplyMatrices(base, place(joint, 0, 0, 0, (one.lean ?? 0.06) - one.reach * (one.staff ? 0.12 : 0.03), one.yaw * 0.22, one.sway, 1))
        mesh.setMatrixAt(ids.chest, chest)
        if (ids.apron >= 0) mesh.setMatrixAt(ids.apron, chest)
        neck.multiplyMatrices(chest, place(joint, 0, 0.485, -0.004, one.pitch - (one.lean ?? 0.06) - one.startle * 0.3, one.yaw * 0.78, -one.sway * 0.7, 1))
        mesh.setMatrixAt(ids.head, neck)
        mesh.setMatrixAt(ids.hair, neck)
        if (ids.carton >= 0) mesh.setMatrixAt(ids.carton, scratch.multiplyMatrices(chest, place(joint, -0.07, 0.13, -0.2, 0, seed * 3, 0, 1)))
        // The left hand holds the carton (or rests); the right goes to the mouth, or to work.
        if (one.staff) {
            for (const side of [-1, 1]) {
                aim.set(side * (0.12 - 0.05 * one.reach), 0.1 + 0.06 * Math.sin(t * 9 + side) * one.reach, -0.2 - 0.14 * one.reach)
                arm(one, side)
            }
        } else {
            aim.set(ids.carton >= 0 ? -0.1 : -0.12, ids.carton >= 0 ? 0.12 : 0.05, ids.carton >= 0 ? -0.18 : -0.2)
            if (one.across) aim.set(-0.12, 0.27, -0.3)
            aim.lerp(up.set(-0.2, 0.74, -0.06), one.arms)
            arm(one, -1)
            aim.set(lerp(ids.carton >= 0 ? -0.03 : 0.12, 0.02, one.reach), lerp(ids.carton >= 0 ? 0.24 : 0.05, 0.5, one.reach), lerp(-0.2, -0.135, one.reach))
            if (one.across) aim.set(0.12, 0.27 + (talking ? 0.05 * Math.sin(t * 6) : 0), -0.3)
            aim.lerp(up.set(0.2, 0.74, -0.06), one.arms).lerp(up.set(0.1, 0.52, -0.42), one.point)
            arm(one, 1)
        }
        if (ids.thighs) for (const side of [-1, 1]) leg(one, side)
    }
    return {
        mesh, cast,
        // Someone leaned on a horn: everyone in that car jumps.
        startle(car) { for (const one of cast) if (one.car === car) one.startle = 1 },
        update(t, delta, carPose, calm = false, film = 1) { for (const one of cast) pose(one, t, delta, carPose, calm, film) },
    }
}
