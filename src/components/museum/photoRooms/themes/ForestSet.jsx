import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Glow, PhotoScreen, blurredLayer, paintedTexture, reliefMaps, rockGeometry, seeded, signTexture } from '../kit'
import { piece, prebuildWhenIdle, prebuilt } from './roomPrebuild'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'
import { asset, board, compose, fitText, merge, part, pick } from './forestZenGeometry'
import { SEASON } from './forestSeasons'
import { MOSS, barkUV, birdhouseAt, mossy, trunkGeometry, woodUV } from './forestShapes'
import { detailed } from './roomSurfaces'

// Firefly Glade's built things: the timber shrine round the photo, the
// bench and the birdhouse beside it, the signpost by the entrance, the
// plank footbridge over the stream past the shrine and the axe left in the
// stump. Each is one or two merged meshes of bevelled boards.

// --------------------------------------------------------------- materials

// Weathered oak: long grain, a few knots and checks, silvering in patches.
const oakTexture = () => paintedTexture('forest-oak', 512, (context, size, random) => {
    context.fillStyle = '#86704f'
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 40; index += 1) {
        const y = random() * size
        const h = 10 + random() * 40
        context.fillStyle = `rgba(${random() < 0.5 ? '150,140,120' : '90,66,40'},${0.12 + random() * 0.16})`
        context.fillRect(0, y, size, h)
    }
    for (let index = 0; index < 420; index += 1) {
        const y0 = random() * size
        context.strokeStyle = pick(random, ['rgba(58,40,24,0.5)', 'rgba(150,124,92,0.4)', 'rgba(40,28,16,0.45)', 'rgba(120,96,70,0.35)'])
        context.lineWidth = 0.6 + random() * 1.8
        const wave = 2 + random() * 5
        const phase = random() * 6
        for (const dy of [-size, 0, size]) {
            context.beginPath()
            for (let x = 0; x <= size; x += 16) context.lineTo(x, y0 + dy + Math.sin(x / size * Math.PI * 2 * 2 + phase) * wave)
            context.stroke()
        }
    }
    for (let index = 0; index < 5; index += 1) {
        const x = random() * size
        const y = random() * size
        const r = 5 + random() * 6
        for (let ring = 3; ring >= 0; ring -= 1) {
            context.fillStyle = ring ? `rgba(70,46,26,${0.25 + ring * 0.08})` : 'rgba(34,20,10,0.85)'
            context.beginPath(); context.ellipse(x, y, r * (1 + ring * 0.9), r * 0.55 * (1 + ring * 0.5), 0, 0, Math.PI * 2); context.fill()
        }
    }
    for (let index = 0; index < 18; index += 1) {
        const x = random() * size
        const y = random() * size
        context.strokeStyle = 'rgba(24,14,8,0.7)'
        context.lineWidth = 1.2
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + 20 + random() * 60, y + (random() - 0.5) * 3); context.stroke()
    }
})

// Cedar shakes in staggered courses (u across the roof, v up the slope, one tile a metre).
const shakeTexture = () => paintedTexture('forest-shakes', 512, (context, size, random) => {
    context.fillStyle = '#3a2c20'
    context.fillRect(0, 0, size, size)
    const rows = 5
    const h = size / rows
    for (let row = 0; row < rows; row += 1) {
        let x = row % 2 ? -size * 0.06 : 0
        while (x < size) {
            const w = size * (0.07 + random() * 0.07)
            const tone = 92 + random() * 50
            const grad = context.createLinearGradient(0, row * h, 0, row * h + h)
            grad.addColorStop(0, `rgb(${tone * 0.7},${tone * 0.56},${tone * 0.42})`)
            grad.addColorStop(1, `rgb(${tone},${tone * 0.8},${tone * 0.6})`)
            context.fillStyle = grad
            context.fillRect(x + 1.5, row * h, w - 3, h - 3)
            for (let line = 0; line < 4; line += 1) {
                context.fillStyle = 'rgba(40,28,18,0.35)'
                context.fillRect(x + 3 + random() * (w - 6), row * h, 1, h - 4)
            }
            if (random() < 0.4) {
                context.fillStyle = `rgba(${90 + random() * 30},${118 + random() * 20},48,0.55)`
                context.beginPath(); context.ellipse(x + w / 2, row * h + h - 8, w * 0.45, 7, 0, 0, Math.PI * 2); context.fill()
            }
            x += w
        }
        context.fillStyle = 'rgba(14,10,6,0.7)'
        context.fillRect(0, row * h + h - 4, size, 4)
    }
})

// A dot drawn at (x, y) and its wrapped copies, so the texture tiles.
function wrappedDot(context, size, x, y, r) {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
        if (x + dx < -r || x + dx > size + r || y + dy < -r || y + dy > size + r) continue
        context.beginPath(); context.arc(x + dx, y + dy, r, 0, Math.PI * 2); context.fill()
    }
}

