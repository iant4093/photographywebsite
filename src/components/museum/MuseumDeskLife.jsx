import { earlyEffect } from './museumOneEffect'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { museumHappeningAt, museumNow } from '../../utils/museumHappenings'
import { useWorldFrame } from './useWorldFrame'

// Somebody was here a minute ago: tea still steaming on the reception desk, and
// the guestbook's page lifting in the draught, turning over now and then (from
// the shared clock, so everyone sees the same page go).
const TURN = Object.freeze({ id: 'desk-page', every: 52, seconds: 2.6 })
const [WIDE, DEEP] = [0.44, 0.6]
const COLUMNS = 14

const CUP = (() => {
    const lathe = (points, segments = 20) => new THREE.LatheGeometry(points.map(([radius, y]) => new THREE.Vector2(radius, y)), segments)
    const china = [lathe([[0, 0.004], [0.045, 0.004], [0.082, 0.014], [0.086, 0.018], [0.078, 0.017], [0.04, 0.008], [0, 0.008]]),
        lathe([[0, 0.01], [0.026, 0.01], [0.028, 0.018], [0.048, 0.04], [0.056, 0.078], [0.053, 0.078], [0.045, 0.042], [0.022, 0.024], [0, 0.022]]),
        new THREE.TorusGeometry(0.019, 0.0045, 6, 14).translate(0.066, 0.05, 0)]
    const parts = [...china.map(part => [part, '#f3ede0']), [lathe([[0.0535, 0.0765], [0.0565, 0.0795], [0.0535, 0.0795]]), '#c79a4c'], [new THREE.CircleGeometry(0.05, 18).rotateX(-Math.PI / 2).translate(0, 0.064, 0), '#6a3512']]
    const geometries = parts.map(([part, colour]) => {
        const tone = new THREE.Color(colour)
        part.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: part.getAttribute('position').count }, () => tone.toArray()).flat(), 3))
        return part
    })
    return mergeGeometries(geometries)
})()
const STEAM = earlyEffect(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { museumAmbientTime: MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime, museumVisitor: MUSEUM_AMBIENT_UNIFORMS.museumVisitor },
    vertexShader: `uniform float museumAmbientTime; uniform vec4 museumVisitor; varying vec2 vUv;
    void main() {
        vUv = uv;
        vec4 foot = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
        // It leans in the draught of anyone going by.
        float near = (1.0 - smoothstep(0.8, 3.5, distance(foot.xz, museumVisitor.xz))) * museumVisitor.w;
        vec3 at = foot.xyz + right * (position.x + uv.y * uv.y * (0.03 * sin(museumAmbientTime * 0.8) + 0.12 * near)) + vec3(0.0, position.y, 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
    }`,
    fragmentShader: `uniform float museumAmbientTime; varying vec2 vUv;
    float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 43.7); }
    float noise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
    void main() {
        float t = museumAmbientTime;
        float bend = (noise(vec2(vUv.y * 3.0 - t * 0.55, 1.0)) - 0.5) * 0.55 * vUv.y + (noise(vec2(vUv.y * 7.0 - t * 0.9, 5.0)) - 0.5) * 0.16;
        float x = (vUv.x - 0.5 + bend) / (0.10 + 0.22 * vUv.y);
        float wisp = exp(-x * x) * (0.45 + 0.55 * noise(vec2(vUv.x * 7.0 + bend * 9.0, vUv.y * 5.0 - t * 0.8)));
        gl_FragColor = vec4(vec3(0.94, 0.90, 0.84), wisp * smoothstep(0.0, 0.12, vUv.y) * pow(1.0 - vUv.y, 1.1) * 0.85);
    }`,
}))
const PUFF = new THREE.PlaneGeometry(0.2, 0.34).translate(0, 0.17, 0)

