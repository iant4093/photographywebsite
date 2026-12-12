import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { Glow, paintedTexture, reliefMaps, seeded, signTexture, speckle } from '../kit'
import { Merged, MergedInstances } from './DriveInRooftopMerged'
import { bake, boothClutter, menuBoards, standKitchen } from './DriveInInteriors'
import { bar, box, cylinder, lathe, partsBuilder, plateGeometry, rod, roundedBox, sphere, torus, transform, tube } from './DriveInRooftopParts'

// The Starlight Drive-In's built pieces, modelled part by part: the speaker
// posts, the ticket booth, the frames that hold the roof signs up, the snack
// bar's windows and awning, the booth's fittings, and folks' camp chairs and
// coolers. Each merges into a few meshes per material.

const metal = (color, roughness, metalness, env, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, envMap: env,
    envMapIntensity: 1, vertexColors: true, ...extra })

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
    add.add('concrete', cylinder(0.17, 0.2, 0.12, 16), [0, 0.06, 0])
    add.add('steel', cylinder(0.075, 0.075, 0.015, 12), [0, 0.127, 0])
    add.add('steel', cylinder(0.034, 0.038, 1.06, 12), [0, 0.65, 0])
    add.add('steel', sphere(0.042, 10, 8), [0, 1.19, 0])
    add.add('grey', roundedBox(0.13, 0.17, 0.09, 0.015), [0, 0.86, 0.055])
    add.add('steel', cylinder(0.012, 0.012, 0.03, 6), [0, 0.86, 0.11], [Math.PI / 2, 0, 0])
    // A yoke across the top, with a hook down at each end.
    add.add('steel', roundedBox(0.52, 0.03, 0.04, 0.01), [0, 1.13, 0])
    for (const side of [-1, 1]) {
        add.add('steel', box(0.02, 0.07, 0.02), [side * 0.22, 1.1, 0])
        // The speaker: housing, grille rim, nameplate, knob, and hanging tab.
        add.add('housing', roundedBox(0.22, 0.27, 0.11, 0.035, 2), [side * 0.22, 0.93, 0])
        add.add('steel', torus(0.083, 0.008, 6, 24), [side * 0.22, 0.95, 0.056])
        add.add('steel', roundedBox(0.12, 0.025, 0.01, 0.004), [side * 0.22, 0.835, 0.056])
        add.add('dark', cylinder(0.016, 0.018, 0.025, 10), [side * 0.22 + side * 0.06, 1.07, 0.02])
        add.add('housing', roundedBox(0.05, 0.03, 0.03, 0.01), [side * 0.22, 1.07, 0])
        // The cord: from the speaker's foot, looping down and back to the junction box.
        add.add('dark', tube([[side * 0.22, 0.8, -0.02], [side * 0.2, 0.62, -0.05], [side * 0.12, 0.52, -0.04], [side * 0.04, 0.6, 0.02], [side * 0.03, 0.8, 0.07]], 0.007, 24, 5), [0, 0, 0])
    }
    return add.build()
}

export function SpeakerPosts({ posts, env }) {
    const materials = useMemo(() => ({
        concrete: new THREE.MeshStandardMaterial({ color: '#8a877f', roughness: 0.95, vertexColors: true }),
        steel: metal('#5b6266', 0.35, 0.75, env),
        grey: metal('#6f7579', 0.45, 0.5, env),
        housing: metal('#9aa1a4', 0.32, 0.6, env),
        dark: new THREE.MeshStandardMaterial({ color: '#141516', roughness: 0.7, vertexColors: true }),
        grille: new THREE.MeshStandardMaterial({ map: grilleTexture(), roughness: 0.7, metalness: 0.3 }),
    }), [env])
    const parts = useMemo(() => {
        const result = speakerParts()
        // The grilles, round, in the rims.
        const add = partsBuilder()
        for (const side of [-1, 1]) add.add('grille', new THREE.CircleGeometry(0.078, 24), [side * 0.22, 0.95, 0.0555])
        return { ...result, ...add.build() }
    }, [])
    const items = useMemo(() => posts.map(post => ({ position: [post.position[0], 0, post.position[2]] })), [posts])
    return <MergedInstances name="speaker-posts" parts={parts} materials={materials} items={items} />
}

