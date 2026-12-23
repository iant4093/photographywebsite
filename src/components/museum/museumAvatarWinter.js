import {
    BufferAttribute, BufferGeometry, CanvasTexture, Color, DataTexture, LinearFilter, MathUtils, Matrix4, Quaternion, RepeatWrapping, SkinnedMesh, Sprite, SpriteMaterial, SRGBColorSpace, Vector3,
} from 'three'
import { museumSeason } from '../../utils/museumDaylight'
import { museumRunRandom } from './museumAvatarRun'
import { plainMuseumCloth } from './museumAvatarLook'

const { clamp, lerp, smoothstep } = MathUtils
const TAU = Math.PI * 2

// A woollen scarf for the rooms with snow on the ground. It is knitted once per model, round
// that model's own neck and collar and down its own chest, and moves with
// the neck and spine; its material is the clothes' own with other pictures in
// it, so wearing one costs a draw and no shader.
const COLOURS = ['#a8242c', '#d9b23c', '#2f6a52', '#31557f', '#d8cbb2', '#8a4a78', '#c8662c', '#5a5f68']
const COLD_ALWAYS = new Set(['aurora'])
const COLD_IN_WINTER = new Set(['forest', 'zen', 'rooftop', 'drive-in'])

export function museumRoomIsCold(world, now = new Date()) {
    if (world?.kind !== 'photo') return false
    return COLD_ALWAYS.has(world.theme) || (COLD_IN_WINTER.has(world.theme) && museumSeason(now).season === 'winter')
}

// ------------------------------------------------------------ the shape

const ROUND = 34
const TUBE = 8
const RIBBON = 11