// One picture for the desk's papers: a page of the visitors' book on the left,
// a contact sheet of nine frames on the right.
const SHEET = [984, 512]
const PAGE = [340, 464]
const CONTACT = [292, 382]
const OLDER = PAGE[0] + CONTACT[0] + 8
function papers() {
    const canvas = document.createElement('canvas')
    canvas.width = SHEET[0]
    canvas.height = SHEET[1]
    const context = canvas.getContext('2d')
    let seed = 41
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }
    context.fillStyle = '#efe6d2'
    context.fillRect(0, 0, ...PAGE)
    context.fillRect(OLDER, 0, ...PAGE)
    context.fillStyle = '#7a2430'
    context.font = "600 15px Georgia, 'Times New Roman', serif"
    context.textAlign = 'center'
    context.fillText('VISITORS', PAGE[0] / 2, 36)
    context.strokeStyle = 'rgba(122,36,48,0.6)'
    for (const y of [46, 49]) { context.beginPath(); context.moveTo(70, y); context.lineTo(PAGE[0] - 70, y); context.stroke() }
    // Handwriting: loops joined up into words, each entry in a hand of its own.
    context.lineCap = context.lineJoin = 'round'
    const letter = (x, y, size, slant) => {
        const kind = Math.floor(random() * 7)
        const [w, tall] = [size * (0.55 + random() * 0.25), kind === 0 ? 2.1 : 1]
        const at = (u, v) => [x + u * w + v * size * slant, y - v * size]
        context.lineTo(...at(0.1, 0.05))
        if (kind === 0) context.bezierCurveTo(...at(0.9, 0.7), ...at(0.95, tall), ...at(0.55, tall)), context.bezierCurveTo(...at(0.25, tall), ...at(0.35, 0.3), ...at(1, 0.05))
        else if (kind === 1) context.bezierCurveTo(...at(0.9, 0.2), ...at(0.7, -1.1), ...at(0.4, -1)), context.bezierCurveTo(...at(0.1, -0.8), ...at(0.6, -0.1), ...at(1, 0.05))
        else if (kind < 4) context.bezierCurveTo(...at(-0.2, 0.9), ...at(0.7, 1.1), ...at(0.75, 0.75)), context.bezierCurveTo(...at(0.5, -0.2), ...at(0.7, -0.15), ...at(1, 0.05))
        else context.quadraticCurveTo(...at(0.35, 1), ...at(0.42, 0.85)), context.quadraticCurveTo(...at(0.4, 0), ...at(0.62, 0.4)), context.quadraticCurveTo(...at(0.85, 1), ...at(1, 0.05))
        return x + w
    }
    // The page before it is full: no heading, other people, other days.
    const write = (y, inks, long) => inks.forEach((ink, entry) => {
        const [size, slant] = [7 + random() * 3.5, 0.15 + random() * 0.45]
        context.strokeStyle = ink
        context.lineWidth = 1.3 + random() * 0.7
        for (let line = 0; line < (entry % 3 === long ? 1 : 2); line += 1) {
            let x = 26 + line * 12
            const end = line ? 190 + random() * 90 : 230 + random() * 78
            while (x < end) {
                context.beginPath()
                context.moveTo(x, y)
                for (let left = 2 + Math.floor(random() * 6); left >= 0; left -= 1) x = letter(x, y, size, slant)
                context.stroke()
                x += size * 0.95
            }
            y += 25
        }
        // Signed off with a flourish.
        context.beginPath()
        context.moveTo(214, y)
        for (let loop = 0; loop < 5; loop += 1) context.bezierCurveTo(222 + loop * 15, y - 20 * random() - 8, 236 + loop * 15, y + 12, 231 + loop * 16, y - 2)
        context.quadraticCurveTo(262, y + 14, 214, y + 9)
        context.stroke()
        context.fillStyle = 'rgba(120,100,70,0.25)'
        context.fillRect(20, y + 15, PAGE[0] - 40, 1)
        y += 34
    })
    write(78, ['#27306a', '#3a261c', '#1f4a44', '#27306a', '#5a2030'], 0)
    context.save()
    context.translate(OLDER, 0)
    write(34, ['#2c2c34', '#5a2030', '#27306a', '#3a261c', '#1f4a44'], 1)
    context.restore()
    // The contact sheet: strips of film printed small, one frame ringed in red grease pencil.
    context.save()
    context.translate(PAGE[0] + 4, 0)
    context.fillStyle = '#e4dccb'
    context.fillRect(0, 0, ...CONTACT)
    context.fillStyle = '#4a4a44'
    context.textAlign = 'left'
    context.font = '600 11px Georgia, serif'
    context.fillText('ROLL 09', 16, 20)
    for (let row = 0; row < 3; row += 1) {
        const top = 30 + row * 116
        context.fillStyle = '#16171a'
        context.fillRect(10, top, CONTACT[0] - 20, 106)
        context.fillStyle = '#e4dccb'
        for (let hole = 0; hole < 23; hole += 1) for (const v of [4, 95]) context.fillRect(15 + hole * 11.6, top + v, 6, 7)
        for (let column = 0; column < 3; column += 1) {
            const [left, w, h] = [16 + column * 88, 82, 76]
            context.save()
            context.translate(left, top + 15)
            context.beginPath(); context.rect(0, 0, w, h); context.clip()
            const sky = context.createLinearGradient(0, 0, 0, h)
            const night = (row * 3 + column) % 4 === 2
            sky.addColorStop(0, night ? '#24262c' : '#a9b0b2'); sky.addColorStop(0.7, night ? '#4c5058' : '#e6e6e0')
            context.fillStyle = sky
            context.fillRect(0, 0, w, h)
            const kind = (row * 3 + column) % 5
            const peak = (tone, base, rise, shift) => { context.fillStyle = tone; context.beginPath(); context.moveTo(-5, h); for (let step = 0; step <= 8; step += 1) context.lineTo(step * w / 8, h * base - rise * Math.abs(Math.sin(step * 1.3 + shift))); context.lineTo(w + 5, h); context.fill() }
            if (kind === 0) { peak('#8a9092', 0.7, 30, row); peak('#3c4042', 0.86, 18, column + 1); context.fillStyle = '#f6f6f2'; context.beginPath(); context.arc(58, 18, 6, 0, 7); context.fill() }
            else if (kind === 1) { context.fillStyle = '#34363a'; context.beginPath(); context.arc(41, 32, 13, 0, 7); context.fill(); context.beginPath(); context.ellipse(41, 82, 28, 34, 0, 0, 7); context.fill(); context.fillStyle = '#c9c4ba'; context.beginPath(); context.ellipse(41, 34, 8.5, 11, 0, 0, 7); context.fill() }
            else if (kind === 2) { for (let house = 0; house < 6; house += 1) { const tall = 24 + random() * 34; context.fillStyle = '#131418'; context.fillRect(house * 14, h - tall, 13, tall); context.fillStyle = '#f0e6c8'; for (let pane = 0; pane < 5; pane += 1) if (random() < 0.6) context.fillRect(house * 14 + 3 + (pane % 2) * 5, h - tall + 5 + pane * 6, 3, 4) } }
            else if (kind === 3) { context.fillStyle = '#6a7072'; context.fillRect(0, h * 0.62, w, h); for (let wave = 0; wave < 16; wave += 1) { context.fillStyle = 'rgba(240,240,236,0.6)'; context.fillRect(random() * w, h * (0.64 + random() * 0.34), 9, 1) } context.fillStyle = '#222426'; context.beginPath(); context.moveTo(30, 50); context.lineTo(56, 50); context.lineTo(50, 57); context.lineTo(35, 57); context.fill(); context.beginPath(); context.moveTo(43, 47); context.lineTo(43, 20); context.lineTo(59, 47); context.fill() }
            else { context.strokeStyle = '#26282a'; for (let trunk = 0; trunk < 7; trunk += 1) { context.lineWidth = 2 + random() * 4; context.beginPath(); context.moveTo(5 + trunk * 12.5, h); context.lineTo(4 + trunk * 12.5 + random() * 6, -4); context.stroke() } context.fillStyle = 'rgba(235,235,228,0.35)'; context.fillRect(0, h * 0.5, w, h * 0.25) }
            context.restore()
        }
    }
    context.strokeStyle = '#d8322a'
    context.lineWidth = 3
    context.beginPath(); context.ellipse(145, 199, 47, 45, -0.1, 0.2, 6.7); context.stroke()
    context.beginPath(); context.moveTo(228, 292); context.lineTo(238, 306); context.lineTo(262, 272); context.stroke()
    context.restore()
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 8
    return texture
}
// A plane's picture is one of the three papers.
function printed(geometry, left, [width, height]) {
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < uv.count; index += 1) uv.setXY(index, (left + uv.getX(index) * width) / SHEET[0], 1 - (1 - uv.getY(index)) * height / SHEET[1])
    return geometry
}

