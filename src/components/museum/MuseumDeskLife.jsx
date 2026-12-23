import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { museumHappeningAt, museumNow } from '../../utils/museumHappenings'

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
const STEAM = new THREE.ShaderMaterial({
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
})
const PUFF = new THREE.PlaneGeometry(0.2, 0.34).translate(0, 0.17, 0)

function writing() {
    const canvas = document.createElement('canvas')
    canvas.width = 192
    canvas.height = 256
    const context = canvas.getContext('2d')
    context.fillStyle = '#efe6d2'
    context.fillRect(0, 0, 192, 256)
    // Names and a line or two each, in several hands.
    for (let line = 0; line < 9; line += 1) {
        context.strokeStyle = ['#3a3f66', '#4a342a', '#2f4a44'][line % 3]
        context.lineWidth = 1.5
        context.beginPath()
        const y = 34 + line * 24
        for (let x = 20; x < 90 + (line * 53) % 82; x += 2) context[x === 20 ? 'moveTo' : 'lineTo'](x, y + 3.6 * Math.sin(x * (0.55 + (line % 3) * 0.12)) * Math.sin(x * 0.19 + line))
        context.stroke()
        context.fillStyle = 'rgba(120,100,70,0.22)'
        context.fillRect(16, y + 8, 160, 1)
    }
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    return texture
}

const eased = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
export default function MuseumDeskLife({ desk }) {
    const [x, , z] = desk.position
    const y = desk.surfaceY
    const page = useMemo(() => {
        const sheet = new THREE.PlaneGeometry(WIDE, DEEP, COLUMNS, 1)
        const ink = writing()
        // The pages that lie open under it are written on too, so none is seen to go back.
        const open = mergeGeometries([-1, 1].map(side => new THREE.PlaneGeometry(WIDE, DEEP).rotateX(-Math.PI / 2).translate(side * (WIDE / 2 + 0.012), 0.0482, 0)))
        return { sheet, open, ink, material: new THREE.MeshStandardMaterial({ map: ink, roughness: 0.92, side: THREE.DoubleSide }) }
    }, [])
    useEffect(() => () => { page.sheet.dispose(); page.open.dispose(); page.ink.dispose(); page.material.dispose() }, [page])
    const lift = useRef(0)
    useFrame((_, delta) => {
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
                position.setXYZ(row * (COLUMNS + 1) + column, px, Math.max(0.0495, py), (row ? 0.5 : -0.5) * DEEP)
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
