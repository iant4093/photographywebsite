import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import { museumTouch } from '../../utils/museumLayers'
import { MUSEUM_HALL_SIGHT } from '../../utils/museumHallReach'
import * as THREE from 'three'
import {
    museumAlbumMoldingLayout,
    museumHallDoorways,
    museumHallMoldingLayout,
    museumMoldingGeometry,
    museumMoldingMatrix,
    museumPlainMolding,
    museumRoomMedallions,
    museumRoomMoldingLayout,
} from '../../utils/museumMoldings'
import { boundGeometry, createMuseumRoundedBox, joinGeometries } from '../../utils/museumPlainGeometry'
import { museumVeneerMaterial } from './museumHallFinish'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'
import { useWorldFrame } from './useWorldFrame'

// Every moulding shares one material: vertex tones baked into each profile
// times a per-instance colour. One program serves the hall, every room and
// every album wing, and the hall compiles it before the first frame.
// Development-only A/B switch (?museum-mouldings=0) for profiling.
const MOLDINGS_DISABLED = import.meta.env.DEV && typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('museum-mouldings') === '0'

// Painted plaster: a faint trowelled cloud and paint skin (shader detail).
const MOLDING_MATERIAL = applyMuseumFinish(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 }), 'plaster')
MOLDING_MATERIAL.name = 'museum-moulding'
// The batched path gets its own material so the two program variants never
// alternate on one material.
const BATCHED_MOLDING_MATERIAL = applyMuseumFinish(MOLDING_MATERIAL.clone(), 'plaster')
BATCHED_MOLDING_MATERIAL.name = 'museum-moulding-batched'

// The beads round the wainscot's walnut panels.
const GILT = '#c99a4c'
const multiDrawSupport = new WeakMap()
function supportsMultiDraw(gl) {
    if (!multiDrawSupport.has(gl)) multiDrawSupport.set(gl, Boolean(gl.extensions?.has?.('WEBGL_multi_draw')))
    return multiDrawSupport.get(gl)
}

// BatchedMesh needs every geometry in one layout: all non-indexed.
const batchGeometries = new Map()
function batchGeometry(name) {
    let geometry = batchGeometries.get(name)
    if (!geometry) {
        const source = museumMoldingGeometry(name)
        geometry = source.index ? source.toNonIndexed() : source
        batchGeometries.set(name, geometry)
    }
    return geometry
}

// Profiles first used by galleries and album wings. The hall builds them in
// idle time after it mounts, so constructing a room or opening an album only
// writes instance matrices (≈1 ms of profile sweeps per room otherwise).
const DEFERRED_GEOMETRIES = ['roomCrown', 'doorcase', 'block', 'flatMedallion', 'albumCrown', 'albumArchivolt']

function prewarmMoldingGeometries() {
    const queue = [...DEFERRED_GEOMETRIES]
    const idle = typeof window !== 'undefined' && window.requestIdleCallback
        ? callback => window.requestIdleCallback(callback, { timeout: 2000 })
        : callback => setTimeout(callback, 50)
    const cancel = typeof window !== 'undefined' && window.cancelIdleCallback ? window.cancelIdleCallback : clearTimeout
    let handle = null
    const step = () => {
        const name = queue.shift()
        if (!name) return
        museumMoldingGeometry(name)
        handle = idle(step)
    }
    handle = idle(step)
    return () => cancel(handle)
}

export function MoldingBatch({ geometry, items, color = '#bbae99', capacity }) {
    const mesh = useRef(null)
    const shape = museumMoldingGeometry(geometry)
    const count = Math.max(1, capacity ?? items.length)
    useLayoutEffect(() => {
        const target = mesh.current
        if (!target) return
        const matrix = new THREE.Matrix4()
        const tint = new THREE.Color()
        const visible = Math.min(items.length, count)
        for (let index = 0; index < visible; index += 1) {
            const item = items[index]
            target.setMatrixAt(index, museumMoldingMatrix(item, matrix))
            // Always write a colour: the instanceColor attribute must exist on
            // every batch so they all share a single program.
            target.setColorAt(index, tint.set(item.color || color))
        }
        target.count = visible
        target.instanceMatrix.needsUpdate = true
        if (target.instanceColor) target.instanceColor.needsUpdate = true
        target.computeBoundingSphere()
        target.computeBoundingBox()
    }, [color, count, items])
    // The shared geometry and material outlive every batch (dispose={null});
    // only this mesh's own instance buffers are released.
    useEffect(() => {
        const target = mesh.current
        return () => target?.dispose()
    }, [count, shape])
    if (!items.length || MOLDINGS_DISABLED) return null
    return <instancedMesh ref={mesh} args={[shape, MOLDING_MATERIAL, count]} renderOrder={-1} dispose={null} />
}