// Paper with long fibres and a few inclusions, for lanterns lit from inside
// (white, so a material's colour gives the paper's tint).
const paperFibreTexture = () => paintedTexture('forest-paper-fibre', 256, (context, size, random) => {
    context.fillStyle = '#f4efe4'
    context.fillRect(0, 0, size, size)
    // Cloudy thickness: thicker paper glows a little less.
    blurredLayer(context, size, 8, layer => {
        for (let index = 0; index < 60; index += 1) {
            layer.fillStyle = `rgba(${random() < 0.5 ? '190,180,160' : '255,255,250'},${0.25 + random() * 0.3})`
            wrappedDot(layer, size, random() * size, random() * size, 8 + random() * 26)
        }
    })
    context.lineCap = 'round'
    for (let index = 0; index < 420; index += 1) {
        const x = random() * size
        const y = random() * size
        const angle = random() * Math.PI
        const length = 6 + random() * 30
        context.strokeStyle = random() < 0.7 ? `rgba(150,136,110,${0.15 + random() * 0.25})` : `rgba(255,255,255,${0.3 + random() * 0.3})`
        context.lineWidth = 0.5 + random() * 0.8
        context.beginPath()
        context.moveTo(x, y)
        context.quadraticCurveTo(x + Math.cos(angle) * length * 0.5 + (random() - 0.5) * 6, y + Math.sin(angle) * length * 0.5 + (random() - 0.5) * 6,
            x + Math.cos(angle) * length, y + Math.sin(angle) * length)
        context.stroke()
    }
    for (let index = 0; index < 40; index += 1) {
        context.fillStyle = `rgba(110,90,60,${0.2 + random() * 0.3})`
        wrappedDot(context, size, random() * size, random() * size, 0.6 + random() * 1.4)
    }
}, { repeat: [2, 1] })

const SET = {
    get oak() { return this._oak ??= new THREE.MeshStandardMaterial({ map: oakTexture(), ...reliefMaps(oakTexture(), { strength: 2.6, roughness: 0.9 }), vertexColors: true }) },
    get shakes() { return this._shakes ??= new THREE.MeshStandardMaterial({ map: shakeTexture(), ...reliefMaps(shakeTexture(), { strength: 3.2, roughness: 0.94 }), vertexColors: true }) },
    // Forged iron: pitted, a bloom of rust; footing stones with lichen.
    get iron() { return this._iron ??= detailed('iron', { color: '#2e2925', metalness: 0.65, roughness: 0.5, vertexColors: true }) },
    // Lantern paper lit from inside (unlit): its fibres and uneven thickness show against the glow.
    get paper() { return this._paper ??= new THREE.MeshBasicMaterial({ map: paperFibreTexture(), color: '#ffcc80', toneMapped: false }) },
    get stone() { return this._stone ??= detailed('stone', { color: '#8f8b80', roughness: 0.92, vertexColors: true }) },
}


// Wood tones (vertex colours over the oak texture).
const WEATHERED = '#d8cfc2'
const STAINED = '#a88a6c'
const DARK = '#7a6450'

const grain = (geometry, tile) => woodUV(geometry, tile)
const iron = (radius = 0.012) => new THREE.SphereGeometry(radius, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2)

// -------------------------------------------------------------------- bench

// A slatted oak bench facing the path (its front toward -x), armrests on
// bolted side frames, and the birdhouse on its pole past the far end.
const benchGeometry = bench => prebuilt(`forest-bench:${bench.position.join(',')}`, () => buildBench(bench))