// ------------------------------------------------------------ ticket booth

const ticketSign = () => signTexture('drivein-tickets', 512, 128, (context, width, height) => {
    context.clearRect(0, 0, width, height)
    context.font = 'bold 84px "Trebuchet MS", sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.shadowColor = '#ffb02e'
    context.shadowBlur = 24
    context.strokeStyle = '#ffcf6e'
    context.lineWidth = 5
    context.strokeText('TICKETS', width / 2, height / 2)
    context.fillStyle = '#fff4d6'
    context.fillText('TICKETS', width / 2, height / 2)
})

const checker = () => paintedTexture('drivein-checker', 128, context => {
    for (let x = 0; x < 8; x += 1) for (let y = 0; y < 2; y += 1) {
        context.fillStyle = (x + y) % 2 ? '#f2ece0' : '#16191c'
        context.fillRect(x * 16, y * 64, 16, 64)
    }
}, { repeat: [14, 1] })

// The ticket booth at the gate: a stucco base, a glazed booth lit from
// inside (counter, register and a roll of tickets), a red roof with a
// checker band, a ledge to pay across, and the TICKETS sign on its feet.
export function TicketBooth({ position, rotationY, stucco, env }) {
    const materials = useMemo(() => ({
        stucco,
        red: metal('#a8302f', 0.45, 0.2, env),
        trim: metal('#d8d2c4', 0.3, 0.6, env),
        dark: new THREE.MeshStandardMaterial({ color: '#1c1a18', roughness: 0.7, vertexColors: true }),
        wood: new THREE.MeshStandardMaterial({ color: '#7a5434', roughness: 0.6, vertexColors: true }),
        board: new THREE.MeshStandardMaterial({ color: '#15181b', roughness: 0.6, vertexColors: true }),
        inside: new THREE.MeshBasicMaterial({ color: '#e7b678', side: THREE.BackSide, toneMapped: false, vertexColors: true }),
        glass: new THREE.MeshStandardMaterial({ color: '#cfe0ea', roughness: 0.04, metalness: 0.5, transparent: true, opacity: 0.16, envMap: env,
            envMapIntensity: 1.6, depthWrite: false, vertexColors: true }),
        checker: new THREE.MeshStandardMaterial({ map: checker(), roughness: 0.6 }),
        clutter: new THREE.MeshBasicMaterial({ vertexColors: true, color: '#ffe2bc' }),
    }), [stucco, env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        add.add('stucco', box(1.7, 1.1, 1.7), [0, 0.55, 0])
        add.add('dark', box(1.76, 0.08, 1.76), [0, 0.04, 0])
        add.add('trim', box(1.76, 0.04, 1.76), [0, 1.11, 0])
        // The lit room: its inner walls, a counter, the register and a ticket roll.
        add.add('inside', new THREE.BoxGeometry(1.56, 0.96, 1.56, 4, 4, 4), [0, 1.61, 0])
        add.add('wood', box(1.5, 0.05, 0.42), [0, 1.42, 0.52])
        // Corner posts, a rail at counter height and the transom over the glass.
        for (const [x, z] of [[-0.79, -0.79], [0.79, -0.79], [-0.79, 0.79], [0.79, 0.79]]) add.add('red', box(0.08, 1.0, 0.08), [x, 1.6, z])
        for (const side of [-1, 1]) {
            add.add('red', box(1.5, 0.05, 0.05), [0, 2.06, side * 0.79])
            add.add('red', box(0.05, 0.05, 1.5), [side * 0.79, 2.06, 0])
            add.add('red', box(0.05, 0.04, 1.5), [side * 0.79, 1.5, 0])
        }
        add.add('red', box(1.5, 0.04, 0.05), [0, 1.5, -0.79])
        // The front glass stops short: a gap to pay through, over the ledge.
        add.add('glass', box(1.5, 0.52, 0.01), [0, 1.77, 0.79])
        add.add('glass', box(1.5, 0.94, 0.01), [0, 1.6, -0.79])
        for (const side of [-1, 1]) add.add('glass', box(0.01, 0.94, 1.5), [side * 0.79, 1.6, 0])
        add.add('trim', box(1.0, 0.04, 0.32), [0, 1.14, 0.98])
        for (const x of [-0.4, 0.4]) add.add('trim', bar([x, 1.12, 0.86], [x, 0.9, 0.86], 0.03, 0.03), [0, 0, 0])
        for (const x of [-0.4, 0.4]) add.add('trim', bar([x, 0.92, 0.86], [x, 1.12, 1.1], 0.025, 0.025), [0, 0, 0])
        // Roof: red slab, checker band underneath; the sign on two feet.
        add.add('red', box(2.3, 0.14, 2.3), [0, 2.16, 0])
        add.add('board', box(1.9, 0.6, 0.08), [0, 2.62, 0])
        add.add('trim', box(1.94, 0.03, 0.1), [0, 2.935, 0])
        add.add('trim', box(1.94, 0.03, 0.1), [0, 2.305, 0])
        for (const x of [-0.75, 0.75]) {
            add.add('dark', box(0.05, 0.1, 0.05), [x, 2.27, 0])
            add.add('dark', box(0.16, 0.012, 0.12), [x, 2.236, 0])
        }
        const built = add.build()
        built.inside = bake(built.inside, [[0, 1.95, 0, 0.35]], { ambient: 0.75, floor: 1.0 })
        built.clutter = boothClutter()
        return built
    }, [])
    const sign = useMemo(() => ticketSign(), [])
    return <group name="ticket-booth" position={position} rotation={[0, rotationY, 0]}>
        <Merged parts={parts} materials={materials} />
        <mesh position={[0, 2.08, 0]} material={materials.checker}><boxGeometry args={[2.1, 0.06, 2.1]} /></mesh>
        {[-1, 1].map(side => <mesh key={side} position={[0, 2.62, side * 0.042]} rotation={[0, side < 0 ? Math.PI : 0, 0]}>
            <planeGeometry args={[1.8, 0.48]} /><meshBasicMaterial map={sign} transparent toneMapped={false} depthWrite={false} /></mesh>)}
        <Glow position={[0, 1.65, 0]} color="#ffc27a" size={3.6} opacity={0.4} />
        <Glow position={[0, 2.62, 0]} color="#ffa63a" size={3.4} opacity={0.4} />
    </group>
}

