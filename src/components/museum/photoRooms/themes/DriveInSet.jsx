import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Glow, paintedTexture, reliefMaps, seeded, signTexture, speckle } from '../kit'
import { GlowSprites, Merged, MergedInstances } from './DriveInRooftopMerged'
import { CANVAS, CHAIRS, COOLERS, STAND_WINDOWS, awningTexture, bake, boothClutter, menuBoards, standKitchen, tileMaterial } from './DriveInInteriors'
import { NeonSign } from './DriveInRooftopMotion'
import { prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { prefersReducedMotion } from './roomLife'
import { detailed } from './roomSurfaces'
import { DRIVE_IN_MARQUEE, DRIVE_IN_TOWER as TOWER } from '../../../../utils/museumDriveInLot'
import { bar, box, cylinder, lathe, metal, partsBuilder, plateGeometry, rod, roundedBox, sphere, torus, transform, tube } from './DriveInRooftopParts'
import { pictureMaterial } from './filmLooks'

// The Starlight Drive-In's built pieces, modelled part by part: the speaker
// posts, the ticket booth, the frames that hold the roof signs up, the snack
// bar's windows and awning, the booth's fittings, and folks' camp chairs and
// coolers. Each merges into a few meshes per material.


// ------------------------------------------------------------ speaker posts

// A perforated speaker grille with a chrome rim, as a texture.
const grilleTexture = () => paintedTexture('drivein-speaker-grille', 128, context => {
    context.fillStyle = '#2a2d30'
    context.fillRect(0, 0, 128, 128)
    context.fillStyle = '#0c0d0e'
    for (let y = 4; y < 128; y += 8) for (let x = (y / 8) % 2 ? 8 : 4; x < 128; x += 8) {
        context.beginPath(); context.arc(x, y, 2.4, 0, Math.PI * 2); context.fill()
    }
}, { repeat: [1, 1] })

// A post with a speaker hung each side, as at every 1950s drive-in bay:
// a pole on a concrete footing, a junction box, hooks, and the speakers
// themselves (cast housings with a grille, a volume knob and a coiled cord).
function speakerParts() {
    const add = partsBuilder()
    add.add('concrete', cylinder(0.17, 0.2, 0.12, 12), [0, 0.06, 0])
    add.add('steel', cylinder(0.075, 0.075, 0.015, 12), [0, 0.127, 0])
    add.add('steel', cylinder(0.034, 0.038, 1.06, 12), [0, 0.65, 0])
    add.add('steel', sphere(0.042, 8, 5), [0, 1.19, 0])
    add.add('grey', box(0.13, 0.17, 0.09), [0, 0.86, 0.055])
    add.add('steel', cylinder(0.012, 0.012, 0.03, 6), [0, 0.86, 0.11], [Math.PI / 2, 0, 0])
    // A yoke across the top, with a hook down at each end.
    add.add('steel', box(0.52, 0.03, 0.04), [0, 1.13, 0])
    for (const side of [-1, 1]) {
        add.add('steel', box(0.02, 0.07, 0.02), [side * 0.22, 1.1, 0])
        // The speaker: housing, grille rim, nameplate, knob, and hanging tab.
        add.add('housing', roundedBox(0.22, 0.27, 0.11, 0.03), [side * 0.22, 0.93, 0])
        add.add('steel', torus(0.083, 0.008, 3, 14), [side * 0.22, 0.95, 0.056])
        add.add('steel', box(0.12, 0.025, 0.01), [side * 0.22, 0.835, 0.056])
        add.add('dark', cylinder(0.016, 0.018, 0.025, 10), [side * 0.22 + side * 0.06, 1.07, 0.02])
        add.add('housing', box(0.05, 0.03, 0.03), [side * 0.22, 1.07, 0])
        // The cord: from the speaker's foot, looping down and back to the junction box.
        add.add('dark', tube([[side * 0.22, 0.8, -0.02], [side * 0.2, 0.62, -0.05], [side * 0.12, 0.52, -0.04], [side * 0.04, 0.6, 0.02], [side * 0.03, 0.8, 0.07]], 0.007, 9, 3), [0, 0, 0])
    }
    return add.build()
}

export function SpeakerPosts({ posts, env }) {
    const materials = useMemo(() => ({
        concrete: detailed('concrete', { color: '#8a877f', roughness: 0.95, vertexColors: true }),
        steel: metal('#5b6266', 0.35, 0.75, env),
        grey: metal('#6f7579', 0.45, 0.5, env),
        housing: metal('#9aa1a4', 0.32, 0.6, env),
        dark: detailed('rubber', { color: '#141516', roughness: 0.7, vertexColors: true }),
        grille: new THREE.MeshStandardMaterial({ map: grilleTexture(), roughness: 0.7, metalness: 0.3 }),
    }), [env])
    const parts = useMemo(() => {
        const result = speakerParts()
        // The grilles, round, in the rims.
        const add = partsBuilder()
        for (const side of [-1, 1]) add.add('grille', new THREE.CircleGeometry(0.078, 24), [side * 0.22, 0.95, 0.0555])
        return { ...result, ...add.build() }
    }, [])
    const items = useMemo(() => posts.map(post => ({ position: [post.position[0], 0, post.position[2]], rotation: [0, post.rotationY ?? 0, 0] })), [posts])
    return <MergedInstances name="speaker-posts" parts={parts} materials={materials} items={items} />
}

// ------------------------------------------------------------ ticket booth

const TICKET_LETTERS = { lines: [{ text: 'TICKETS', height: 0.28, colour: '#ffa42e' }], border: { width: 1.56, height: 0.4, colour: '#ff4a3a' }, tube: 0.021, stand: 0.045, faults: [3], seed: 5 }

// The ticket booth at the gate, a small kiosk: a stucco base, walls with a
// framed service window to the lane (the counter runs out through it as the
// sill, a pay ledge on brackets outside), glazed side windows, a lit room
// inside (its things on the counter and on a shelf on the solid back wall),
// a red roof with a checker band, an awning hung from the roof on stays,
// and the TICKETS sign standing on the roof on posts with kickers.
// In its frame the service window faces +z; the walls are 1.76 across.
const TICKET_GLOWS = [{ position: [0, 1.6, 0.1], color: '#ffc27a', size: 3.2, opacity: 0.35 }, { position: [0, 2.62, 0.3], color: '#ffa63a', size: 3.0, opacity: 0.4 }]
const KIOSK = { outer: 0.88, inner: 0.8, sill: 1.06, head: 1.9, top: 2.06, opening: 0.6, side: [-0.4, 0.5, 1.2] }
export function TicketBooth({ position, rotationY, stucco, env }) {
    const materials = useMemo(() => ({
        stucco,
        red: metal('#a8302f', 0.45, 0.2, env),
        trim: metal('#d8d2c4', 0.3, 0.6, env),
        dark: detailed('paint', { color: '#1c1a18', roughness: 0.7, vertexColors: true }),
        wood: detailed('timber', { color: '#7a5434', roughness: 0.6, vertexColors: true }, { tile: 0.6 }),
        concrete: detailed('concrete', { color: '#7c7a74', roughness: 0.95, vertexColors: true }),
        board: detailed('paint', { color: '#15181b', roughness: 0.6, vertexColors: true }),
        inside: new THREE.MeshBasicMaterial({ color: '#e7b678', side: THREE.BackSide, toneMapped: false, vertexColors: true }),
        glass: new THREE.MeshStandardMaterial({ color: '#cfe0ea', roughness: 0.04, metalness: 0.5, transparent: true, opacity: 0.16, envMap: env,
            envMapIntensity: 1.6, depthWrite: false, vertexColors: true }),
        checker: tileMaterial(),
        awning: detailed('cloth', { map: awningTexture([2, 1]), roughness: 0.8 }, CANVAS),
        clutter: new THREE.MeshBasicMaterial({ vertexColors: true, color: '#ffe2bc' }),
        fan: new THREE.MeshBasicMaterial({ color: '#c8b98a', side: THREE.DoubleSide }),
    }), [stucco, env])
    useLayoutEffect(() => () => ['red', 'trim', 'dark', 'wood', 'concrete', 'board', 'inside', 'glass', 'checker', 'awning', 'clutter', 'fan'].forEach(key => materials[key].dispose()), [materials])
    const parts = useMemo(() => {
        const add = partsBuilder()
        const { outer, inner, sill, head, top, opening } = KIOSK
        const [back, front, low] = KIOSK.side
        const wall = (outer + inner) / 2
        const thick = outer - inner
        add.add('concrete', box(1.96, 0.1, 1.96), [0, 0.05, 0])
        add.add('stucco', box(outer * 2, sill - 0.1, outer * 2), [0, (sill + 0.1) / 2, 0])
        add.add('red', box(1.8, 0.06, 1.8), [0, 1.0, 0])
        // The walls above the counter, piece by piece round their openings.
        for (const side of [-1, 1]) add.add('stucco', box(outer - opening, top - sill, thick), [side * (outer + opening) / 2, (sill + top) / 2, wall])
        add.add('stucco', box(opening * 2, top - head, thick), [0, (head + top) / 2, wall])
        add.add('stucco', box(outer * 2, top - sill, thick), [0, (sill + top) / 2, -wall])
        for (const side of [-1, 1]) {
            const x = side * wall
            add.add('stucco', box(thick, low - sill, inner * 2), [x, (sill + low) / 2, 0])
            add.add('stucco', box(thick, top - head, inner * 2), [x, (head + top) / 2, 0])
            add.add('stucco', box(thick, head - low, back + inner), [x, (low + head) / 2, (back - inner) / 2])
            add.add('stucco', box(thick, head - low, inner - front), [x, (low + head) / 2, (front + inner) / 2])
            // The side window's frame on the outside, its sill and its glass.
            const face = side * (outer + 0.015)
            for (const z of [back - 0.025, front + 0.025]) add.add('red', box(0.03, head - low + 0.05, 0.05), [face, (low + head + 0.05) / 2, z])
            add.add('red', box(0.03, 0.05, front - back + 0.1), [face, head + 0.025, (back + front) / 2])
            add.add('trim', box(0.06, 0.035, front - back + 0.14), [side * (outer + 0.03), low - 0.0175, (back + front) / 2])
            add.add('glass', box(0.01, head - low, front - back), [x, (low + head) / 2, (back + front) / 2])
        }
        // The service window: frame on the face, a sliding sash half across, the other half open to pay through.
        const face = outer + 0.015
        for (const side of [-1, 1]) add.add('red', box(0.05, head - sill + 0.01, 0.03), [side * (opening + 0.025), (sill + 0.04 + head + 0.05) / 2, face])
        add.add('red', box(opening * 2 + 0.1, 0.05, 0.03), [0, head + 0.025, face])
        add.add('glass', box(opening, head - sill - 0.04, 0.01), [-opening / 2, (sill + 0.04 + head) / 2, wall])
        add.add('trim', box(0.03, head - sill - 0.04, 0.03), [0, (sill + 0.04 + head) / 2, wall])
        for (const y of [sill + 0.055, head - 0.015]) add.add('trim', box(opening, 0.03, 0.03), [-opening / 2, y, wall])
        // The counter inside, and the sill running out through the opening as the pay ledge, on two brackets.
        add.add('wood', box(inner * 2, 0.04, 0.5), [0, sill + 0.02, inner - 0.25])
        add.add('wood', box(opening * 2, 0.04, 0.26), [0, sill + 0.02, inner + 0.13])
        for (const x of [-0.45, 0.45]) {
            add.add('trim', box(0.06, 0.1, 0.02), [x, 0.9, outer + 0.01])
            add.add('trim', bar([x, 0.88, outer + 0.012], [x, sill - 0.004, inner + 0.24], 0.03, 0.025), [0, 0, 0])
        }
        // The lit room (its near walls are culled, so it shows through the openings).
        add.add('inside', new THREE.BoxGeometry(1.59, top - 0.005 - (sill + 0.005), 1.59, 14, 10, 14), [0, (top - 0.005 + sill + 0.005) / 2, 0])
        // Roof: a red slab, the checker band above it and a cap.
        add.add('red', box(2.1, 0.1, 2.1), [0, top + 0.05, 0])
        add.add('checker', box(2.12, 0.08, 2.12), [0, top + 0.14, 0])
        add.add('dark', box(2.0, 0.03, 2.0), [0, top + 0.195, 0])
        // The awning, hung from the roof's front edge and held out on two stays.
        const [awnFrom, awnTo] = [[1.07, top - 0.01], [1.5, top - 0.18]]
        const slope = Math.atan2(awnFrom[1] - awnTo[1], awnTo[0] - awnFrom[0])
        add.add('awning', box(1.5, 0.015, Math.hypot(awnTo[0] - awnFrom[0], awnFrom[1] - awnTo[1])), [0, (awnFrom[1] + awnTo[1]) / 2, (awnFrom[0] + awnTo[0]) / 2], [slope, 0, 0])
        add.add('trim', rod([-0.78, awnFrom[1] + 0.005, awnFrom[0] + 0.01], [0.78, awnFrom[1] + 0.005, awnFrom[0] + 0.01], 0.015), [0, 0, 0])
        for (const x of [-0.7, 0.7]) {
            add.add('trim', box(0.05, 0.06, 0.04), [x, awnFrom[1] + 0.02, awnFrom[0]])
            add.add('trim', bar([x, 1.6, outer + 0.012], [x, awnTo[1] - 0.015, awnTo[0] - 0.04], 0.025, 0.02), [0, 0, 0])
            add.add('trim', box(0.06, 0.08, 0.015), [x, 1.6, outer + 0.0075])
        }
        // The TICKETS sign on the roof: a backer with a bright edge, two posts behind, kicked back to the roof.
        const roof = top + 0.21
        const [signY, signW, signH, signFace, signDepth] = [roof + 0.36, 1.7, 0.5, 0.14, 0.08]
        add.add('board', box(signW, signH, signDepth), [0, signY, signFace - signDepth / 2])
        for (const side of [-1, 1]) {
            add.add('trim', box(signW + 0.02, 0.03, 0.03), [0, signY + side * signH / 2, signFace - 0.012])
            add.add('trim', box(0.03, signH + 0.02, 0.03), [side * signW / 2, signY, signFace - 0.012])
        }
        const postTop = signY + signH / 2 - 0.06
        const postZ = signFace - signDepth - 0.025
        for (const x of [-0.55, 0.55]) {
            add.add('dark', box(0.05, postTop - roof, 0.05), [x, (postTop + roof) / 2, postZ])
            add.add('dark', box(0.14, 0.012, 0.12), [x, roof + 0.006, postZ])
            add.add('dark', bar([x, roof + (postTop - roof) * 0.75, postZ - 0.02], [x, roof + 0.02, postZ - 0.4], 0.035), [0, 0, 0])
            add.add('dark', box(0.1, 0.012, 0.1), [x, roof + 0.006, postZ - 0.4])
        }
        const built = add.build()
        built.inside = bake(built.inside, [[0, 1.85, 0.1, 0.35]], { ambient: 0.75, floor: 1.0 })
        built.clutter = boothClutter()
        return built
    }, [])
    // The desk fan: turning its head slowly from side to side, blades spinning.
    const fan = useRef(null)
    const blades = useMemo(() => {
        const add = partsBuilder()
        for (let blade = 0; blade < 3; blade += 1) add.add('clutter', new THREE.CircleGeometry(0.038, 10), [Math.cos(blade * 2.094) * 0.042, Math.sin(blade * 2.094) * 0.042, 0], [0.35, 0.35, blade * 2.094], [1.15, 0.8, 1], '#d8cfa8')
        return add.build().clutter
    }, [])
    useLayoutEffect(() => () => blades.dispose(), [blades])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }) => {
        if (!fan.current || reduced) return
        const t = clock.elapsedTime
        fan.current.rotation.y = -0.6 + 0.5 * Math.sin(t * 0.7)
        fan.current.children[0].rotation.z = t * 27
    })
    return <group name="ticket-booth" position={position} rotation={[0, rotationY, 0]}>
        <Merged parts={parts} materials={materials} />
        <NeonSign sign={TICKET_LETTERS} position={[0, KIOSK.top + 0.57, 0.141]} />
        <group ref={fan} position={[0.6, 1.34, 0.42]} rotation={[0, -0.6, 0]}>
            <mesh geometry={blades} material={materials.fan} position={[0, 0, 0.02]} />
            <mesh material={materials.fan} position={[0, 0, 0.012]}><torusGeometry args={[0.092, 0.005, 4, 18]} /></mesh>
        </group>
        <GlowSprites items={TICKET_GLOWS} />
    </group>
}

