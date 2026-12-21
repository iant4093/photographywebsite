import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { signTexture, surfaceDetail } from '../kit'
import { lathe, mergeParts, rod } from './LairReefShapes'

// Set dressing for the Island Lair (see LairTheme): danger plates hung on
// the lava rails, and fire extinguishers on the ends of the server racks.
// Each is merged into a few meshes for the whole room.

// Plates on the walkway side of each lava rail, hung from its top bar.
const PLATES = [-1, 1].flatMap(side => [-10.3, -14.4].map(z => ({ side, z })))
const PLATE = { width: 0.62, height: 0.34 }

function plateTexture() {
    return signTexture('lair-danger-plate', 512, 280, (context, width, height) => {
        context.fillStyle = '#e8e2d2'
        context.fillRect(0, 0, width, height)
        context.fillStyle = '#b81c12'
        context.fillRect(0, 0, width, height * 0.38)
        context.strokeStyle = '#1a1612'
        context.lineWidth = 10
        context.strokeRect(5, 5, width - 10, height - 10)
        const fit = (text, weight, y, size, colour) => {
            context.font = `${weight} ${size}px Arial, sans-serif`
            const scale = Math.min(1, (width - 60) / context.measureText(text).width)
            context.font = `${weight} ${Math.floor(size * scale)}px Arial, sans-serif`
            context.fillStyle = colour
            context.fillText(text, width / 2, y)
        }
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        fit('DANGER', 900, height * 0.2, 78, '#ffffff')
        fit('MOLTEN ROCK', 800, height * 0.55, 52, '#1a1612')
        fit('KEEP BEHIND THE RAIL', 700, height * 0.8, 34, '#1a1612')
        // Weathering: grime at the edges and a few chips.
        const grime = context.createRadialGradient(width / 2, height / 2, height * 0.3, width / 2, height / 2, width * 0.62)
        grime.addColorStop(0, 'rgba(40,30,20,0)')
        grime.addColorStop(1, 'rgba(40,30,20,0.45)')
        context.fillStyle = grime
        context.fillRect(0, 0, width, height)
        let state = 3
        const random = () => (state = (state * 16807) % 2147483647) / 2147483647
        for (let index = 0; index < 40; index += 1) {
            context.fillStyle = `rgba(90,90,92,${0.4 + random() * 0.4})`
            context.beginPath()
            context.ellipse(random() * width, random() < 0.5 ? random() * 20 : height - random() * 20, 2 + random() * 6, 1 + random() * 3, random() * 3, 0, Math.PI * 2)
            context.fill()
        }
    })
}

// All the plates in one steel mesh and one painted face mesh.
export function RailPlates({ darkSteel }) {
    const { steel, faces, face } = useMemo(() => {
        const steel = []
        const faces = []
        for (const { side, z } of PLATES) {
            // The rail's top bar is at y 1.08 and 0.06 thick, its x at ±8.65.
            const at = [side * 8.59, 0.82, z]
            const turn = [0, -side * Math.PI / 2, 0]
            const local = (geometry, offset = [0, 0, 0]) => geometry.translate(...offset).rotateY(turn[1]).translate(...at)
            // A steel blank, and two hooks over the top bar.
            steel.push([local(new THREE.BoxGeometry(PLATE.width + 0.02, PLATE.height + 0.02, 0.012))])
            for (const hook of [-1, 1]) steel.push([local(rod([[hook * 0.22, 0.17, 0.0], [hook * 0.22, 0.25, 0.0], [hook * 0.22, 0.27, -0.035], [hook * 0.22, 0.24, -0.06]], 0.006, 8, 5))])
            faces.push([local(new THREE.PlaneGeometry(PLATE.width, PLATE.height), [0, 0, 0.0065])])
        }
        return { steel: mergeParts(steel), faces: mergeParts(faces),
            face: new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.6, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -1 }) }
    }, [])
    useLayoutEffect(() => () => { steel.dispose(); faces.dispose(); face.dispose() }, [steel, faces, face])
    return <group>
        <mesh geometry={steel} material={darkSteel} />
        <mesh geometry={faces} material={face} />
    </group>
}