// ------------------------------------------------------ roof sign frames

// A box-sign frame: a backer with a bright edge on posts, kicked back to
// the roof. `width` and `height` are the backer's; it stands at `y` (its
// centre) over a roof at `roof`, its face at local z = `face`.
export function SignFrame({ width, height, y, roof, face, depth = 0.1, posts = [-0.35, 0.35], backer = '#14181c', env, name }) {
    const materials = useMemo(() => ({
        backer: new THREE.MeshStandardMaterial({ color: backer, roughness: 0.55, metalness: 0.4, envMap: env, envMapIntensity: 0.6, vertexColors: true }),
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

const stripes = () => paintedTexture('drivein-awning', 256, context => {
    for (let index = 0; index < 8; index += 1) {
        context.fillStyle = index % 2 ? '#f4efe4' : '#c4252e'
        context.fillRect(index * 32, 0, 32, 256)
    }
}, { repeat: [1 / 2.4, 1] })

const windowHeader = text => signTexture(`drivein-window-${text}`, 512, 72, (context, width, height) => {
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
// the end wall. In the stand's frame: the front wall faces +z at z 2.3.
export function StandFittings({ env }) {
    const materials = useMemo(() => ({
        trim: metal('#d8d2c4', 0.3, 0.6, env),
        steel: metal('#3a3e42', 0.45, 0.7, env),
        glass: new THREE.MeshStandardMaterial({ color: '#dfe9ee', roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.18, envMap: env,
            envMapIntensity: 1.6, depthWrite: false, vertexColors: true }),
        valance: new THREE.MeshStandardMaterial({ map: stripes(), roughness: 0.8, side: THREE.DoubleSide, vertexColors: true }),
        board: new THREE.MeshStandardMaterial({ color: '#4a3424', roughness: 0.6, vertexColors: true }),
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
            for (const side of [-1, 1]) add.add('steel', bar([x + side * 0.6, 0.62, face + 0.01], [x + side * 0.6, 0.9, face + 0.28], 0.03, 0.02), [0, 0, 0])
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
        // The menu board's frame on the +x end wall.
        add.add('board', roundedBox(0.06, 1.42, 1.28, 0.02), [3.53, 1.9, 0.6])
        return add.build()
    }, [])
    const headers = ['HOT DOGS', 'POPCORN', 'COLD DRINKS']
    return <group name="stand-fittings">
        <Merged parts={parts} materials={materials} />
        {[-2, 0, 2].map((x, index) => <mesh key={x} position={[x, 2.25, 2.305]}>
            <planeGeometry args={[1.3, 0.18]} /><meshBasicMaterial map={windowHeader(headers[index])} toneMapped={false} /></mesh>)}
        <mesh material={materials.menu} position={[3.565, 1.9, 0.6]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[1.12, 1.26]} /></mesh>
        <Glow position={[3.9, 1.9, 0.6]} color="#ffb070" size={1.8} opacity={0.18} />
    </group>
}

// ---------------------------------------------------- projection booth

// The booth's fittings: a framed door with a handle and step, a frame round
// the projection port, a meter and conduit, a roof vent with its cap, a
// rooftop air unit, and a downpipe. In the booth's frame (4.4 by 3.2).
export function BoothFittings({ env }) {
    const materials = useMemo(() => ({
        trim: metal('#8a2c2c', 0.5, 0.15, env),
        steel: metal('#6a6d70', 0.45, 0.65, env),
        dark: new THREE.MeshStandardMaterial({ color: '#1e2022', roughness: 0.7, vertexColors: true }),
        door: metal('#5a3d2b', 0.6, 0.1, env),
        concrete: new THREE.MeshStandardMaterial({ color: '#7c7a74', roughness: 0.95, vertexColors: true }),
        brass: metal('#c9a45a', 0.3, 0.9, env),
    }), [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        // Door on the +z face at x 1.2.
        add.add('door', roundedBox(0.92, 2.08, 0.05, 0.01), [1.2, 1.28, 1.615])
        for (const y of [0.75, 1.75]) add.add('door', roundedBox(0.7, 0.75, 0.012, 0.005), [1.2, y, 1.643])
        for (const side of [-1, 1]) add.add('trim', box(0.07, 2.2, 0.07), [1.2 + side * 0.5, 1.34, 1.62])
        add.add('trim', box(1.07, 0.07, 0.07), [1.2, 2.44, 1.62])
        add.add('brass', sphere(0.035, 10, 8), [0.85, 1.25, 1.67])
        add.add('brass', cylinder(0.03, 0.03, 0.02, 10), [0.85, 1.25, 1.648], [Math.PI / 2, 0, 0])
        add.add('concrete', box(1.2, 0.12, 0.4), [1.2, 0.06, 1.86])
        // The projection port's frame and a sill.
        for (const side of [-1, 1]) {
            add.add('trim', box(1.48, 0.08, 0.08), [0, 2.6 + side * 0.39, -1.62])
            add.add('trim', box(0.08, 0.86, 0.08), [side * 0.7, 2.6, -1.62])
        }
        add.add('trim', box(1.6, 0.05, 0.18), [0, 2.17, -1.66])
        // The projectionist's look-out port beside it, a louvred vent, and
        // an extinguisher on its bracket by the corner.
        add.add('dark', box(0.42, 0.3, 0.02), [-1.35, 2.62, -1.605])
        for (const side of [-1, 1]) {
            add.add('trim', box(0.52, 0.05, 0.06), [-1.35, 2.62 + side * 0.175, -1.62])
            add.add('trim', box(0.05, 0.4, 0.06), [-1.35 + side * 0.235, 2.62, -1.62])
        }
        add.add('steel', box(0.62, 0.42, 0.04), [1.35, 3.0, -1.615])
        for (let slat = 0; slat < 5; slat += 1) add.add('dark', box(0.54, 0.05, 0.03), [1.35, 2.85 + slat * 0.075, -1.645], [0.6, 0, 0])
        add.add('trim', cylinder(0.075, 0.075, 0.42, 14), [-1.75, 0.9, -1.7])
        add.add('trim', sphere(0.075, 12, 6), [-1.75, 1.11, -1.7], [0, 0, 0], [1, 0.6, 1])
        add.add('dark', box(0.04, 0.1, 0.03), [-1.75, 1.2, -1.69])
        add.add('steel', box(0.2, 0.04, 0.1), [-1.75, 0.94, -1.65])
        add.add('dark', tube([[-1.74, 1.18, -1.72], [-1.68, 1.1, -1.79], [-1.66, 0.9, -1.79], [-1.68, 0.78, -1.77]], 0.01, 10, 5), [0, 0, 0])
        // Meter and conduit on the -x end.
        add.add('dark', roundedBox(0.06, 0.4, 0.3, 0.02), [-2.23, 1.5, 0.6])
        add.add('steel', cylinder(0.08, 0.08, 0.05, 16), [-2.27, 1.55, 0.6], [0, 0, Math.PI / 2])
        add.add('steel', cylinder(0.018, 0.018, 1.36, 8), [-2.23, 2.38, 0.6])
        add.add('steel', cylinder(0.018, 0.018, 1.06, 8), [-2.23, 0.77, 0.6])
        // Roof vent stack with its cap, and a small air unit on curbs.
        add.add('steel', cylinder(0.18, 0.2, 0.9, 14), [1.2, 4.1, 0.6])
        add.add('steel', lathe('vent-cap2', [[0, 0.12], [0.3, 0], [0.33, 0], [0.32, 0.02], [0, 0.16]], 18), [1.2, 4.62, 0.6])
        for (const angle of [0, 2.1, 4.2]) add.add('steel', rod([1.2 + Math.cos(angle) * 0.17, 4.5, 0.6 + Math.sin(angle) * 0.17], [1.2 + Math.cos(angle) * 0.2, 4.63, 0.6 + Math.sin(angle) * 0.2], 0.01), [0, 0, 0])
        add.add('steel', roundedBox(0.9, 0.55, 0.7, 0.03), [-1.1, 4.06, 0.75])
        for (const x of [-1.4, -0.8]) add.add('dark', box(0.1, 0.08, 0.8), [x, 3.77, 0.75])
        add.add('dark', cylinder(0.24, 0.24, 0.02, 20), [-1.1, 4.34, 0.75])
        // A downpipe on the +x, -z corner.
        add.add('steel', cylinder(0.04, 0.04, 3.36, 10), [2.3, 1.94, -1.52])
        add.add('steel', tube([[2.3, 0.3, -1.52], [2.3, 0.12, -1.58], [2.3, 0.05, -1.8]], 0.04, 8, 10), [0, 0, 0])
        for (const y of [1.0, 2.6]) add.add('dark', box(0.08, 0.03, 0.05), [2.24, y, -1.52])
        return add.build()
    }, [])
    return <Merged name="booth-fittings" parts={parts} materials={materials} />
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
        dark: new THREE.MeshStandardMaterial({ color: '#2a2c2e', roughness: 0.75, vertexColors: true }),
        paint: metal('#d8d0bc', 0.55, 0.2, env, { envMapIntensity: 0.5 }),
        copper: metal('#b0683c', 0.35, 0.85, env),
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
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 1.4, roughness: [1, 0.85] }), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })
    }, [])
    useLayoutEffect(() => () => material.dispose(), [material])
    return <mesh material={material} position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[width, depth]} /></mesh>
}