// ------------------------------------------------------ roof sign frames

// A box-sign frame: a backer with a bright edge on posts, kicked back to
// the roof. `width` and `height` are the backer's; it stands at `y` (its
// centre) over a roof at `roof`, its face at local z = `face`.
export function SignFrame({ width, height, y, roof, face, depth = 0.1, posts = [-0.35, 0.35], backer = '#14181c', env, name }) {
    const materials = useMemo(() => ({
        backer: metal(backer, 0.55, 0.4, env, { envMapIntensity: 0.6 }),
        trim: metal('#c9c3b4', 0.3, 0.8, env),
        steel: metal('#2e3236', 0.5, 0.7, env),
    }), [backer, env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        const z = face - depth / 2
        add.add('backer', plateGeometry(width, height, depth, 0.05, 0.012), [0, y, z])
        for (const side of [-1, 1]) {
            add.add('trim', box(width + 0.02, 0.03, 0.03), [0, y + side * height / 2, face - 0.012])
            add.add('trim', box(0.03, height + 0.02, 0.03), [side * width / 2, y, face - 0.012])
        }
        const top = y + height / 2 - 0.08
        const back = face - depth - 0.04
        for (const fraction of posts) {
            const x = fraction * width
            add.add('steel', box(0.06, top - roof, 0.06), [x, (top + roof) / 2, back])
            add.add('steel', box(0.16, 0.012, 0.14), [x, roof + 0.006, back])
            add.add('steel', bar([x, roof + (top - roof) * 0.7, back], [x, roof + 0.02, back - (top - roof) * 0.7], 0.04), [0, 0, 0])
            add.add('steel', box(0.12, 0.012, 0.1), [x, roof + 0.006, back - (top - roof) * 0.7])
        }
        return add.build()
    }, [width, height, y, roof, face, depth, posts])
    return <Merged name={name} parts={parts} materials={materials} />
}