function buildBench(bench) {
    const [bx, , bz] = bench.position
    {
        const random = seeded(919)
        const woodParts = []
        const ironParts = []
        const tint = colour => new THREE.Color(colour).multiplyScalar(0.92 + random() * 0.14)
        asset('bench')
        const lean = -0.11
        const backX = y => 0.17 + 0.11 * y
        for (const side of [-1, 1]) {
            const z = side * 0.68
            woodParts.push(part(grain(board(0.07, 0.66, 0.07, 0.012)), compose([-0.2, 0.33, z]), tint(STAINED)))
            woodParts.push(part(grain(board(0.07, 1.0, 0.07, 0.012)), compose([backX(0.5), 0.5, z], [0, 0, lean]), tint(STAINED)))
            woodParts.push(part(grain(board(0.5, 0.06, 0.06, 0.01)), compose([0, 0.375, z]), tint(STAINED)))
            woodParts.push(part(grain(board(0.43, 0.05, 0.05, 0.01)), compose([-0.01, 0.12, z]), tint(STAINED)))
            woodParts.push(part(grain(board(0.58, 0.045, 0.1, 0.015)), compose([-0.03, 0.682, z]), tint(STAINED)))
            // Carriage bolts through the joints, on the outer faces.
            for (const [x, y] of [[-0.2, 0.375], [backX(0.375), 0.375], [-0.2, 0.12], [backX(0.12), 0.12], [-0.2, 0.682 - 0.04], [backX(0.66), 0.66]]) {
                ironParts.push(part(iron(), compose([x, y, side * 0.716], [side * Math.PI / 2, 0, 0], [1, 0.5, 1]), '#3a342e'))
            }
        }
        woodParts.push(part(grain(board(0.05, 0.05, 1.32, 0.01)), compose([0, 0.12, 0]), tint(STAINED)))
        // Seat slats and back slats, a little uneven.
        for (const x of [-0.165, -0.025, 0.115]) woodParts.push(part(grain(board(0.128, 0.042, 1.62, 0.014)), compose([x, 0.427 + random() * 0.003, 0], [0, 0, (random() - 0.5) * 0.01]), tint(WEATHERED)))
        for (const y of [0.76, 0.9]) woodParts.push(part(grain(board(0.03, 0.11, 1.62, 0.01)), compose([backX(y) - 0.052, y, 0], [0, 0, lean]), tint(WEATHERED)))
        for (const x of [-0.165, -0.025, 0.115]) for (const side of [-1, 1]) ironParts.push(part(iron(0.007), compose([x, 0.449, side * 0.68], [0, 0, 0], [1, 0.35, 1]), '#3a342e'))
        // The birdhouse: a square pole, a gabled box with a round door and a perch peg.
        asset('birdhouse')
        const [hx, hy, hz] = birdhouseAt(bench).map((value, axis) => value - [bx, 0, bz][axis])
        woodParts.push(part(grain(board(0.07, hy - 0.16, 0.07, 0.01)), compose([hx, (hy - 0.16) / 2, hz]), tint(DARK)))
        woodParts.push(part(grain(board(0.18, 0.05, 0.05, 0.008)), compose([hx, hy - 0.2, hz]), tint(DARK)))
        // The house body: gable end walls (front and back, the door in front, facing -x).
        const gable = new THREE.Shape()
        gable.moveTo(-0.13, -0.16); gable.lineTo(0.13, -0.16); gable.lineTo(0.13, 0.08); gable.lineTo(0, 0.19); gable.lineTo(-0.13, 0.08); gable.closePath()
        const door = new THREE.Path()
        door.absarc(0, 0.01, 0.042, 0, Math.PI * 2, true)
        gable.holes.push(door)
        const wall = new THREE.ExtrudeGeometry(gable, { depth: 0.022, bevelEnabled: false, curveSegments: 16 }).translate(0, 0, -0.011)
        woodParts.push(part(grain(wall, 0.5), compose([hx - 0.139, hy, hz], [0, -Math.PI / 2, 0]), tint(WEATHERED)))
        const back = new THREE.ExtrudeGeometry(gable, { depth: 0.022, bevelEnabled: false }).translate(0, 0, -0.011)
        woodParts.push(part(grain(back, 0.5), compose([hx + 0.139, hy, hz], [0, Math.PI / 2, 0]), tint(WEATHERED)))
        for (const side of [-1, 1]) woodParts.push(part(grain(board(0.256, 0.24, 0.02, 0.004)), compose([hx, hy - 0.04, hz + side * 0.12]), tint(WEATHERED)))
        woodParts.push(part(grain(board(0.256, 0.02, 0.22, 0.004)), compose([hx, hy - 0.15, hz]), tint(WEATHERED)))
        // Dark inside, seen through the door.
        ironParts.push(part(new THREE.CircleGeometry(0.043, 16).rotateY(-Math.PI / 2), compose([hx - 0.11, hy + 0.01, hz]), '#050403'))
        woodParts.push(part(new THREE.CylinderGeometry(0.008, 0.008, 0.17, 6).rotateZ(Math.PI / 2), compose([hx - 0.215, hy - 0.085, hz]), tint(DARK)))
        const roofParts = []
        // Roof boards: the ridge runs front to back, overhanging both gables.
        for (const side of [-1, 1]) {
            roofParts.push(part(grain(board(0.38, 0.018, 0.2, 0.004), 0.5), compose([hx, hy + 0.135 + 0.003, hz + side * 0.083], [side * 0.7, 0, 0]), '#ffffff'))
        }
        woodParts.push(part(grain(board(0.4, 0.03, 0.03, 0.006)), compose([hx, hy + 0.205, hz]), tint(DARK)))
        return { wood: merge(woodParts), metal: merge(ironParts), roof: merge(roofParts) }
    }
}