// ------------------------------------------------- entrance gate, marquee

// Weathered timber, the grain running along v (posts) or, turned, along u.
const timberTexture = turned => paintedTexture(`drivein-timber${turned ? '-turned' : ''}`, 256, (context, size, random) => {
    if (turned) { context.translate(size, 0); context.rotate(Math.PI / 2) }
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

// The entrance arch's timbers (world frame): posts on footings with steel
// caps, knee braces, the beam, and the rods the sign hangs from.
export function GateTimbers({ env }) {
    const materials = useMemo(() => {
        const post = timberTexture(false)
        const beam = timberTexture(true)
        return {
            post: new THREE.MeshStandardMaterial({ map: post, ...reliefMaps(post, { strength: 1.8, roughness: [0.95, 0.8] }), vertexColors: true }),
            beam: new THREE.MeshStandardMaterial({ map: beam, ...reliefMaps(beam, { strength: 1.8, roughness: [0.95, 0.8] }), vertexColors: true }),
            steel: metal('#3a3d40', 0.5, 0.7, env),
            concrete: new THREE.MeshStandardMaterial({ color: '#76736c', roughness: 0.95, vertexColors: true }),
        }
    }, [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        for (const x of [-14.4, -9.6]) {
            add.add('concrete', roundedBox(0.5, 0.16, 0.5, 0.03), [x, 0.08, 0.6])
            add.add('post', roundedBox(0.3, 4.66, 0.3, 0.025), [x, 0.16 + 2.33, 0.6])
            add.add('steel', box(0.34, 0.12, 0.34), [x, 0.22, 0.6])
            for (const side of [-1, 1]) add.add('steel', cylinder(0.02, 0.02, 0.02, 6), [x + side * 0.1, 0.22, 0.6 + 0.171], [Math.PI / 2, 0, 0])
            const inward = x < -12 ? 1 : -1
            add.add('beam', bar([x + inward * 0.14, 4.25, 0.6], [x + inward * 0.5, 4.74, 0.6], 0.12, 0.12), [0, 0, 0])
        }
        add.add('beam', roundedBox(5.4, 0.22, 0.3, 0.025), [-12, 4.85, 0.6])
        for (const x of [-14.7, -9.3]) add.add('steel', box(0.04, 0.24, 0.32), [x, 4.85, 0.6])
        for (const x of [-13.6, -10.4]) {
            add.add('steel', cylinder(0.012, 0.012, 0.1, 6), [x, 4.69, 0.6])
            add.add('steel', torus(0.03, 0.007, 4, 10), [x, 4.63, 0.6])
        }
        return add.build()
    }, [])
    return <Merged name="entrance-timbers" parts={parts} materials={materials} />
}

// The marquee's structure (in its own frame): round steel poles on footings
// with base plates and bolts, a service ladder up one pole, a catwalk under
// the name box.
export function MarqueeFrame({ env }) {
    const materials = useMemo(() => ({
        steel: metal('#3d4247', 0.42, 0.7, env),
        concrete: new THREE.MeshStandardMaterial({ color: '#76736c', roughness: 0.95, vertexColors: true }),
    }), [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        for (const x of [-1.7, 1.7]) {
            add.add('concrete', roundedBox(0.7, 0.2, 0.7, 0.04), [x, 0.1, 0])
            add.add('steel', box(0.46, 0.03, 0.46), [x, 0.215, 0])
            for (const [bx, bz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add.add('steel', cylinder(0.018, 0.018, 0.05, 6), [x + bx * 0.17, 0.25, bz * 0.17])
            add.add('steel', cylinder(0.12, 0.13, 5.85, 14), [x, 0.23 + 2.925, 0])
        }
        // Ladder up the right pole's back to the catwalk.
        for (const side of [-0.2, 0.2]) add.add('steel', cylinder(0.018, 0.018, 5.3, 6), [1.7 + side, 0.25 + 2.65, -0.3])
        for (let rung = 0; rung < 17; rung += 1) add.add('steel', cylinder(0.012, 0.012, 0.4, 5), [1.7, 0.55 + rung * 0.3, -0.3], [0, 0, Math.PI / 2])
        for (const side of [-0.2, 0.2]) add.add('steel', box(0.04, 0.04, 0.18), [1.7 + side, 2.5, -0.2])
        // Catwalk with a rail, under the name box's back.
        add.add('steel', box(5.6, 0.05, 0.6), [0, 5.6, -0.55])
        for (let x = -2.7; x <= 2.71; x += 0.9) {
            add.add('steel', cylinder(0.015, 0.015, 0.9, 6), [x, 6.05, -0.83])
            add.add('steel', bar([x, 5.58, -0.8], [x, 5.78, -0.25], 0.04), [0, 0, 0])
        }
        add.add('steel', cylinder(0.02, 0.02, 5.6, 6), [0, 6.5, -0.83], [0, 0, Math.PI / 2])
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
        fabric: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, vertexColors: true }),
        plastic: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.42, envMap: env, envMapIntensity: 0.4, vertexColors: true }),
    }), [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        const random = seeded(17)
        const colours = ['#2f5f8a', '#3e6b48', '#a8402f']
        chairs.forEach(([x, z], index) => campChair(add, transform([x, 0, z], [0, (random() - 0.5) * 0.3, 0]), colours[index % colours.length]))
        coolers.forEach(([x, z, colour]) => cooler(add, transform([x, 0, z], [0, (random() - 0.5) * 0.4, 0]), colour))
        return add.build()
    }, [chairs, coolers])
    return <Merged name="camp-things" parts={parts} materials={materials} />
}