const eased = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
export default function MuseumDeskLife({ desk }) {
    const [x, , z] = desk.position
    const y = desk.surfaceY
    const page = useMemo(() => {
        // The sheet that turns: today's page on its face and the older one on its
        // back, so that it lands on the left as the page that already lies there.
        const back = new THREE.PlaneGeometry(WIDE, DEEP, COLUMNS, 1)
        const across = back.getAttribute('uv')
        for (let index = 0; index < across.count; index += 1) across.setX(index, 1 - across.getX(index))
        back.index.array.reverse()
        const sheet = mergeGeometries([printed(new THREE.PlaneGeometry(WIDE, DEEP, COLUMNS, 1), 0, PAGE), printed(back, OLDER, PAGE)])
        const ink = papers()
        // The pages that lie open under it are written on too, so none is seen to go back.
        const open = mergeGeometries([...[-1, 1].map(side => printed(new THREE.PlaneGeometry(WIDE, DEEP), side < 0 ? OLDER : 0, PAGE).rotateX(-Math.PI / 2).translate(side * (WIDE / 2 + 0.012), 0.0482, 0)),
            // (The contact sheet beside the camera, over its paper: museumReadingProps.)
            printed(new THREE.PlaneGeometry(0.385, 0.505), PAGE[0] + 4, CONTACT).rotateX(-Math.PI / 2).rotateY(-0.09).translate(1.825, 0.0092, 0.225)])
        return { sheet, open, ink, material: new THREE.MeshStandardMaterial({ map: ink, roughness: 0.92 }) }
    }, [])
    useEffect(() => () => { page.sheet.dispose(); page.open.dispose(); page.ink.dispose(); page.material.dispose() }, [page])
    const lift = useRef(0)
    useWorldFrame((_, delta) => {
        const { museumAmbientTime, museumAmbientMotion, museumVisitor } = MUSEUM_AMBIENT_UNIFORMS
        const visitor = museumVisitor.value
        const moving = museumAmbientMotion.value
        const turn = moving ? museumHappeningAt('gallery', TURN, museumNow()) : null
        const draught = Math.max(0, 1 - Math.hypot(visitor.x - x, visitor.z - z) / 3.4) * visitor.w * moving
        lift.current += (draught - lift.current) * (1 - Math.exp(-Math.min(delta, 0.05) * 3))
        const position = page.sheet.getAttribute('position')
        const time = museumAmbientTime.value
        const flutter = moving * (0.10 + 0.05 * Math.sin(time * 0.9) + lift.current * (0.55 + 0.25 * Math.sin(time * 7)))
        for (let row = 0; row < 2; row += 1) {
            let [px, py] = [0.012, 0.0495]
            for (let column = 0; column <= COLUMNS; column += 1) {
                const s = column / COLUMNS
                // Its free edge goes first and the rest follows; the far corner leads.
                const over = turn ? eased((turn.progress * 1.5 - (1 - s) * 0.38 - row * 0.06)) : 0
                const angle = over * Math.PI * 0.985 + (1 - over) * flutter * s * s * (row ? 1 : 0.55)
                for (let face = 0; face < 2; face += 1) position.setXYZ((face * 2 + row) * (COLUMNS + 1) + column, px, Math.max(0.0495, py), (row ? 0.5 : -0.5) * DEEP)
                px += Math.cos(angle) * WIDE / COLUMNS
                py += Math.sin(angle) * WIDE / COLUMNS
            }
        }
        position.needsUpdate = true
        page.sheet.computeVertexNormals()
    })
    return <group name="museum-desk-life">
        <mesh geometry={page.open} material={page.material} position={[x + 0.08, y, z + 0.02]} />
        <mesh geometry={page.sheet} material={page.material} position={[x + 0.08, y, z + 0.02]} frustumCulled={false} />
        <mesh geometry={CUP} position={[x + 0.72, y, z - 0.36]} rotation-y={-0.7}><meshStandardMaterial vertexColors roughness={0.28} side={THREE.DoubleSide} /></mesh>
        <mesh geometry={PUFF} position={[x + 0.72, y + 0.07, z - 0.36]} material={STEAM} renderOrder={6} />
    </group>
}