// ------------------------------------------------------- snack bar fittings


// The signs over the three windows, one above another on one sheet.
const HEADERS = ['HOT DOGS', 'POPCORN', 'COLD DRINKS']
const windowHeaders = () => signTexture('drivein-window-headers', 512, 216, (context, width) => HEADERS.forEach((text, row) => {
    const height = 72
    context.save()
    context.translate(0, row * height)
    context.fillStyle = '#2e6f73'
    context.fillRect(0, 0, width, height)
    context.strokeStyle = '#f4efe4'
    context.lineWidth = 4
    context.strokeRect(5, 5, width - 10, height - 10)
    context.fillStyle = '#fff4dc'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    let size = 44
    context.font = `bold ${size}px "Trebuchet MS", sans-serif`
    while (context.measureText(text).width > width - 40 && size > 20) {
        size -= 2
        context.font = `bold ${size}px "Trebuchet MS", sans-serif`
    }
    context.fillText(text, width / 2, height / 2 + 2)
    context.restore()
}))
let planes = null
const headerPlanes = () => planes ??= HEADERS.map((_, row) => {
    const plane = new THREE.PlaneGeometry(1.3, 0.18)
    const uv = plane.getAttribute('uv')
    for (let corner = 0; corner < 4; corner += 1) uv.setY(corner, (uv.getY(corner) + 2 - row) / 3)
    return plane
})

const menuTexture = () => signTexture('drivein-menu2', 256, 288, (context, width, height) => {
    context.fillStyle = '#1c1a17'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#ff8a5b'
    context.font = 'bold 30px "Trebuchet MS", sans-serif'
    context.textAlign = 'center'
    context.fillText('MENU', width / 2, 40)
    context.fillRect(30, 52, width - 60, 3)
    context.textAlign = 'left'
    context.font = 'bold 24px "Trebuchet MS", sans-serif'
    ;[['POPCORN', '25¢'], ['HOT DOGS', '35¢'], ['MALTS', '30¢'], ['SODA POP', '10¢'], ['CANDY', '5¢']].forEach(([item, price], index) => {
        context.fillStyle = '#ffe9b8'
        context.fillText(item, 22, 96 + index * 40)
        context.fillStyle = '#ff8a5b'
        context.textAlign = 'right'
        context.fillText(price, width - 22, 96 + index * 40)
        context.textAlign = 'left'
    })
})