// ------------------------------------------------------------ snack bar kitchen

export function StandInterior({ windows }) {
    // Pendants over each counter, a lit warmer and cooler: pools of warm light, dim corners.
    const lamps = useMemo(() => [...windows.map(x => [x, 2.5, 1.3, 1.05]), [windows[1] - 0.35, 1.6, 0.7, 0.25], [3.0, 1.4, 0.8, 0.2]], [windows])
    const { geometry, glass } = useMemo(() => {
        const built = standKitchen(windows)
        return { geometry: bake(built.room, lamps, { ambient: 0.22 }), glass: built.glass }
    }, [windows, lamps])
    const material = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), [])
    const glassMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: '#dfeef4', transparent: true, opacity: 0.16, depthWrite: false }), [])
    const wall = useMemo(() => new THREE.MeshBasicMaterial({ map: menuBoards(), color: '#a48b6e' }), [])
    useLayoutEffect(() => () => { geometry.dispose(); glass.dispose(); material.dispose(); glassMaterial.dispose(); wall.dispose() }, [geometry, glass, material, glassMaterial, wall])
    return <group name="stand-kitchen">
        <mesh geometry={geometry} material={material} />
        <mesh geometry={glass} material={glassMaterial} renderOrder={2} />
        <mesh material={wall} position={[0, 1.65, 0.41]}><planeGeometry args={[6.7, 2.7]} /></mesh>
    </group>
}
