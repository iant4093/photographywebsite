/* eslint-disable react-hooks/immutability -- Three.js scene environment state is managed by the renderer lifecycle. */
import { useFrame, useThree } from '@react-three/fiber'
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { museumGalleryDisplayParts, museumReadingProps, museumSconceGlows } from '../../utils/museumDecor'
import { MUSEUM_VITRINE_GLASS } from '../../utils/museumExhibits'
import MuseumGlows from './MuseumGlows'
import { createMuseumDisplayPartGeometry, createMuseumReadingPartGeometry } from '../../utils/museumDisplayGeometry'
import { createMuseumReceptionDetailGeometry, createMuseumReceptionFacadeGeometry } from '../../utils/museumReceptionDeskGeometry'
import { applyMuseumDisplayResponse } from '../../utils/museumMaterialResponse'
import { MUSEUM_MATERIAL_TILE_METERS } from '../../utils/museumMaterialAssets'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { museumHallSconcePlacements } from '../../utils/museumSupport'
import { BENCH_PALETTES, createMuseumRugGeometry } from '../../utils/museumRugs'
import { MUSEUM_DIMENSIONS } from '../../utils/museumLayout'
import { MUSEUM_PLANT_FORM, MUSEUM_PLANT_INNER_LEAF_COUNT, MUSEUM_PLANT_LEAF_DETAIL, museumPlantInnerLeaves, museumPlantLeaves } from '../../utils/museumPlants'
import { shareTextureImage } from '../../utils/museumTextureShare'
import { createMuseumBenchGeometry } from '../../utils/museumFurnitureGeometry'
import { applyMuseumLeafSway } from '../../utils/museumAmbient'
import { MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'

const DARK_BRASS = '#735332'
// Triangulate both bench families (room salons, album bays) when this chunk
// loads, so neither a room commit nor a portal arrival pays for it.
createMuseumBenchGeometry([1.86, 0.42, 3.2])
createMuseumBenchGeometry([0.78, 0.42, 1.85])
function useTextileMaps(materials, width, depth) {
    const maps = useMemo(() => Object.fromEntries(
        Object.entries(materials.fabric).map(([name, source]) => {
            const texture = shareTextureImage(source)
            texture.repeat.set(width / MUSEUM_MATERIAL_TILE_METERS.fabric, depth / MUSEUM_MATERIAL_TILE_METERS.fabric)
            return [name, texture]
        }),
    ), [materials.fabric, width, depth])
    useEffect(() => () => Object.values(maps).forEach(texture => texture.dispose()), [maps])
    return maps
}

const PLANT_LEAF_GEOMETRY = new THREE.BufferGeometry()
// The re-tessellated blade carries a lighter midrib, faint lateral veins and
// darker margins in vertex colour; each instance colour tints it.
PLANT_LEAF_GEOMETRY.setAttribute('position', new THREE.Float32BufferAttribute(MUSEUM_PLANT_LEAF_DETAIL.positions, 3))
PLANT_LEAF_GEOMETRY.setAttribute('color', new THREE.Float32BufferAttribute(MUSEUM_PLANT_LEAF_DETAIL.colors, 3))
PLANT_LEAF_GEOMETRY.setIndex(MUSEUM_PLANT_LEAF_DETAIL.indices)
PLANT_LEAF_GEOMETRY.computeVertexNormals()
// Glazed planter: foot ring, swelling body, a raised band under the rolled
// rim and an inner wall that drops to the soil.
const PLANT_POT_GEOMETRY = new THREE.LatheGeometry([
    [0, 0], [0.235, 0], [0.252, 0.008], [0.255, 0.024], [0.244, 0.036], [0.25, 0.044],
    [0.268, 0.12], [0.292, 0.26], [0.31, 0.38], [0.318, 0.45], [0.326, 0.47], [0.33, 0.478],
    [0.33, 0.494], [0.322, 0.502], [0.322, 0.53], [0.33, 0.56], [0.338, 0.578], [MUSEUM_PLANT_FORM.potTopRadius, 0.59],
    [0.336, MUSEUM_PLANT_FORM.potHeight], [0.324, MUSEUM_PLANT_FORM.potHeight - 0.004], [0.316, 0.586], [MUSEUM_PLANT_FORM.soilRadius - 0.004, MUSEUM_PLANT_FORM.soilY],
].map(([radius, y]) => new THREE.Vector2(radius, y)), 20)
// A shallow mounded top dressing of bark and grit, varied per vertex.
const PLANT_SOIL_GEOMETRY = (() => {
    const geometry = new THREE.LatheGeometry([
        [MUSEUM_PLANT_FORM.soilRadius - 0.004, MUSEUM_PLANT_FORM.soilY], [0.25, MUSEUM_PLANT_FORM.soilY + 0.014],
        [0.16, MUSEUM_PLANT_FORM.soilY + 0.024], [0.07, MUSEUM_PLANT_FORM.soilY + 0.03], [0, MUSEUM_PLANT_FORM.soilY + 0.032],
    ].map(([radius, y]) => new THREE.Vector2(radius, y)), 20)
    const position = geometry.getAttribute('position')
    const colors = new Float32Array(position.count * 3)
    for (let index = 0; index < position.count; index += 1) {
        const x = position.getX(index)
        const z = position.getZ(index)
        const grain = Math.abs(Math.sin(x * 91.7 + z * 47.3) * Math.cos(x * 33.1 - z * 71.9))
        const shade = 0.75 + grain * 0.5
        colors.set([shade * 1.08, shade, shade * 0.86], index * 3)
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geometry
})()
const PLANT_LEAF_COLORS = ['#527744', '#63834c', '#3e673c', '#73905b'].map(color => new THREE.Color(color))
const PLANT_YOUNG_LEAF_COLORS = ['#7d9c5c', '#86a664'].map(color => new THREE.Color(color))
const PLANT_LEAVES_PER_PLANT = MUSEUM_PLANT_FORM.leafCount + MUSEUM_PLANT_INNER_LEAF_COUNT

function EnvironmentLighting({ intensity = 0.22 }) {
    const { gl, scene } = useThree()

    useEffect(() => {
        const pmrem = new THREE.PMREMGenerator(gl)
        const environmentScene = new RoomEnvironment()
        // Author the existing one-time reflection capture as a lamplit salon.
        // Darker surroundings and small warm sources give brass and polished
        // timber highlights without another runtime light or reflection pass.
        environmentScene.traverse(object => {
            if (object.isLight) {
                object.color.set('#f2cea0')
                object.intensity *= 0.75
            }
            const material = object.material
            if (!material) return
            if (material.emissiveIntensity > 1) {
                material.emissive.set(object.position.z > 14 ? '#c3d7e7' : '#ffd49b')
                material.emissiveIntensity *= object.position.z > 14 ? 0.5 : 0.85
            } else {
                material.color.set(object.isInstancedMesh ? '#46342c' : '#9a8872')
            }
        })
        const environment = pmrem.fromScene(environmentScene, 0.035).texture
        const previous = scene.environment
        const previousIntensity = scene.environmentIntensity
        scene.environment = environment
        scene.environmentIntensity = intensity
        return () => {
            scene.environment = previous
            scene.environmentIntensity = previousIntensity
            environment.dispose()
            environmentScene.dispose?.()
            pmrem.dispose()
        }
    }, [gl, intensity, scene])

    return null
}

function RoundedBoxShape({ size, radius = 0.08, segments = 3 }) {
    const geometry = useMemo(() => new RoundedBoxGeometry(
        size[0],
        size[1],
        size[2],
        segments,
        Math.min(radius, size[0] / 4, size[1] / 4, size[2] / 4),
    ), [radius, segments, size])
    useEffect(() => () => geometry.dispose(), [geometry])
    return <primitive object={geometry} attach="geometry" />
}

export function InstancedPlants({ plants, materials, castDynamicShadows = false }) {
    const pots = useRef(null)
    const soil = useRef(null)
    const stems = useRef(null)
    const leaves = useRef(null)
    const plantCount = plants.length

    useLayoutEffect(() => {
        if (!plantCount) return
        const root = new THREE.Matrix4()
        const local = new THREE.Matrix4()
        const matrix = new THREE.Matrix4()
        const position = new THREE.Vector3()
        const rotation = new THREE.Quaternion()
        const scale = new THREE.Vector3()
        const rootRotation = new THREE.Quaternion()
        const stemStart = new THREE.Vector3()
        const stemEnd = new THREE.Vector3()
        const stemDirection = new THREE.Vector3()
        const up = new THREE.Vector3(0, 1, 0)
        let stemIndex = 0
        let leafIndex = 0

        const setLocalMatrix = (mesh, index, localPosition, localRotation, localScale) => {
            rotation.setFromEuler(new THREE.Euler(...localRotation))
            local.compose(position.set(...localPosition), rotation, scale.set(...localScale))
            matrix.multiplyMatrices(root, local)
            mesh?.setMatrixAt(index, matrix)
        }

        plants.forEach((plant, plantIndex) => {
            const renderScale = plant.renderScale || 1
            const renderVariant = plant.renderVariant || 0
            rootRotation.setFromEuler(new THREE.Euler(0, plant.rotationY || 0, 0))
            root.compose(
                position.set(...plant.position),
                rootRotation,
                scale.set(renderScale, renderScale, renderScale),
            )
            setLocalMatrix(pots.current, plantIndex, [0, 0, 0], [0, 0, 0], [1, 1, 1])
            setLocalMatrix(soil.current, plantIndex, [0, 0, 0], [0, 0, 0], [1, 1, 1])
            museumPlantLeaves(renderVariant).forEach((leaf, sourceIndex) => {
                // Each petiole terminates at its own leaf root. Leaves occupy
                // separate radial sectors, so no stalk pierces another blade.
                stemStart.set(...leaf.stemStart)
                stemEnd.set(...leaf.position)
                stemDirection.subVectors(stemEnd, stemStart)
                const stemLength = stemDirection.length()
                rotation.setFromUnitVectors(up, stemDirection.normalize())
                local.compose(
                    position.copy(stemStart).add(stemEnd).multiplyScalar(0.5),
                    rotation,
                    scale.set(MUSEUM_PLANT_FORM.stemRadius, stemLength, MUSEUM_PLANT_FORM.stemRadius),
                )
                matrix.multiplyMatrices(root, local)
                stems.current?.setMatrixAt(stemIndex, matrix)
                stemIndex += 1
                setLocalMatrix(
                    leaves.current,
                    leafIndex,
                    leaf.position,
                    [-leaf.lift, leaf.angle, 0, 'YXZ'],
                    [leaf.width, leaf.length, leaf.length],
                )
                leaves.current?.setColorAt(leafIndex, PLANT_LEAF_COLORS[(sourceIndex + plantIndex) % PLANT_LEAF_COLORS.length])
                leafIndex += 1
            })
            museumPlantInnerLeaves(renderVariant).forEach((leaf, sourceIndex) => {
                setLocalMatrix(
                    leaves.current,
                    leafIndex,
                    leaf.position,
                    [-leaf.lift, leaf.angle, 0, 'YXZ'],
                    [leaf.width, leaf.length, leaf.length],
                )
                // Young growth reads a little lighter than the mature blades.
                leaves.current?.setColorAt(leafIndex, PLANT_YOUNG_LEAF_COLORS[(sourceIndex + plantIndex) % PLANT_YOUNG_LEAF_COLORS.length])
                leafIndex += 1
            })
        })
        for (const mesh of [pots.current, soil.current, stems.current, leaves.current]) {
            if (!mesh) continue
            mesh.instanceMatrix.needsUpdate = true
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
            mesh.computeBoundingSphere?.()
        }
    }, [plantCount, plants])

    if (!plantCount) return null
    return (
        <>
            <instancedMesh ref={pots} args={[PLANT_POT_GEOMETRY, undefined, plantCount]} castShadow={castDynamicShadows} receiveShadow>
                <meshPhysicalMaterial
                    {...materials.ceramic}
                    color="#b6ab96"
                    roughness={0.51}
                    clearcoat={0.18}
                    clearcoatRoughness={0.68}
                />
            </instancedMesh>
            <instancedMesh ref={soil} args={[PLANT_SOIL_GEOMETRY, undefined, plantCount]}>
                <meshStandardMaterial color="#2a2119" vertexColors roughness={1} />
            </instancedMesh>
            <instancedMesh ref={stems} args={[undefined, undefined, plantCount * MUSEUM_PLANT_FORM.leafCount]} castShadow={castDynamicShadows}>
                <cylinderGeometry args={[0.75, 1, 1, 6, 1, true]} />
                <meshStandardMaterial color="#3f5e37" roughness={0.88} />
            </instancedMesh>
            <instancedMesh ref={leaves} args={[PLANT_LEAF_GEOMETRY, undefined, plantCount * PLANT_LEAVES_PER_PLANT]} castShadow={castDynamicShadows}>
                <meshStandardMaterial color="#ffffff" vertexColors roughness={0.58} side={THREE.DoubleSide} onBeforeCompile={applyMuseumLeafSway} />
            </instancedMesh>
        </>
    )
}

function RunnerCarpet({ layout, materials }) {
    const textileMaps = useTextileMaps(materials, 3.1, layout.hallLength - 0.72)
    const texture = useMemo(() => {
        const canvas = document.createElement('canvas')
        canvas.width = 256
        canvas.height = 1024
        const context = canvas.getContext('2d')
        const gradient = context.createLinearGradient(0, 0, 256, 0)
        gradient.addColorStop(0, '#3b1017')
        gradient.addColorStop(0.16, '#6d2430')
        gradient.addColorStop(0.5, '#7e2b36')
        gradient.addColorStop(0.84, '#6d2430')
        gradient.addColorStop(1, '#3b1017')
        context.fillStyle = gradient
        context.fillRect(0, 0, 256, 1024)
        context.strokeStyle = '#c49a5b'
        context.lineWidth = 7
        context.strokeRect(17, 0, 222, 1024)
        context.strokeStyle = '#e0bd79'
        context.lineWidth = 2
        context.strokeRect(27, 0, 202, 1024)
        for (let y = 70; y < 1024; y += 128) {
            context.save()
            context.translate(128, y)
            context.rotate(Math.PI / 4)
            context.strokeStyle = 'rgba(224, 189, 121, 0.58)'
            context.lineWidth = 3
            context.strokeRect(-18, -18, 36, 36)
            context.restore()
        }
        const next = new THREE.CanvasTexture(canvas)
        next.colorSpace = THREE.SRGBColorSpace
        next.wrapS = THREE.RepeatWrapping
        next.wrapT = THREE.RepeatWrapping
        next.repeat.set(1, Math.max(2, layout.hallLength / 18))
        next.anisotropy = 4
        return next
    }, [layout.hallLength])

    useEffect(() => () => texture.dispose(), [texture])
    // Both brass edge strips in one draw.
    const edgeGeometry = useMemo(() => {
        const parts = [-1.56, 1.56].map(x => new THREE.BoxGeometry(0.035, 0.038, layout.hallLength - 0.74).translate(x, 0, 0))
        const geometry = mergeGeometries(parts, false)
        parts.forEach(part => part.dispose())
        return geometry
    }, [layout.hallLength])
    useEffect(() => () => edgeGeometry.dispose(), [edgeGeometry])
    const centerZ = (14 + layout.hallBackZ) / 2
    return (
        <group>
            <mesh position={[0, 0.018, centerZ]} receiveShadow>
                <boxGeometry args={[3.1, 0.045, layout.hallLength - 0.72]} />
                <meshStandardMaterial map={texture} {...textileMaps} roughness={0.97} normalScale={[0.28, 0.28]} />
            </mesh>
            <mesh position={[0, 0.034, centerZ]} geometry={edgeGeometry}>
                <meshStandardMaterial color="#c6a260" metalness={0.18} roughness={0.72} />
            </mesh>
        </group>
    )
}

function SalonRugs({ benches, texture }) {
    // Woven field, rolled binding and knotted fringe for every rug: one draw.
    const geometry = useMemo(() => createMuseumRugGeometry(benches), [benches])
    useEffect(() => () => geometry.dispose(), [geometry])
    return (
        <mesh geometry={geometry} receiveShadow>
            <meshStandardMaterial map={texture} roughness={0.97} />
        </mesh>
    )
}

function ReadingRoomDetails({ layout }) {
    const geometry = useMemo(() => {
        // The guestbook pen is drawn by the gallery cat (MuseumCat.jsx),
        // which now and then knocks it onto the floor.
        const parts = museumReadingProps(layout).filter(part => part.detail !== 'reception-pen').map(createMuseumReadingPartGeometry)
        const merged = mergeGeometries(parts)
        parts.forEach(part => part.dispose())
        return merged
    }, [layout])
    useEffect(() => () => geometry.dispose(), [geometry])
    return (
        <mesh geometry={geometry}>
            <meshStandardMaterial vertexColors roughness={1} metalness={1} onBeforeCompile={applyMuseumDisplayResponse} />
        </mesh>
    )
}

// The vitrines' glazing shares the painting glass's exact material, so it
// reuses that program; one instanced box per case.
const VITRINE_GLASS_GEOMETRY = new THREE.BoxGeometry(...MUSEUM_VITRINE_GLASS.size)

function VitrineGlass({ displays }) {
    const cases = useMemo(() => displays.filter(display => display.kind === 'camera-case'), [displays])
    const glass = useRef(null)
    useLayoutEffect(() => {
        const mesh = glass.current
        if (!mesh) return
        const matrix = new THREE.Matrix4()
        const rotation = new THREE.Quaternion()
        const scale = new THREE.Vector3(1, 1, 1)
        const [lx, ly, lz] = MUSEUM_VITRINE_GLASS.position
        cases.forEach((display, index) => {
            const yaw = display.rotationY || 0
            rotation.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw)
            const [x, y, z] = display.position
            matrix.compose(new THREE.Vector3(x + lx * Math.cos(yaw) + lz * Math.sin(yaw), y + ly, z - lx * Math.sin(yaw) + lz * Math.cos(yaw)), rotation, scale)
            mesh.setMatrixAt(index, matrix)
        })
        mesh.instanceMatrix.needsUpdate = true
        mesh.computeBoundingSphere()
    }, [cases])
    if (!cases.length) return null
    return (
        <instancedMesh ref={glass} args={[VITRINE_GLASS_GEOMETRY, undefined, cases.length]} renderOrder={5}>
            <meshPhysicalMaterial
                color="#e8f0f2"
                transparent
                opacity={0.12}
                depthWrite={false}
                roughness={0.16}
                metalness={0.04}
                clearcoat={0.82}
                clearcoatRoughness={0.14}
            />
        </instancedMesh>
    )
}

// Every display station (consoles, sculptures, reading stands and the
// photography exhibits) in three material batches: none adds a live light,
// shadow pass or program. Used by the gallery and by each album bay.
export function MuseumDisplayBatch({ displays, materials }) {
    const geometries = useMemo(() => {
        const bySurface = { wood: [], brass: [], ceramic: [] }
        for (const display of displays) {
            for (const part of museumGalleryDisplayParts(display)) {
                bySurface[part.surface].push(createMuseumDisplayPartGeometry(part))
            }
        }
        return Object.fromEntries(Object.entries(bySurface).map(([surface, parts]) => {
            const merged = parts.length ? mergeGeometries(parts) : null
            parts.forEach(part => part.dispose())
            merged?.computeBoundingSphere()
            return [surface, merged]
        }))
    }, [displays])
    useEffect(() => () => {
        Object.values(geometries).forEach(geometry => geometry?.dispose())
    }, [geometries])
    if (!displays.length) return null
    return (
        <group>
            {geometries.wood && <mesh geometry={geometries.wood}><meshStandardMaterial map={materials.joinery.map} normalMap={materials.joinery.normalMap} normalScale={[0.2, 0.2]} roughnessMap={materials.joinery.roughnessMap} vertexColors roughness={1} metalness={1} onBeforeCompile={applyMuseumDisplayResponse} /></mesh>}
            {geometries.brass && <mesh geometry={geometries.brass}><meshStandardMaterial {...materials.brass} vertexColors roughness={1} metalness={1} onBeforeCompile={applyMuseumDisplayResponse} /></mesh>}
            {geometries.ceramic && <mesh geometry={geometries.ceramic}><meshStandardMaterial {...materials.ceramic} vertexColors roughness={1} metalness={1} onBeforeCompile={applyMuseumDisplayResponse} /></mesh>}
            <VitrineGlass displays={displays} />
        </group>
    )
}

export function InstancedRoomBenches({ rooms, materials, castDynamicShadows = false, paletteOffset = 0 }) {
    const benches = useMemo(() => rooms.flatMap((room, roomIndex) => (
        room.benches.map((bench, benchIndex) => ({
            bench,
            // Repeat a restrained three-piece furniture family through long
            // rooms instead of stamping one identical ottoman in every salon.
            variant: room.benchVariant ?? (paletteOffset + roomIndex + benchIndex),
        }))
    )), [rooms, paletteOffset])
    const upholstery = useRef(null)
    const wood = useRef(null)
    const brass = useRef(null)
    // Every bench in one batch shares a size (room salons or album bays), so
    // the tufted, piped and turned assembly is built once per size and cached.
    const size = benches[0]?.bench.size || [1.86, 0.42, 3.2]
    const sizeKey = size.join(':')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by value; bench objects are rebuilt per layout.
    const geometry = useMemo(() => createMuseumBenchGeometry(size), [sizeKey])
    // Upholstery UVs are authored in metres, so one textile repeat fits all.
    const textileMaps = useTextileMaps(materials, 1, 1)
    const woodMaps = useMemo(() => ({
        map: materials.joinery.map,
        normalMap: materials.joinery.normalMap,
        roughnessMap: materials.joinery.roughnessMap,
    }), [materials.joinery])

    useEffect(() => {
        const matrix = new THREE.Matrix4()
        const position = new THREE.Vector3()
        const rotation = new THREE.Quaternion()
        const scale = new THREE.Vector3(1, 1, 1)
        const euler = new THREE.Euler()
        const tint = new THREE.Color()
        benches.forEach(({ bench, variant }, index) => {
            const palette = BENCH_PALETTES[variant % BENCH_PALETTES.length]
            rotation.setFromEuler(euler.set(0, bench.rotationY || 0, 0))
            matrix.compose(position.set(...bench.position), rotation, scale)
            for (const mesh of [upholstery.current, wood.current, brass.current]) mesh?.setMatrixAt(index, matrix)
            upholstery.current?.setColorAt(index, tint.set(palette.cushion))
            wood.current?.setColorAt(index, tint.set(palette.frame))
        })
        for (const mesh of [upholstery.current, wood.current, brass.current]) {
            if (!mesh) continue
            mesh.instanceMatrix.needsUpdate = true
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
            mesh.computeBoundingSphere?.()
        }
    }, [benches, geometry])

    if (!benches.length) return null
    return (
        <>
            <instancedMesh ref={upholstery} args={[geometry.upholstery, undefined, benches.length]} castShadow={castDynamicShadows} receiveShadow>
                <meshPhysicalMaterial color="#ffffff" vertexColors {...textileMaps} normalScale={[0.3, 0.3]} roughness={0.82} sheen={0.68} sheenColor="#d5abb0" sheenRoughness={0.72} emissive="#271216" emissiveIntensity={0.1} />
            </instancedMesh>
            <instancedMesh ref={wood} args={[geometry.wood, undefined, benches.length]} castShadow={castDynamicShadows} receiveShadow>
                <meshStandardMaterial color="#ffffff" vertexColors {...woodMaps} normalScale={[0.2, 0.2]} roughness={0.9} />
            </instancedMesh>
            <instancedMesh ref={brass} args={[geometry.brass, undefined, benches.length]} castShadow={castDynamicShadows}>
                <meshStandardMaterial color={DARK_BRASS} metalness={0.72} roughness={0.28} />
            </instancedMesh>
            <SalonRugs benches={benches} texture={materials.rugs.map} />
        </>
    )
}

function ReceptionDesk({ layout, materials, LabelPlane, WoodMaterial }) {
    const desk = layout.desk
    const facadeGeometry = useMemo(() => createMuseumReceptionFacadeGeometry(desk), [desk])
    const detail = useMemo(() => createMuseumReceptionDetailGeometry(desk), [desk])

    useEffect(() => () => facadeGeometry.dispose(), [facadeGeometry])
    useEffect(() => () => {
        detail.wood.dispose()
        detail.brass.dispose()
    }, [detail])

    return (
        <group position={desk.position}>
            <mesh castShadow receiveShadow position={desk.base.position}>
                <RoundedBoxShape size={desk.base.size} radius={desk.base.radius} segments={4} />
                <meshPhysicalMaterial color="#281a14" roughness={0.62} clearcoat={0.12} />
            </mesh>
            <mesh geometry={facadeGeometry} castShadow receiveShadow>
                <WoodMaterial materials={materials} color="#bba18b" roughness={0.95} />
            </mesh>
            <mesh position={desk.countertop.position} castShadow receiveShadow>
                <RoundedBoxShape size={desk.countertop.size} radius={desk.countertop.radius} segments={4} />
                <meshPhysicalMaterial {...materials.ceramic} color="#d1c7b8" roughness={0.48} clearcoat={0.16} clearcoatRoughness={0.52} />
            </mesh>
            <mesh position={desk.panel.position} castShadow>
                <RoundedBoxShape size={desk.panel.size} radius={desk.panel.radius} segments={4} />
                <meshPhysicalMaterial color="#201917" roughness={0.66} clearcoat={0.14} clearcoatRoughness={0.66} />
            </mesh>
            <mesh position={desk.insert.position}>
                <RoundedBoxShape size={desk.insert.size} radius={desk.insert.radius} segments={3} />
                <meshStandardMaterial {...materials.joinery} normalScale={[0.2, 0.2]} color="#90725e" roughness={0.95} />
            </mesh>
            {/* Cornice, plinth bead, fielded end panels and their cock beads
                share one joinery draw; the brass stringing is the second. */}
            <mesh geometry={detail.wood} castShadow receiveShadow>
                <meshStandardMaterial map={materials.joinery.map} normalMap={materials.joinery.normalMap} roughnessMap={materials.joinery.roughnessMap} normalScale={[0.2, 0.2]} color="#bba18b" vertexColors roughness={0.92} />
            </mesh>
            <mesh geometry={detail.brass}>
                <meshPhysicalMaterial color="#9a7441" metalness={0.68} roughness={0.3} clearcoat={0.2} />
            </mesh>
            <LabelPlane
                title="Ian Truong Photography"
                subtitle="Welcome · Explore every room"
                position={desk.label.position}
                size={desk.label.size}
            />
        </group>
    )
}

// The entrance's frosted glass shows the sky outside: pale daylight by day,
// the sunset's colour at dusk and a deep blue at night (it used to glow like
// noon around the clock). Follows the gallery's eased sky uniforms.
const ENTRANCE_GLASS = {
    day: new THREE.Color('#abc2cd'), night: new THREE.Color('#4a586c'),
    glow: new THREE.Color('#829fb5'), sky: new THREE.Color(),
}
function useEntranceGlass() {
    const material = useMemo(() => new THREE.MeshStandardMaterial({ color: '#abc2cd', emissive: '#829fb5', emissiveIntensity: 0.3, roughness: 0.72 }), [])
    useLayoutEffect(() => () => material.dispose(), [material])
    useFrame(() => {
        const day = THREE.MathUtils.smoothstep(MUSEUM_SKY_UNIFORMS.skyLight.value.x, 0.02, 0.5)
        const horizon = MUSEUM_SKY_UNIFORMS.skyHorizon.value
        ENTRANCE_GLASS.sky.setRGB(horizon.x, horizon.y, horizon.z, THREE.SRGBColorSpace)
        material.color.copy(ENTRANCE_GLASS.night).lerp(ENTRANCE_GLASS.day, day)
        material.emissive.copy(ENTRANCE_GLASS.sky).lerp(ENTRANCE_GLASS.glow, day * 0.7)
        material.emissiveIntensity = 0.2 + 0.1 * day
    })
    return material
}

function LobbyEntrance({ materials, LabelPlane, PlasterMaterial }) {
    const z = 13.96
    const glass = useEntranceGlass()
    return (
        <group position={[0, 0, z]}>
            {[-3.65, 3.65].map(x => (
                <group key={x}>
                    <mesh position={[x, MUSEUM_DIMENSIONS.hallHeight / 2, 0]} receiveShadow>
                        <RoundedBoxShape size={[2.25, MUSEUM_DIMENSIONS.hallHeight, 0.28]} radius={0.065} segments={3} />
                        <PlasterMaterial materials={materials} color="#d8d1c5" textured={false} />
                    </mesh>
                    <mesh position={[x, 1.45, -0.17]}>
                        <RoundedBoxShape size={[1.6, 2.25, 0.06]} radius={0.045} segments={3} />
                        <meshStandardMaterial color="#c7b9a6" roughness={0.82} />
                    </mesh>
                </group>
            ))}
            {[-1.2, 1.2].map(x => (
                <group key={x} position={[x, 2.25, -0.03]}>
                    {/* Frosted daylight glass needs no offscreen refraction
                        pass, keeping the added gallery detail affordable. */}
                    <mesh material={glass}>
                        <RoundedBoxShape size={[2.18, 4.5, 0.1]} radius={0.035} segments={3} />
                    </mesh>
                    {[-1, 1].map(axis => (
                        <mesh key={axis} position={[axis * 1.08, 0, 0.06]}>
                            <RoundedBoxShape size={[0.07, 4.62, 0.08]} radius={0.025} segments={2} />
                            <meshStandardMaterial color="#4d3d2d" metalness={0.24} roughness={0.52} />
                        </mesh>
                    ))}
                    <mesh position={[0, 2.27, 0.06]}>
                        <RoundedBoxShape size={[2.23, 0.07, 0.08]} radius={0.025} segments={2} />
                        <meshStandardMaterial color="#4d3d2d" metalness={0.24} roughness={0.52} />
                    </mesh>
                </group>
            ))}
            <mesh position={[0, (MUSEUM_DIMENSIONS.hallHeight + 4.525) / 2, 0]}>
                <RoundedBoxShape size={[5.1, MUSEUM_DIMENSIONS.hallHeight - 4.525, 0.28]} radius={0.07} segments={3} />
                <PlasterMaterial materials={materials} color="#d8d1c5" textured={false} />
            </mesh>
            <LabelPlane title="The Photography Archive" subtitle="Est. 2026" position={[0, 5.4, -0.145]} rotation={[0, Math.PI, 0]} size={[4.35, 0.92]} />
        </group>
    )
}

// The plate, arm and lamp base share one dark-brass material, so they are a
// single merged fitting: one draw for every sconce instead of three. Local +x
// points from the wall plate into the hall; right-hand sconces turn half a
// revolution (the parts are symmetric across the arm), never mirror, so
// instanced winding and normals stay valid.
const SCONCE_BRASS_GEOMETRY = (() => {
    const lathe = (rows, segments) => new THREE.LatheGeometry(rows.map(([radius, y]) => new THREE.Vector2(radius, y)), segments)
    // Stepped rosette on the wall (turned about +x), a swan-neck arm and a
    // turned candle cup with drip pan directly under the shade.
    const rosette = lathe([[0, 0.001], [0.2, 0.001], [0.205, 0.014], [0.17, 0.026], [0.16, 0.04], [0.09, 0.055], [0.06, 0.075], [0, 0.08]], 16)
        .rotateZ(-Math.PI / 2).translate(0, 3.6, 0)
    const curve = new THREE.CubicBezierCurve3(
        new THREE.Vector3(0.06, 3.52, 0), new THREE.Vector3(0.2, 3.4, 0),
        new THREE.Vector3(0.39, 3.4, 0), new THREE.Vector3(0.39, 3.55, 0),
    )
    const arm = new THREE.TubeGeometry(curve, 10, 0.022, 6, false)
    const scroll = new THREE.TubeGeometry(new THREE.CubicBezierCurve3(
        new THREE.Vector3(0.07, 3.66, 0), new THREE.Vector3(0.18, 3.7, 0),
        new THREE.Vector3(0.26, 3.56, 0), new THREE.Vector3(0.2, 3.44, 0),
    ), 8, 0.011, 5, false)
    const cup = lathe([[0.012, 3.53], [0.03, 3.55], [0.07, 3.6], [0.11, 3.61], [0.11, 3.625], [0.06, 3.63], [0.05, 3.7], [0.058, 3.72], [0, 3.725]], 12)
        .translate(0.39, 0, 0)
    const parts = [rosette, arm, scroll, cup].map(part => part.index ? part.toNonIndexed() : part)
    const geometry = mergeGeometries(parts, false)
    parts.forEach(part => part.dispose())
    return geometry
})()

// A pleated silk shade: alternating radii on an open cone, flat-shaded so
// each fold catches the bulb differently.
const SCONCE_SHADE_GEOMETRY = (() => {
    const shade = new THREE.CylinderGeometry(0.29, 0.18, 0.42, 48, 1, true).toNonIndexed()
    const position = shade.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const x = position.getX(index)
        const z = position.getZ(index)
        const angle = Math.atan2(z, x)
        const fold = Math.round(angle / (Math.PI * 2 / 48)) % 2 === 0 ? 1.04 : 0.97
        position.setXYZ(index, x * fold, position.getY(index), z * fold)
    }
    shade.computeVertexNormals()
    return shade
})()