export function ForestBench({ bench }) {
    const [bx, , bz] = bench.position
    const { wood, metal, roof } = useMemo(() => benchGeometry(bench), [bench])
    return <group name="bench" position={[bx, 0, bz]}>
        <mesh geometry={wood} material={SET.oak} />
        <mesh geometry={metal} material={SET.iron} />
        <mesh geometry={roof} material={SET.shakes} />
    </group>
}

// ------------------------------------------------------------------ signpost

// Pale letters cut into the boards, fitted to each board's face: all four
// faces painted in rows of one texture (each 512 x 112, in a 128 row).
const SIGN_ROW = 128
const signLetters = () => signTexture('forest-letters', 512, SIGN_ROW * 4, (context, width) => {
    const fits = ARMS.flatMap(([, , , front, back]) => [front, back]).map((text, row) => {
        // The cut's shadow, then the pale cut face.
        const box = { x: 0, y: row * SIGN_ROW + 8, width, height: 112, max: 74, margin: 0.06 }
        context.fillStyle = 'rgba(28,16,8,0.85)'
        const fit = fitText(context, text, { ...box, x: box.x + 2, y: box.y + 3 })
        context.fillStyle = '#ead9b4'
        context.fillText(text, box.x + width / 2, box.y + box.height / 2 + fit.size * 0.06)
        return fit
    })
    context.canvas.fits = fits
})

// A pointed board, `length` long with its point at +x.
function arrowBoard(length, height, depth) {
    const shape = new THREE.Shape()
    const tip = height * 0.55
    shape.moveTo(0, -height / 2); shape.lineTo(length - tip, -height / 2); shape.lineTo(length, 0); shape.lineTo(length - tip, height / 2); shape.lineTo(0, height / 2); shape.closePath()
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: depth - 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 })
    geometry.translate(0, 0, -(depth - 0.012) / 2)
    geometry.computeVertexNormals()
    return geometry
}

// Arms: [height, direction (+1 points right), which face of the post (+1 front), front text, back text].
const ARMS = [[1.46, 1, 1, 'SHRINE →', 'FIREFLY GLADE'], [1.16, -1, -1, '← STREAM', 'STAY ON THE PATH']]
const ARM = { length: 0.9, height: 0.19, depth: 0.035, start: -0.07 }

export function ForestSignpost({ post }) {
    const [px, , pz] = post.position
    const geometry = useMemo(() => {
        const random = seeded(4242)
        asset('signpost')
        const parts = []
        parts.push(part(grain(board(0.11, 1.78, 0.11, 0.015)), compose([0, 0.89, 0]), STAINED))
        parts.push(part(new THREE.ConeGeometry(0.085, 0.08, 4).rotateY(Math.PI / 4), compose([0, 1.82, 0]), DARK))
        for (const [y, dir, face] of ARMS) {
            const geometry = grain(arrowBoard(ARM.length, ARM.height, ARM.depth), 0.9)
            parts.push(part(geometry, compose([dir * ARM.start, y, face * (0.055 + ARM.depth / 2)], [0, dir > 0 ? 0 : Math.PI, (random() - 0.5) * 0.02]),
                new THREE.Color(STAINED).multiplyScalar(0.9 + random() * 0.15)))
        }
        return merge(parts)
    }, [])
    const nails = useMemo(() => {
        asset('signpost')
        return merge(ARMS.flatMap(([y, , face]) => [-1, 1].map(side => part(iron(0.009), compose([0, y + side * 0.05, face * (0.055 + ARM.depth + 0.006)],
            [face * Math.PI / 2, 0, 0], [1, 0.4, 1]), '#3a342e'))))
    }, [])
    // The letters: inside the arm's face, between the post and the point, one mesh.
    const letters = useMemo(() => {
        const from = 0.075
        const width = ARM.length + ARM.start - ARM.height * 0.55 - 0.01 - from
        const height = ARM.height * 0.78
        const planes = ARMS.flatMap(([y, dir, face], index) => {
            const centre = dir * (from + width / 2)
            const out = face * (0.055 + ARM.depth + 0.0035)
            const inner = face * (0.055 - 0.0035)
            return [[face > 0 ? out : inner, 0], [face > 0 ? inner : out, Math.PI]].map(([z, turn], side) => {
                const plane = new THREE.PlaneGeometry(width, height)
                const uv = plane.getAttribute('uv')
                const row = index * 2 + side
                for (let vertex = 0; vertex < uv.count; vertex += 1) uv.setY(vertex, 1 - (row * SIGN_ROW + 8 + (1 - uv.getY(vertex)) * 112) / (SIGN_ROW * 4))
                return plane.rotateY(turn).translate(centre, y, z)
            })
        })
        const geometry = mergeGeometries(planes, false)
        planes.forEach(plane => plane.dispose())
        // (See-through colours, though it has none: the path's shader, not one more.)
        geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 4).fill(1), 4))
        return geometry
    }, [])
    const texture = signLetters()
    useLayoutEffect(() => () => { geometry.dispose(); nails.dispose(); letters.dispose() }, [geometry, nails, letters])
    return <group name="signpost" position={[px, 0, pz]}>
        <mesh geometry={geometry} material={SET.oak} />
        <mesh geometry={nails} material={SET.iron} />
        <mesh name="sign-text" geometry={letters} userData={{ backing: 'signpost', fits: texture.image?.fits }}>
            <meshStandardMaterial map={texture} vertexColors transparent roughness={0.85} depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
        </mesh>
    </group>
}