// Each piece in full, plain (from `reach` metres on) or not at all.
// (Hundreds of them, in every frame: no square roots.)
function chooseVersions(mesh, pieces, { x, z }, reach, sight) {
    const [stays, comes] = [(reach + 0.7) ** 2, (reach - 0.7) ** 2]
    for (const piece of pieces) {
        const was = piece.side
        const across = Math.max(0, Math.abs(piece.x - x) - piece.rx)
        const along = Math.max(0, Math.abs(piece.z - z) - piece.rz)
        const side = sight?.hides(piece) ? 0 : across * across + along * along > (was === 1 ? stays : comes) ? 2 : 1
        if (side === was) continue
        piece.side = side
        if (!side || !was) mesh.setVisibleAt(piece.id, side > 0)
        if (side && piece.far !== piece.near) mesh.setGeometryIdAt(piece.id, side === 2 ? piece.far : piece.near)
    }
}

// One BatchedMesh per hall, gallery or album wing: every moulding profile in
// a single multi-draw. Instance slots grow as items appear (album bays build
// progressively) and surplus slots are hidden, never reallocated.
function BatchedMoldings({ name, parts, sight = null }) {
    const group = useRef(null)
    const batch = useRef(null)
    // Every piece's place, and how it is drawn: 0 not at all, 1 in full (as all begin), 2 plainly.
    const placed = useRef([])
    const spec = JSON.stringify(parts.map(part => [part.geometry, Math.max(1, part.capacity ?? part.items.length)]))
    // Created and disposed in one effect, so a remount (or StrictMode's
    // double run) never reuses a disposed mesh.
    useLayoutEffect(() => {
        const entries = JSON.parse(spec)
        const drawn = [...new Set(entries.map(([geometry]) => geometry))]
        const names = [...drawn, ...drawn.map(museumPlainMolding).filter(Boolean)]
        const vertices = names.reduce((sum, geometry) => sum + batchGeometry(geometry).getAttribute('position').count, 0)
        const instances = entries.reduce((sum, [, capacity]) => sum + capacity, 0)
        const mesh = new THREE.BatchedMesh(instances, vertices, vertices, BATCHED_MOLDING_MATERIAL)
        mesh.name = name
        // Static, opaque and small: skip per-frame instance culling and
        // sorting so the draw list is rebuilt only when instances change.
        mesh.sortObjects = false
        mesh.perObjectFrustumCulled = false
        // Drawn before the walls, ceilings and vault they stand on, so the
        // surface pixels they cover are depth-rejected instead of shaded twice.
        mesh.renderOrder = -1
        const ids = Object.fromEntries(names.map(geometry => [geometry, mesh.addGeometry(batchGeometry(geometry))]))
        batch.current = { mesh, ids, slots: entries.map(() => []) }
        const parent = group.current
        parent.add(mesh)
        return () => {
            parent.remove(mesh)
            mesh.dispose()
            batch.current = null
        }
    }, [name, spec])
    useLayoutEffect(() => {
        if (!batch.current) return
        const { mesh, ids, slots } = batch.current
        const matrix = new THREE.Matrix4()
        const tint = new THREE.Color()
        parts.forEach((part, index) => {
            const list = slots[index]
            if (!list) return
            part.items.forEach((item, slot) => {
                if (list[slot] === undefined) list[slot] = mesh.addInstance(ids[part.geometry])
                mesh.setMatrixAt(list[slot], museumMoldingMatrix(item, matrix))
                mesh.setColorAt(list[slot], tint.set(item.color || part.color))
                // (Written afresh: in full, wherever it was before.)
                mesh.setGeometryIdAt(list[slot], ids[part.geometry])
                mesh.setVisibleAt(list[slot], true)
            })
            for (let slot = part.items.length; slot < list.length; slot += 1) mesh.setVisibleAt(list[slot], false)
        })
        mesh.computeBoundingBox()
        mesh.computeBoundingSphere()
        // Where each piece is and how far it reaches (its own box, turned and
        // stretched), so that a long one is only plain or gone when all of it is.
        const plain = Object.fromEntries(parts.map(({ geometry }) => [geometry, ids[`${geometry}*`]]))
        placed.current = parts.flatMap(({ geometry, items }, index) => {
            const shape = batchGeometry(geometry)
            if (!shape.boundingBox) shape.computeBoundingBox()
            const { min, max } = shape.boundingBox
            const [hx, hy, hz] = [(max.x - min.x) / 2, (max.y - min.y) / 2, (max.z - min.z) / 2]
            const [cx, cy, cz] = [(max.x + min.x) / 2, (max.y + min.y) / 2, (max.z + min.z) / 2]
            return items.map((item, slot) => {
                const m = museumMoldingMatrix(item, matrix).elements
                return { id: slots[index][slot], side: 1, near: ids[geometry], far: plain[geometry] ?? ids[geometry],
                    x: m[0] * cx + m[4] * cy + m[8] * cz + m[12], z: m[2] * cx + m[6] * cy + m[10] * cz + m[14],
                    rx: Math.abs(m[0]) * hx + Math.abs(m[4]) * hy + Math.abs(m[8]) * hz, rz: Math.abs(m[2]) * hx + Math.abs(m[6]) * hy + Math.abs(m[10]) * hz,
                    under: m[1] * cx + m[5] * cy + m[9] * cz + m[13] - Math.abs(m[1]) * hx - Math.abs(m[5]) * hy - Math.abs(m[9]) * hz }
            })
        })
    }, [parts, spec])
    useWorldFrame(({ camera }) => {
        if (!batch.current) return
        sight?.look(camera)
        chooseVersions(batch.current.mesh, placed.current, camera.position, museumTouch() ? 5 : 17, sight)
    })
    return <group ref={group} />
}