function InstancedWallSconces({ placements }) {
    const glows = useMemo(() => museumSconceGlows(placements), [placements])
    const brass = useRef(null)
    const shades = useRef(null)
    const bulbs = useRef(null)

    useEffect(() => {
        const matrix = new THREE.Matrix4()
        const position = new THREE.Vector3()
        const rotation = new THREE.Quaternion()
        const scale = new THREE.Vector3(1, 1, 1)
        placements.forEach(({ side, z }, index) => {
            const x = side * 4.64
            // The wall plate and light wash face into the hall. The previous
            // transform was overwritten before it reached an instance, which
            // left a tilted shade floating beside a vertical brass cylinder.
            rotation.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, side > 0 ? Math.PI : 0)
            matrix.compose(position.set(x, 0, z), rotation, scale)
            brass.current?.setMatrixAt(index, matrix)
            rotation.identity()
            matrix.compose(position.set(x - (side * 0.39), 3.82, z), rotation, scale)
            shades.current?.setMatrixAt(index, matrix)
            matrix.compose(position.set(x - (side * 0.39), 3.76, z), rotation, scale.set(0.11, 0.11, 0.11))
            bulbs.current?.setMatrixAt(index, matrix)
            scale.set(1, 1, 1)
        })
        for (const mesh of [brass.current, shades.current, bulbs.current]) {
            if (!mesh) continue
            mesh.instanceMatrix.needsUpdate = true
            mesh.computeBoundingSphere?.()
        }
    }, [placements])

    return (
        <>
            {/* The baked wall irradiance already supplies the warm light pool.
                The old blended halo disc showed a sorting/fog threshold at close
                range; the glow below is additive, edge-free and distance-faded
                instead. These tiny fixture batches stay uncullable so every
                physical part is present from the full length of the corridor. */}
            <instancedMesh ref={brass} args={[SCONCE_BRASS_GEOMETRY, undefined, placements.length]} castShadow frustumCulled={false}>
                {/* Clearcoat was invisible on these few centimetres of dark
                    brass; the standard model skips its second specular lobe. */}
                <meshStandardMaterial color={DARK_BRASS} metalness={0.76} roughness={0.28} />
            </instancedMesh>
            <instancedMesh ref={shades} args={[SCONCE_SHADE_GEOMETRY, undefined, placements.length]} frustumCulled={false}>
                <meshPhysicalMaterial color="#f3dfbd" emissive="#d99d51" emissiveIntensity={0.7} transparent opacity={0.84} roughness={0.45} side={THREE.DoubleSide} />
            </instancedMesh>
            <instancedMesh ref={bulbs} args={[undefined, undefined, placements.length]} renderOrder={4} frustumCulled={false}>
                <sphereGeometry args={[1, 12, 8]} />
                <meshBasicMaterial color="#ffd49b" toneMapped={false} />
            </instancedMesh>
            <MuseumGlows glows={glows} />
        </>
    )
}

