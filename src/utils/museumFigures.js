import { useSyncExternalStore } from 'react'
import * as THREE from 'three'
import { MUSEUM_FIGURES, shapeMuseumFigure } from './museumSculptures'

// The figures on the plinths take a third of a second to model (a second and a
// half on a slow computer), all of it before the start screen when the page
// did it. A worker does, beside everything else that has to be got ready.

const shapes = new Map()
const waiting = new Set()
let ready = false
let started = null
const PATIENCE = 6000

function finish() {
    if (ready) return
    ready = true
    waiting.forEach(tell => tell())
}

// Starts the modelling; resolves when they are all here, or when they are not
// coming (no workers, or one that failed): the page then makes what is missing.
export function loadMuseumFigures() {
    started ??= new Promise(resolve => {
        const done = () => { finish(); resolve() }
        const names = Object.keys(MUSEUM_FIGURES)
        if (typeof Worker === 'undefined') return done()
        let worker = null
        const stop = () => { worker?.terminate(); done() }
        try {
            worker = new Worker(new URL('./museumFigureWorker.js', import.meta.url), { type: 'module' })
        } catch {
            return done()
        }
        const timer = setTimeout(stop, PATIENCE)
        worker.onmessage = ({ data: { key, shape } }) => {
            shapes.set(key, shape)
            if (shapes.size < names.length * 2) return
            clearTimeout(timer)
            stop()
        }
        worker.onerror = () => { clearTimeout(timer); stop() }
        worker.postMessage(names)
    })
    return started
}

const subscribe = tell => {
    void loadMuseumFigures()
    waiting.add(tell)
    return () => waiting.delete(tell)
}
// Whether they can be shown without the page having to stop and model them.
export const useMuseumFigures = () => useSyncExternalStore(subscribe, () => ready, () => ready)

export function createMuseumFigure(name, plain = false) {
    const { positions, normals, tones, rods, rodTone } = shapes.get(plain ? `${name}*` : name) ?? shapeMuseumFigure(name, plain)
    const parts = [{ positions, normals, tones }]
    for (const [ax, ay, az, bx, by, bz, r] of rods) {
        const [a, b] = [new THREE.Vector3(ax, ay, az), new THREE.Vector3(bx, by, bz)]
        const rod = new THREE.CylinderGeometry(r * 0.8, r, a.distanceTo(b), plain ? 3 : 6, 1)
            .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()))
            .translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2).toNonIndexed()
        const at = rod.getAttribute('position').array
        parts.push({ positions: at, normals: rod.getAttribute('normal').array, tones: Float32Array.from(at, (_, index) => rodTone[index % 3]) })
        rod.dispose()
    }
    const joined = field => {
        if (parts.length === 1) return parts[0][field]
        const all = new Float32Array(parts.reduce((sum, part) => sum + part[field].length, 0))
        parts.reduce((at, part) => { all.set(part[field], at); return at + part[field].length }, 0)
        return all
    }
    const geometry = new THREE.BufferGeometry()
    const position = joined('positions')
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(joined('normals'), 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(position.length / 3 * 2), 2))
    geometry.setAttribute('tone', new THREE.BufferAttribute(joined('tones'), 3))
    return geometry
}