// `points`: the model's skin and clothes as [x, y, z, ...] in rig metres,
// `neck` and `head` those joints; `seed` how it was thrown on. Returns { position, uv, index }.
export function museumScarfShape(points, neck, head, seed = 0) {
    const random = museumRunRandom(seed ^ 0x2b7e1516)
    const hand = random() < 0.5 ? 1 : -1
    // How far out the neck and collar come all round (24 ways), just where it is worn.
    const ways = 24
    const out = new Float32Array(ways).fill(0.05)
    // The under turn hangs lower in front, over the points of an open collar.
    const under = new Float32Array(ways).fill(0.05)
    const lean = (y, axis) => lerp(neck[axis], head[axis], clamp((y - neck.y) / Math.max(1e-3, head.y - neck.y), -0.5, 1))
    for (let i = 0; i < points.length; i += 3) {
        const y = points[i + 1]
        if (y < neck.y - 0.04 || y > neck.y + 0.085) continue
        const x = points[i] - lean(y, 'x')
        const z = points[i + 2] - lean(y, 'z')
        const far = Math.hypot(x, z)
        // Shoulders, not neck; but an open collar's points stand further out than that in front.
        const way = Math.floor((Math.atan2(x, z) / TAU + 1) * ways) % ways
        if (z > 0.72 * Math.abs(x) && far < 0.128) under[way] = Math.max(under[way], far)
        if (y < neck.y + 0.005) continue
        if (far > (z > 0.015 ? 0.14 : z > -0.03 && y > neck.y + 0.028 ? 0.125 : 0.094)) continue
        out[way] = Math.max(out[way], far)
        under[way] = Math.max(under[way], far)
    }
    const reach = (out, angle) => {
        const at = ((angle / TAU + 1) % 1) * ways - 0.5
        const low = Math.floor(at)
        const of = way => Math.max(out[(way + ways) % ways], out[(way + ways - 1) % ways] * 0.94, out[(way + 1) % ways] * 0.94)
        return lerp(of(low), of(low + 1), at - low)
    }
    const front = (x, y, before) => {
        let most = -Infinity
        for (let i = 0; i < points.length; i += 3) {
            if (Math.abs(points[i] - x) < 0.05 && Math.abs(points[i + 1] - y) < 0.035) most = Math.max(most, points[i + 2])
        }
        return Number.isFinite(most) ? most : before
    }

    const position = []
    const uv = []
    const index = []
    const grid = (rows, columns) => {
        const start = position.length / 3
        return () => {
            for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
                const a = start + row * (columns + 1) + column
                const b = a + columns + 1
                index.push(a, a + 1, b, a + 1, b + 1, b)
            }
        }
    }
    // Two turns round the neck, the under one wider and lower in front, bunched here and slack there.
    for (const turn of [{ round: under, y: 0.012, drop: 0.032, thick: 0.017, tall: 0.033, over: 0.011, phase: 6 * random(), tilt: 0.008 * hand },
        { round: out, y: 0.046, drop: 0.026, thick: 0.0145, tall: 0.027, over: -0.003, phase: 6 * random(), tilt: -0.013 * hand }]) {
        const close = grid(ROUND, TUBE)
        for (let row = 0; row <= ROUND; row += 1) {
            const angle = row / ROUND * TAU
            const bunch = 1 + 0.13 * Math.sin(5 * angle + turn.phase) + 0.09 * Math.sin(8 * angle + 2 * turn.phase)
            const y = neck.y + turn.y - turn.drop * (0.5 + 0.5 * Math.cos(angle)) + turn.tilt * Math.sin(angle)
            const from = reach(turn.round, angle) + turn.over + turn.thick * 0.72
            for (let column = 0; column <= TUBE; column += 1) {
                const round = column / TUBE * TAU
                const far = from + Math.cos(round) * turn.thick * bunch
                const high = y + Math.sin(round) * turn.tall * bunch
                position.push(lean(y, 'x') + Math.sin(angle) * far, high, lean(y, 'z') + Math.cos(angle) * far)
                uv.push(column / TUBE * 4, row / ROUND * 13)
            }
        }
        close()
    }
    // The two ends, one over the other, down the chest from where they cross.
    for (const end of [{ x: 0.046, slant: 0.02 + 0.045 * random(), length: 0.28 + 0.09 * random(), width: 0.041, off: 0.015 },
        { x: 0.026, slant: -0.03 - 0.06 * random(), length: 0.19 + 0.1 * random(), width: 0.039, off: 0.006 }]) {
        const close = grid(RIBBON, TUBE)
        const top = neck.y - 0.012
        let z = front(hand * end.x, top - 0.05, neck.z + 0.1)
        for (let row = 0; row <= RIBBON; row += 1) {
            const t = row / RIBBON
            const y = top - t * end.length
            const x = hand * (end.x + end.slant * t)
            const chest = front(x, y, z)
            // Hangs from the fullest part instead of following the chest back in.
            z = Math.max(chest, z - 0.012)
            const tuck = smoothstep(t, 0, 0.16)
            const width = end.width * lerp(0.62, 1, tuck) * (1 + 0.05 * Math.sin(9 * t))
            const thick = lerp(0.014, 0.0068, tuck)
            for (let column = 0; column <= TUBE; column += 1) {
                const round = column / TUBE * TAU
                position.push(x + Math.cos(round) * width, y, z + end.off + thick + 0.004 * Math.sin(round * 2 + 7 * t) + Math.sin(round) * thick)
                uv.push(column / TUBE * 5, t * end.length * 26)
            }
        }
        close()
    }
    return { position, uv, index }
}

// ------------------------------------------------------------ the wool