export const MuseumRoomFurnishings = memo(function MuseumRoomFurnishings({ room, roomIndex, materials, shadowsEnabled }) {
    const rooms = useMemo(() => [room], [room])
    return <>
        <InstancedPlants plants={room.plants} materials={materials} castDynamicShadows={shadowsEnabled} />
        <InstancedRoomBenches rooms={rooms} paletteOffset={roomIndex} materials={materials} castDynamicShadows={shadowsEnabled} />
    </>
})

export default memo(function MuseumDressing({ layout, materials, LabelPlane, PlasterMaterial, WoodMaterial, reflectionsEnabled = true }) {
    const staticPlants = useMemo(() => [
        ...layout.dressing.lobbyPlants,
        ...layout.dressing.hallPlants,
    ], [layout.dressing.hallPlants, layout.dressing.lobbyPlants])
    const sconcePlacements = useMemo(
        () => museumHallSconcePlacements(layout),
        [layout],
    )
    return (
        <group>
            <EnvironmentLighting intensity={reflectionsEnabled ? 0.22 : 0.15} />
            <RunnerCarpet layout={layout} materials={materials} />
            <LobbyEntrance materials={materials} LabelPlane={LabelPlane} PlasterMaterial={PlasterMaterial} />
            <ReceptionDesk layout={layout} materials={materials} LabelPlane={LabelPlane} WoodMaterial={WoodMaterial} />
            <InstancedPlants plants={staticPlants} materials={materials} />
            <ReadingRoomDetails layout={layout} />
            <MuseumDisplayBatch displays={layout.dressing.displays} materials={materials} />
            {/* Place sconces on the solid wall between galleries, clear of the
                room end walls and arched entry trim. Every lens uses the same
                emissive and baked-light treatment; selective live point lights
                made isolated fittings look powered while their neighbors did not. */}
            <InstancedWallSconces placements={sconcePlacements} />
        </group>
    )
})