// Frames, sashes and headers round the serving windows, brackets under the
// counters, the awning's scalloped valance and stays, and the menu board on
// the open end wall. In the stand's frame: the front wall faces +z at z 2.3.
export function StandFittings({ env }) {
    const materials = useMemo(() => ({
        trim: metal('#d8d2c4', 0.3, 0.6, env),
        steel: metal('#3a3e42', 0.45, 0.7, env),
        glass: new THREE.MeshStandardMaterial({ color: '#dfe9ee', roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.18, envMap: env,
            envMapIntensity: 1.6, depthWrite: false, vertexColors: true }),
        valance: detailed('cloth', { map: awningTexture([1 / 2.4, 1]), roughness: 0.8, side: THREE.DoubleSide, vertexColors: true }, CANVAS),
        board: detailed('timber', { color: '#4a3424', roughness: 0.6, vertexColors: true }, { tile: 0.6 }),
        menu: new THREE.MeshBasicMaterial({ map: menuTexture(), toneMapped: false }),
    }), [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        const face = 2.3
        for (const x of [-2, 0, 2]) {
            for (const y of [0.99, 2.11]) add.add('trim', box(1.6, 0.05, 0.07), [x, y, face + 0.035])
            for (const side of [-1, 1]) add.add('trim', box(0.05, 1.17, 0.07), [x + side * 0.775, 1.55, face + 0.035])
            // A sliding sash, half open, its frame and glass.
            add.add('glass', box(0.72, 1.06, 0.008), [x + 0.37, 1.55, face + 0.03])
            add.add('trim', box(0.03, 1.06, 0.03), [x + 0.01, 1.55, face + 0.04])
            // Brackets under the counter shelf.
            for (const side of [-1, 1]) add.add('steel', bar([x + side * 0.6, 0.58, face + 0.01], [x + side * 0.6, 0.875, face + 0.34], 0.03, 0.02), [0, 0, 0])
        }
        // Awning stays from the wall to its edge, a roller bar at the wall, and the scalloped valance.
        const edge = [3.4, 2.4]
        add.add('steel', rod([-3.6, 3.06, face + 0.04], [3.6, 3.06, face + 0.04], 0.035), [0, 0, 0])
        for (const x of [-3.4, 0, 3.4]) {
            add.add('steel', rod([x, 3.25, face + 0.02], [x, edge[1] + 0.03, edge[0] - 0.04], 0.015), [0, 0, 0])
            add.add('steel', box(0.08, 0.12, 0.03), [x, 3.25, face + 0.015])
        }
        const scallops = 24
        const shape = new THREE.Shape()
        const half = 3.6
        shape.moveTo(-half, 0)
        shape.lineTo(half, 0)
        shape.lineTo(half, -0.16)
        for (let index = scallops; index > 0; index -= 1) {
            const x1 = -half + (index - 1) * (2 * half / scallops)
            const xm = (x1 + (x1 + 2 * half / scallops)) / 2
            shape.quadraticCurveTo(xm, -0.3, x1, -0.16)
        }
        shape.lineTo(-half, 0)
        const valance = new THREE.ShapeGeometry(shape, 6)
        add.add('valance', valance, [0, edge[1] + 0.005, edge[0] + 0.005])
        valance.dispose()
        add.add('steel', rod([-3.6, edge[1], edge[0]], [3.6, edge[1], edge[0]], 0.018), [0, 0, 0])
        // The menu board's frame on the -x end wall (the +x end meets the projection tower).
        add.add('board', roundedBox(0.06, 1.42, 1.28, 0.02), [-3.53, 1.9, 0.6])
        return add.build()
    }, [])
    return <group name="stand-fittings">
        <Merged parts={parts} materials={materials} />
        {[-2, 0, 2].map((x, index) => <mesh key={x} position={[x, 2.25, 2.305]}>
            <primitive object={headerPlanes()[index]} attach="geometry" /><meshBasicMaterial map={windowHeaders()} toneMapped={false} /></mesh>)}
        <mesh material={materials.menu} position={[-3.565, 1.9, 0.6]} rotation={[0, -Math.PI / 2, 0]}><planeGeometry args={[1.12, 1.26]} /></mesh>
        <Glow position={[-3.9, 1.9, 0.6]} color="#ffb070" size={1.8} opacity={0.18} />
    </group>
}

// ---------------------------------------------------- projection tower

