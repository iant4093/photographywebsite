/* eslint-disable react-hooks/immutability -- The bulbs are recoloured in place. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { InstanceColors, surfaceDetail } from '../kit'
import { RoomPaint } from './roomPaint'
import { bodyGeometry, prefersReducedMotion } from './roomAmbience'
import { RIGGING, wreckMatrix } from './ReefDeep'
import { whiteDot } from './LairReefShapes'

// Late December under the sea (fetched only then): the diving helmet has a
// felt hat on, and whoever still keeps a light burning in the wreck has
// strung coloured bulbs along her rigging.

// Sheepskin: curls of wool, a finger wide, all over a shape.
const tuft = (x, y, z) => { const k = 118; const curl = Math.sin(x * k + 2 * Math.sin(z * k * 0.6)) * Math.sin(y * k + 2 * Math.sin(x * k * 0.5)) * Math.sin(z * k + 2 * Math.sin(y * k * 0.7)); return 0.5 + 0.5 * curl }
function fleece(geometry) {
    const [position, normal] = [geometry.getAttribute('position'), geometry.getAttribute('normal')]
    for (let index = 0; index < position.count; index += 1) {
        const at = [position.getX(index), position.getY(index), position.getZ(index)]
        const out = 0.024 * (tuft(...at) - 0.4)
        position.setXYZ(index, at[0] + normal.getX(index) * out, at[1] + normal.getY(index) * out, at[2] + normal.getZ(index) * out)
    }
    geometry.computeVertexNormals()
    return geometry
}

// The hat, its brim on y 0, drooping over to one side with a bobble on the end.
function hatParts() {
    const profile = [[0.225, 0], [0.215, 0.08], [0.185, 0.17], [0.14, 0.27], [0.09, 0.36], [0.05, 0.43], [0.012, 0.48]]
    const cap = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 22)
    const position = cap.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const up = position.getY(index) / 0.48
        const turn = Math.atan2(position.getZ(index), position.getX(index))
        // Felt that has been wet for a hundred years: it sags and creases.
        const crease = 1 + 0.07 * Math.sin(turn * 5 + up * 9) * up
        position.setXYZ(index, position.getX(index) * crease + 0.3 * up * up, position.getY(index) - 0.24 * up ** 4, position.getZ(index) * crease + 0.05 * up * up)
    }
    cap.computeVertexNormals()
    // Greyer down between the tufts.
    const wool = (colour, x, y, z) => colour.set('#f6f2e8').multiplyScalar(0.7 + 0.36 * tuft(x, y, z))
    return bodyGeometry([
        [cap, (colour, x, y) => colour.set('#c8141e').multiplyScalar(0.7 + y)],
        [fleece(new THREE.TorusGeometry(0.225, 0.052, 16, 132).rotateX(Math.PI / 2)), wool, [0, 0.02, 0]],
        [fleece(new THREE.SphereGeometry(0.075, 26, 18)), wool, [0.33, 0.2, 0.05]],
    ])
}

export function HelmetHat() {
    const { hat, felt } = useMemo(() => ({ hat: hatParts(), felt: surfaceDetail(new THREE.MeshStandardMaterial({ map: whiteDot(), vertexColors: true, roughness: 0.8 }), 'stone', { scale: 30, pits: 0.3, grime: 0.15 }) }), [])
    useLayoutEffect(() => () => { hat.dispose(); felt.dispose() }, [hat, felt])
    return <mesh geometry={hat} material={felt} position={[0, 0.72, -0.03]} rotation={[-0.12, -0.5, -0.1]} />
}

const COLOURS = ['#ffc870', '#ff4a3c', '#5aff9a', '#5aa8ff', '#ff8ae0'].map(colour => new THREE.Color(colour))

export function WreckLights() {
    const mesh = useRef(null)
    const { bulb, glow, points } = useMemo(() => {
        const matrix = wreckMatrix()
        const points = []
        for (const [from, to] of RIGGING) {
            const count = Math.round(from.distanceTo(to) / 0.75)
            for (let k = 1; k < count; k += 1) points.push(from.clone().lerp(to, k / count).add(new THREE.Vector3(0, -0.12, 0)).applyMatrix4(matrix))
        }
        // (Bulbs out on the wreck, twenty metres off: points of light.)
        return { bulb: new THREE.IcosahedronGeometry(0.13, 0), glow: new RoomPaint({ color: '#ffffff', toneMapped: false, fog: false }), points }
    }, [])
    useLayoutEffect(() => () => { bulb.dispose(); glow.dispose() }, [bulb, glow])
    useLayoutEffect(() => {
        const matrix = new THREE.Matrix4()
        points.forEach((at, index) => { mesh.current.setMatrixAt(index, matrix.makeTranslation(at.x, at.y, at.z)); mesh.current.setColorAt(index, COLOURS[index % 5]) })
        mesh.current.instanceMatrix.needsUpdate = true
    }, [points])
    const work = useMemo(() => ({ colour: new THREE.Color(), next: 0 }), [])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }) => {
        const t = clock.elapsedTime
        if (reduced || t < work.next) return
        work.next = t + 0.1
        // Wet wiring: each breathes in its own time, and now and then one cuts out.
        points.forEach((_, index) => {
            const out = Math.sin(t * 0.37 + index * 2.39) > 0.93 ? 0.12 : 1
            mesh.current.setColorAt(index, work.colour.copy(COLOURS[index % 5]).multiplyScalar(out * (0.7 + 0.45 * Math.sin(t * (0.9 + (index % 7) * 0.13) + index * 1.7))))
        })
        mesh.current.instanceColor.needsUpdate = true
    })
    return <instancedMesh ref={mesh} args={[bulb, glow, points.length]} frustumCulled={false}><InstanceColors count={points.length} /></instancedMesh>
}