// -------------------------------------------------------------------- shrine

// The photo in a timber frame between two log posts under a shake roof: a
// log beam across the top that the frame hangs from on iron straps, a
// lower rail it stands on, lanterns hung from the beam's ends.
const LANTERN_DROP = 0.75

// The shrine's merged geometry for a photo of this size (built once, ahead
// of time when the theme loads, so stepping in stays smooth).
const shrineFor = ({ position: [, y], width, height }) => piece(`forest-shrine:${width}:${height}:${y}`, () => buildShrine(width, height, y))
// eslint-disable-next-line react-refresh/only-export-components -- (Winter's snow lies on its roof: ForestTheme.)
export const shrineGeometry = frame => shrineFor(frame)()

// Chamfered rather than rounded: the shrine has many boards and is seen from a few metres.
const plank = (width, height, depth, radius) => board(width, height, depth, radius, 1)

function* buildShrine(width, height, y) {
    const postX = width / 2 + 0.5
    const top = y + height / 2
    const beamY = top + 0.55
    const frame = 0.24
    const frameBottom = y - height / 2 - frame
    const roofWidth = postX * 2 + 1.5
    {
        const random = seeded(808)
        asset('shrine')
        const logParts = [-1, 1].map(side => part(trunkGeometry(random, 0.2, beamY + 0.35, [0, 0], 12, 6, 0.55), compose([side * postX, 0, -0.12]), '#d0c0a8', mossy(1.2, 0.2)))
        logParts.push(part(barkUV(new THREE.CylinderGeometry(0.17, 0.19, postX * 2 + 1.4, 12, 3, true), 0.18, postX + 0.7).rotateZ(Math.PI / 2), compose([0, beamY, -0.12]), '#d0c0a8', mossy(0, 0.6)))
        for (const end of [-1, 1]) logParts.push(part(new THREE.CircleGeometry(0.17, 12).rotateY(end * Math.PI / 2), compose([end * (postX + 0.7), beamY, -0.12]), '#b89a70'))
        // The rail the frame stands on, through both posts.
        const railY = frameBottom - 0.08
        logParts.push(part(barkUV(new THREE.CylinderGeometry(0.08, 0.085, postX * 2 + 0.3, 10, 1, true), 0.2, postX).rotateZ(Math.PI / 2), compose([0, railY, -0.06]), '#cbb89c', mossy(0, 0.5)))
        const woodParts = []
        const ironParts = []
        const stained = () => new THREE.Color(STAINED).multiplyScalar(0.85 + random() * 0.15)
        yield
        asset('shrine')
        // The frame's stiles and rails, and planks behind the photo.
        for (const side of [-1, 1]) woodParts.push(part(grain(plank(frame, height + frame * 2, 0.16, 0.02)), compose([side * (width / 2 + frame / 2), y, 0]), stained()))
        for (const side of [-1, 1]) woodParts.push(part(grain(plank(width + frame * 2 + 0.14, frame, 0.18, 0.02)), compose([0, y + side * (height / 2 + frame / 2), 0.01]), stained()))
        const planks = Math.max(4, Math.round((width + 0.3) / 0.32))
        for (let index = 0; index < planks; index += 1) {
            const w = (width + 0.3) / planks
            woodParts.push(part(grain(plank(w - 0.006, height + 0.3, 0.05, 0.008)), compose([-(width + 0.3) / 2 + w * (index + 0.5), y, -0.12]), new THREE.Color(DARK).multiplyScalar(0.8 + random() * 0.2)))
        }
        yield
        asset('shrine')
        // Tenons from the frame into the posts.
        for (const side of [-1, 1]) {
            for (const dy of [-height / 4, height / 4]) {
                const inner = width / 2 + frame
                const length = postX - inner + 0.06
                woodParts.push(part(grain(plank(length, 0.1, 0.08, 0.012)), compose([side * (inner + length / 2 - 0.01), y + dy, -0.08]), stained()))
                ironParts.push(part(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 8).rotateX(Math.PI / 2), compose([side * (inner + length / 2), y + dy, -0.034]), '#3a342e'))
            }
        }
        // Iron straps from the beam down to the frame's top rail.
        const strapTop = beamY - 0.16
        const strapBottom = top + frame - 0.02
        if (strapTop - strapBottom > 0.04) for (const side of [-1, 1]) {
            ironParts.push(part(plank(0.045, strapTop - strapBottom + 0.12, 0.012, 0.004), compose([side * width * 0.3, (strapTop + strapBottom) / 2 + 0.04, 0.105]), '#4a423a'))
            for (const dy of [0.03, -0.03]) ironParts.push(part(iron(0.011), compose([side * width * 0.3, strapBottom + 0.06 + dy, 0.111], [Math.PI / 2, 0, 0], [1, 0.5, 1]), '#3a342e'))
        }
        yield
        asset('shrine')
        // The roof: king posts on the beam, rafters, shake courses, bargeboards and a ridge.
        const pitch = 0.75
        const slope = 1.5
        const ridgeY = beamY + 0.99
        for (const kx of [-postX, 0, postX]) woodParts.push(part(grain(plank(0.12, ridgeY - beamY - 0.2, 0.12, 0.012)), compose([kx, (beamY + 0.12 + ridgeY - 0.08) / 2, -0.12]), stained()))
        woodParts.push(part(grain(plank(roofWidth - 0.1, 0.12, 0.12, 0.012)), compose([0, ridgeY - 0.06, -0.12]), stained()))
        const shakeParts = []
        for (const side of [-1, 1]) {
            const down = new THREE.Vector3(0, -Math.sin(pitch), side * Math.cos(pitch))
            const along = s => new THREE.Vector3(0, ridgeY, -0.12).addScaledVector(down, s)
            const normal = new THREE.Vector3(0, Math.cos(pitch), side * Math.sin(pitch))
            // About x, +pitch turns a board's +z end down: each slope falls away from the ridge.
            const tilt = side * pitch
            // Rafters under the shakes.
            for (let index = 0; index < 7; index += 1) {
                const rx = -roofWidth / 2 + 0.25 + index * (roofWidth - 0.5) / 6
                const at = along(slope / 2).addScaledVector(normal, -0.08)
                woodParts.push(part(grain(plank(0.07, 0.1, slope, 0.01)), compose([rx, at.y, at.z], [tilt, 0, 0]), stained()))
            }
            yield
            asset('shrine')
            // Roof boards over the rafters, so from below the slope reads as
            // sheathing, not the stepped undersides of the courses.
            for (let board = 0; board < 9; board += 1) {
                const bx = -roofWidth / 2 + (board + 0.5) * roofWidth / 9
                const at = along(slope / 2 + 0.02).addScaledVector(normal, -0.026)
                woodParts.push(part(grain(plank(roofWidth / 9 - 0.008, 0.02, slope + 0.08, 0.004)), compose([bx, at.y, at.z], [tilt, 0, 0]),
                    new THREE.Color(DARK).multiplyScalar(0.8 + random() * 0.25)))
            }
            yield
            asset('shrine')
            // Courses from the eave up, each lapping the one below.
            const courses = 6
            for (let course = 0; course < courses; course += 1) {
                const s = slope - (course + 0.5) * (slope / courses) * 0.98
                const at = along(s).addScaledVector(normal, 0.0 + course * 0.0005)
                const geometry = plank(roofWidth, 0.03, slope / courses + 0.12, 0.006)
                // UVs: across in metres, up the slope one course per row of shakes.
                const uv = geometry.getAttribute('uv')
                const position = geometry.getAttribute('position')
                for (let index = 0; index < uv.count; index += 1) uv.setXY(index, position.getX(index) / 2.6 + course * 0.31, 0.2 + course * 0.2 + position.getZ(index) * side * -0.5)
                shakeParts.push(part(geometry, compose([0, at.y, at.z], [tilt - side * 0.04, 0, 0]), new THREE.Color('#ffffff').multiplyScalar(0.9 + random() * 0.15),
                    (color, point, n) => color.lerp(MOSS, THREE.MathUtils.clamp((SEASON.snow ? 1.3 : 0.35) * Math.max(0, n.y) * (0.5 + 0.5 * Math.sin(point.x * 2.3 + course)), 0, SEASON.snow ? 0.9 : 0.4))))
            }
            yield
            asset('shrine')
            // Bargeboards along the gable ends.
            for (const end of [-1, 1]) {
                const at = along(slope / 2 + 0.06).addScaledVector(normal, 0.02)
                woodParts.push(part(grain(plank(0.04, 0.2, slope + 0.2, 0.01)), compose([end * (roofWidth / 2 + 0.03), at.y, at.z], [tilt, 0, 0]), stained()))
            }
        }
        // Gable ends closed with upright boards over the posts, under the rafters.
        for (const end of [-1, 1]) {
            for (let index = -4; index <= 4; index += 1) {
                const bz = index * 0.15
                const rise = ridgeY - 0.16 - Math.abs(bz) * Math.tan(pitch) - (beamY + 0.15)
                if (rise < 0.06) continue
                woodParts.push(part(grain(new THREE.BoxGeometry(0.03, rise, 0.145)), compose([end * postX, beamY + 0.15 + rise / 2, -0.12 + bz]), new THREE.Color(DARK).multiplyScalar(0.85 + random() * 0.2)))
            }
        }
        yield
        asset('shrine')
        // Ridge boards capping the courses.
        for (const side of [-1, 1]) {
            shakeParts.push(part(plank(roofWidth + 0.08, 0.035, 0.2, 0.008), compose([0, ridgeY + 0.035, -0.12 + side * 0.075], [side * pitch, 0, 0]), '#c8b8a0'))
        }
        // Flat footing stones under the posts.
        const stoneParts = [-1, 1].map(side => part(rockGeometry(808 + side, 1, 2, 0.5), compose([side * postX, 0.02, -0.12], [0, random() * 6, 0], [0.42, 0.14, 0.4]), '#d0ccc0'))
        yield
        asset('shrine')
        // Hanging lanterns at the beam's ends: chain, cap, frame, paper, base.
        const paperParts = []
        for (const side of [-1, 1]) {
            const lx = side * (postX + 0.55)
            const ly = beamY - LANTERN_DROP
            const lz = -0.12
            // A chain of links from an eye under the beam to the lantern's ring.
            const links = Math.max(2, Math.round((beamY - 0.17 - (ly + 0.31)) / 0.045))
            for (let link = 0; link < links; link += 1) {
                const ty = beamY - 0.19 - link * (beamY - 0.17 - (ly + 0.31)) / links
                ironParts.push(part(new THREE.TorusGeometry(0.022, 0.0045, 5, 10), compose([lx, ty, lz], [0, link % 2 ? Math.PI / 2 : 0, 0]).multiply(compose([0, 0, 0], [0, 0, 0], [1, 1.25, 1])), '#3a342e'))
            }
            ironParts.push(part(new THREE.ConeGeometry(0.17, 0.12, 6), compose([lx, ly + 0.21, lz]), '#3a342e'))
            ironParts.push(part(new THREE.TorusGeometry(0.02, 0.005, 6, 10), compose([lx, ly + 0.29, lz]), '#3a342e'))
            ironParts.push(part(new THREE.CylinderGeometry(0.135, 0.12, 0.035, 6), compose([lx, ly - 0.165, lz]), '#3a342e'))
            for (let corner = 0; corner < 6; corner += 1) {
                const a = corner * Math.PI / 3
                ironParts.push(part(new THREE.BoxGeometry(0.016, 0.3, 0.016), compose([lx + Math.cos(a) * 0.112, ly, lz + Math.sin(a) * 0.112], [0, -a, 0]), '#3a342e'))
            }
            paperParts.push(part(new THREE.CylinderGeometry(0.105, 0.105, 0.28, 6, 1, true), compose([lx, ly, lz]), '#ffffff'))
        }
        yield
        return { logs: merge(logParts), timber: merge(woodParts), shakes: merge(shakeParts), metal: merge(ironParts), stones: merge(stoneParts), paper: merge(paperParts) }
    }
}