// The projection tower's fittings, in its frame (the front, to the lot and
// the screen, faces +z): the upper booth's projection port with its frame
// and sill, the projectionist's look-out port and a louvred vent beside it,
// a vent stack and an air unit on its roof, a downpipe down its corner; on
// the ground floor an extinguisher by the rewind window and the meter with
// its conduit. The ground floor is 6.2 by 4.6 (front at z 2.3, roof at
// 3.96); the booth on it 4.4 by 3.4 (front at z 1.9, roof at 6.7).
export function TowerFittings({ env }) {
    const materials = useMemo(() => ({
        trim: metal('#8a2c2c', 0.5, 0.15, env),
        steel: metal('#6a6d70', 0.45, 0.65, env),
        dark: detailed('paint', { color: '#1e2022', roughness: 0.7, vertexColors: true }),
    }), [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        const { booth, port, front, roof } = TOWER
        const face = booth.front
        // The projection port's frame and sill.
        for (const side of [-1, 1]) {
            add.add('trim', box(1.48, 0.08, 0.08), [0, port + side * 0.39, face + 0.04])
            add.add('trim', box(0.08, 0.7, 0.08), [side * 0.7, port, face + 0.04])
        }
        add.add('trim', box(1.6, 0.05, 0.18), [0, port - 0.455, face + 0.09])
        // The look-out port and the louvred vent.
        add.add('dark', box(0.42, 0.3, 0.02), [-1.45, port + 0.02, face + 0.01])
        for (const side of [-1, 1]) {
            add.add('trim', box(0.52, 0.05, 0.06), [-1.45, port + 0.02 + side * 0.175, face + 0.03])
            add.add('trim', box(0.05, 0.3, 0.06), [-1.45 + side * 0.235, port + 0.02, face + 0.03])
        }
        add.add('steel', box(0.62, 0.42, 0.04), [1.45, port + 0.4, face + 0.02])
        for (let slat = 0; slat < 5; slat += 1) add.add('dark', box(0.54, 0.05, 0.03), [1.45, port + 0.25 + slat * 0.075, face + 0.05], [0.6, 0, 0])
        // On the booth's roof: a vent stack with its cap, and an air unit on curbs (both behind the sign's kickers).
        const top = booth.roof
        add.add('steel', cylinder(0.18, 0.2, 0.9, 14), [1.4, top + 0.45, -0.95])
        add.add('steel', lathe('vent-cap2', [[0, 0.12], [0.3, 0], [0.33, 0], [0.32, 0.02], [0, 0.16]], 18), [1.4, top + 0.92, -0.95])
        for (const angle of [0, 2.1, 4.2]) add.add('steel', rod([1.4 + Math.cos(angle) * 0.17, top + 0.8, -0.95 + Math.sin(angle) * 0.17], [1.4 + Math.cos(angle) * 0.2, top + 0.93, -0.95 + Math.sin(angle) * 0.2], 0.01), [0, 0, 0])
        add.add('steel', roundedBox(0.9, 0.55, 0.7, 0.03), [-1.2, top + 0.355, -0.85])
        for (const x of [-1.5, -0.9]) add.add('dark', box(0.1, 0.08, 0.8), [x, top + 0.04, -0.85])
        add.add('dark', cylinder(0.24, 0.24, 0.02, 20), [-1.2, top + 0.64, -0.85])
        // A downpipe from a hopper under the checker band, down the booth's front corner to the lower roof.
        const [px, pz, hopper] = [booth.width / 2 + 0.15, face - 0.12, booth.top - 0.12]
        add.add('steel', box(0.16, 0.08, 0.16), [px, hopper - 0.04, pz])
        add.add('steel', cylinder(0.04, 0.04, hopper - 0.08 - (roof + 0.2), 10), [px, (hopper - 0.08 + roof + 0.2) / 2, pz])
        add.add('steel', tube([[px, roof + 0.25, pz], [px, roof + 0.1, pz + 0.06], [px, roof + 0.02, pz + 0.2]], 0.04, 8, 10), [0, 0, 0])
        for (const y of [roof + 0.9, booth.top - 0.6]) add.add('dark', box(0.16, 0.03, 0.05), [px - 0.08, y, pz])
        // Ground floor: an extinguisher on its bracket, and the meter with its conduit up to the roof.
        add.add('trim', cylinder(0.075, 0.075, 0.42, 14), [2.85, 0.9, front + 0.09])
        add.add('trim', sphere(0.075, 12, 6), [2.85, 1.11, front + 0.09], [0, 0, 0], [1, 0.6, 1])
        add.add('dark', box(0.04, 0.1, 0.03), [2.85, 1.2, front + 0.1])
        add.add('steel', box(0.2, 0.04, 0.1), [2.85, 0.94, front + 0.05])
        add.add('dark', tube([[2.86, 1.18, front + 0.12], [2.92, 1.1, front + 0.19], [2.94, 0.9, front + 0.19], [2.92, 0.78, front + 0.17]], 0.01, 10, 5), [0, 0, 0])
        add.add('dark', roundedBox(0.3, 0.4, 0.06, 0.02), [-2.85, 1.5, front + 0.03])
        add.add('steel', cylinder(0.08, 0.08, 0.05, 16), [-2.85, 1.55, front + 0.085], [Math.PI / 2, 0, 0])
        add.add('steel', cylinder(0.018, 0.018, TOWER.ground - 0.16 - 1.7, 8), [-2.85, (1.7 + TOWER.ground - 0.16) / 2, front + 0.03])
        add.add('steel', cylinder(0.018, 0.018, 1.3 - 0.3, 8), [-2.85, 0.8, front + 0.03])
        return add.build()
    }, [])
    return <Merged name="tower-fittings" parts={parts} materials={materials} />
}

// The restrooms beside the tower (in their frame the front, to the lot,
// faces +z at 2.3; 5 by 4.6 by 3.4): stucco walls, the teal base and roof
// slab with the checker band, two doors with their signs and lamps, and a
// drinking fountain between them.
const restroomSigns = () => signTexture('drivein-restrooms', 512, 128, (context, width, height) => {
    context.fillStyle = '#2e6f73'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#fff4dc'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.font = 'bold 66px "Trebuchet MS", sans-serif'
    ;['GUYS', 'GALS'].forEach((word, index) => context.fillText(word, (index + 0.5) * width / 2, height / 2 + 3))
    context.strokeStyle = '#f4efe4'
    context.lineWidth = 6
    for (const index of [0, 1]) context.strokeRect(index * width / 2 + 8, 8, width / 2 - 16, height - 16)
})
const RESTROOM_DOORS = [-1.2, 1.2]
const RESTROOM_GLOWS = RESTROOM_DOORS.map(x => ({ position: [x, 3.02, 2.45], color: '#ffd9a0', size: 1.6, opacity: 0.45 }))
export function Restrooms({ position, rotationY, stucco, env }) {
    const materials = useMemo(() => ({
        stucco,
        teal: detailed('paint', { color: '#2e6f73', roughness: 0.6, metalness: 0.2, vertexColors: true }),
        checker: tileMaterial(),
        door: metal('#3f7c80', 0.5, 0.2, env, { detail: { chips: 0.12, rust: 0.1 } }),
        steel: metal('#b4b8bc', 0.3, 0.8, env),
        dark: detailed('paint', { color: '#1e2022', roughness: 0.7, vertexColors: true }),
        signs: new THREE.MeshBasicMaterial({ map: restroomSigns(), toneMapped: false }),
        bulb: new THREE.MeshBasicMaterial({ color: '#ffe6b8', toneMapped: false }),
    }), [stucco, env])
    useLayoutEffect(() => () => ['teal', 'checker', 'door', 'steel', 'dark', 'signs', 'bulb'].forEach(key => materials[key].dispose()), [materials])
    const parts = useMemo(() => {
        const add = partsBuilder()
        const face = 2.3
        add.add('stucco', box(5, 3.4, 4.6), [0, 1.7, 0])
        add.add('teal', box(5.1, 0.3, 4.7), [0, 0.15, 0])
        add.add('checker', box(5.2, 0.16, 4.8), [0, 3.32, 0])
        add.add('teal', box(5.4, 0.16, 5), [0, 3.48, 0])
        for (const [index, x] of RESTROOM_DOORS.entries()) {
            // A door in its frame, a kick plate and a push plate, a step; its sign above and a lamp over that.
            add.add('door', roundedBox(0.9, 2.05, 0.05, 0.01), [x, 0.3 + 1.025, face + 0.025])
            for (const side of [-1, 1]) add.add('dark', box(0.07, 2.16, 0.07), [x + side * 0.5, 0.3 + 1.08, face + 0.035])
            add.add('dark', box(1.07, 0.07, 0.07), [x, 0.3 + 2.16 + 0.035, face + 0.035])
            add.add('steel', box(0.8, 0.22, 0.012), [x, 0.43, face + 0.056])
            add.add('steel', box(0.1, 0.3, 0.012), [x + (index ? -0.3 : 0.3), 1.35, face + 0.056])
            add.add('dark', box(1.1, 0.29, 0.32), [x, 0.145, face + 0.16])
            add.add('dark', box(0.84, 0.28, 0.04), [x, 2.86, face + 0.02])
            const sign = new THREE.PlaneGeometry(0.76, 0.2)
            const uv = sign.getAttribute('uv')
            for (let vertex = 0; vertex < uv.count; vertex += 1) uv.setX(vertex, (uv.getX(vertex) + index) / 2)
            add.add('signs', sign, [x, 2.86, face + 0.041])
            sign.dispose()
            add.add('dark', box(0.2, 0.05, 0.18), [x, 3.14, face + 0.09])
            add.add('bulb', box(0.16, 0.01, 0.14), [x, 3.11, face + 0.09])
        }
        // The drinking fountain: a steel basin on a bracket, its bubbler and push button.
        add.add('steel', roundedBox(0.44, 0.1, 0.3, 0.03), [0, 0.86, face + 0.16])
        add.add('steel', box(0.2, 0.5, 0.06), [0, 0.56, face + 0.03])
        add.add('steel', cylinder(0.015, 0.02, 0.06, 8), [0, 0.94, face + 0.14])
        add.add('dark', cylinder(0.025, 0.025, 0.02, 10), [0.16, 0.88, face + 0.31], [Math.PI / 2, 0, 0])
        // A vent stack on the roof.
        add.add('dark', cylinder(0.06, 0.06, 0.4, 10), [1.6, 3.56 + 0.2, -1.2])
        add.add('steel', cylinder(0.02, 0.1, 0.07, 12), [1.6, 3.56 + 0.43, -1.2])
        return add.build()
    }, [])
    return <group name="restrooms" position={position} rotation={[0, rotationY, 0]}>
        <Merged parts={parts} materials={materials} />
        <RoofGravel width={5.3} depth={4.9} y={3.562} />
        <GlowSprites items={RESTROOM_GLOWS} />
    </group>
}

