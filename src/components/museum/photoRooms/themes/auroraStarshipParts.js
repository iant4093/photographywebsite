import { useEffect } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { allOf } from './roomPrebuild'

// Modelling helpers shared by the Aurora Tundra's and the Observation Deck's
// props (AuroraProps.jsx, StarshipProps.jsx).

export const UP = new THREE.Vector3(0, 1, 0)
export const C = hex => new THREE.Color(hex)
const scratch = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), s: new THREE.Vector3(), p: new THREE.Vector3() }

// Merge placed parts into one geometry with vertex colours. A part is
// [geometry, { p, r, s, c }] (position, rotation, scale, colour) or
// [geometry, { from, to, c }] for a unit-tall shape stretched between two
// points. `c` is a colour or (point, normal) => colour in the merged space,
// or 'own' for a geometry that brings its own vertex colours.
export const assemble = parts => allOf(assembleInParts(parts))
// (So many points to a part of the work: see roomPrebuild.)
const POINTS = 1200
export function* assembleInParts(parts) {
    const point = new THREE.Vector3()
    const normal = new THREE.Vector3()
    const { m, q, e, s, p } = scratch
    const made = []
    let points = 0
    for (const [source, options = {}] of parts) {
        if (points > POINTS) {
            points = 0
            yield
        }
        const geometry = source.index ? source.toNonIndexed() : source.clone()
        made.push(geometry)
        points += geometry.getAttribute('position').count
        if (options.from) {
            const a = new THREE.Vector3(...options.from)
            const direction = new THREE.Vector3(...options.to).sub(a)
            q.setFromUnitVectors(UP, direction.clone().normalize())
            s.set(1, direction.length(), 1)
            p.copy(a).addScaledVector(direction, 0.5)
        } else {
            e.set(...(options.r ?? [0, 0, 0]))
            q.setFromEuler(e)
            const k = options.s ?? 1
            s.set(...(Array.isArray(k) ? k : [k, k, k]))
            p.set(...(options.p ?? [0, 0, 0]))
        }
        geometry.applyMatrix4(m.compose(p, q, s))
        if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
        const position = geometry.getAttribute('position')
        if (!geometry.getAttribute('uv')) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(position.count * 2), 2))
        const normals = geometry.getAttribute('normal')
        if (options.c === 'own') continue
        const colours = new Float32Array(position.count * 3)
        const fixed = typeof options.c === 'function' ? null : C(options.c ?? '#ffffff')
        for (let index = 0; index < position.count; index += 1) {
            const value = fixed ?? options.c(point.fromBufferAttribute(position, index), normal.fromBufferAttribute(normals, index))
            colours[index * 3] = value.r
            colours[index * 3 + 1] = value.g
            colours[index * 3 + 2] = value.b
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
        for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) geometry.deleteAttribute(name)
        geometry.morphAttributes = {}
    }
    yield
    return mergeGeometries(made, false)
}

// Geometry and materials made in a memo are released with the component.
export function useDisposable(items) {
    useEffect(() => () => {
        for (const item of items.flat()) item?.dispose?.()
    }, [items])
}

// A tube along points, thin enough for rope, wire and rods.
export const tube = (points, radius, segments = 12, radial = 5) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point))), segments, radius, radial)
// A rope hanging between two points with a little sag.
export function rope(a, b, sag = 0.04, radius = 0.006) {
    const points = []
    for (let step = 0; step <= 6; step += 1) {
        const t = step / 6
        points.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * sag, a[2] + (b[2] - a[2]) * t])
    }
    return tube(points, radius, 10, 4)
}
export const cylinder = (top, bottom, height, radial = 10, open = false) => new THREE.CylinderGeometry(top, bottom, height, radial, 1, open)
export const unitCylinder = (radius, radial = 8) => new THREE.CylinderGeometry(radius, radius, 1, radial)
export const rounded = (w, h, d, r = 0.02, segments = 2) => new RoundedBoxGeometry(w, h, d, segments, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4))

// Text drawn to fit: the font shrinks until the line fits `width` pixels.
export function fitText(context, text, { x, y, width, size, weight = 700, family = 'Georgia, serif', align = 'center' }) {
    let px = size
    context.textAlign = align
    context.textBaseline = 'middle'
    do {
        context.font = `${weight} ${px}px ${family}`
        if (context.measureText(text).width <= width) break
        px -= 2
    } while (px > 8)
    context.fillText(text, x, y)
    return px
}

// The arctic fox's trot across the Aurora Tundra (AuroraLife); the theme
// keeps its shrubs off it.
export const AURORA_FOX_PATH = [[-30, -11.5], [-17, -11], [-6.6, -11.2], [-2.6, -14.2], [-1, -19], [1.5, -25], [9, -29.6], [17, -32], [32, -30]]