export function ForestShrine({ screen, photo, portal, bark, bell }) {
    const [x, y, z] = screen.position
    const { width, height } = screen
    const postX = width / 2 + 0.5
    const beamY = y + height / 2 + 0.55
    const { logs, timber, shakes, metal, stones, paper } = useMemo(() => shrineGeometry(screen), [screen])
    return <group name="shrine" position={[x, 0, z]}>
        <mesh geometry={logs} material={bark} />
        <mesh geometry={timber} material={SET.oak} />
        <mesh geometry={shakes} material={SET.shakes} />
        <mesh geometry={metal} material={SET.iron} />
        <mesh geometry={stones} material={SET.stone} />
        <mesh geometry={paper} material={SET.paper} />
        <group position={[0, y, 0]}>
            <PhotoScreen photo={photo} width={width} height={height} portal={portal} effect={{ brightness: 0.98 }} />
        </group>
        {[-1, 1].map(side => <Glow key={side} position={[side * (postX + 0.55), beamY - LANTERN_DROP, -0.12]} color="#ffb860" size={1.8} opacity={0.55} />)}
        {/* The photo's warmth, behind the frame so it never veils the print. */}
        <Glow position={[0, y, -0.4]} color={photo?.tint ?? '#ffe0b0'} size={Math.max(width, height) * 1.8} opacity={0.16} />
        {bell}
    </group>
}