// A fire extinguisher on its wall bracket, with a red marker plate above
// it: red cylinder, black valve head, lever and hose, a pressure gauge. One
// on the entrance-side end of each server rack (racks at x ±7.35, ends at z -1.55).
function extinguisherParts() {
    const red = []
    const black = []
    const gauge = []
    for (const side of [-1, 1]) {
        const at = [side * 7.35 - side * 0.12, 0.42, -1.55]
        const place = (list, geometry, position = [0, 0, 0], rotation = [0, 0, 0]) => list.push([geometry, position.map((value, index) => value + at[index]), rotation])
        place(red, lathe([[0.001, 0], [0.07, 0], [0.085, 0.02], [0.085, 0.47], [0.07, 0.52], [0.035, 0.55], [0.03, 0.58], [0.001, 0.58]], 24), [0, 0, 0.1])
        place(red, new THREE.BoxGeometry(0.22, 0.22, 0.01), [0, 0.86, 0.006])
        place(black, new THREE.CylinderGeometry(0.03, 0.032, 0.06, 12), [0, 0.6, 0.1])
        place(black, new THREE.BoxGeometry(0.16, 0.014, 0.03), [0.04, 0.64, 0.1], [0, 0, 0.18])
        place(black, new THREE.BoxGeometry(0.13, 0.012, 0.028), [0.035, 0.615, 0.1], [0, 0, -0.08])
        place(black, rod([[-0.02, 0.6, 0.1], [-0.08, 0.56, 0.12], [-0.1, 0.4, 0.15], [-0.09, 0.25, 0.17]], 0.011, 16, 6))
        place(black, new THREE.CylinderGeometry(0.016, 0.012, 0.06, 8), [-0.09, 0.22, 0.17])
        // The bracket: a back plate and a strap round the body.
        place(black, new THREE.BoxGeometry(0.12, 0.3, 0.012), [0, 0.3, 0.006])
        place(black, new THREE.TorusGeometry(0.088, 0.008, 6, 20, Math.PI), [0, 0.36, 0.1], [Math.PI / 2, 0, Math.PI])
        place(black, new THREE.BoxGeometry(0.06, 0.03, 0.03), [0, 0.04, 0.03])
        place(gauge, new THREE.CylinderGeometry(0.018, 0.018, 0.012, 14), [0.03, 0.58, 0.135], [Math.PI / 2, 0, 0])
    }
    return { red: mergeParts(red), black: mergeParts(black), gauge: mergeParts(gauge) }
}

export function Extinguishers({ darkSteel }) {
    const parts = useMemo(() => extinguisherParts(), [])
    const materials = useMemo(() => ({
        // Glossy red, a few knocks and some dust.
        paint: surfaceDetail(new THREE.MeshPhysicalMaterial({ color: '#b3160e', roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.3 }), 'paintedMetal',
            { scale: 9, chips: 0.25, rust: 0.05, grime: 0.3, chipColor: '#c8c8c8' }),
        gauge: new THREE.MeshStandardMaterial({ color: '#e8e4da', emissive: '#403a30', emissiveIntensity: 0.4, roughness: 0.3 }),
    }), [])
    useLayoutEffect(() => () => { Object.values(parts).forEach(geometry => geometry.dispose()); Object.values(materials).forEach(material => material.dispose()) }, [parts, materials])
    return <group>
        <mesh geometry={parts.red} material={materials.paint} />
        <mesh geometry={parts.black} material={darkSteel} />
        <mesh geometry={parts.gauge} material={materials.gauge} />
    </group>
}

// Cable runs over the deck from the backs of the console desks to the
// cabinets under the monitor wall: loose, overlapping, each bedded a little
// into the next as cables piled on a floor are. Low enough to step over.
export function FloorCables({ cable, hazard }) {
    const { cables, ramp } = useMemo(() => {
        const tubes = []
        let state = 21
        const random = () => (state = (state * 16807) % 2147483647) / 2147483647
        // [x, z] at the desk's back and at the cabinet's front (each a few cm
        // inside), and how many; clear of the barrels by the wall's ends.
        for (const [x0, z0, x1, z1, count] of [[-1.6, -14.8, -3.2, -23.6, 3], [0.4, -14.8, 0.2, -23.6, 3], [1.8, -14.8, 3.6, -23.6, 2],
            [-4.5, -14.15, -5.2, -23.6, 2], [4.5, -14.15, 5.2, -23.6, 2]]) {
            for (let index = 0; index < count; index += 1) {
                const r = 0.018 + random() * 0.016
                const spread = (index - (count - 1) / 2) * 0.09
                const points = []
                for (let step = 0; step <= 10; step += 1) {
                    const t = step / 10
                    const z = z0 + (z1 - z0) * t
                    const x = x0 + (x1 - x0) * t * t * (3 - 2 * t) + spread + Math.sin(t * 7 + index * 1.9) * 0.1 * Math.sin(Math.PI * t)
                    // Rising from the floor into the desk at one end and the cabinet at the other.
                    const lift = step === 0 || step === 10 ? 0.3 : 0
                    points.push([x, r + lift, z])
                }
                tubes.push([rod(points, r, 48, 6)])
            }
        }
        // A rubber cable ramp where they cross the walk behind the console.
        // A shallow arc of a cylinder lying along x: 7 cm high, 36 cm wide.
        const ramp = mergeParts([[new THREE.CylinderGeometry(0.266, 0.266, 6.4, 24, 1, false, -0.743, 1.486), [0, -0.196, -19.2], [-Math.PI / 2, 0, Math.PI / 2]]])
        return { cables: mergeParts(tubes), ramp }
    }, [])
    useLayoutEffect(() => () => { cables.dispose(); ramp.dispose() }, [cables, ramp])
    return <group>
        <mesh geometry={cables} material={cable} />
        <mesh geometry={ramp} material={hazard} />
    </group>
}