function MoldingGroup({ name, parts, sight }) {
    const gl = useThree(state => state.gl)
    if (MOLDINGS_DISABLED) return null
    if (supportsMultiDraw(gl)) return <BatchedMoldings name={name} parts={parts} sight={sight} />
    return (
        <group name={name}>
            {parts.map(part => <MoldingBatch key={part.geometry + part.color} {...part} />)}
        </group>
    )
}

const VENEER = { sheet: new THREE.PlaneGeometry(1, 1), slab: createMuseumRoundedBox(1, 1, 1, 1, 0.045) }
// The wainscot panels' walnut (the hall's own veneer), one draw.
function WainscotVeneers({ items }) {
    const geometry = useMemo(() => {
        // (The doorways' stand proud of their panels: those have edges.)
        const merged = joinGeometries(items.map(item => [item.slab ? VENEER.slab : VENEER.sheet, museumMoldingMatrix(item)]))
        return merged && boundGeometry(merged)
    }, [items])
    useEffect(() => () => geometry?.dispose(), [geometry])
    return geometry && <mesh name="museum-wainscot" geometry={geometry} material={museumVeneerMaterial()} receiveShadow />
}

// Profiled base, wainscot panels, crown, doorcase and fixture medallions for
// one gallery. Static: built once with the room's other batches.
export const MuseumRoomMoldings = memo(function MuseumRoomMoldings({ room, fixtureXs }) {
    const layout = useMemo(() => museumRoomMoldingLayout(room), [room])
    const medallions = useMemo(() => museumRoomMedallions(room, fixtureXs), [fixtureXs, room])
    const parts = useMemo(() => [
        { geometry: 'base', items: layout.base, color: '#bbae99' },
        { geometry: 'panel', items: layout.panels, color: GILT },
        { geometry: 'roomCrown', items: layout.crown, color: '#c4b7a2' },
        { geometry: 'doorcase', items: layout.doorcase, color: '#bdae98' },
        { geometry: 'block', items: [...layout.blocks, ...layout.overdoor.map(item => ({ color: '#d4c9b8', ...item }))], color: '#ad9c84' },
        { geometry: 'flatMedallion', items: medallions, color: '#ddd3c4' },
    ], [layout, medallions])
    return <>
        <MoldingGroup name="museum-room-mouldings" parts={parts} />
        <WainscotVeneers items={layout.veneers} />
    </>
})