// ------------------------------------------------------------ footbridge

// Two log stringers and split planks across the stream past the shrine,
// with a pole handrail on one side (out of bounds, set dressing).
function buildFootbridge() {
    {
        const random = seeded(1212)
        asset('footbridge')
        const logParts = []
        for (const side of [-1, 1]) {
            logParts.push(part(barkUV(new THREE.CylinderGeometry(0.13, 0.15, 4.2, 10, 2, true), 0.2, 2.1).rotateZ(Math.PI / 2), compose([0, 0.16, side * 0.45], [0, 0, (random() - 0.5) * 0.04]), '#cfbfa8', mossy(0, 0.6)))
        }
        for (const end of [-1, 1]) for (const side of [-1, 1]) logParts.push(part(new THREE.CircleGeometry(0.13, 10).rotateY(end * Math.PI / 2), compose([end * 2.1, 0.16, side * 0.45]), '#b89a70'))
        // Handrail posts and rail on the downstream side.
        for (const px of [-1.7, 0, 1.7]) logParts.push(part(new THREE.CylinderGeometry(0.045, 0.055, 1.0, 7, 1, true), compose([px, 0.72, 0.62]), '#cfbfa8', mossy(0.3, 0.3)))
        logParts.push(part(new THREE.CylinderGeometry(0.04, 0.04, 3.8, 7, 1, true).rotateZ(Math.PI / 2), compose([0, 1.18, 0.62]), '#cfbfa8', mossy(0, 0.4)))
        const plankParts = []
        for (let index = 0; index < 18; index += 1) {
            const px = -1.9 + index * 0.225
            plankParts.push(part(grain(board(0.2, 0.05, 1.25 + random() * 0.1, 0.012)), compose([px, 0.32, (random() - 0.5) * 0.06], [(random() - 0.5) * 0.03, (random() - 0.5) * 0.06, 0]),
                new THREE.Color(WEATHERED).multiplyScalar(0.75 + random() * 0.2)))
        }
        return { logs: merge(logParts), planks: merge(plankParts) }
    }
}

