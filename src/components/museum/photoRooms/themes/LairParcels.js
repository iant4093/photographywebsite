import * as THREE from 'three'
import { bodyGeometry } from './roomAmbience'

// Parcels for the gondola's load (LairLife; fetched only at the end of December), stacked on its deck.
export function parcels() {
    const box = (w, h, d, c, ribbon, x, y, z, turn) => [
        [new THREE.BoxGeometry(w, h, d), c, [x, y + h / 2, z], [0, turn, 0]],
        [new THREE.BoxGeometry(w * 0.18, h * 1.02, d * 1.02), ribbon, [x, y + h / 2, z], [0, turn, 0]],
        [new THREE.BoxGeometry(w * 1.02, h * 1.02, d * 0.18), ribbon, [x, y + h / 2, z], [0, turn, 0]],
        [new THREE.TorusGeometry(0.05, 0.018, 5, 12).scale(1.6, 0.8, 1), ribbon, [x, y + h + 0.03, z], [0, turn, 0]],
    ]
    return bodyGeometry([...box(0.4, 0.3, 0.42, '#c21f2a', '#f0d890', -0.36, 0.04, 0.12, 0.12), ...box(0.34, 0.22, 0.36, '#1f7a4a', '#f4f0e4', 0.08, 0.04, 0.2, -0.2),
        ...box(0.28, 0.24, 0.28, '#2a56b0', '#f0d890', 0.4, 0.04, -0.16, 0.3), ...box(0.2, 0.18, 0.2, '#e0b030', '#c21f2a', -0.3, 0.34, 0.1, 0.5)])
}