let wool = null
// Rows of knit stitches, each a pair of leaning loops: colour (light over dark) and relief.
function knit() {
    if (wool) return wool
    const size = 64
    const height = (x, y) => {
        const [u, v] = [x / size * 4 % 1, y / size * 4 % 1]
        const side = Math.abs(u - 0.5) * 2
        const lift = Math.sin(Math.PI * Math.min(1, side)) ** 0.7
        const loop = 0.5 + 0.5 * Math.cos(TAU * (v + 0.55 * side))
        return lift * (0.3 + 0.7 * loop)
    }
    const draw = paint => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = size
        const context = canvas.getContext('2d')
        const image = context.createImageData(size, size)
        for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
            const at = (y * size + x) * 4
            paint(x, y, image.data, at)
            image.data[at + 3] = 255
        }
        context.putImageData(image, 0, 0)
        const texture = new CanvasTexture(canvas)
        texture.wrapS = texture.wrapT = RepeatWrapping
        texture.anisotropy = 4
        return texture
    }
    const map = draw((x, y, data, at) => {
        const shade = 118 + 137 * height(x, y)
        data[at] = data[at + 1] = data[at + 2] = shade
    })
    map.colorSpace = SRGBColorSpace
    const normalMap = draw((x, y, data, at) => {
        const dx = height((x + 1) % size, y) - height((x + size - 1) % size, y)
        const dy = height(x, (y + 1) % size) - height(x, (y + size - 1) % size)
        const length = Math.hypot(dx * 2.2, dy * 2.2, 1)
        data[at] = 127.5 - 127.5 * dx * 2.2 / length
        data[at + 1] = 127.5 + 127.5 * dy * 2.2 / length
        data[at + 2] = 127.5 + 127.5 / length
    })
    const rough = draw((x, y, data, at) => {
        data[at] = data[at + 1] = 255
        data[at + 2] = 0
    })
    return wool = { map, normalMap, rough }
}

const materials = new Map()
function woolMaterial(body, colour) {
    if (materials.has(colour)) return materials.get(colour)
    const { map, normalMap, rough } = knit()
    const material = body.clone()
    material.name = 'scarf'
    Object.assign(material, { map, emissiveMap: map, normalMap, roughnessMap: rough, metalnessMap: rough, roughness: 0.95, metalness: 0, emissiveIntensity: 0.5 })
    material.color = new Color(colour)
    material.emissive = new Color(colour).multiplyScalar(0.1)
    material.sheenColor = new Color(colour).lerp(new Color('#ffffff'), 0.35).multiplyScalar(0.5)
    plainMuseumCloth(material)
    materials.set(colour, material)
    return material
}

const shapes = new WeakMap()
// Models being measured: where each has got to, for whoever wears it to carry on.
const measured = new WeakMap()
const MEASURE_MS = 2
const point = new Vector3()

// Takes the shape of the model's skin and clothes, a couple of milliseconds a
// call (a whole body at once was a visible hitch at the door); true when done.
function measureBody(source, scene) {
    let progress = measured.get(source)
    if (!progress) measured.set(source, progress = { mesh: 0, vertex: 0, points: [] })
    const meshes = []
    scene.traverse(mesh => {
        if (mesh.isSkinnedMesh && !mesh.material.transparent && !mesh.material.alphaTest && mesh.name !== 'scarf') meshes.push(mesh)
    })
    const until = performance.now() + MEASURE_MS
    for (; progress.mesh < meshes.length; progress.mesh += 1, progress.vertex = 0) {
        const mesh = meshes[progress.mesh]
        const { count } = mesh.geometry.attributes.position
        while (progress.vertex < count) {
            mesh.getVertexPosition(progress.vertex, point).applyMatrix4(mesh.matrixWorld)
            progress.points.push(point.x, point.y, point.z)
            progress.vertex += 1
            if (progress.vertex % 64 === 0 && performance.now() > until) return false
        }
    }
    return true
}

