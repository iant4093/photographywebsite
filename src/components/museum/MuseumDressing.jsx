/* eslint-disable react-hooks/immutability -- Three.js scene environment state is managed by the renderer lifecycle. */
import { useThree } from '@react-three/fiber'
import { lazy, memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { museumSeason } from '../../utils/museumDaylight'
import { museumGalleryDisplayParts, museumReadingProps, museumSconceGlows, museumSconceMount } from '../../utils/museumDecor'
import { MUSEUM_VITRINE_GLASS } from '../../utils/museumExhibits'
import MuseumGlows from './MuseumGlows'
import MuseumDeskLife from './MuseumDeskLife'
import MuseumDoorLight from './MuseumDoorLight'
import MuseumHallWindow from './MuseumHallWindow'
import { MuseumHallWallDressing, MuseumRoomWallDressing } from './MuseumWallDressing'
import { createMuseumStreetGlass } from './museumStreetView'
import { museumCounterStoneTexture, museumLampPoolTexture } from './museumHallFinish'
import { createMuseumDisplayPartGeometry, createMuseumReadingPartGeometry, museumPartIsSmall } from '../../utils/museumDisplayGeometry'
import { layeredIndex, museumCoarse, museumEveryOther, museumTouch } from '../../utils/museumLayers'
import { MUSEUM_HALL_SIGHT } from '../../utils/museumHallReach'
import { useMuseumCrowd } from './useMuseumCrowd'
import { loadMuseumFigures, useMuseumFigures } from '../../utils/museumFigures'
import { createMuseumReflections, loadMuseumReflections, makeMuseumReflections } from './museumReflections'
import { createMuseumReceptionDetailGeometry, createMuseumReceptionFacadeGeometry } from '../../utils/museumReceptionDeskGeometry'
import { applyMuseumDisplayResponse } from '../../utils/museumMaterialResponse'
import { MUSEUM_MATERIAL_TILE_METERS } from '../../utils/museumMaterialAssets'
import { boundGeometry, createMuseumRoundedBox, joinGeometries } from '../../utils/museumPlainGeometry'
import { museumHallSconcePlacements } from '../../utils/museumSupport'
import { BENCH_PALETTES, createMuseumRugGeometry, museumHallCarpetTexture, MUSEUM_HALL_CARPET } from '../../utils/museumRugs'
import { MUSEUM_DIMENSIONS, museumHallEndSconces } from '../../utils/museumLayout'
import { createMuseumPalmFrond, MUSEUM_PLANT_FORM, MUSEUM_PLANT_FLOWERS, MUSEUM_PLANT_UPRIGHTS, museumPalmFronds, museumPlantInnerLeaves, museumPlantLeaves } from '../../utils/museumPlants'
import { shareTextureImage } from '../../utils/museumTextureShare'
import { museumRoomCharacter } from '../../utils/museumRoomCharacter'
import { museumHallWallDressing } from '../../utils/museumRoomDressing'
import { createMuseumBenchGeometry } from '../../utils/museumFurnitureGeometry'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'
import { applyMuseumFinish, museumFinish } from '../../utils/museumGalleryFinish'
import { useWorldFrame } from './useWorldFrame'

const DARK_BRASS = '#735332'
const LAMP_BRASS = '#a87c43'

// The air stirs every leaf a little, each in its own time, and a visitor
// brushing past pushes the whole plant over: leaves within reach lean away,
// shivering, and swing back as they go. A blade's root (at its local origin)
// never leaves its stalk; the further out, the further it travels.
function applyPlantSway(shader) {
    Object.assign(shader.uniforms, MUSEUM_AMBIENT_UNIFORMS)
    shader.vertexShader = `uniform float museumAmbientTime;\nuniform float museumAmbientMotion;\nuniform vec4 museumVisitor;\n${shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
            mat3 leafFrame = mat3(modelMatrix) * mat3(instanceMatrix);
            vec3 leafRoot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            float swayPhase = dot(leafRoot.xz, vec2(1.7, 2.3)) + leafRoot.y * 3.1 + dot(leafFrame[2].xz, vec2(4.1, 2.7));
            float reach = dot(transformed.yz, transformed.yz);
            float t = museumAmbientTime;
            // Slow breaths of air that pass through the plant from side to side.
            float air = 0.55 + 0.45 * sin(t * 0.23 + leafRoot.x * 0.4 + leafRoot.z * 0.3);
            vec3 stir = vec3(sin(t * 0.9 + swayPhase), 0.7 * sin(t * 1.35 + swayPhase * 1.7), cos(t * 0.77 + swayPhase * 1.3)) * 0.034 * air;
            vec2 from = leafRoot.xz - museumVisitor.xz;
            float brushed = (1.0 - smoothstep(0.45, 1.75, length(from))) * museumVisitor.w * museumAmbientMotion;
            vec2 aside = from / max(0.2, length(from));
            float shiver = sin(t * 15.0 + swayPhase * 3.0);
            stir += vec3(aside.x, -0.35, aside.y) * brushed * (0.42 + 0.1 * shiver) + vec3(0.0, 0.07 * shiver * brushed, 0.0);
            stir *= reach;
            // Back into the blade's own (turned and stretched) frame.
            transformed += vec3(dot(leafFrame[0], stir) / dot(leafFrame[0], leafFrame[0]), dot(leafFrame[1], stir) / dot(leafFrame[1], leafFrame[1]), dot(leafFrame[2], stir) / dot(leafFrame[2], leafFrame[2]));
        #endif`)}`
}
// Procedural surface finishes (museumGalleryFinish): shader arithmetic only,
// shared per finish, so no texture is painted or uploaded for any of them.
const FINISH = {
    brass: museumFinish('brass'),
    stone: museumFinish('stone'),
    wood: museumFinish('wood'),
    cloth: museumFinish('cloth'),
    glaze: museumFinish('glaze'),
    soil: museumFinish('soil'),
    glass: museumFinish('glass'),
    silk: museumFinish('silk', { local: true }),
    leaf: museumFinish('leaf', { local: true, chain: applyPlantSway, chainKey: 'plant-sway' }),
    // Display and reading batches: each part's own finish (paper, cloth,
    // leather, stone, glaze, brass, nickel, iron) from the geometry.
    display: museumFinish('none', { attribute: true, chain: applyMuseumDisplayResponse, chainKey: 'display-response' }),
}
// Even gloss, as a picture: a batch without one of its own then wears the same shader as those with.
const EVEN = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
EVEN.needsUpdate = true
// Triangulate both bench families (room salons, album bays) when this chunk
// loads, so neither a room commit nor a portal arrival pays for it.
createMuseumBenchGeometry([1.86, 0.42, 3.2])
void loadMuseumFigures()
void loadMuseumReflections().catch(() => {})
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

// A glossy, lance-shaped blade in the envelope of MUSEUM_PLANT_LEAF_MESH
// (z 0..1 along the leaf, scaled by its length; x by its width): it springs
// from a narrow petiole, swells, then narrows to a drawn-out drip tip. The
// midrib is a keel the two halves fold down from, the blade arches up and
// droops at the tip, twists a little along its length and its margins ripple.
// Vertex colour carries the pale midrib, curved lateral veins, darker edges
// and a lighter base; each instance colour tints it.
const PLANT_LEAF_GEOMETRY = (() => {
    const rows = 10
    const columns = 5
    const positions = []
    const colors = []
    for (let row = 0; row < rows; row += 1) {
        const t = row / (rows - 1)
        const half = 0.128 * Math.sin(Math.PI * t ** 0.78) ** 0.8 + (1 - t) * 0.006
        const arch = 0.62 * t * (1 - t) - 0.045 * t ** 4
        const twist = 0.3 * t
        for (let column = 0; column < columns; column += 1) {
            const s = (column / (columns - 1)) * 2 - 1
            const across = s * half
            const fold = -0.034 * Math.abs(s) ** 1.5 * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.5
            const ripple = 0.007 * Math.abs(s) ** 3 * Math.sin(t * 31 + (s > 0 ? 0 : 2.1))
            const lift = fold + ripple
            positions.push(across * Math.cos(twist) - lift * Math.sin(twist), arch + across * Math.sin(twist) + lift * Math.cos(twist), t)
            const edge = Math.abs(s)
            const phase = (((t * 8 - edge * 1.3) % 1) + 1) % 1
            const vein = Math.max(0, 1 - Math.abs(phase - 0.5) * 7) * (1 - edge) * 0.07
            const shade = 0.7 + (1 - edge) * 0.17 + vein + (edge < 0.15 ? 0.14 : 0) - edge ** 4 * 0.12 + (1 - t) ** 6 * 0.12
            const tip = Math.max(0, t - 0.88) * 1.2
            colors.push(shade * (0.92 + tip), shade, shade * (0.84 - tip * 0.6))
        }
    }
    const indices = []
    for (let row = 0; row < rows - 1; row += 1) {
        for (let column = 0; column < columns - 1; column += 1) {
            const a = row * columns + column
            const b = a + columns
            indices.push(a, a + 1, b + 1, a, b + 1, b)
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
})()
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
// Glazes vary from pot to pot: stone cream, celadon, a fired terracotta and
// a smoky charcoal, seeded by the plant's position so they stay put.
const PLANT_POT_GLAZES = ['#b6ab96', '#9fae9c', '#a8735a', '#5d5853', '#c2b49a'].map(color => new THREE.Color(color))
const PLANT_LEAF_COLORS = ['#4f8446', '#689450', '#3a7040', '#7ea45c'].map(color => new THREE.Color(color))
const PLANT_YOUNG_LEAF_COLORS = ['#8fb562', '#9dc070'].map(color => new THREE.Color(color))
// Older, lower leaves arching out over the rim between the petioles. Each
// rises from the soil outside the ring of stalks (r 0.09 m against their
// 0.065 m) and climbs away from them faster than they lean out, so no
// stalk passes through a blade; their tips stay well inside the foliage
// envelope used for layout.
const PLANT_SKIRT_LEAVES = Array.from({ length: 8 }, (_, index) => {
    const angle = index * Math.PI / 4 + Math.PI / 8 + (index % 2 ? 0.05 : -0.05)
    return {
        angle,
        lift: 0.66 + (index % 3) * 0.07,
        length: 0.42 + (index % 2) * 0.06,
        width: 0.52,
        position: [Math.sin(angle) * 0.09, MUSEUM_PLANT_FORM.soilY + 0.012, Math.cos(angle) * 0.09],
    }
})
const PLANT_FROND_COLORS = ['#558c4a', '#6b9c50', '#457a44', '#7fa858'].map(color => new THREE.Color(color))
const PLANT_FLOWER_COLOR = new THREE.Color('#f6efdc').multiplyScalar(1.5)
const PLANT_FROND_GEOMETRY = (() => {
    const { positions, colors, indices } = createMuseumPalmFrond()
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
})()
const PLAIN_PLANT = { pot: museumCoarse(PLANT_POT_GEOMETRY, 0.06), soil: museumCoarse(PLANT_SOIL_GEOMETRY, 0.09), leaf: museumEveryOther(PLANT_LEAF_GEOMETRY, 5, 10, true), frond: museumCoarse(PLANT_FROND_GEOMETRY, 0.03) }
// Every blade of a broadleaf plant ({ position, lift, angle, width, length }):
// its crown, young leaves, skirt, a sheaf of tall upright ones between them
// and a few white flowers held above.
function broadleafBlades(variant) {
    return [
        ...museumPlantLeaves(variant).map((leaf, index) => ({ ...leaf, color: PLANT_LEAF_COLORS[index % 4] })),
        ...museumPlantInnerLeaves(variant).map((leaf, index) => ({ ...leaf, color: PLANT_YOUNG_LEAF_COLORS[index % 2] })),
        ...PLANT_SKIRT_LEAVES.map((leaf, index) => ({ ...leaf, color: PLANT_LEAF_COLORS[(index + 2) % 4] })),
        ...MUSEUM_PLANT_UPRIGHTS.map((leaf, index) => ({ ...leaf, color: index % 3 ? PLANT_LEAF_COLORS[(index + 1) % 4] : PLANT_YOUNG_LEAF_COLORS[index % 2] })),
        ...MUSEUM_PLANT_FLOWERS.map(leaf => ({ ...leaf, color: PLANT_FLOWER_COLOR })),
    ]
}

function EnvironmentLighting({ intensity = 0.22 }) {
    const gl = useThree(state => state.gl)
    const scene = useThree(state => state.scene)

    useEffect(() => {
        const previous = scene.environment
        const previousIntensity = scene.environmentIntensity
        let current = createMuseumReflections(gl)
        let gone = false
        // The start screen waits for this (MuseumFrameDriver), but not for good.
        current.texture.userData.giveUp = current.giveUp
        current.texture.userData.ready = current.ready.catch(() => {
            if (gone) return
            current.dispose()
            current = makeMuseumReflections(gl)
            scene.environment = current.texture
        })
        scene.environment = current.texture
        scene.environmentIntensity = intensity
        return () => {
            gone = true
            scene.environment = previous
            scene.environmentIntensity = previousIntensity
            current.dispose()
        }
    }, [gl, intensity, scene])

    return null
}

function RoundedBoxShape({ size, radius = 0.08, segments = 3 }) {
    const geometry = useMemo(() => createMuseumRoundedBox(
        size[0],
        size[1],
        size[2],
        segments,
        Math.min(radius, size[0] / 4, size[1] / 4, size[2] / 4),
    ), [radius, segments, size])
    useEffect(() => () => geometry.dispose(), [geometry])
    return <primitive object={geometry} attach="geometry" />
}

// Two kinds of plant share the pots: a broadleaf in flower and a parlour palm.
const isPalm = plant => plant.renderVariant === 1
export function InstancedPlants({ plants, materials, castDynamicShadows = false, sight = null, plainer = false }) {
    const pots = useRef(null)
    const soil = useRef(null)
    const stems = useRef(null)
    const leaves = useRef(null)
    const fronds = useRef(null)
    const far = useRef({})
    const counts = useMemo(() => {
        const palms = plants.filter(isPalm).length
        const broad = plants.length - palms
        return { leaves: broad * broadleafBlades(0).length, stems: broad * (MUSEUM_PLANT_FORM.leafCount + MUSEUM_PLANT_FLOWERS.length), fronds: palms * museumPalmFronds().length }
    }, [plants])
    const plantCount = plants.length

    useLayoutEffect(() => {
        if (!plantCount) return
        const root = new THREE.Matrix4()
        const local = new THREE.Matrix4()
        const matrix = new THREE.Matrix4()
        const position = new THREE.Vector3()
        const rotation = new THREE.Quaternion()
        const scale = new THREE.Vector3()
        const euler = new THREE.Euler()
        const stemStart = new THREE.Vector3()
        const stemEnd = new THREE.Vector3()
        const stemDirection = new THREE.Vector3()
        const up = new THREE.Vector3(0, 1, 0)
        const next = { stems: 0, leaves: 0, fronds: 0 }
        const blade = (mesh, index, leaf) => {
            local.compose(position.set(...leaf.position), rotation.setFromEuler(euler.set(-leaf.lift, leaf.angle, leaf.roll ?? 0, 'YXZ')), scale.set(leaf.width, leaf.length, leaf.length))
            mesh.setMatrixAt(index, matrix.multiplyMatrices(root, local))
            mesh.setColorAt(index, leaf.color)
        }
        // Each petiole ends at its own leaf's root.
        const stem = (from, to, radius) => {
            stemStart.set(...from)
            stemEnd.set(...to)
            stemDirection.subVectors(stemEnd, stemStart)
            const length = stemDirection.length()
            local.compose(position.copy(stemStart).add(stemEnd).multiplyScalar(0.5), rotation.setFromUnitVectors(up, stemDirection.normalize()), scale.set(radius, length, radius))
            stems.current.setMatrixAt(next.stems++, matrix.multiplyMatrices(root, local))
        }
        plants.forEach((plant, plantIndex) => {
            const size = plant.renderScale || 1
            root.compose(position.set(...plant.position), rotation.setFromEuler(euler.set(0, plant.rotationY || 0, 0, 'XYZ')), scale.set(size, size, size))
            pots.current.setMatrixAt(plantIndex, root)
            const glaze = Math.abs(Math.round(plant.position[0] * 3.1 + plant.position[2] * 1.7)) % PLANT_POT_GLAZES.length
            pots.current.setColorAt(plantIndex, PLANT_POT_GLAZES[glaze])
            soil.current.setMatrixAt(plantIndex, root)
            if (isPalm(plant)) {
                museumPalmFronds(plantIndex).forEach((frond, index) => blade(fronds.current, next.fronds++, { ...frond, color: PLANT_FROND_COLORS[(index + plantIndex) % PLANT_FROND_COLORS.length] }))
                return
            }
            for (const leaf of museumPlantLeaves(plant.renderVariant || 0)) stem(leaf.stemStart, leaf.position, MUSEUM_PLANT_FORM.stemRadius)
            for (const flower of MUSEUM_PLANT_FLOWERS) stem(flower.stemStart, flower.position, 0.007)
            for (const leaf of broadleafBlades(plant.renderVariant || 0)) blade(leaves.current, next.leaves++, leaf)
        })
        for (const mesh of [pots.current, soil.current, stems.current, leaves.current, fronds.current]) {
            if (!mesh) continue
            mesh.instanceMatrix.needsUpdate = true
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
            mesh.computeBoundingSphere?.()
        }
    }, [plantCount, plants])
    // Down a long hall they are drawn plainer from some way off: pots and blades of fewer facets.
    const crowd = useMemo(() => {
        const places = plants.map(({ position: [x, , z], renderScale = 1 }) => ({ x, z, rx: renderScale, rz: renderScale }))
        const each = (wanted, count) => plants.flatMap((plant, index) => (wanted(plant) ? Array(count).fill(index) : []))
        const broad = plant => !isPalm(plant)
        return { places, owners: [null, null, each(broad, MUSEUM_PLANT_FORM.leafCount + MUSEUM_PLANT_FLOWERS.length), each(broad, broadleafBlades(0).length), each(isPalm, museumPalmFronds().length)] }
    }, [plants])
    useMuseumCrowd({ near: () => [pots.current, soil.current, stems.current, leaves.current, fronds.current],
        far: plainer ? () => [far.current.pots, far.current.soil, null, far.current.leaves, far.current.fronds] : null,
        ...crowd, made: plants, reach: museumTouch() ? 5 : 16, sight })

    if (!plantCount) return null
    const glazed = <meshPhysicalMaterial {...materials.ceramic} color="#ffffff" roughness={0.51} clearcoat={0.18} clearcoatRoughness={0.68} {...FINISH.glaze} />
    const earth = <meshStandardMaterial color="#2a2119" vertexColors roughness={1} {...FINISH.soil} />
    const blades = <meshStandardMaterial color="#ffffff" vertexColors roughness={0.46} side={THREE.DoubleSide} {...FINISH.leaf} />
    return (
        <>
            <instancedMesh ref={pots} args={[PLANT_POT_GEOMETRY, undefined, plantCount]} castShadow={castDynamicShadows} receiveShadow>{glazed}</instancedMesh>
            <instancedMesh ref={soil} args={[PLANT_SOIL_GEOMETRY, undefined, plantCount]}>{earth}</instancedMesh>
            {counts.stems > 0 && <instancedMesh ref={stems} args={[undefined, undefined, counts.stems]} castShadow={castDynamicShadows}>
                <cylinderGeometry args={[0.75, 1, 1, 6, 1, true]} />
                {/* (Two-sided like the hall's other small repeated parts: one shader for all.) */}
                <meshStandardMaterial color="#4a6f3e" roughness={0.88} side={THREE.DoubleSide} />
            </instancedMesh>}
            {counts.leaves > 0 && <instancedMesh ref={leaves} args={[PLANT_LEAF_GEOMETRY, undefined, counts.leaves]} castShadow={castDynamicShadows}>{blades}</instancedMesh>}
            {counts.fronds > 0 && <instancedMesh ref={fronds} args={[PLANT_FROND_GEOMETRY, undefined, counts.fronds]} castShadow={castDynamicShadows}>{blades}</instancedMesh>}
            {plainer && <>
                <instancedMesh ref={mesh => { far.current.pots = mesh }} args={[PLAIN_PLANT.pot, undefined, plantCount]} receiveShadow>{glazed}</instancedMesh>
                <instancedMesh ref={mesh => { far.current.soil = mesh }} args={[PLAIN_PLANT.soil, undefined, plantCount]}>{earth}</instancedMesh>
                {counts.leaves > 0 && <instancedMesh ref={mesh => { far.current.leaves = mesh }} args={[PLAIN_PLANT.leaf, undefined, counts.leaves]}>{blades}</instancedMesh>}
                {counts.fronds > 0 && <instancedMesh ref={mesh => { far.current.fronds = mesh }} args={[PLAIN_PLANT.frond, undefined, counts.fronds]}>{blades}</instancedMesh>}
            </>}
        </>
    )
}

function RunnerCarpet({ layout, materials }) {
    const textileMaps = useTextileMaps(materials, 3.1, layout.hallLength - 0.72)
    const texture = useMemo(() => {
        const next = shareTextureImage(museumHallCarpetTexture())
        next.repeat.set(1, Math.max(2, Math.round(layout.hallLength / MUSEUM_HALL_CARPET.tileLength)))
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
                <meshStandardMaterial color="#c6a260" metalness={0.18} roughness={0.72} {...FINISH.brass} />
            </mesh>
        </group>
    )
}

function SalonRugs({ benches, texture, sight = null }) {
    // Woven field, rolled binding and knotted fringe for every rug: one draw.
    // (Without its fringe further off, where that comes to nothing.)
    const { geometry, show } = useMemo(() => {
        const parts = []
        let at = 0
        const add = part => {
            parts.push([part])
            at += part.getAttribute('position').count
            return [at - part.getAttribute('position').count, part.getAttribute('position').count]
        }
        const spans = benches.map(entry => {
            const [x, , z] = entry.bench.position
            return { x, z, rx: 1.4, rz: 2.6, near: add(createMuseumRugGeometry([entry])), far: add(createMuseumRugGeometry([entry], false)) }
        })
        const merged = joinGeometries(parts)
        boundGeometry(merged)
        return { geometry: merged, show: layeredIndex(merged, spans, museumTouch() ? 6 : 24) }
    }, [benches])
    useEffect(() => () => geometry.dispose(), [geometry])
    useWorldFrame(({ camera }) => {
        sight?.look(camera)
        show(camera.position, false, sight)
    })
    return (
        <mesh geometry={geometry} receiveShadow>
            <meshStandardMaterial map={texture} roughness={0.97} {...FINISH.cloth} />
        </mesh>
    )
}

// Reception's books and guestbook here; each album room draws its own bench
// books (layout { rooms: [room] }) inside its interior, hidden with it.
// One in the middle of every room of an album, under its chandelier, in
// another colour from the rugs beneath the benches.
export function MuseumCentreRugs({ bays, wing, materials, sight }) {
    const rugs = useMemo(() => bays.map(bay => ({
        bench: { position: [0, 0, (bay.front + bay.back) / 2], size: [bay.benches.length ? 1.25 : 1.85, 0, 0], rugLength: bay.benches.length ? Math.min(4.6, bay.length * 0.42) : 3.9 },
        variant: wing.bays.indexOf(bay) + 1,
    })), [bays, wing])
    return <SalonRugs benches={rugs} texture={materials.rugs.map} sight={sight} />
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
            <meshStandardMaterial vertexColors roughness={1} roughnessMap={EVEN} metalness={1} {...FINISH.display} />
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
                {...FINISH.glass}
            />
        </instancedMesh>
    )
}

// Every display station (consoles, sculptures, reading stands and the
// photography exhibits) in three material batches: none adds a live light,
// shadow pass or program. Used by the gallery and by each album bay.
// Oiled walnut, lighter than the panelling behind it.
const DISPLAY_WOOD = new THREE.Color(1.75, 1.6, 1.5)
export function MuseumDisplayBatch(props) {
    // The start screen waits for the figures (MuseumFrameDriver), so nobody sees them arrive.
    return useMuseumFigures() ? <DisplayBatch {...props} /> : null
}

function DisplayBatch({ displays, materials, hall = false }) {
    const layers = useMemo(() => {
        const listed = displays.map(display => museumGalleryDisplayParts(display))
        return Object.fromEntries(['wood', 'brass', 'ceramic'].map(surface => {
            const parts = []
            const spans = []
            let at = 0
            const add = (list, plain) => {
                const from = at
                for (const part of list) {
                    const geometry = createMuseumDisplayPartGeometry(part, plain)
                    at += geometry.getAttribute('position').count
                    parts.push(geometry)
                }
                return [from, at - from]
            }
            // Far down the hall even the plain ones come to a handful of pixels: a still coarser one stands there.
            const speck = (first) => {
                const plain = parts.slice(first)
                if (!hall || !plain.length) return undefined
                const joined = joinGeometries(plain.map(part => [part]))
                const coarse = museumCoarse(joined, 0.05)
                joined.dispose()
                const from = at
                at += coarse.getAttribute('position').count
                parts.push(coarse)
                return [from, at - from]
            }
            for (const [index, display] of displays.entries()) {
                const list = listed[index].filter(part => part.surface === surface)
                if (!list.length) continue
                const near = add(list, false)
                const first = parts.length
                const far = add(list.filter(part => !museumPartIsSmall(part)), true)
                spans.push({ x: display.position[0], z: display.position[2], near, far, speck: speck(first) })
            }
            if (!parts.length) return [surface, null]
            const geometry = joinGeometries(parts.map(part => [part]))
            boundGeometry(geometry)
            return [surface, { geometry, show: layeredIndex(geometry, spans, museumTouch() ? 3.4 : 12) }]
        }))
    }, [displays, hall])
    useEffect(() => () => {
        Object.values(layers).forEach(layer => layer?.geometry.dispose())
    }, [layers])
    useWorldFrame(({ camera }) => {
        const sight = hall ? MUSEUM_HALL_SIGHT : null
        sight?.look(camera)
        layers.wood?.show(camera.position, false, sight)
        layers.brass?.show(camera.position, false, sight)
        layers.ceramic?.show(camera.position, false, sight)
    })
    if (!displays.length) return null
    return (
        <group>
            {layers.wood && <mesh geometry={layers.wood.geometry}><meshStandardMaterial map={materials.joinery.map} normalMap={materials.joinery.normalMap} normalScale={[0.2, 0.2]} roughnessMap={materials.joinery.roughnessMap} color={DISPLAY_WOOD} vertexColors roughness={1} metalness={1} onBeforeCompile={applyMuseumDisplayResponse} /></mesh>}
            {layers.brass && <mesh geometry={layers.brass.geometry}><meshStandardMaterial {...materials.brass} vertexColors roughness={1} metalness={1} {...FINISH.display} /></mesh>}
            {layers.ceramic && <mesh geometry={layers.ceramic.geometry}><meshStandardMaterial {...materials.ceramic} vertexColors roughness={1} metalness={1} {...FINISH.display} /></mesh>}
            <VitrineGlass displays={displays} />
        </group>
    )
}

// A bench across the room: its buttons, piping and turnings run together.
const plainBenches = new Map()
function plainBench(size) {
    const key = size.join(':')
    if (!plainBenches.has(key)) {
        const { upholstery, wood, brass } = createMuseumBenchGeometry(size)
        plainBenches.set(key, { upholstery: museumCoarse(upholstery, 0.09), wood: museumCoarse(wood, 0.045), brass: museumCoarse(brass, 0.045) })
    }
    return plainBenches.get(key)
}

export function InstancedRoomBenches({ rooms, materials, castDynamicShadows = false, paletteOffset = 0, sight = null }) {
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
    const far = useRef({})
    // Every bench in one batch shares a size (room salons or album bays), so
    // the tufted, piped and turned assembly is built once per size and cached.
    const size = benches[0]?.bench.size || [1.86, 0.42, 3.2]
    const sizeKey = size.join(':')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by value; bench objects are rebuilt per layout.
    const [geometry, plain] = useMemo(() => [createMuseumBenchGeometry(size), plainBench(size)], [sizeKey])
    // Upholstery UVs are authored in metres, so one textile repeat fits all.
    const textileMaps = useTextileMaps(materials, 1, 1)
    const woodMaps = useMemo(() => ({
        map: materials.joinery.map,
        normalMap: materials.joinery.normalMap,
        roughnessMap: materials.joinery.roughnessMap,
    }), [materials.joinery])

    useLayoutEffect(() => {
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
    const places = useMemo(() => benches.map(({ bench: { position: [x, , z], size: [width, , length] } }) => ({ x, z, rx: width / 2 + 0.2, rz: length / 2 + 0.2 })), [benches])
    // (More of them than stand close by in any room: only then is a plainer one worth its draws.)
    const plainer = benches.length > 4
    useMuseumCrowd({ near: () => [upholstery.current, wood.current, brass.current], far: plainer ? () => [far.current.upholstery, far.current.wood, far.current.brass] : null,
        places, made: benches, reach: museumTouch() ? 7 : 17, sight })

    if (!benches.length) return null
    const cushion = <meshPhysicalMaterial color="#ffffff" vertexColors {...textileMaps} normalScale={[0.3, 0.3]} roughness={0.82} sheen={0.5} sheenColor="#b8a690" sheenRoughness={0.62} emissive="#1d1612" emissiveIntensity={0.1} {...FINISH.cloth} />
    const frame = <meshStandardMaterial color="#ffffff" vertexColors {...woodMaps} normalScale={[0.2, 0.2]} roughness={0.9} />
    const studs = <meshStandardMaterial color="#c08f4a" metalness={0.72} roughness={0.28} {...FINISH.brass} />
    return (
        <>
            <instancedMesh ref={upholstery} args={[geometry.upholstery, undefined, benches.length]} castShadow={castDynamicShadows} receiveShadow>{cushion}</instancedMesh>
            <instancedMesh ref={wood} args={[geometry.wood, undefined, benches.length]} castShadow={castDynamicShadows} receiveShadow>{frame}</instancedMesh>
            <instancedMesh ref={brass} args={[geometry.brass, undefined, benches.length]} castShadow={castDynamicShadows}>{studs}</instancedMesh>
            {plainer && <>
                <instancedMesh ref={mesh => { far.current.upholstery = mesh }} args={[plain.upholstery, undefined, benches.length]} receiveShadow>{cushion}</instancedMesh>
                <instancedMesh ref={mesh => { far.current.wood = mesh }} args={[plain.wood, undefined, benches.length]} receiveShadow>{frame}</instancedMesh>
                <instancedMesh ref={mesh => { far.current.brass = mesh }} args={[plain.brass, undefined, benches.length]}>{studs}</instancedMesh>
            </>}
            <SalonRugs benches={benches} texture={materials.rugs.map} sight={sight} />
        </>
    )
}

// The banker's lamp is lit: a bright strip under its green shade, a halo, and
// a warm pool on the stone round its foot.
const DESK_LAMP = Object.freeze({ x: -0.76, y: 0.292, z: -0.43 })
function DeskLampLight({ surfaceY }) {
    const pool = useRef(null)
    const texture = useMemo(() => museumLampPoolTexture(), [])
    useWorldFrame(() => {
        if (pool.current) pool.current.opacity = 0.62 * MUSEUM_SKY_UNIFORMS.lampGain.value
    })
    return (
        <group position={[DESK_LAMP.x, surfaceY, DESK_LAMP.z]}>
            <mesh position={[0, DESK_LAMP.y, 0]} rotation-x={Math.PI / 2}>
                <planeGeometry args={[0.262, 0.108]} />
                <meshBasicMaterial color="#ffe0a4" toneMapped={false} />
            </mesh>
            {/* Over the counter only: the pool stops at its back edge. */}
            <mesh position={[0, 0.0035, 0.2]} rotation-x={-Math.PI / 2} renderOrder={2}>
                <planeGeometry args={[1.5, 0.98]} />
                <meshBasicMaterial ref={pool} map={texture} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} opacity={0.62} />
            </mesh>
        </group>
    )
}

// The staff side and the ends stand in the counter's shade: walnut a good deal
// lighter than the wainscot's, its raised work lighter again, or none of the
// joinery can be made out.
const DESK_CARCASS = new THREE.Color(1.0, 0.6, 0.37)
const DESK_JOINERY = new THREE.Color(1.75, 1.05, 0.64)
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
                {/* Ebonised plinth: dark-stained grain under a thin lacquer. */}
                <meshPhysicalMaterial color="#2f1f17" roughness={0.62} clearcoat={0.12} {...FINISH.wood} />
            </mesh>
            <mesh geometry={facadeGeometry} castShadow receiveShadow>
                <WoodMaterial materials={materials} color={DESK_CARCASS} roughness={0.95} />
            </mesh>
            <mesh position={desk.countertop.position} castShadow receiveShadow>
                <RoundedBoxShape size={desk.countertop.size} radius={desk.countertop.radius} segments={4} />
                {/* Honed limestone with soft veins; the map carries the colour. */}
                <meshPhysicalMaterial {...materials.ceramic} map={museumCounterStoneTexture()} color="#f3ece2" roughness={0.42} clearcoat={0.22} clearcoatRoughness={0.4} />
            </mesh>
            <mesh position={desk.panel.position} castShadow>
                <RoundedBoxShape size={desk.panel.size} radius={desk.panel.radius} segments={4} />
                <meshPhysicalMaterial color="#241b18" roughness={0.66} clearcoat={0.14} clearcoatRoughness={0.66} {...FINISH.wood} />
            </mesh>
            <mesh position={desk.insert.position}>
                <RoundedBoxShape size={desk.insert.size} radius={desk.insert.radius} segments={3} />
                <meshStandardMaterial {...materials.joinery} normalScale={[0.2, 0.2]} color="#90725e" roughness={0.95} />
            </mesh>
            {/* Cornice, plinth bead, fielded end panels and their cock beads
                share one joinery draw; the brass stringing is the second. */}
            <mesh geometry={detail.wood} castShadow receiveShadow>
                <meshStandardMaterial map={materials.joinery.map} normalMap={materials.joinery.normalMap} roughnessMap={materials.joinery.roughnessMap} normalScale={[0.2, 0.2]} color={DESK_JOINERY} vertexColors roughness={0.8} />
            </mesh>
            <mesh geometry={detail.brass}>
                <meshPhysicalMaterial color="#c2944f" metalness={0.74} roughness={0.26} clearcoat={0.2} {...FINISH.brass} />
            </mesh>
            <DeskLampLight surfaceY={desk.surfaceY - desk.position[1]} />
            <LabelPlane
                title="Ian Truong Photography"
                subtitle="Welcome · Explore every room"
                position={desk.label.position}
                size={desk.label.size}
            />
        </group>
    )
}

// Over the lobby's two camera cases: a regulator clock keeping the visitor's
// own time, its pendulum swinging, and facing it a gilt sunburst mirror. In the
// wall's frame (x along it, y from the floor, +z into the room).
const LOBBY_WALL = Object.freeze({ x: 4.635, y: 2.95 })
const CLOCK = Object.freeze({ dialY: 0.36, dialRadius: 0.2, bobY: -0.3, pivotY: 0.12 })
const joinParts = parts => {
    const flat = parts.map(part => (part.index ? part.toNonIndexed() : part))
    const merged = mergeGeometries(flat, false)
    parts.forEach(part => part.dispose())
    merged.computeBoundingSphere()
    return merged
}
const LOBBY_CLOCK = (() => {
    const box = (x, y, z, w, h, d, r = 0.012) => createMuseumRoundedBox(w, h, d, 2, r).translate(x, y, z)
    const ring = (y, radius, tube, z) => new THREE.TorusGeometry(radius, tube, 8, 40).translate(0, y, z)
    const { dialY, bobY } = CLOCK
    const turned = (x, height, y) => new THREE.LatheGeometry([[0, 0], [0.022, 0], [0.022, 0.04], [0.013, 0.07], [0.018, 0.2], [0.02, 0.5], [0.016, 0.8], [0.012, 0.93], [0.022, 0.96], [0.022, 1], [0, 1]]
        .map(([r, t]) => new THREE.Vector2(r, t * height)), 10).translate(x, y, 0.15)
    const crest = new THREE.Shape()
    crest.moveTo(-0.33, 0)
    crest.bezierCurveTo(-0.3, 0.1, -0.14, 0.05, -0.1, 0.15)
    crest.bezierCurveTo(-0.07, 0.23, 0.07, 0.23, 0.1, 0.15)
    crest.bezierCurveTo(0.14, 0.05, 0.3, 0.1, 0.33, 0)
    return {
        wood: joinParts([
            box(0, 0, 0.012, 0.56, 1.3, 0.024), box(-0.255, 0, 0.08, 0.05, 1.3, 0.14), box(0.255, 0, 0.08, 0.05, 1.3, 0.14),
            box(0, 0.665, 0.09, 0.68, 0.05, 0.19), box(0, 0.625, 0.085, 0.62, 0.04, 0.16), box(0, -0.665, 0.09, 0.68, 0.05, 0.19), box(0, -0.625, 0.085, 0.62, 0.04, 0.16),
            box(0, 0.105, 0.09, 0.46, 0.03, 0.12, 0.008), turned(-0.255, 1.16, -0.58), turned(0.255, 1.16, -0.58),
            new THREE.ExtrudeGeometry(crest, { depth: 0.045, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.01, bevelSegments: 2, curveSegments: 10 }).translate(0, 0.69, 0.05),
            new THREE.LatheGeometry([[0, -0.14], [0.02, -0.13], [0.03, -0.1], [0.05, -0.07], [0.12, -0.02], [0.2, 0], [0, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 16).scale(1.3, 1, 0.45).translate(0, -0.69, 0.07),
        ]),
        back: new THREE.PlaneGeometry(0.47, 1.2).translate(0, 0, 0.0255),
        brass: joinParts([
            ring(dialY, 0.212, 0.014, 0.1), ring(dialY, 0.192, 0.004, 0.106),
            new THREE.SphereGeometry(0.028, 12, 9).translate(0, 0.93, 0.07), new THREE.SphereGeometry(0.02, 10, 8).translate(-0.3, 0.72, 0.075), new THREE.SphereGeometry(0.02, 10, 8).translate(0.3, 0.72, 0.075),
        ]),
        dial: new THREE.CircleGeometry(0.2, 40).translate(0, dialY, 0.094),
        // Rod, bob and rating nut, hung from the pivot.
        pendulum: joinParts([
            new THREE.CylinderGeometry(0.004, 0.004, CLOCK.pivotY - bobY, 6).translate(0, (bobY - CLOCK.pivotY) / 2, 0),
            new THREE.SphereGeometry(0.082, 28, 12).scale(1, 1, 0.2).translate(0, bobY - CLOCK.pivotY, 0), new THREE.TorusGeometry(0.082, 0.006, 6, 32).translate(0, bobY - CLOCK.pivotY, 0),
            new THREE.CylinderGeometry(0.012, 0.012, 0.018, 8).translate(0, bobY - CLOCK.pivotY - 0.1, 0),
        ]),
        hour: joinParts([new THREE.BoxGeometry(0.013, 0.1, 0.003).translate(0, 0.04, 0), new THREE.CircleGeometry(0.02, 16).translate(0, 0.082, 0.002), new THREE.ConeGeometry(0.009, 0.035, 4).translate(0, 0.112, 0)]),
        minute: joinParts([new THREE.BoxGeometry(0.008, 0.17, 0.003).translate(0, 0.066, 0), new THREE.CircleGeometry(0.013, 14).translate(0, 0.1, 0.002), new THREE.CircleGeometry(0.014, 14)]),
    }
})()
const LOBBY_MIRROR = (() => {
    const rays = []
    for (let index = 0; index < 48; index += 1) {
        const angle = index * Math.PI / 24
        const long = [0.3, 0.17, 0.23, 0.17][index % 4]
        rays.push(new THREE.ConeGeometry(0.0165, long, 4, 1).scale(1, 1, 0.55).translate(0, 0.33 + long / 2, 0.035).rotateZ(angle))
    }
    const beads = Array.from({ length: 36 }, (_, index) => new THREE.SphereGeometry(0.0135, 6, 4).translate(Math.sin(index * Math.PI / 18) * 0.268, Math.cos(index * Math.PI / 18) * 0.268, 0.085))
    return {
        gilt: joinParts([...rays, ...beads, new THREE.TorusGeometry(0.31, 0.038, 12, 56).scale(1, 1, 0.9).translate(0, 0, 0.045), new THREE.TorusGeometry(0.236, 0.016, 8, 48).translate(0, 0, 0.075)]),
        // A shallow bull's-eye, bulging into the room.
        glass: new THREE.SphereGeometry(0.62, 40, 12, 0, Math.PI * 2, 0, 0.39).rotateX(Math.PI / 2).translate(0, 0, -0.5),
    }
})()
function clockDialTexture() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 512
    const context = canvas.getContext('2d')
    const paper = context.createRadialGradient(256, 256, 40, 256, 256, 256)
    paper.addColorStop(0, '#fbf3e0')
    paper.addColorStop(0.75, '#f0e3c6')
    paper.addColorStop(1, '#cdb88f')
    context.fillStyle = paper
    context.fillRect(0, 0, 512, 512)
    context.translate(256, 256)
    context.strokeStyle = context.fillStyle = '#231a14'
    context.lineWidth = 3
    for (const radius of [226, 210]) {
        context.beginPath()
        context.arc(0, 0, radius, 0, Math.PI * 2)
        context.stroke()
    }
    for (let minute = 0; minute < 60; minute += 1) {
        context.save()
        context.rotate(minute * Math.PI / 30)
        context.fillRect(minute % 5 ? -1.2 : -3.5, -226, minute % 5 ? 2.4 : 7, 16)
        context.restore()
    }
    context.font = '600 54px Georgia, serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    for (const [index, numeral] of ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].entries()) {
        context.save()
        context.rotate(index * Math.PI / 6)
        context.translate(0, -174)
        if (index > 3 && index < 9) context.rotate(Math.PI)
        context.scale(0.82, 1.15)
        context.fillText(numeral, 0, 0)
        context.restore()
    }
    context.font = 'italic 24px Georgia, serif'
    context.fillText('The Archive', 0, -72)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    return texture
}
function LobbyWallPieces({ layout }) {
    const z = (layout.dressing.lobbyPlants[0]?.position[2] ?? 11.1) - 2.25
    const dial = useMemo(() => clockDialTexture(), [])
    useEffect(() => () => dial.dispose(), [dial])
    const pendulum = useRef(null)
    const hour = useRef(null)
    const minute = useRef(null)
    const looked = useRef(-1)
    useWorldFrame(() => {
        if (!pendulum.current) return
        // One swing a second, held still with the rest of the room's motion.
        pendulum.current.rotation.z = 0.115 * Math.sin(MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime.value * Math.PI)
        const second = Math.floor(Date.now() / 1000)
        if (second === looked.current) return
        looked.current = second
        const now = new Date()
        const minutes = now.getMinutes() + now.getSeconds() / 60
        minute.current.rotation.z = -minutes * Math.PI / 30
        hour.current.rotation.z = -(now.getHours() % 12 + minutes / 60) * Math.PI / 6
    })
    return (
        <>
            <group position={[-LOBBY_WALL.x, LOBBY_WALL.y, z]} rotation-y={Math.PI / 2} name="museum-lobby-clock">
                <mesh geometry={LOBBY_CLOCK.wood}><meshStandardMaterial color="#8a5334" roughness={0.45} {...FINISH.wood} /></mesh>
                <mesh geometry={LOBBY_CLOCK.back}><meshStandardMaterial color="#2c1a12" roughness={0.7} {...FINISH.wood} /></mesh>
                <mesh geometry={LOBBY_CLOCK.brass}><meshStandardMaterial color="#d8ac5c" metalness={0.7} roughness={0.26} {...FINISH.brass} /></mesh>
                <mesh geometry={LOBBY_CLOCK.dial}><meshStandardMaterial map={dial} roughness={0.6} emissiveMap={dial} emissive="#ffe6bd" emissiveIntensity={0.22} /></mesh>
                <mesh ref={pendulum} geometry={LOBBY_CLOCK.pendulum} position={[0, CLOCK.pivotY, 0.075]}><meshStandardMaterial color="#e2b768" metalness={0.75} roughness={0.2} {...FINISH.brass} /></mesh>
                <group position={[0, CLOCK.dialY, 0.1]}>
                    <mesh ref={hour} geometry={LOBBY_CLOCK.hour}><meshBasicMaterial color="#17110d" /></mesh>
                    <mesh ref={minute} geometry={LOBBY_CLOCK.minute} position-z={0.004}><meshBasicMaterial color="#17110d" /></mesh>
                </group>
            </group>
            <group position={[LOBBY_WALL.x, LOBBY_WALL.y, z]} rotation-y={-Math.PI / 2} name="museum-lobby-mirror">
                <mesh geometry={LOBBY_MIRROR.gilt}><meshStandardMaterial color="#d2a455" metalness={0.68} roughness={0.3} {...FINISH.brass} /></mesh>
                <mesh geometry={LOBBY_MIRROR.glass}><meshStandardMaterial color="#e4e2da" metalness={0.75} roughness={0.12} emissive="#3b2a20" emissiveIntensity={1} /></mesh>
            </group>
        </>
    )
}

// The front doors look out on the street (museumStreetView.js).
function useEntranceGlass() {
    const street = useMemo(() => createMuseumStreetGlass(), [])
    const gl = useThree(state => state.gl)
    useEffect(() => street.open(texture => gl.initTexture(texture)), [gl, street])
    return street.glass
}

// Door furniture on the lobby side of the glass, local to the entrance group:
// each leaf's stiles, rails and kick plate, a transom bar, push bars and
// pull handles on stand-offs, and the frames of the two visitor boards. One
// merged bronze draw.
// Everything stays behind z -0.21 (world 13.75), the lobby's walk limit
// plus the visitor radius, so no body or camera can reach into it.
const ENTRANCE_BOARD = Object.freeze({ xs: [-3.65, 3.65], y: 1.58, size: [1.18, 1.56], z: -0.204 })
const ENTRANCE_BRONZE_GEOMETRY = (() => {
    const parts = []
    const box = (x, y, z, w, h, d) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z))
    const rod = (x, y, z, radius, length, axis) => {
        const geometry = new THREE.CylinderGeometry(radius, radius, length, 10)
        if (axis === 'x') geometry.rotateZ(Math.PI / 2)
        if (axis === 'z') geometry.rotateX(Math.PI / 2)
        parts.push(geometry.translate(x, y, z))
    }
    const face = -0.08
    for (const leafX of [-1.2, 1.2]) {
        const inner = -Math.sign(leafX)
        for (const edge of [-1, 1]) box(leafX + edge * 1.035, 2.25, face - 0.02, 0.1, 4.5, 0.04)
        box(leafX, 4.45, face - 0.02, 2.0, 0.1, 0.04)
        box(leafX, 3.0, face - 0.02, 2.0, 0.08, 0.04)
        box(leafX, 0.17, face - 0.02, 2.0, 0.34, 0.04)
        // A kick plate proud of the bottom rail, and a raised bead above it.
        box(leafX, 0.16, face - 0.045, 1.9, 0.26, 0.008)
        box(leafX, 0.36, face - 0.03, 2.0, 0.025, 0.02)
        // Push bar across the leaf, its stand-offs into the stiles.
        const barX = leafX - inner * 0.1
        rod(barX, 1.05, face - 0.1, 0.018, 1.5, 'x')
        for (const end of [-1, 1]) rod(barX + end * 0.7, 1.05, face - 0.06, 0.011, 0.08, 'z')
        // A tall pull handle on the meeting stile.
        const pullX = leafX + inner * 0.96
        rod(pullX, 1.1, face - 0.1, 0.016, 0.95, 'y')
        for (const end of [-1, 1]) rod(pullX, 1.1 + end * 0.4, face - 0.06, 0.01, 0.08, 'z')
    }
    // Visitor boards: a moulded frame of four bars and a pair of hanging rods.
    const [boardWidth, boardHeight] = ENTRANCE_BOARD.size
    for (const x of ENTRANCE_BOARD.xs) {
        const y = ENTRANCE_BOARD.y
        const z = ENTRANCE_BOARD.z - 0.001
        for (const side of [-1, 1]) {
            box(x, y + side * (boardHeight / 2 + 0.025), z, boardWidth + 0.1, 0.05, 0.014)
            box(x + side * (boardWidth / 2 + 0.025), y, z, 0.05, boardHeight, 0.014)
        }
    }
    const merged = mergeGeometries(parts.map(part => part.index ? part.toNonIndexed() : part), false)
    parts.forEach(part => part.dispose())
    return merged
})()

function drawEntranceBoard(context, x, width, height, kind) {
    context.save()
    context.translate(x, 0)
    context.fillStyle = '#1e1915'
    context.fillRect(0, 0, width, height)
    // Printed on a dark, slightly fibrous card: a soft mottle, flecks in the
    // stock and a faint darkening toward the frame.
    let seed = kind === 'guide' ? 0x2f6b : 0x51c3
    const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 4294967296
    }
    for (let blot = 0; blot < 18; blot += 1) {
        const bx = random() * width
        const by = random() * height
        const radius = 60 + random() * 160
        const mottle = context.createRadialGradient(bx, by, 0, bx, by, radius)
        mottle.addColorStop(0, random() < 0.5 ? 'rgba(70, 58, 46, 0.16)' : 'rgba(8, 6, 5, 0.18)')
        mottle.addColorStop(1, 'rgba(0, 0, 0, 0)')
        context.fillStyle = mottle
        context.fillRect(bx - radius, by - radius, radius * 2, radius * 2)
    }
    context.fillStyle = 'rgba(214, 196, 168, 0.07)'
    for (let fleck = 0; fleck < 700; fleck += 1) {
        context.fillRect(random() * width, random() * height, 1 + random() * 3.5, 1 + random() * 1.2)
    }
    context.fillStyle = 'rgba(0, 0, 0, 0.18)'
    for (let fleck = 0; fleck < 300; fleck += 1) {
        context.fillRect(random() * width, random() * height, 1 + random() * 2, 1 + random() * 2)
    }
    const edge = context.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.35, width / 2, height / 2, Math.max(width, height) * 0.72)
    edge.addColorStop(0, 'rgba(0, 0, 0, 0)')
    edge.addColorStop(1, 'rgba(0, 0, 0, 0.32)')
    context.fillStyle = edge
    context.fillRect(0, 0, width, height)
    context.strokeStyle = '#b8935a'
    context.lineWidth = 6
    context.strokeRect(26, 26, width - 52, height - 52)
    context.lineWidth = 2
    context.strokeRect(40, 40, width - 80, height - 80)
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const line = (text, y, size, color = '#efe4d0', weight = 500) => {
        context.font = `${weight} ${size}px Georgia, 'Times New Roman', serif`
        let fitted = size
        while (context.measureText(text).width > width - 130 && fitted > 12) {
            fitted -= 2
            context.font = `${weight} ${fitted}px Georgia, 'Times New Roman', serif`
        }
        context.fillStyle = color
        context.fillText(text, width / 2, y)
    }
    const rule = y => {
        context.fillStyle = '#b8935a'
        context.fillRect(width / 2 - 120, y, 240, 3)
    }
    if (kind === 'guide') {
        line('VISITOR GUIDE', 130, 46, '#d7b77c')
        rule(172)
        line('Welcome to the Archive', 250, 54)
        const notes = [
            ['Galleries', 'Each doorway opens onto a collection'],
            ['Albums', 'Step through a photograph to walk its wing'],
            ['Seating', 'Benches in every salon'],
            ['Assistance', 'Wheelchairs by the desk'],
        ]
        notes.forEach(([title, text], index) => {
            const y = 370 + index * 150
            line(title.toUpperCase(), y, 32, '#d7b77c')
            line(text, y + 50, 34, '#e6dccb', 400)
        })
        rule(height - 150)
        line('Please do not touch the exhibits', height - 100, 32, '#cfc3ae', 400)
    } else {
        line('GALLERY PLAN', 130, 46, '#d7b77c')
        rule(172)
        // A schematic plan: the hall, its side galleries and the lobby.
        const cx = width / 2
        const top = 240
        const bottom = height - 260
        context.strokeStyle = '#e6dccb'
        context.lineWidth = 4
        context.strokeRect(cx - 50, top, 100, bottom - top)
        const rooms = 4
        for (let index = 0; index < rooms; index += 1) {
            const y = top + 30 + index * (bottom - top - 60) / rooms
            const h = (bottom - top - 60) / rooms - 24
            for (const side of [-1, 1]) {
                const x = side < 0 ? cx - 50 - 190 : cx + 50 + 20
                context.strokeRect(x, y, 170, h)
                context.fillStyle = 'rgba(184, 147, 90, 0.18)'
                context.fillRect(x, y, 170, h)
                context.fillStyle = '#1e1915'
                context.fillRect(side < 0 ? cx - 52 - 20 : cx + 48, y + h / 2 - 16, 24, 32)
            }
        }
        context.strokeRect(cx - 150, bottom, 300, 120)
        context.fillStyle = '#c9503f'
        context.beginPath()
        context.arc(cx, bottom + 70, 13, 0, Math.PI * 2)
        context.fill()
        line('You are here', bottom + 160, 30, '#cfc3ae', 400)
        line('Lobby', bottom + 30, 26, '#cfc3ae', 400)
    }
    context.restore()
}

// The entrance piers and lintel: the gallery's plain plaster (same colour
// and baked warmth as its doorway piers) with a trowelled, painted finish.
const ENTRANCE_PLASTER = applyMuseumFinish(new THREE.MeshStandardMaterial({
    color: '#d8d1c5', emissive: '#8d6f59', emissiveIntensity: 0.055, roughness: 0.88, aoMapIntensity: 0,
}), 'plaster')

// Both boards share one canvas and one draw.
function useEntranceBoards() {
    const result = useMemo(() => {
        const [boardWidth, boardHeight] = ENTRANCE_BOARD.size
        const tileWidth = 768
        const tileHeight = Math.round(tileWidth * boardHeight / boardWidth)
        const canvas = document.createElement('canvas')
        canvas.width = tileWidth * 2
        canvas.height = tileHeight
        const context = canvas.getContext('2d')
        drawEntranceBoard(context, 0, tileWidth, tileHeight, 'guide')
        drawEntranceBoard(context, tileWidth, tileWidth, tileHeight, 'plan')
        const texture = new THREE.CanvasTexture(canvas)
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = 4
        const planes = ENTRANCE_BOARD.xs.map((x, index) => {
            const plane = new THREE.PlaneGeometry(boardWidth, boardHeight).rotateY(Math.PI)
            const uv = plane.getAttribute('uv')
            // Turned to face the lobby, u still reads left to right.
            for (let vertex = 0; vertex < uv.count; vertex += 1) uv.setX(vertex, (index + uv.getX(vertex)) / 2)
            return plane.translate(x, ENTRANCE_BOARD.y, ENTRANCE_BOARD.z).toNonIndexed()
        })
        const geometry = mergeGeometries(planes, false)
        planes.forEach(plane => plane.dispose())
        return { texture, geometry }
    }, [])
    useEffect(() => () => {
        result.texture.dispose()
        result.geometry.dispose()
    }, [result])
    return result
}

function LobbyEntrance({ LabelPlane }) {
    const z = 13.96
    const glass = useEntranceGlass()
    const boards = useEntranceBoards()
    return (
        <group position={[0, 0, z]}>
            {[-3.65, 3.65].map(x => (
                <group key={x}>
                    <mesh position={[x, MUSEUM_DIMENSIONS.hallHeight / 2, 0]} receiveShadow>
                        <RoundedBoxShape size={[2.25, MUSEUM_DIMENSIONS.hallHeight, 0.28]} radius={0.065} segments={3} />
                        <primitive object={ENTRANCE_PLASTER} attach="material" />
                    </mesh>
                    <mesh position={[x, 1.45, -0.17]}>
                        <RoundedBoxShape size={[1.6, 2.25, 0.06]} radius={0.045} segments={3} />
                        {/* A honed limestone surround for each visitor board. */}
                        <meshStandardMaterial color="#cdbfac" roughness={0.78} {...FINISH.stone} />
                    </mesh>
                </group>
            ))}
            {[-1.2, 1.2].map(x => (
                <group key={x} position={[x, 2.25, -0.03]}>
                    <mesh material={glass}>
                        <RoundedBoxShape size={[2.18, 4.5, 0.1]} radius={0.035} segments={3} />
                    </mesh>
                    {[-1, 1].map(axis => (
                        <mesh key={axis} position={[axis * 1.08, 0, 0.06]}>
                            <RoundedBoxShape size={[0.07, 4.62, 0.08]} radius={0.025} segments={2} />
                            <meshStandardMaterial color="#9c7a4a" metalness={0.45} roughness={0.42} {...FINISH.brass} />
                        </mesh>
                    ))}
                    <mesh position={[0, 2.27, 0.06]}>
                        <RoundedBoxShape size={[2.23, 0.07, 0.08]} radius={0.025} segments={2} />
                        <meshStandardMaterial color="#9c7a4a" metalness={0.45} roughness={0.42} {...FINISH.brass} />
                    </mesh>
                </group>
            ))}
            <mesh position={[0, (MUSEUM_DIMENSIONS.hallHeight + 4.525) / 2, 0]}>
                <RoundedBoxShape size={[5.1, MUSEUM_DIMENSIONS.hallHeight - 4.525, 0.28]} radius={0.07} segments={3} />
                <primitive object={ENTRANCE_PLASTER} attach="material" />
            </mesh>
            <LabelPlane title="The Photography Archive" subtitle="Est. 2026" position={[0, 5.4, -0.145]} rotation={[0, Math.PI, 0]} size={[4.35, 0.92]} />
            <mesh geometry={ENTRANCE_BRONZE_GEOMETRY}>
                <meshStandardMaterial color="#b08a52" metalness={0.6} roughness={0.34} {...FINISH.brass} />
            </mesh>
            <mesh geometry={boards.geometry}>
                <meshBasicMaterial map={boards.texture} toneMapped={false} />
            </mesh>
        </group>
    )
}

// The plate, arm and lamp base share one dark-brass material, so they are a
// single merged fitting: one draw for every sconce instead of three. Local +x
// points from the wall plate into the hall; right-hand sconces turn half a
// revolution (the parts are symmetric across the arm), never mirror, so
// instanced winding and normals stay valid.
const PLAIN_SCONCE_GEOMETRY = (() => {
    const parts = [new THREE.CylinderGeometry(0.07, 0.2, 0.08, 7, 1).rotateZ(-Math.PI / 2).translate(0.04, 3.6, 0), new THREE.BoxGeometry(0.36, 0.035, 0.035).translate(0.2, 3.47, 0), new THREE.CylinderGeometry(0.08, 0.02, 0.24, 6, 1).translate(0.39, 3.56, 0),
        new THREE.TorusGeometry(0.302, 0.012, 3, 10).rotateX(Math.PI / 2).translate(0.39, 4.032, 0)].map(part => part.toNonIndexed())
    const geometry = mergeGeometries(parts, false)
    parts.forEach(part => part.dispose())
    return geometry
})()
const SCONCE_BRASS_GEOMETRY = (() => {
    const lathe = (rows, segments) => new THREE.LatheGeometry(rows.map(([radius, y]) => new THREE.Vector2(radius, y)), segments)
    // Stepped rosette on the wall (turned about +x), a swan-neck arm and a
    // turned candle cup with drip pan directly under the shade.
    const rosette = lathe([[0, 0.001], [0.2, 0.001], [0.205, 0.014], [0.17, 0.026], [0.16, 0.04], [0.09, 0.055], [0.06, 0.075], [0, 0.08]], 11)
        .rotateZ(-Math.PI / 2).translate(0, 3.6, 0)
    const curve = new THREE.CubicBezierCurve3(
        new THREE.Vector3(0.06, 3.52, 0), new THREE.Vector3(0.2, 3.4, 0),
        new THREE.Vector3(0.39, 3.4, 0), new THREE.Vector3(0.39, 3.55, 0),
    )
    const arm = new THREE.TubeGeometry(curve, 8, 0.024, 5, false)
    const scroll = new THREE.TubeGeometry(new THREE.CubicBezierCurve3(
        new THREE.Vector3(0.07, 3.66, 0), new THREE.Vector3(0.18, 3.7, 0),
        new THREE.Vector3(0.26, 3.56, 0), new THREE.Vector3(0.2, 3.44, 0),
    ), 6, 0.011, 4, false)
    const cup = lathe([[0.012, 3.53], [0.03, 3.55], [0.07, 3.6], [0.11, 3.61], [0.11, 3.625], [0.06, 3.63], [0.05, 3.7], [0.058, 3.72], [0, 3.725]], 9)
        .translate(0.39, 0, 0)
    // Gilt hoops round the shade's two edges, and turned drops hung under the cup.
    const hoops = [[0.302, 4.032, 0.011], [0.187, 3.608, 0.009]].map(([radius, y, tube]) => new THREE.TorusGeometry(radius, tube, 3, 14).rotateX(Math.PI / 2).translate(0.39, y, 0))
    const finial = lathe([[0, 3.42], [0.012, 3.43], [0.026, 3.455], [0.014, 3.48], [0.03, 3.5], [0.014, 3.53]], 5).translate(0.39, 0, 0)
    const drops = Array.from({ length: 6 }, (_, index) => {
        const angle = index / 6 * Math.PI * 2
        return new THREE.OctahedronGeometry(0.016).scale(0.8, 2, 0.8).translate(0.39 + Math.cos(angle) * 0.102, 3.572, Math.sin(angle) * 0.102)
    })
    const parts = [rosette, arm, scroll, cup, ...hoops, finial, ...drops].map(part => part.index ? part.toNonIndexed() : part)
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

export function InstancedWallSconces({ placements, sight = null }) {
    const glows = useMemo(() => museumSconceGlows(placements), [placements])
    const brass = useRef(null)
    const plain = useRef(null)
    const shades = useRef(null)
    const bulbs = useRef(null)
    useLayoutEffect(() => {
        const matrix = new THREE.Matrix4()
        const position = new THREE.Vector3()
        const rotation = new THREE.Quaternion()
        const scale = new THREE.Vector3(1, 1, 1)
        placements.forEach((placement, index) => {
            const { x, z, normal: [nx, nz] } = museumSconceMount(placement)
            // The wall plate faces out along the wall's normal, the arm (local +x) reaching along it.
            rotation.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan2(-nz, nx))
            matrix.compose(position.set(x, 0, z), rotation, scale)
            brass.current?.setMatrixAt(index, matrix)
            rotation.identity()
            const [reachX, reachZ] = [nx * 0.39, nz * 0.39]
            matrix.compose(position.set(x + reachX, 3.82, z + reachZ), rotation, scale)
            shades.current?.setMatrixAt(index, matrix)
            matrix.compose(position.set(x + reachX, 3.76, z + reachZ), rotation, scale.set(0.11, 0.11, 0.11))
            bulbs.current?.setMatrixAt(index, matrix)
            scale.set(1, 1, 1)
        })
        for (const mesh of [brass.current, shades.current, bulbs.current]) {
            if (!mesh) continue
            mesh.instanceMatrix.needsUpdate = true
            mesh.computeBoundingSphere?.()
        }
    }, [placements])
    // Near fittings are drawn in full, the rest plainly.
    const places = useMemo(() => placements.map(placement => { const { x, z } = museumSconceMount(placement); return { x, z, rx: 0.5, rz: 0.5, under: 3.4 } }), [placements])
    useMuseumCrowd({ near: () => [brass.current, shades.current, bulbs.current], far: () => [plain.current],
        places, made: placements, reach: museumTouch() ? 4 : 15, sight })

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
                <meshStandardMaterial color={LAMP_BRASS} metalness={0.76} roughness={0.28} {...FINISH.brass} />
            </instancedMesh>
            <instancedMesh ref={plain} args={[PLAIN_SCONCE_GEOMETRY, undefined, placements.length]} frustumCulled={false}>
                <meshStandardMaterial color={LAMP_BRASS} metalness={0.76} roughness={0.28} {...FINISH.brass} />
            </instancedMesh>
            <instancedMesh ref={shades} args={[SCONCE_SHADE_GEOMETRY, undefined, placements.length]} frustumCulled={false}>
                {/* One pass, as dense as its two sides were together in two. */}
                <meshPhysicalMaterial color="#f3dfbd" emissive="#d99d51" emissiveIntensity={0.7} transparent opacity={0.97} roughness={0.45} side={THREE.DoubleSide} forceSinglePass {...FINISH.silk} />
            </instancedMesh>
            <instancedMesh ref={bulbs} args={[undefined, undefined, placements.length]} renderOrder={4} frustumCulled={false}>
                <sphereGeometry args={[1, 9, 6]} />
                <meshBasicMaterial color="#ffd49b" toneMapped={false} />
            </instancedMesh>
            <MuseumGlows glows={glows} />
        </>
    )
}

// What the season hangs on the walls: museumGarlands.js, loaded when needed.
// Fetched along with this file, not when first shown: that is in the first view.
const seasonDecor = import('./MuseumSeasonDecor')
const festiveDecor = import('./MuseumFestiveDecor')
// Once here they are used as they are: a lazy component is never there on its
// first render, even with its file loaded, and the star in the vault then came up
// a moment after the start screen.
function soon(file, name) {
    let loaded = null
    const here = file.then(module => { loaded = module[name] })
    // (Whoever shows it hears of it if it fails.)
    here.catch(() => {})
    const Late = lazy(() => here.then(() => ({ default: loaded })))
    return function Soon(props) {
        const [Shown] = useState(() => loaded ?? Late)
        return <Shown {...props} />
    }
}
const MuseumFestiveDecor = soon(festiveDecor, 'default')
const MuseumRoomGarlands = soon(seasonDecor, 'MuseumRoomGarlands')
const MuseumHallGarlands = soon(seasonDecor, 'MuseumHallGarlands')
const MuseumWingGarlands = soon(seasonDecor, 'MuseumWingGarlands')
const garlandLook = () => {
    const { season, festive } = museumSeason()
    return festive ? 'festive' : season
}

export function MuseumBayGarlands({ bay, height }) {
    const [look] = useState(garlandLook)
    return look === 'festive' && <Suspense fallback={null}><MuseumWingGarlands bay={bay} height={height} look={look} /></Suspense>
}

// A room's own furniture and exhibits live in its interior group, so they
// leave the render list whenever its curtain is closed.
export const MuseumRoomFurnishings = memo(function MuseumRoomFurnishings({ room, materials, shadowsEnabled }) {
    const roomLayout = useMemo(() => ({ rooms: [{ ...room, benchVariant: museumRoomCharacter(room).rug }] }), [room])
    const [look] = useState(garlandLook)
    return <>
        <InstancedPlants plants={room.plants} materials={materials} castDynamicShadows={shadowsEnabled} />
        <InstancedRoomBenches rooms={roomLayout.rooms} materials={materials} castDynamicShadows={shadowsEnabled} />
        <ReadingRoomDetails layout={roomLayout} />
        {room.displays?.length > 0 && <MuseumDisplayBatch displays={room.displays} materials={materials} />}
        <MuseumRoomWallDressing room={room} Sconces={InstancedWallSconces} />
        <Suspense fallback={null}><MuseumRoomGarlands room={room} look={look} /></Suspense>
    </>
})

export default memo(function MuseumDressing({ layout, materials, LabelPlane, WoodMaterial, reflectionsEnabled = true }) {
    // Each season's own trees stand in for the lobby's two plants.
    const [look] = useState(garlandLook)
    const hallLayout = useMemo(() => ({ desk: layout.desk, rooms: [], displays: layout.dressing.displays.filter(display => !display.roomId) }), [layout])
    const sconcePlacements = useMemo(
        () => [...museumHallSconcePlacements(layout), ...museumHallEndSconces(layout), ...museumHallWallDressing(layout).lamps],
        [layout],
    )
    return (
        <group>
            <EnvironmentLighting intensity={reflectionsEnabled ? 0.34 : 0.2} />
            <RunnerCarpet layout={layout} materials={materials} />
            <LobbyEntrance LabelPlane={LabelPlane} />
            <LobbyWallPieces layout={layout} />
            <MuseumDoorLight />
            <MuseumDeskLife desk={layout.desk} />
            <ReceptionDesk layout={layout} materials={materials} LabelPlane={LabelPlane} WoodMaterial={WoodMaterial} />
            <InstancedPlants plants={layout.dressing.hallPlants} materials={materials} sight={MUSEUM_HALL_SIGHT} plainer />
            <Suspense fallback={null}><MuseumFestiveDecor plants={layout.dressing.lobbyPlants} look={look} /></Suspense>
            <MuseumHallWallDressing layout={layout} />
            <MuseumHallWindow z={layout.hallBackZ + 0.135} />
            <Suspense fallback={null}><MuseumHallGarlands layout={layout} look={look} /></Suspense>
            <ReadingRoomDetails layout={hallLayout} />
            <MuseumDisplayBatch displays={hallLayout.displays} materials={materials} hall />
            {/* Place sconces on the solid wall between galleries, clear of the
                room end walls and arched entry trim. Every lens uses the same
                emissive and baked-light treatment; selective live point lights
                made isolated fittings look powered while their neighbors did not. */}
            <InstancedWallSconces placements={sconcePlacements} sight={MUSEUM_HALL_SIGHT} />
        </group>
    )
})