// Hall: entablature at the vault impost, pilasters under each transverse
// arch, coffered barrel vault with rosettes, chandelier medallions, base
// joinery and the doorway archivolts with keystones.
export const MuseumHallMoldings = memo(function MuseumHallMoldings({ layout }) {
    const hall = useMemo(() => museumHallMoldingLayout(layout), [layout])
    const doorways = useMemo(() => museumHallDoorways(layout), [layout])
    const parts = useMemo(() => {
        return [
            { geometry: 'hallCornice', items: hall.cornice, color: '#bcae99' },
            { geometry: 'pilaster', items: hall.pilasters, color: '#b9ab97' },
            { geometry: 'skirting', items: hall.skirting, color: '#8a7864' },
            { geometry: 'base', items: hall.base, color: '#a39480' },
            { geometry: 'panel', items: hall.panels, color: GILT },
            { geometry: 'hallRib', items: hall.vaultRibs, color: '#bcae9a' },
            { geometry: 'vaultCofferRib', items: hall.cofferRibs, color: '#c6b9a5' },
            { geometry: 'cofferRib', items: hall.longitudinal, color: '#c6b9a5' },
            { geometry: 'rosette', items: hall.rosettes, color: '#e0b25c' },
            { geometry: 'vaultMedallion', items: hall.medallions, color: '#d3c7b3' },
            { geometry: 'hallArchivolt', items: hall.archivolts, color: '#bfb19c' },
            { geometry: 'portalStone', items: doorways.stone, color: '#b8aa96' },
            { geometry: 'block', items: doorways.blocks, color: '#ad9c84' },
            { geometry: 'raised', items: doorways.raised, color: '#8f806d' },
        ]
    }, [doorways, hall])
    const veneers = useMemo(() => [...hall.veneers, ...doorways.veneers], [doorways, hall])
    useEffect(() => prewarmMoldingGeometries(), [])
    return <>
        <MoldingGroup name="museum-hall-mouldings" parts={parts} sight={MUSEUM_HALL_SIGHT} />
        <WainscotVeneers items={veneers} />
    </>
})

// Album wing joinery for the bays currently built. Capacity covers the whole
// wing, so building further bays only writes more instance matrices.
export const MuseumAlbumWingMoldings = memo(function MuseumAlbumWingMoldings({ wing, bays, sight }) {
    const capacity = useMemo(() => {
        const all = museumAlbumMoldingLayout(wing, wing.bays)
        return Object.fromEntries(Object.entries(all).map(([key, list]) => [key, Math.max(1, list.length)]))
    }, [wing])
    const built = useMemo(() => museumAlbumMoldingLayout(wing, bays), [bays, wing])
    const parts = useMemo(() => {
        return [
            { geometry: 'base', items: built.base, capacity: capacity.base, color: '#b3a48c' },
            { geometry: 'panel', items: built.panels, capacity: capacity.panels, color: GILT },
            { geometry: 'albumCrown', items: built.crown, capacity: capacity.crown, color: '#c0b39c' },
            { geometry: 'albumArchivolt', items: built.arches, capacity: capacity.arches, color: '#c9bca6' },
            { geometry: 'flatMedallion', items: built.medallions, capacity: capacity.medallions, color: '#a8987f' },
            { geometry: 'cofferRib', items: built.beams, capacity: capacity.beams, color: '#b9ab94' },
            { geometry: 'block', items: built.blocks, capacity: capacity.blocks, color: '#8f806b' },
        ]
    }, [built, capacity])
    return <>
        <MoldingGroup name="museum-album-mouldings" parts={parts} sight={sight} />
        <WainscotVeneers items={built.veneers} />
    </>
})