// Fitted while the rig stands in its rest pose. `source` is the loaded model everyone shares.
function scarfGeometry(source, body, bones, seed) {
    if (shapes.has(source)) return shapes.get(source)
    const { points } = measured.get(source)
    measured.delete(source)
    const joint = bone => new Vector3().setFromMatrixPosition(bone.matrixWorld)
    const neck = joint(bones.Neck)
    const { position, uv, index } = museumScarfShape(points, neck, joint(bones.Head), seed)
    const heights = [bones.Neck, bones.Spine2, bones.Spine1].map(bone => joint(bone).y)
    const slots = [bones.Neck, bones.Spine2, bones.Spine1].map(bone => body.skeleton.bones.indexOf(bone))
    const carried = new Matrix4()
    const joined = new Matrix4()
    const count = position.length / 3
    const skinIndex = new Uint16Array(count * 4)
    const skinWeight = new Float32Array(count * 4)
    for (let vertex = 0; vertex < count; vertex += 1) {
        const y = position[vertex * 3 + 1]
        const onNeck = 0.6 * smoothstep(y, heights[0] - 0.05, heights[0] + 0.07)
        const onRibs = (1 - onNeck) * (1 - smoothstep(y, heights[2], heights[1] + 0.06))
        skinIndex.set([slots[0], slots[1], slots[2], 0], vertex * 4)
        skinWeight.set([onNeck, 1 - onNeck - onRibs, onRibs, 0], vertex * 4)
        // Back through the joints as they stand, to where the skinning starts from.
        carried.elements.fill(0)
        for (let slot = 0; slot < 3; slot += 1) {
            joined.multiplyMatrices(body.skeleton.bones[slots[slot]].matrixWorld, body.skeleton.boneInverses[slots[slot]])
            for (let cell = 0; cell < 16; cell += 1) carried.elements[cell] += joined.elements[cell] * skinWeight[vertex * 4 + slot]
        }
        carried.multiply(body.bindMatrix)
        point.fromArray(position, vertex * 3).applyMatrix4(carried.invert()).toArray(position, vertex * 3)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
    geometry.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4))
    geometry.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4))
    geometry.setIndex(index)
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    geometry.computeBoundingBox()
    shapes.set(source, geometry)
    return geometry
}

// ------------------------------------------------------------ the breath

let puff = null
function puffTexture() {
    if (puff) return puff
    const size = 32
    const pixels = new Uint8Array(size * size * 4).fill(255)
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
        const far = Math.hypot((x + 0.5) * 2 / size - 1, (y + 0.5) * 2 / size - 1)
        pixels[(y * size + x) * 4 + 3] = 255 * (1 - smoothstep(far, 0, 0.98)) ** 2
    }
    puff = new DataTexture(pixels, size, size)
    puff.magFilter = puff.minFilter = LinearFilter
    puff.needsUpdate = true
    return puff
}

// Breath on the air of a cold room: a thin puff that shows a hand's width in
// front of the lips, slows, spreads and is gone. It stays where it was breathed as
// the visitor walks on.
function createBreath(scene, bones, random) {
    // The way the face points, in the head's own frame (the rig faces +z).
    const face = new Vector3(0, 0, 1).applyQuaternion(bones.Head.getWorldQuaternion(new Quaternion()).invert())
    const puffs = Array.from({ length: 2 }, () => {
        // Untouched by tone and fog, as every glow in the rooms is (kit's Glow): the same shader. One of
        // its own was built on the first breath, a held frame just as the visitor arrived.
        const sprite = new Sprite(new SpriteMaterial({ map: puffTexture(), color: '#c9d0d9', transparent: true, opacity: 0, depthWrite: false, toneMapped: false, fog: false }))
        sprite.name = 'breath'
        sprite.visible = false
        sprite.raycast = () => {}
        return { sprite, age: Infinity, life: 1, size: 1, at: new Vector3(), drift: new Vector3() }
    })
    const ahead = new Vector3()
    let clock = random() * 3
    let next = 0
    return {
        hide() {
            for (const item of puffs) {
                item.age = Infinity
                item.sprite.visible = false
            }
        },
        // `effort` 0..1: out of breath, they come quick and thick.
        update(delta, speed, effort) {
            const mount = scene.parent
            if (!mount) return
            if (puffs[0].sprite.parent !== mount) for (const { sprite } of puffs) mount.add(sprite)
            clock += delta
            const breath = lerp(3.6, 1.15, effort)
            if (clock > breath) {
                const item = puffs[next]
                next = (next + 1) % puffs.length
                clock = -0.5 * random()
                item.age = 0
                item.life = lerp(1.7, 1, effort) * (0.85 + 0.3 * random())
                item.size = 0.8 + 0.4 * random() + 0.3 * effort
                bones.Head.updateWorldMatrix(true, false)
                ahead.copy(face).transformDirection(bones.Head.matrixWorld)
                item.at.setFromMatrixPosition(bones.Head.matrixWorld).addScaledVector(ahead, 0.235)
                item.at.y += 0.005
                item.drift.copy(ahead).multiplyScalar(0.42 + 0.14 * random() + 0.35 * effort + 0.75 * speed)
                item.drift.y += 0.02
            }
            for (const item of puffs) {
                if (item.age > item.life) {
                    item.sprite.visible = false
                    continue
                }
                item.age += delta
                const t = Math.min(1, item.age / item.life)
                item.at.addScaledVector(item.drift, delta)
                item.drift.multiplyScalar(Math.exp(-2.6 * delta))
                item.drift.y += 0.05 * delta
                item.sprite.visible = true
                item.sprite.position.copy(item.at)
                mount.worldToLocal(item.sprite.position)
                item.sprite.scale.setScalar(item.size * (0.05 + 0.26 * t ** 0.7))
                item.sprite.material.opacity = lerp(0.36, 0.5, effort) * smoothstep(t, 0, 0.18) * (1 - t) ** 1.2
            }
        },
        dispose() {
            for (const { sprite } of puffs) {
                sprite.removeFromParent()
                sprite.material.dispose()
            }
        },
    }
}