// ------------------------------------------------------- snack bar roof

const gravelTexture = () => paintedTexture('drivein-roof-gravel', 256, (context, size, random) => speckle(context, size, random, {
    base: '#5c5a55', flecks: ['#6e6b64', '#4a4844', '#7a766e', '#3e3c38', '#86827a'], blotches: [['rgba(30,28,26,0.25)', 14, 40]], count: 9000, flecksSize: [1, 3],
}), { repeat: [4, 3] })

// The snack bar's flat roof (top at y 3.56, 7.4 by 5): tar and gravel, the
// kitchen's upblast exhaust fan on its curb, a condensing unit with its fan
// grille and copper lines over the back edge, a hatch and vent stacks.
export function StandRoof({ env }) {
    const materials = useMemo(() => ({
        steel: metal('#9a9ea2', 0.42, 0.7, env),
        dark: detailed('rubber', { color: '#2a2c2e', roughness: 0.75, vertexColors: true }),
        paint: metal('#d8d0bc', 0.55, 0.2, env, { envMapIntensity: 0.5 }),
        copper: metal('#b0683c', 0.35, 0.85, env, { kind: 'bronze', detail: { stain: ['#3f7a5e', 0.35] } }),
    }), [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        const roof = 3.56
        // Exhaust fan: a curb, the spun bell housing, a grease box at its foot.
        const [fx, fz] = [-2.2, -1.45]
        add.add('dark', roundedBox(0.84, 0.34, 0.84, 0.02), [fx, roof + 0.17, fz])
        add.add('steel', box(0.9, 0.03, 0.9), [fx, roof + 0.355, fz])
        add.add('steel', lathe('upblast', [[0, 0], [0.42, 0], [0.42, 0.035], [0.35, 0.09], [0.32, 0.38], [0.355, 0.42], [0.355, 0.47], [0.24, 0.49], [0, 0.49]], 24), [fx, roof + 0.37, fz])
        add.add('dark', torus(0.3, 0.012, 5, 24), [fx, roof + 0.87, fz], [Math.PI / 2, 0, 0])
        add.add('steel', roundedBox(0.22, 0.16, 0.16, 0.02), [fx + 0.5, roof + 0.08, fz + 0.2])
        add.add('dark', cylinder(0.012, 0.012, 0.5, 6), [fx + 0.36, roof + 0.32, fz + 0.2], [0, 0, 0.6])
        // Condensing unit on two rails: louvred sides, a fan grille on top.
        const [cx, cz] = [1.95, -1.45]
        for (const z of [-0.3, 0.3]) add.add('dark', box(1.2, 0.08, 0.1), [cx, roof + 0.04, cz + z])
        add.add('paint', roundedBox(1.1, 0.72, 0.8, 0.03), [cx, roof + 0.44, cz])
        for (const side of [-1, 1]) {
            for (let slat = 0; slat < 7; slat += 1) add.add('dark', box(0.96, 0.035, 0.02), [cx, roof + 0.18 + slat * 0.075, cz + side * 0.402], [side * 0.5, 0, 0])
        }
        add.add('dark', cylinder(0.3, 0.3, 0.02, 24), [cx, roof + 0.805, cz])
        for (const r of [0.12, 0.2, 0.28]) add.add('steel', torus(r, 0.006, 4, 24), [cx, roof + 0.82, cz], [Math.PI / 2, 0, 0])
        for (const angle of [0, Math.PI / 2]) add.add('steel', box(0.6, 0.012, 0.012), [cx, roof + 0.82, cz], [0, angle, 0])
        add.add('steel', cylinder(0.05, 0.05, 0.03, 12), [cx, roof + 0.83, cz])
        add.add('dark', box(0.2, 0.3, 0.02), [cx + 0.56, roof + 0.45, cz], [0, Math.PI / 2, 0])
        // Its lines: out of the side, along the roof and down over the back edge.
        for (const [offset, radius] of [[0, 0.018], [0.07, 0.011]]) {
            add.add('copper', tube([[cx + 0.56, roof + 0.25, cz - 0.15 + offset], [cx + 0.75, roof + 0.05, cz - 0.15 + offset], [cx + 0.85, roof + 0.03, -2.2 + offset * 0.2],
                [cx + 0.85, roof + 0.05, -2.58], [cx + 0.85, roof - 0.15, -2.62], [cx + 0.85, 2.42, -2.62], [cx + 0.85, 2.32, -2.31]], radius, 40, 6), [0, 0, 0])
        }
        for (const y of [3.1, 2.7]) add.add('dark', box(0.16, 0.03, 0.04), [cx + 0.85, y, -2.6])
        // A roof hatch and three vent stacks with rain caps.
        add.add('dark', roundedBox(0.9, 0.2, 0.9, 0.02), [-0.1, roof + 0.1, -1.75])
        add.add('steel', roundedBox(0.96, 0.05, 0.96, 0.015), [-0.1, roof + 0.225, -1.75])
        add.add('steel', box(0.12, 0.03, 0.04), [-0.1, roof + 0.25, -1.27])
        for (const [x, z, h] of [[-0.95, -2.05, 0.42], [3.05, -0.3, 0.34], [-3.1, 0.9, 0.3]]) {
            add.add('dark', cylinder(0.05, 0.05, h, 10), [x, roof + h / 2, z])
            add.add('dark', cylinder(0.09, 0.09, 0.04, 12), [x, roof + 0.02, z])
            add.add('steel', cylinder(0.02, 0.09, 0.06, 12), [x, roof + h + 0.06, z])
        }
        // Conduit from the hatch side to the sign's middle post.
        add.add('steel', tube([[-0.1, roof + 0.03, -1.25], [-0.05, roof + 0.03, -0.4], [0, roof + 0.03, 0.2], [0, roof + 0.2, 0.36]], 0.014, 16, 6), [0, 0, 0])
        return add.build()
    }, [])
    return <group name="stand-roof">
        <Merged parts={parts} materials={materials} />
        <RoofGravel width={7.3} depth={4.9} y={3.562} />
    </group>
}