export function ForestFootbridge({ bark, at = [-15.2, -39.6] }) {
    const { logs, planks } = prebuilt('forest-footbridge', buildFootbridge)
    return <group name="footbridge" position={[at[0], 0, at[1]]}>
        <mesh geometry={logs} material={bark} />
        <mesh geometry={planks} material={SET.oak} />
    </group>
}

// ------------------------------------------------------------------- axe

// A felling axe left bitten into the top of the stump.
export function ForestAxe({ stump }) {
    const [sx, , sz] = stump.position
    const { handle, head } = useMemo(() => {
        asset('axe')
        const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.03, 0.32, 0), new THREE.Vector3(-0.01, 0.68, 0))
        const handle = part(new THREE.TubeGeometry(curve, 12, 0.017, 7), null, '#c8a070')
        const blade = new THREE.Shape()
        blade.moveTo(-0.05, -0.03); blade.lineTo(0.05, -0.03); blade.lineTo(0.06, -0.04); blade.quadraticCurveTo(0.14, -0.07, 0.17, -0.09)
        blade.quadraticCurveTo(0.18, 0, 0.17, 0.09); blade.quadraticCurveTo(0.14, 0.07, 0.06, 0.04); blade.lineTo(0.05, 0.03); blade.lineTo(-0.05, 0.03); blade.closePath()
        const head = part(new THREE.ExtrudeGeometry(blade, { depth: 0.026, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.003, bevelSegments: 1 }).translate(0, 0, -0.013),
            compose([0, 0.66, 0], [0, 0, 0]), '#ffffff', (color, point) => color.multiplyScalar(point.x > 0.13 ? 9 : 4))
        return { handle: merge([handle]), head: merge([head]) }
    }, [])
    useLayoutEffect(() => () => { handle.dispose(); head.dispose() }, [handle, head])
    // Blade down in the cut face, handle leaning out over the edge.
    return <group name="axe" position={[sx + 0.06, 0.7 + 0.12, sz + 0.02]} rotation={[0.08, 0.6, Math.PI - 0.55]}>
        <group position={[0, -0.66 - 0.0, 0]}>
            <mesh geometry={handle} material={SET.oak} />
            <mesh geometry={head} material={SET.iron} />
        </group>
    </group>
}

// The bench (always the same) and the shrine for a photo of the room's own
// proportions, built in idle time once this module has loaded.
prebuildWhenIdle([
    signLetters,
    () => prebuilt('forest-footbridge', buildFootbridge),
    () => { const bench = museumPhotoTheme('forest')?.obstacles.find(item => item.size[0] === 0.7 && item.size[2] === 1.9); if (bench) benchGeometry(bench) },
    ...[museumPhotoTheme('forest')].filter(Boolean).map(theme => shrineFor(theme.screen)),
])
