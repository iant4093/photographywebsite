import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { museumTouch } from '../../utils/museumLayers'
import { museumDuskReach } from '../../utils/museumHallReach'
import * as THREE from 'three'
import {
    museumAlbumMoldingLayout,
    museumHallMoldingLayout,
    museumMoldingGeometry,
    museumMoldingMatrix,
    museumPlainMolding,
    museumRoomMedallions,
    museumRoomMoldingLayout,
} from '../../utils/museumMoldings'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { museumVeneerMaterial } from './museumHallFinish'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'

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

const BOX = new THREE.Box3()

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

// One BatchedMesh per hall, gallery or album wing: every moulding profile in
// a single multi-draw. Instance slots grow as items appear (album bays build
// progressively) and surplus slots are hidden, never reallocated.
function BatchedMoldings({ name, parts, dusky = false }) {
    const group = useRef(null)
    const batch = useRef(null)
    const distant = useRef({ pieces: [], looked: null })
    const drawnPlain = useRef(new Set())
    // Pieces of the hall lost in the dusk, and when they were last tidied away.
    const lost = useRef({ pieces: [], tidied: 0 })
    const hiddenPieces = useRef(new Set())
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
                mesh.setVisibleAt(list[slot], true)
            })
            for (let slot = part.items.length; slot < list.length; slot += 1) mesh.setVisibleAt(list[slot], false)
        })
        mesh.computeBoundingBox()
        mesh.computeBoundingSphere()
        // Which pieces have a plain version, and where they are.
        drawnPlain.current.clear()
        distant.current = { looked: null, pieces: parts.flatMap((part, index) => (ids[`${part.geometry}*`] === undefined ? [] : part.items.map((item, slot) => {
            const at = museumMoldingMatrix(item, matrix).elements
            return { id: slots[index][slot], x: at[12], z: at[14], near: ids[part.geometry], far: ids[`${part.geometry}*`] }
        }))) }
        hiddenPieces.current.clear()
        lost.current = { tidied: 0, pieces: !dusky ? [] : parts.flatMap((part, index) => part.items.map((item, slot) => {
            // Its reach along the hall: the piece's own box, turned and stretched.
            const geometry = batchGeometry(part.geometry)
            if (!geometry.boundingBox) geometry.computeBoundingBox()
            const box = BOX.copy(geometry.boundingBox).applyMatrix4(museumMoldingMatrix(item, matrix))
            return { id: slots[index][slot], z: (box.min.z + box.max.z) / 2, half: (box.max.z - box.min.z) / 2 }
        })) }
    }, [dusky, parts, spec])
    useFrame(({ camera }) => {
        if (batch.current && lost.current.pieces.length) {
            const now = performance.now()
            const tidy = now - lost.current.tidied > 500
            if (tidy) lost.current.tidied = now
            const { along, reach } = museumDuskReach(camera)
            for (const piece of lost.current.pieces) {
                const hidden = Math.abs(piece.z - along) - piece.half > reach
                if (hidden === hiddenPieces.current.has(piece.id) || (hidden && !tidy)) continue
                if (hidden) hiddenPieces.current.add(piece.id)
                else hiddenPieces.current.delete(piece.id)
                batch.current.mesh.setVisibleAt(piece.id, !hidden)
            }
        }
        const { pieces, looked } = distant.current
        if (!batch.current || !pieces.length || (looked && Math.hypot(looked[0] - camera.position.x, looked[1] - camera.position.z) < 1)) return
        distant.current.looked = [camera.position.x, camera.position.z]
        const reach = museumTouch() ? 5 : 14
        for (const piece of pieces) {
            const plain = Math.hypot(piece.x - camera.position.x, piece.z - camera.position.z) > reach
            if (plain === drawnPlain.current.has(piece.id)) continue
            if (plain) drawnPlain.current.add(piece.id)
            else drawnPlain.current.delete(piece.id)
            batch.current.mesh.setGeometryIdAt(piece.id, plain ? piece.far : piece.near)
        }
    })
    return <group ref={group} />
}

function MoldingGroup({ name, parts, dusky }) {
    const gl = useThree(state => state.gl)
    if (MOLDINGS_DISABLED) return null
    if (supportsMultiDraw(gl)) return <BatchedMoldings name={name} parts={parts} dusky={dusky} />
    return (
        <group name={name}>
            {parts.map(part => <MoldingBatch key={part.geometry + part.color} {...part} />)}
        </group>
    )
}

// The wainscot panels' walnut (the hall's own veneer), one draw.
function WainscotVeneers({ items }) {
    const geometry = useMemo(() => {
        const boards = items.map(item => new THREE.PlaneGeometry(1, 1).applyMatrix4(museumMoldingMatrix(item)))
        const merged = mergeGeometries(boards, false)
        boards.forEach(board => board.dispose())
        merged?.computeBoundingSphere()
        return merged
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
        ]
    }, [hall])
    useEffect(() => prewarmMoldingGeometries(), [])
    return <>
        <MoldingGroup name="museum-hall-mouldings" parts={parts} dusky />
        <WainscotVeneers items={hall.veneers} />
    </>
})

// Album wing joinery for the bays currently built. Capacity covers the whole
// wing, so building further bays only writes more instance matrices.
export const MuseumAlbumWingMoldings = memo(function MuseumAlbumWingMoldings({ wing, bays }) {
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
        <MoldingGroup name="museum-album-mouldings" parts={parts} />
        <WainscotVeneers items={built.veneers} />
    </>
})