// A flat roof's tar and gravel, laid over the roof's top at `y`.
export function RoofGravel({ width, depth, y }) {
    const material = useMemo(() => {
        const map = gravelTexture()
        return new THREE.MeshStandardMaterial({ map, roughness: 0.94, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })
    }, [])
    useLayoutEffect(() => () => material.dispose(), [material])
    return <mesh material={material} position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[width, depth]} /></mesh>
}

// ------------------------------------------------- entrance gate, marquee

// Weathered timber, the grain running along v.
const timberTexture = () => paintedTexture('drivein-timber', 256, (context, size, random) => {
    context.fillStyle = '#5a4130'
    context.fillRect(0, 0, size, size)
    for (let line = 0; line < 70; line += 1) {
        context.strokeStyle = `rgba(${random() < 0.5 ? '34,22,14' : '128,98,70'},${0.15 + random() * 0.3})`
        context.lineWidth = 0.6 + random() * 1.8
        const x = random() * size
        context.beginPath(); context.moveTo(x, 0)
        for (let y = 0; y <= size; y += 16) context.lineTo(x + Math.sin(y * 0.03 + line) * 2, y)
        context.stroke()
    }
    for (let check = 0; check < 6; check += 1) {
        context.fillStyle = 'rgba(16,10,6,0.6)'
        context.fillRect(random() * size, random() * size, 1.5, 20 + random() * 60)
    }
    context.fillStyle = 'rgba(30,18,10,0.55)'
    for (let knot = 0; knot < 3; knot += 1) { context.beginPath(); context.ellipse(random() * size, random() * size, 4, 9, 0, 0, Math.PI * 2); context.fill() }
})

// The entrance arch's timbers (world frame, the gap centred on `x` in the
// fence at `z`): posts on footings with steel caps, knee braces, the beam,
// and the rods the sign hangs from.
export function GateTimbers({ env, x: centre, z }) {
    const materials = useMemo(() => {
        const map = timberTexture()
        const timber = new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 1.8, roughness: [0.95, 0.8] }), vertexColors: true })
        return {
            post: timber,
            beam: timber,
            steel: metal('#3a3d40', 0.5, 0.7, env),
            concrete: detailed('concrete', { color: '#76736c', roughness: 0.95, vertexColors: true }),
        }
    }, [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        for (const side of [-1, 1]) {
            const x = centre + side * 2.4
            add.add('concrete', roundedBox(0.5, 0.16, 0.5, 0.03), [x, 0.08, z])
            add.add('post', roundedBox(0.3, 4.66, 0.3, 0.025), [x, 0.16 + 2.33, z])
            add.add('steel', box(0.34, 0.12, 0.34), [x, 0.22, z])
            for (const bolt of [-1, 1]) add.add('steel', cylinder(0.02, 0.02, 0.02, 6), [x + bolt * 0.1, 0.22, z + 0.171], [Math.PI / 2, 0, 0])
            add.add('beam', bar([x - side * 0.14, 4.25, z], [x - side * 0.5, 4.74, z], 0.12, 0.12), [0, 0, 0])
            add.add('steel', box(0.04, 0.24, 0.32), [centre + side * 2.7, 4.85, z])
            add.add('steel', cylinder(0.012, 0.012, 0.1, 6), [centre + side * 1.6, 4.69, z])
            add.add('steel', torus(0.03, 0.007, 4, 10), [centre + side * 1.6, 4.63, z])
        }
        add.add('beam', roundedBox(5.4, 0.22, 0.3, 0.025), [centre, 4.85, z])
        const built = add.build()
        // The beam's grain runs along it: the same picture, turned.
        const uv = built.beam.getAttribute('uv')
        for (let index = 0; index < uv.count; index += 1) uv.setXY(index, uv.getY(index), uv.getX(index))
        return built
    }, [centre, z])
    return <Merged name="entrance-timbers" parts={parts} materials={materials} />
}