// One slice of fitting a frame, however many walk into the snow together.
let nextFitting = 0

// `update` puts the scarf on in the cold, and takes it off. It is only knitted
// when somebody first steps into a cold room; make this while the rig stands in
// its rest pose, which is what the scarf will be fitted to.
export function createMuseumWinterWear(source, scene, bones, seed = 0, modelSeed = 0) {
    let body = null
    const skeletons = new Set()
    scene.traverse(mesh => {
        if (!mesh.isSkinnedMesh) return
        skeletons.add(mesh.skeleton)
        if (!body && /_body$/.test(mesh.material?.name)) body = mesh
    })
    if (!body || !bones.Neck || !bones.Spine2 || !bones.Spine1 || typeof document === 'undefined') return { update() {}, dispose() {} }
    scene.updateMatrixWorld(true)
    const rest = new Map()
    for (const skeleton of skeletons) for (const bone of skeleton.bones) if (!rest.has(bone)) rest.set(bone, bone.matrixWorld.clone())
    const cloth = body.material
    const random = museumRunRandom(Math.floor(seed * 0x100000000) ^ 0x3c2d1e0f)
    const colour = COLOURS[Math.floor(random() * COLOURS.length)]
    const breath = createBreath(scene, bones, random)
    let scarf = null

    function fit() {
        const now = performance.now()
        if (!shapes.has(source)) {
            if (now < nextFitting) return
            nextFitting = now + 9
        }
        // Back in the rest pose for as long as it takes to measure.
        const posed = new Map()
        for (const [bone, matrix] of rest) {
            posed.set(bone, bone.matrixWorld.clone())
            bone.matrixWorld.copy(matrix)
        }
        const ready = shapes.has(source) || measureBody(source, scene)
        const geometry = ready ? scarfGeometry(source, body, bones, modelSeed) : null
        for (const [bone, matrix] of posed) bone.matrixWorld.copy(matrix)
        if (!geometry) return
        scarf = new SkinnedMesh(geometry, woolMaterial(cloth, colour))
        scarf.name = 'scarf'
        scarf.bind(body.skeleton, body.bindMatrix)
        scarf.position.copy(body.position)
        scarf.quaternion.copy(body.quaternion)
        scarf.scale.copy(body.scale)
        scarf.boundingSphere = geometry.boundingSphere
        scarf.boundingBox = geometry.boundingBox
        scarf.frustumCulled = false
        scarf.castShadow = body.castShadow
        scarf.receiveShadow = body.receiveShadow
        body.parent.add(scarf)
    }

    return {
        // `close`: near enough for breath to show.
        update(delta, cold, speed, effort, close) {
            if (cold && !scarf) fit()
            if (scarf) scarf.visible = cold
            if (cold && close) breath.update(delta, speed, effort)
            else breath.hide()
        },
        dispose: breath.dispose,
    }
}