// The marquee's structure (in its own frame, the boards facing +z): a round
// steel pole either side of the boards (clear of them) on footings with base
// plates and bolts, arms from the poles to the boards' edges, a service
// ladder up the right pole's back and a catwalk behind, between the boards.
// The name box spans x ±2.9 (y 5.7 to 8.3), the letter board ±2.5 (3.6 to 5.5).
const MARQUEE_POSTS = DRIVE_IN_MARQUEE.posts
export function MarqueeFrame({ env }) {
    const materials = useMemo(() => ({
        steel: metal('#3d4247', 0.42, 0.7, env),
        concrete: detailed('concrete', { color: '#76736c', roughness: 0.95, vertexColors: true }),
    }), [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        const z = -0.08
        for (const side of [-1, 1]) {
            const x = side * MARQUEE_POSTS
            add.add('concrete', roundedBox(0.7, 0.2, 0.7, 0.04), [x, 0.1, z])
            add.add('steel', box(0.46, 0.03, 0.46), [x, 0.215, z])
            for (const [bx, bz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add.add('steel', cylinder(0.018, 0.018, 0.05, 6), [x + bx * 0.17, 0.25, z + bz * 0.17])
            add.add('steel', cylinder(0.12, 0.13, 8.52, 14), [x, 0.23 + 4.26, z])
            add.add('steel', sphere(0.13, 12, 8), [x, 8.75, z], [0, 0, 0], [1, 0.6, 1])
            // Arms out to the name box's and the letter board's edges.
            for (const y of [6.0, 8.0]) add.add('steel', box(0.25, 0.14, 0.14), [side * 3.02, y, z])
            for (const y of [3.9, 5.2]) add.add('steel', box(0.65, 0.12, 0.12), [side * 2.815, y, z])
        }
        // Ladder up the right pole's back, on two stand-offs.
        const ladder = -0.45
        for (const side of [-0.2, 0.2]) add.add('steel', cylinder(0.018, 0.018, 6.0, 6), [MARQUEE_POSTS + side, 0.25 + 3.0, ladder])
        for (let rung = 0; rung < 17; rung += 1) add.add('steel', cylinder(0.012, 0.012, 0.4, 5), [MARQUEE_POSTS, 0.55 + rung * 0.3, ladder], [0, 0, Math.PI / 2])
        for (const y of [2.5, 5.0]) add.add('steel', box(0.04, 0.04, 0.25), [MARQUEE_POSTS, y, (ladder - 0.21) / 2])
        // Catwalk behind the boards, between them, with its rail and the struts from the letter board's back.
        add.add('steel', box(5.9, 0.05, 0.6), [0, 5.6, -0.55])
        for (let x = -2.7; x <= 2.71; x += 0.9) add.add('steel', cylinder(0.015, 0.015, 0.875, 6), [x, 6.06, -0.83])
        for (const x of [-2.4, -0.8, 0.8, 2.4]) add.add('steel', bar([x, 5.25, -0.2], [x, 5.57, -0.8], 0.04), [0, 0, 0])
        add.add('steel', cylinder(0.02, 0.02, 5.9, 6), [0, 6.5, -0.83], [0, 0, Math.PI / 2])
        // The starburst's stem on the name box.
        add.add('steel', cylinder(0.03, 0.03, 0.6, 8), [0, 8.6, z])
        return add.build()
    }, [])
    return <Merged name="marquee-frame" parts={parts} materials={materials} />
}

// ----------------------------------------------------------- camp things

// A folding camp chair (in its own frame it faces -z): an X-braced tube
// frame, a fabric seat and back, armrests and a cup holder.
function campChair(add, frame, colour) {
    const at = add.within(frame)
    for (const side of [-1, 1]) {
        const x = side * 0.26
        at.add('frame', rod([x, 0, -0.2], [x, 0.64, -0.17], 0.012), [0, 0, 0])
        at.add('frame', rod([x, 0, 0.22], [x, 0.94, 0.34], 0.012), [0, 0, 0])
        at.add('frame', rod([x, 0.04, -0.19], [x, 0.4, 0.22], 0.01), [0, 0, 0])
        at.add('frame', rod([x, 0.04, 0.21], [x, 0.4, -0.18], 0.01), [0, 0, 0])
        at.add('frame', cylinder(0.018, 0.018, 0.02, 8), [x, 0.01, -0.2])
        at.add('frame', cylinder(0.018, 0.018, 0.02, 8), [x, 0.01, 0.22])
        at.add('fabric', roundedBox(0.07, 0.025, 0.42, 0.01), [side * 0.29, 0.645, 0.02], [0, 0, 0], 1, colour)
    }
    for (const z of [-0.18, 0.2]) at.add('frame', rod([-0.26, 0.4, z], [0.26, 0.4, z], 0.011), [0, 0, 0])
    at.add('fabric', roundedBox(0.5, 0.03, 0.42, 0.012), [0, 0.39, 0.01], [-0.06, 0, 0], 1, colour)
    at.add('fabric', roundedBox(0.5, 0.5, 0.03, 0.012), [0, 0.68, 0.28], [-0.14, 0, 0], 1, colour)
    at.add('frame', cylinder(0.04, 0.035, 0.07, 12, true), [0.33, 0.62, -0.12])
}

// A cooler: rounded body, white lid with hinge, side handles and a drain plug.
function cooler(add, frame, colour) {
    const at = add.within(frame)
    at.add('plastic', roundedBox(0.62, 0.34, 0.4, 0.04, 2), [0, 0.17, 0], [0, 0, 0], 1, colour)
    at.add('plastic', roundedBox(0.64, 0.07, 0.42, 0.03, 2), [0, 0.375, 0], [0, 0, 0], 1, '#eeeae2')
    at.add('plastic', box(0.5, 0.02, 0.02), [0, 0.345, 0.205], [0, 0, 0], 1, '#d8d4cc')
    for (const side of [-1, 1]) {
        at.add('plastic', roundedBox(0.03, 0.05, 0.16, 0.012), [side * 0.325, 0.27, 0], [0, 0, 0], 1, '#eeeae2')
        at.add('plastic', box(0.02, 0.06, 0.02), [side * 0.315, 0.25, -0.07], [0, 0, 0], 1, '#eeeae2')
        at.add('plastic', box(0.02, 0.06, 0.02), [side * 0.315, 0.25, 0.07], [0, 0, 0], 1, '#eeeae2')
    }
    at.add('plastic', cylinder(0.02, 0.02, 0.02, 8), [0.24, 0.05, -0.205], [Math.PI / 2, 0, 0], 1, '#eeeae2')
}

export function CampThings({ chairs, coolers, env }) {
    const materials = useMemo(() => ({
        frame: metal('#2a2c30', 0.4, 0.7, env),
        fabric: detailed('cloth', { color: '#ffffff', roughness: 0.85, vertexColors: true }, { tile: 0.12 }),
        plastic: detailed('plastic', { color: '#ffffff', roughness: 0.42, envMap: env, envMapIntensity: 0.4, vertexColors: true }),
    }), [env])
    const parts = useMemo(() => campParts(chairs, coolers), [chairs, coolers])
    return <Merged name="camp-things" parts={parts} materials={materials} />
}

const campParts = (chairs, coolers) => prebuilt(`drivein-camp:${chairs}:${coolers}`, () => {
    const add = partsBuilder()
    const random = seeded(17)
    const colours = ['#2f5f8a', '#3e6b48', '#a8402f']
    chairs.forEach(([x, z], index) => campChair(add, transform([x, 0, z], [0, (random() - 0.5) * 0.3, 0]), colours[index % colours.length]))
    coolers.forEach(([x, z, colour]) => cooler(add, transform([x, 0, z], [0, (random() - 0.5) * 0.4, 0]), colour))
    return add.build()
})

// ------------------------------------------------------------ snack bar kitchen

// Pendants over each counter, a lit warmer and cooler: pools of warm light, dim corners.
const kitchenParts = windows => prebuilt(`drivein-kitchen:${windows}`, () => {
    const built = standKitchen(windows)
    const lamps = [...windows.map(x => [x, 2.5, 1.3, 1.05]), [windows[1] - 0.35, 1.6, 0.7, 0.25], [3.0, 1.4, 0.8, 0.2]]
    return { geometry: bake(built.room, lamps, { ambient: 0.22 }), glass: built.glass }
})

export function StandInterior({ windows }) {
    const { geometry, glass } = useMemo(() => kitchenParts(windows), [windows])
    const material = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), [])
    const glassMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: '#dfeef4', transparent: true, opacity: 0.16, depthWrite: false }), [])
    const wall = useMemo(() => pictureMaterial(menuBoards(), '#a48b6e', { solid: true }), [])
    useLayoutEffect(() => () => { geometry.dispose(); glass.dispose(); material.dispose(); glassMaterial.dispose(); wall.dispose() }, [geometry, glass, material, glassMaterial, wall])
    return <group name="stand-kitchen">
        <mesh geometry={geometry} material={material} />
        <mesh geometry={glass} material={glassMaterial} renderOrder={2} />
        <mesh material={wall} position={[0, 1.65, 0.41]}><planeGeometry args={[6.7, 2.7]} /></mesh>
    </group>
}

// The kitchen and the camp things, built in idle time ahead of the visit.
prebuildWhenIdle([() => kitchenParts(STAND_WINDOWS), () => campParts(CHAIRS, COOLERS)])
