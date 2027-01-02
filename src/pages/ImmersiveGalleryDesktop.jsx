import { persistentStorage, tabStorage } from '../utils/browserStorage'
import '../components/DisclosureMotion.css'
/* eslint-disable react-hooks/immutability -- Three.js cameras are intentionally mutable scene objects. */
import { addAfterEffect, Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import { decode as decodeBlurhash } from 'blurhash'
import { Activity, lazy, memo, Suspense, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import * as THREE from 'three'
import { imageHeaderSize } from '../utils/imageHeaderSize'
import { isMuseumPhotoRoom, museumEnterablePrints, museumPhotoTheme, museumPhotoThemeFor } from '../utils/museumPhotoRooms'
import { museumSpeedTestWanted } from '../utils/museumSpeedTest'
import { museumCurtainPush } from '../components/museum/museumAvatarCompany'
import { MuseumPhotoRoom, museumPhotoRoomWarmup, preloadMuseumPhotoTheme, wantMuseumPhotoTheme } from '../components/museum/photoRooms/museumPhotoThemeLoader'
import { setMuseumKitRenderer } from '../components/museum/photoRooms/kitRenderer'
import { boundGeometry, createMuseumRoundedBox } from '../utils/museumPlainGeometry'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { createMuseumRoomRunnerGeometry, createMuseumRugAtlas, layMuseumRunnerCarpet, museumHallCarpetTexture } from '../utils/museumRugs'
import { MUSEUM_AMBIENT_UNIFORMS } from '../utils/museumAmbient'
import { applyMuseumFinish, museumFinish } from '../utils/museumGalleryFinish'
import { fetchAlbumForViewing } from '../utils/api'
import { museumAlbums } from '../utils/museumAlbums'
import useMuseumPreparation from '../hooks/useMuseumPreparation'
import { albumCoverPreviewSrcSet, albumCoverUrl } from '../utils/mediaUrls'
import { useAuth } from '../context/auth'
import { trackAlbumView } from '../utils/analytics'
import { buildMuseumAlbumWing } from '../utils/museumAlbumWing'
import {
    buildMuseumCatalog,
    buildMuseumLayout,
    initialMuseumRoomIds,
    isMuseumPositionWalkable,
    MUSEUM_DIMENSIONS,
    MUSEUM_PORTAL,
    MUSEUM_PORTAL_CURTAIN,
    MUSEUM_VAULT,
    museumVaultHeightAt,
    museumDoorAssemblyPose,
    MUSEUM_ARTWORK_SURFACES,
    museumArtworkLightIndex,
    museumCeilingLightPose,
    museumEndWallPlacardPose,
    museumHallEndSconces,
    museumFloorSurface,
    museumRoomGateOpen,
    museumRoomCeilingFixtureXs,
    museumRoomShell,
    museumRoomRibXs,
    moveMuseumPosition,
    nearbyMuseumRoomIds,
    nearestMuseumRoom,
    prioritizeMuseumPreloadRooms,
    retainMuseumRoomPresentation,
} from '../utils/museumLayout'
import {
    buildBakedFloorGrid,
    museumHallSconcePlacements,
    persistMuseumPreferences,
    readMuseumPreferences,
    sampleBakedWallIrradiance,
    sampleBakedVaultIrradiance,
    supportsImmersiveGallery,
} from '../utils/museumSupport'
import {
    MUSEUM_BASE_COVER_WIDTH,
    MUSEUM_APPROACH_PRIORITY,
    MUSEUM_INSPECTION_COVER_WIDTH,
    MUSEUM_LOW_POWER_INSPECTION_WIDTH,
    MUSEUM_VISIBLE_COVER_PRIORITY,
    MUSEUM_DETAIL_BLEND_SECONDS,
    museumArtworkFallbackWidths,
    museumArtworkPreviewCandidates,
    museumArtworkTransitionProgress,
    museumCoverLoadAllowed,
    museumCoverUploadAllowed,
    museumPreloadPaintings,
} from '../utils/museumStreaming'
import { MuseumRoomArchitecture, MuseumCofferedCeiling, MuseumAtmosphere } from '../components/museum/MuseumAtmosphere'
import { MuseumHallMoldings } from '../components/museum/MuseumMoldings'
import MuseumChandeliers from '../components/museum/MuseumChandeliers'
import { createMuseumRaisedPanels, mergeMuseumPlacedParts, museumVeneerMaterial } from '../components/museum/museumHallFinish'
import { MuseumDecalSet } from '../components/museum/MuseumDecals'
import { museumGalleryDecals } from '../utils/museumDecals'
import { applyPaintingRipple } from '../utils/museumPaintingRipple'
import { firstMuseumPainting } from '../utils/museumVisitorPassage'
import { MUSEUM_AVATARS, museumAvatarPreviewView } from '../utils/museumAvatars'
import { museumDemoCrowdCount } from '../utils/museumCrowdDemo'
import { developmentMuseumFixtureAlbums } from '../utils/museumFixtureAlbums'
import MuseumPaintingPassage from '../components/museum/MuseumPaintingPassage'
import MuseumRoomWarmup from '../components/museum/MuseumRoomWarmup'
import MuseumRoomsAhead from '../components/museum/MuseumRoomsAhead'
import MuseumPromptsAhead from '../components/museum/MuseumPromptsAhead'
import MuseumLoading from '../components/museum/MuseumLoading'
import MuseumStage from '../components/museum/MuseumStage'
import { museumRehearsedRoom, useMuseumRoomOnTheWay, useMuseumRoomRehearsal } from '../components/museum/useMuseumRoomRehearsal'
import { shareRoomPrograms } from '../components/museum/photoRooms/sharePrograms'
import { museumMoved, museumStandsStill, museumTaken } from '../utils/museumStill'
import { ARTWORK_BLEND_KEY, joinsOneFlat, PRINT_RIPPLE_KEY } from '../components/museum/museumOneFlat'
import { loadMuseumFigures } from '../utils/museumFigures'
import { museumFirstView, museumPartOfScene } from '../utils/museumFirstView'
import { MUSEUM_EVEN_GLOSS, shareRepeatPrograms } from '../utils/museumRepeats'
import { createGraphicsPace } from '../components/museum/photoRooms/graphicsPace'
import { compileInSlices, createMuseumProgramKeeper, museumSceneTextures, museumWarmDraw, uploadMuseumTextures } from '../components/museum/museumCompileSlices'
import { museumMorphFrame } from '../components/museum/MuseumMorphPass'
import MuseumEmoteWheel from '../components/museum/MuseumEmoteWheel'
import MuseumJoinOptions from '../components/museum/MuseumJoinOptions'
import MuseumRoomStatus from '../components/museum/MuseumRoomStatus'
import { useMuseumMap } from '../components/museum/useMuseumMap'
import { museumMultiplayerUrl, readMuseumAvatarId, readMuseumJoinMode, writeMuseumAvatarId, writeMuseumJoinMode } from '../utils/museumMultiplayerJoin'
import { museumMultiplayerTarget } from '../multiplayer/options'
import { museumAlbumIdOfSpace, museumFollowMessage, museumJoinLink, museumRoomStatusView, parseMuseumJoin } from '../utils/museumRoomStatus'
import { museumEmote, museumEmoteAt } from '../utils/museumEmotes'
import SiteSelect from '../components/SiteSelect'
import MuseumAdaptiveResolution from '../components/museum/MuseumAdaptiveResolution'
import MuseumSkylights from '../components/museum/MuseumSkylights'
import { museumRoomSkylights, museumSkylightCeilingFixtureXs, sampleMuseumSkylightPool } from '../utils/museumSkylights'
import { MUSEUM_SKY_UNIFORMS } from '../utils/museumGallerySky'
import { applyMuseumFrameContactShadow } from '../utils/museumDisplayGeometry'
import { followMuseumView } from '../utils/museumEyes'
import { museumTouch } from '../utils/museumLayers'
import { createMuseumHallDamask, createMuseumHallPlaster, museumHallStretches } from '../utils/museumHallWalls'
import { MUSEUM_HALL_SIGHT, museumDuskReach, museumPlainDoorReach, museumStretch } from '../utils/museumHallReach'
import { createMuseumFarDoorway, FAR_DOORWAY_MATERIAL } from '../components/museum/museumFarDoorway'
import MuseumWithinReach from '../components/museum/MuseumWithinReach'
import { museumRoomCharacter } from '../utils/museumRoomCharacter'
import { MUSEUM_FRAME_STYLES, museumFrameStyle } from '../utils/museumFrameStyles'
import { createMuseumSignFrameGeometry, createMuseumGalleryFrameGeometry, createMuseumGalleryMountGeometry, createMuseumPictureLightGeometry, MUSEUM_PLAQUE } from '../utils/museumFixtureGeometry'
import { drawMuseumPlaque, drawMuseumSign, museumPlaqueLines } from '../utils/museumPlaqueText'
import { createMuseumFrameDriver } from '../utils/museumFrameDriver'
import { museumFrameBudget, museumMeasuredDpr, museumResolutionProfile, museumSharpness } from '../utils/museumResolution'
import { museumGpuTimer } from '../utils/museumGpuTimer'
import { createMuseumArchBand } from '../utils/museumArchitecture'
import { MUSEUM_MATERIAL_TEXTURES, MUSEUM_MATERIAL_TILE_METERS } from '../utils/museumMaterialAssets'
import { createMuseumThresholdFloorGeometry, museumFloorTextureTransform, museumSurfaceTextureTransform } from '../utils/museumMaterialMapping'
import '../utils/museumLightLoop'
import MuseumVaultPaintings from '../components/museum/MuseumVaultPaintings'
import { shareTextureImage } from '../utils/museumTextureShare'
import {
    applyMuseumParquetFloor,
    createMuseumParquetUniforms,
    MUSEUM_PARQUET,
    MUSEUM_PARQUET_KEYS,
    setMuseumParquetUniforms,
} from '../utils/museumParquet'
import {
    applyMuseumPlasterFinish,
    applyMuseumWallcoveringFinish,
    MUSEUM_SURFACE_FINISH_KEYS,
} from '../utils/museumSurfaceFinish'
import {
    advanceMuseumCrouch,
    advanceMuseumJump,
    createMuseumCrouchState,
    createMuseumJumpState,
    MUSEUM_CROUCH,
    museumJumpWindup,
    museumKeyboardTargetsControl,
    museumLandingOffset,
    pressMuseumJump,
    releaseMuseumJump,
    resetMuseumJump,
    standMuseumCrouch,
    toggleMuseumCrouch,
} from '../utils/museumMovement'

import MuseumWheelchairs from '../components/museum/MuseumWheelchairs'
import { createMuseumFootstepAudio, playMuseumFootstep } from '../components/museum/museumFootstepAudio'
import { prepareMuseumSound } from '../components/museum/museumSound'
import { solidMuseumCanvas } from '../components/museum/museumSolidCanvas'
import { setMuseumCeilingLamps } from '../components/museum/museumOneShader'
import { kindleMuseumAhead, kindleMuseumRooms, kindleMuseumShaders, setMuseumRenderer } from '../components/museum/museumKindling'
import { MuseumSoundscape } from '../components/museum/MuseumSoundscape'
import MuseumGalleryProps, { MuseumFlashBursts } from '../components/museum/MuseumGalleryProps'
import MuseumCat from '../components/museum/MuseumCat'
import MuseumGalleryHappenings from '../components/museum/MuseumGalleryHappenings'
import { useMuseumDaylightRig, useMuseumLampLight } from '../components/museum/useMuseumGalleryLights'
import { focusedMuseumProp } from '../utils/museumProps'
import { museumDecodeSize } from '../utils/museumDecodeSize'
import { focusedMuseumBenchSeat, MUSEUM_BENCH, museumBenchStandPosition } from '../utils/museumBenches'
import { MUSEUM_THIRD_PERSON, museumThirdPersonArm, museumThirdPersonBlend, museumThirdPersonCamera, museumWorldWithoutBenches } from '../utils/museumThirdPerson'
import { isMuseumVisitorPositionWalkable, isMuseumWheelchairPositionWalkable, moveMuseumVisitor, museumEmoteFits, museumMovementWorld, museumVisitorSeparation, museumVisitorSpace, rollMuseumWheelchair, MUSEUM_VISITOR_RADIUS } from '../utils/museumVisitorMotion'
import {
    focusedMuseumWheelchair,
    MUSEUM_WHEELCHAIR,
    museumWheelchairCollisionLayout,
    museumWheelchairExitPosition,
    museumWheelchairPathClear,
    museumWheelchairsAsLeft,
    stepMuseumWheelchairDrive,
} from '../utils/museumWheelchairs'

// Shared visits ship only in builds given a room endpoint (VITE_MULTIPLAYER_URL);
// development keeps the local preview behind ?museum-multiplayer=1. Both
// checks are static, so a solo build drops the visitors chunk entirely.
const MULTIPLAYER_URL = museumMultiplayerUrl(import.meta.env.VITE_MULTIPLAYER_URL)
const MuseumLocalVisitors = import.meta.env.DEV || import.meta.env.VITE_MULTIPLAYER_URL
    ? lazy(() => import('../components/museum/MuseumLocalVisitors')) : null
// The player's own avatar for third person, in every build, loaded on first use.
const MuseumSelfAvatar = lazy(() => import('../components/museum/MuseumLocalVisitors')
    .then(module => ({ default: module.MuseumSelfAvatar })))
// The M map, loaded the first time it opens.
const MuseumMap = lazy(() => import('../components/museum/MuseumMap'))
// Only for an address that asks for it (?speed-test).
const MuseumSpeedTest = lazy(() => import('../components/museum/MuseumSpeedTest'))

// Draws each frame. In third person (and while swinging between views) it
// draws from the view camera behind the shoulder; otherwise from the eyes.
// Any useFrame with a positive priority makes R3F leave rendering to it, and
// this one runs after every other frame callback has moved the scene.
function MuseumViewRenderer({ view, travelling }) {
    useLayoutEffect(() => followMuseumView(view), [view])
    useFrame(({ gl, scene, camera }) => {
        const current = view?.current
        // A passage seen from behind the shoulder places the view itself
        // (museumPassageView); one that never finished lets go here.
        if (current?.passage && !travelling) current.passage = null
        if (current && travelling && !current.passage) {
            // Portal passages are choreographed from the eyes; swing back out after.
            current.progress = 0
            current.active = false
            current.selfVisible = false
        }
        // A painting passage's morph draws the whole frame itself, after this.
        if (museumMorphFrame.active) return
        // Timed on the GPU for the resolution governor where the browser allows.
        const timer = museumGpuTimer(gl)
        timer?.begin()
        gl.render(scene, current?.active && current.camera ? current.camera : camera)
        timer?.end()
    }, 1)
    // After whichever of the two has drawn it.
    useFrame(({ gl }) => solidMuseumCanvas(gl), 2)
    return null
}
const MUSEUM_AVATAR_OPTIONS = MUSEUM_AVATARS.map(avatar => ({ value: avatar.id, label: avatar.name }))
const SESSION_KEY = 'ian-photography-museum-position-v2'
const RETURN_KEY = 'ian-photography-museum-return'
const PREFERENCES_KEY = 'ian-photography-museum-preferences-v3'
const MOTION_OVERRIDE_KEY = 'ian-photography-museum-motion-override-v1'
const HALL_PAINT = '#d8d0c4'
const ROOM_PAINT = '#d2c9bc'
// Decorative surfaces sit just inside the structural shell. A small, shared
// inset avoids z-fighting without letting wallpaper float
// through moulding at the end of a bay.
const WALL_SURFACE_GAP = MUSEUM_DIMENSIONS.wallSurfaceGap
const GOLD = '#9b7747'
// One shared material per finish for the architecture every doorway, gate,
// sign and room repeats (each room used to compile its own copies). Plain
// metals are MeshStandardMaterial: with no clearcoat or sheen the physical
// model shaded them identically.
// Hanging velvet: the pleats breathe with the air, billow away from someone
// hurrying past, and ripple from the trailing hem while a curtain is drawn
// (AnimatedPortalGate shears the panel by how far its foot lags; the shader
// reads that lag back from the matrix). Pinned at the rail, freest at the foot.
function applyCurtainMotion(shader) {
    Object.assign(shader.uniforms, MUSEUM_AMBIENT_UNIFORMS)
    shader.vertexShader = `uniform float museumAmbientTime;\nuniform float museumAmbientMotion;\nuniform vec4 museumVisitor;
    float curtainWave(vec2 p) {
        float down = 0.5 - p.y;
        float hang = down * down;
        float t = museumAmbientTime;
        vec3 at = (modelMatrix * vec4(p, 0.0, 1.0)).xyz;
        float along = at.x + at.z;
        float wave = hang * (0.03 * sin(t * 0.75 + along * 1.6) + 0.018 * sin(t * 1.6 - along * 3.1 + down * 3.0));
        float lag = dot(modelMatrix[1].xyz, normalize(modelMatrix[0].xyz));
        wave += abs(lag) * down * 0.42 * sin(p.x * 15.0 - down * 5.0 + t * 9.0);
        vec2 from = at.xz - museumVisitor.xz;
        float near = (1.0 - smoothstep(0.6, 3.0, length(from))) * museumVisitor.w * museumAmbientMotion;
        float away = dot(normalize(from + 1e-4), normalize(modelMatrix[2].xz));
        return wave + near * hang * (0.26 * away + 0.07 * sin(t * 6.5 + p.x * 12.0 + down * 4.0));
    }
    ${shader.vertexShader.replace('#include <defaultnormal_vertex>', `
        float curtainAt = curtainWave(position.xy);
        // Lean the folds' normals into the wave, so the light runs along it.
        objectNormal = normalize(objectNormal - vec3((curtainWave(position.xy + vec2(0.02, 0.0)) - curtainAt) / 0.02, (curtainWave(position.xy + vec2(0.0, 0.05)) - curtainAt) / 0.05, 0.0) * objectNormal.z);
        #include <defaultnormal_vertex>`).replace('#include <begin_vertex>', `#include <begin_vertex>
        // Pleats deepen as the panel gathers.
        transformed.z *= 1.0 + 0.45 * (1.0 - clamp(length(modelMatrix[0].xyz) / ${MUSEUM_PORTAL_CURTAIN.panelWidth.toFixed(2)}, 0.0, 1.0));
        transformed.z += curtainAt;`)}`
}
const curtainFinish = name => ({ chain: applyCurtainMotion, chainKey: `curtain-${name}` })
const velvet = (color, sheenColor) => applyMuseumFinish(new THREE.MeshPhysicalMaterial({ color, roughness: 0.8, metalness: 0, sheen: 0.8, vertexColors: true,
    sheenColor, sheenRoughness: 0.45, side: THREE.DoubleSide }), 'cloth', curtainFinish('velvet'))
const bullion = () => applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#d09a49', roughness: 0.55, metalness: 0.25, vertexColors: true, side: THREE.DoubleSide }), 'silk', curtainFinish('bullion'))
const standard = (color, roughness, metalness = 0) => applyMuseumFinish(new THREE.MeshStandardMaterial({ color, roughness, metalness }), metalness ? 'brass' : 'plaster')
const ARCH_MATERIALS = {
    signField: standard('#181411', 0.74),
    panelFrame: standard('#8f806d', 0.78),
    panelField: standard('#b9aa95', 0.86),
    panelBase: standard('#6f5f4e', 0.72),
    // Door linings: panelled walnut, like the wainscot either side.
    returns: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#5a3420', roughness: 0.5 }), 'wood'),
    pilaster: standard('#b9aa95', 0.74),
    doorBrass: standard('#927044', 0.42, 0.4),
    thresholdBrass: standard(GOLD, 0.38, 0.62),
    curtainHem: bullion(),
    curtainRail: standard('#765630', 0.38, 0.58),
    curtain: velvet('#7d1f31', '#b8525a'),
    // The end wall's swags, in the ceiling's blue-green.
    drape: velvet('#1f6158', '#6fb3a0'),
    signBoard: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#6b4028', roughness: 0.46 }), 'wood'),
    ornament: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#c0914a', roughness: 0.34, metalness: 0.66 }), 'brass'),
}
// The cloth behind a room's name, in the room's own colour.
const PLACARD_CLOTHS = { crimson: '#641a24', green: '#1b4a33', blue: '#20356a', plum: '#532552', teal: '#11505a', ochre: '#7a4e14', slate: '#33475a', midnight: '#161d4a' }
const placards = new Map()
function placardField(dye) {
    const colour = PLACARD_CLOTHS[dye ?? 'crimson']
    if (!placards.has(colour)) placards.set(colour, applyMuseumFinish(new THREE.MeshStandardMaterial({ color: colour, roughness: 0.82, emissive: colour, emissiveIntensity: 0.3 }), 'cloth'))
    return placards.get(colour)
}
const INK = '#171411'
const TEXTURE_ROOT = '/assets/museum/textures'
const MATERIAL_SOURCES = Object.freeze({
    ...MUSEUM_MATERIAL_TEXTURES,
    wallpaperColor: `${TEXTURE_ROOT}/museum_wallpaper_oxblood_authored_1024.webp`,
})
const MATERIAL_SOURCE_ENTRIES = Object.entries(MATERIAL_SOURCES)
const MATERIAL_SOURCE_URLS = MATERIAL_SOURCE_ENTRIES.map(([, url]) => url)
// About a 0.65 m damask repeat (four motifs across the authored tile).
const WALLPAPER_TILE_SIZE = 2.6
const HALL_WALL_THICKNESS = MUSEUM_DIMENSIONS.hallWallThickness
const ROOM_SHELL_INSET = MUSEUM_DIMENSIONS.roomShellInset
const EMPTY_FIXTURES = Object.freeze([])
const NO_ROOM_OTHERS = Object.freeze({ others: 0, nearby: 0 })
// The reception lobby (world Z from the first gallery bay to the entrance) is
// laid in stone; the hall and galleries are oak parquet.
const LOBBY_STONE_SPAN = Object.freeze([
    MUSEUM_DIMENSIONS.firstBayZ + (MUSEUM_DIMENSIONS.baySpacing / 2),
    MUSEUM_DIMENSIONS.lobbyFrontZ + 40,
])
const ARCHITECTURAL_ROUNDED_BOX = createMuseumRoundedBox(1, 1, 1, 2, 0.045)
// A third of the triangles, for the many parts whose corners sit in a moulding.
const PLAIN_ROUNDED_BOX = createMuseumRoundedBox(1, 1, 1, 1, 0.045)
const THRESHOLD_FLOOR_GEOMETRY = createMuseumThresholdFloorGeometry(ARCHITECTURAL_ROUNDED_BOX)
const PORTAL_ARCH_REVEAL_GEOMETRY = createMuseumArchBand(0.035, 0.08, 0.018)
const PORTAL_CURTAIN_GEOMETRY = makePortalCurtainGeometry()
const PLAIN_CURTAIN_GEOMETRY = makePortalCurtainGeometry(true)
const FAR_DOORWAY_GEOMETRY = createMuseumFarDoorway(PLAIN_CURTAIN_GEOMETRY)
const PORTAL_CURTAIN_HEM_GEOMETRY = makePortalCurtainHemGeometry()
const PLAIN_CURTAIN_HEM_GEOMETRY = makePortalCurtainHemGeometry(true)
const MUSEUM_ARTWORK_PLANE_GEOMETRY = new THREE.PlaneGeometry(2.66, 1.76)
// Moulded frames, mounts and picture lights are triangulated once for the
// whole museum and instanced per room: no per-room or per-painting builds.
const GALLERY_FRAME_GEOMETRY = (() => {
    const { gilt, liner } = createMuseumGalleryFrameGeometry()
    const styles = Array.from({ length: MUSEUM_FRAME_STYLES - 1 }, (_, index) => {
        const frame = createMuseumGalleryFrameGeometry(index + 1)
        frame.liner.forEach(part => part.dispose())
        return frame.gilt
    })
    return { gilt: [gilt, ...styles], mount: createMuseumGalleryMountGeometry(liner) }
})()
const PICTURE_LIGHT_GEOMETRY = createMuseumPictureLightGeometry()
// Frames, their lamps and glass have none, but wear the shader of the brass and glass that do: nothing new to build at the first door.
const NO_FINISH = museumFinish('none')
const SIGN_FRAME_GEOMETRY = createMuseumSignFrameGeometry()
const SIGN_BOARD = makePlacardParts(MUSEUM_PORTAL.signSurroundWidth, MUSEUM_PORTAL.signSurroundHeight, { scoop: 0.17, thickness: 0.1, bead: 0.055 })
const PLAIN_SIGN_BEAD = makePlacardParts(MUSEUM_PORTAL.signSurroundWidth, MUSEUM_PORTAL.signSurroundHeight, { scoop: 0.17, thickness: 0.1, bead: 0.055, plain: true }).bead
const END_PLACARD = makePlacardParts(5.86, 2.46, { scoop: 0.34, thickness: 0.05, bead: 0.2, ornaments: true })
const END_WALL_DRAPE = makeEndWallDrape()
const PLAIN_END_DRAPE = makeEndWallDrape(true)
// Image decoding and GPU promotion are the only workloads in this scene that
// can create multi-frame stalls. Keep every authored frame photographic at a
// compact base tier, then selectively sharpen what the visitor can inspect.
const DEFAULT_COVER_LOAD_CONCURRENCY = 3
const BASE_COVER_WIDTH = MUSEUM_BASE_COVER_WIDTH
const COVER_FRAME_ASPECT = 2.66 / 1.76
const MAX_NEAR_COVERS = 6
const MAX_ANTICIPATORY_BASE_COVERS = 12
const MUSEUM_MOVEMENT_KEYS = new Set([
    'KeyW', 'KeyA', 'KeyS', 'KeyD',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'ShiftLeft', 'ShiftRight',
])
const INTERACTION_SAFE_COVER_PRIORITY = MUSEUM_VISIBLE_COVER_PRIORITY
const DESKTOP_COVER_CACHE_BUDGET = 48 * 1024 * 1024
const LOW_POWER_COVER_CACHE_BUDGET = 30 * 1024 * 1024
const DESKTOP_COVER_CACHE_ENTRIES = 104
const LOW_POWER_COVER_CACHE_ENTRIES = 88
const coverTextureCache = new Map()
const coverTextureLoads = new Map()
const coverTextureReferences = new Map()
const coverTextureConsumers = new Map()
const coverPreviewCandidateCache = new Map()
const labelTextureCache = new Map()
const coverLoadQueue = []
const coverUploadQueue = []
const activeCoverLoadJobs = new Set()
const uploadedCoverTextures = new WeakMap()
const rendererUploadGenerations = new WeakMap()
const pendingCoverUploads = new WeakMap()
const pinnedCoverTextures = new Map()
const coverPipelineResumeWaiters = new Set()
let activeCoverLoads = 0
let coverLoadSequence = 0
let coverLoadWakeScheduled = false
let coverUploadSequence = 0
let coverUploadScheduled = false
let coverCacheTrimScheduled = false
let coverUploadPumpGeneration = 0
let coverPipelineEpoch = 0
let coverPipelinePaused = false
let activeMuseumFrameRequester = null
let pendingMuseumFrameRequests = 0
let museumInteractionBusyUntil = 0
let lastCoverUploadDuration = 0
let lastCoverUploadAt = -Infinity
let coverUploadsDuringInteraction = 0

function markMuseumInteractionBusy(duration = 420) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    museumInteractionBusyUntil = Math.max(museumInteractionBusyUntil, now + duration)
}

function museumInteractionIsBusy() {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    return now < museumInteractionBusyUntil
}

function requestMuseumFrames(frames = 1) {
    pendingMuseumFrameRequests = Math.max(
        pendingMuseumFrameRequests,
        Math.max(1, Math.floor(Number(frames) || 1)),
    )
    activeMuseumFrameRequester?.(pendingMuseumFrameRequests)
}

function museumAbortError(message = 'Museum artwork loading restarted') {
    return new DOMException(message, 'AbortError')
}

function scheduleMuseumVisibleTask(callback, delay = 0) {
    let timer = 0
    let cancelled = false
    const cleanup = () => {
        window.clearTimeout(timer)
        document.removeEventListener('visibilitychange', handleVisibility)
    }
    const arm = () => {
        window.clearTimeout(timer)
        if (cancelled || !museumDocumentIsVisible()) return
        timer = window.setTimeout(() => {
            if (!museumDocumentIsVisible()) return
            cancelled = true
            cleanup()
            callback()
        }, delay)
    }
    function handleVisibility() {
        if (museumDocumentIsVisible()) arm()
        else window.clearTimeout(timer)
    }
    document.addEventListener('visibilitychange', handleVisibility)
    arm()
    return () => {
        cancelled = true
        cleanup()
    }
}

function scheduleCoverLoadWake(delay = 72) {
    if (coverPipelinePaused || coverLoadWakeScheduled || typeof window === 'undefined') return
    coverLoadWakeScheduled = true
    window.setTimeout(() => {
        coverLoadWakeScheduled = false
        runCoverLoadQueue()
    }, delay)
}

function rendererUploadGeneration(gl) {
    return rendererUploadGenerations.get(gl) || 0
}

function coverTextureWasUploaded(gl, texture) {
    return uploadedCoverTextures.get(texture)?.get(gl) === rendererUploadGeneration(gl)
}

function markCoverTextureUploaded(gl, texture) {
    let rendererEntries = uploadedCoverTextures.get(texture)
    if (!rendererEntries) {
        rendererEntries = new WeakMap()
        uploadedCoverTextures.set(texture, rendererEntries)
    }
    rendererEntries.set(gl, rendererUploadGeneration(gl))
}

function museumDocumentIsVisible() {
    return typeof document === 'undefined' || document.visibilityState !== 'hidden'
}

function waitForMuseumVisible(signal) {
    if (!coverPipelinePaused && museumDocumentIsVisible()) return Promise.resolve()
    return new Promise((resolve, reject) => {
        let settled = false
        const cleanup = () => {
            coverPipelineResumeWaiters.delete(handleResume)
            signal?.removeEventListener('abort', handleAbort)
        }
        const finish = (fulfilled, value) => {
            if (settled) return
            settled = true
            cleanup()
            if (fulfilled) resolve(value)
            else reject(value)
        }
        const handleResume = () => {
            if (!coverPipelinePaused && museumDocumentIsVisible()) finish(true)
        }
        const handleAbort = () => finish(false, signal?.reason || museumAbortError())
        if (signal?.aborted) {
            handleAbort()
            return
        }
        coverPipelineResumeWaiters.add(handleResume)
        signal?.addEventListener('abort', handleAbort, { once: true })
        handleResume()
    })
}

function MuseumFrameDriver({ continuous, onFirstFrame }) {
    const gl = useThree(state => state.gl)
    const scene = useThree(state => state.scene)
    const camera = useThree(state => state.camera)
    const advance = useThree(state => state.advance)
    const clock = useThree(state => state.clock)
    const driver = useRef(null)
    const [programsReady, setProgramsReady] = useState(false)

    // The entrance veil is up until the first frame. Link the initial scene's
    // programs in parallel first, and draw what the visitor will see as they
    // come ready, one a frame into a single pixel (museumWarmDraw): all in the
    // first frame, the page stood still behind its veil for three seconds.
    // Start after this commit's passive effects, which install the reflection
    // environment every lit program depends on; begin again if it changes.
    useEffect(() => {
        let cancelled = false
        const nextFrame = () => new Promise(resolve => window.requestAnimationFrame(resolve))
        const open = async () => {
            // What is there already is asked for now: it is built beside the wait for the rest.
            sharePrograms(scene)
            if (scene.environment) gl.compile(museumPartOfScene(scene, museumFirstView(scene, camera, museumStartPanel()).shown), camera)
            // The figures are part of what is got ready; two frames for React to put them up.
            await loadMuseumFigures()
            await nextFrame()
            await nextFrame()
            if (cancelled) return
            let environment
            do {
                environment = scene.environment
                let drawn = false
                sharePrograms(scene)
                // Asks for all that is in view at once; each is drawn with as it
                // comes ready, so there is nothing to wait for after the last.
                // (Waiting for all of them to report held the start back by four
                // seconds whenever one did not.) The rest of the museum is built
                // behind the start screen (finishScene, MuseumScene).
                museumCovered.show()
                const { shown, covered } = museumFirstView(scene, camera, museumStartPanel())
                gl.compile(museumPartOfScene(scene, shown), camera)
                void uploadMuseumTextures(gl, scene, { cancelled: () => cancelled || drawn }).catch(() => {})
                await warmMuseumView(gl, scene, camera, { objects: shown, cancelled: () => cancelled, nextFrame })
                drawn = true
                await museumReflectionsReady(environment)
                // What hangs in view and is still being painted (the tapestries).
                await Promise.all(museumSceneTextures(scene, { shown: true }).map(texture => texture.userData.ready))
                if (cancelled) return
                museumCovered.hide(covered)
            } while (scene.environment !== environment)
            setProgramsReady(true)
        }
        const timer = window.setTimeout(() => { open().catch(() => { if (!cancelled) setProgramsReady(true) }) }, 0)
        return () => {
            cancelled = true
            window.clearTimeout(timer)
        }
    }, [camera, gl, scene])

    useLayoutEffect(() => {
        if (!programsReady) return undefined
        let presented = false
        const keepPrograms = createMuseumProgramKeeper({ limit: usesTouchControls() ? 320 : 700 })
        const nextDriver = createMuseumFrameDriver({
            requestFrame: callback => window.requestAnimationFrame(callback),
            cancelFrame: frameId => window.cancelAnimationFrame(frameId),
            advance: logicalTime => {
                advance(logicalTime, true)
                keepPrograms(gl)
                if (!presented && gl.info.render.frame > 0 && !gl.getContext().isContextLost()) {
                    presented = true
                    onFirstFrame()
                }
            },
            isVisible: museumDocumentIsVisible,
            initialTime: clock.elapsedTime,
        })
        driver.current = nextDriver
        const requestFrames = (frames) => {
            pendingMuseumFrameRequests = 0
            nextDriver.request(frames)
        }
        activeMuseumFrameRequester = requestFrames
        if (pendingMuseumFrameRequests) requestFrames(pendingMuseumFrameRequests)

        // An embedded preview can be visible before it receives keyboard focus.
        // Blur pauses player input separately. Only page visibility gates drawing.
        const suspend = () => nextDriver.suspend()
        const resume = () => nextDriver.resume(3)
        const handleVisibility = () => {
            if (museumDocumentIsVisible()) resume()
            else suspend()
        }

        document.addEventListener('visibilitychange', handleVisibility)
        document.addEventListener('freeze', suspend)
        window.addEventListener('focus', resume)
        window.addEventListener('pagehide', suspend)
        window.addEventListener('pageshow', resume)
        nextDriver.resume(3)
        return () => {
            if (activeMuseumFrameRequester === requestFrames) activeMuseumFrameRequester = null
            nextDriver.destroy()
            driver.current = null
            document.removeEventListener('visibilitychange', handleVisibility)
            document.removeEventListener('freeze', suspend)
            window.removeEventListener('focus', resume)
            window.removeEventListener('pagehide', suspend)
            window.removeEventListener('pageshow', resume)
        }
    }, [advance, clock, gl, onFirstFrame, programsReady])

    useEffect(() => {
        driver.current?.setContinuous(continuous)
        if (!continuous) driver.current?.request(2)
    }, [continuous, programsReady])

    return null
}

function useReducedMotionPreference() {
    const [reducedMotion, setReducedMotion] = useState(() => (
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false
    ))

    useEffect(() => {
        const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)')
        if (!preference) return undefined
        const update = () => setReducedMotion(preference.matches)
        preference.addEventListener?.('change', update)
        return () => preference.removeEventListener?.('change', update)
    }, [])

    return reducedMotion
}

function scheduleCoverUploadPump(delay = 0) {
    if (coverUploadScheduled || typeof window === 'undefined' || coverUploadQueue.length === 0) return
    if (coverPipelinePaused || !museumDocumentIsVisible()) return
    coverUploadScheduled = true
    const generation = coverUploadPumpGeneration
    window.setTimeout(() => {
        window.requestAnimationFrame(() => {
            if (generation !== coverUploadPumpGeneration) return
            runCoverUploadQueue()
        })
    }, delay)
}

function runCoverUploadQueue() {
    if (coverPipelinePaused || !museumDocumentIsVisible()) {
        coverUploadScheduled = false
        return
    }
    coverUploadQueue.sort((left, right) => right.priority - left.priority || left.sequence - right.sequence)
    const interactionBusy = museumInteractionIsBusy()
    const canUpload = (job) => museumCoverUploadAllowed({
        width: job.texture.userData.museumTargetWidth,
        priority: job.priority,
        interactionBusy: museumInteractionIsBusy(),
        inputPending: Boolean(navigator.scheduling?.isInputPending?.()),
        sinceLastUpload: performance.now() - lastCoverUploadAt,
        lastUploadDuration: lastCoverUploadDuration,
    })
    const nextIndex = coverUploadQueue.findIndex(canUpload)
    if (nextIndex < 0) {
        coverUploadScheduled = false
        scheduleCoverUploadPump(48)
        return
    }
    const [next] = coverUploadQueue.splice(nextIndex, 1)
    const uploadStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
    let deferredForInteraction = false
    try {
        if (!coverTextureWasUploaded(next.gl, next.texture)) {
            if (next.gl.getContext?.().isContextLost?.()) {
                throw new Error('The WebGL context is temporarily unavailable')
            }
            if (!canUpload(next)) {
                // Input may arrive after the queue-level check but before the
                // synchronous GPU bind. Preserve the exact pending job and its
                // pin, then try again after the fresh interaction window.
                deferredForInteraction = true
                coverUploadQueue.unshift(next)
                return
            }
            next.gl.initTexture?.(next.texture)
            if (museumInteractionIsBusy() || navigator.scheduling?.isInputPending?.()) {
                coverUploadsDuringInteraction += 1
            }
            markCoverTextureUploaded(next.gl, next.texture)
        }
        next.resolve(next.texture)
    } catch (cause) {
        next.reject(cause)
    } finally {
        if (deferredForInteraction) {
            coverUploadScheduled = false
            scheduleCoverUploadPump(96)
        } else {
            const uploadFinishedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
            lastCoverUploadDuration = Math.max(0, uploadFinishedAt - uploadStartedAt)
            lastCoverUploadAt = uploadFinishedAt
            unpinCoverTexture(next.texture)
            if (pendingCoverUploads.get(next.texture) === next.pending) {
                pendingCoverUploads.delete(next.texture)
            }
            coverUploadScheduled = false
            const measuredBackoff = lastCoverUploadDuration > 7
                ? Math.min(180, Math.ceil(lastCoverUploadDuration * 5))
                : 0
            scheduleCoverUploadPump(Math.max(interactionBusy ? 48 : 16, measuredBackoff))
        }
    }
}

function rejectQueuedCoverUpload(index, reason) {
    const [job] = coverUploadQueue.splice(index, 1)
    unpinCoverTexture(job.texture)
    if (pendingCoverUploads.get(job.texture) === job.pending) pendingCoverUploads.delete(job.texture)
    job.reject(reason)
}

function invalidateRendererCoverUploads(gl) {
    rendererUploadGenerations.set(gl, rendererUploadGeneration(gl) + 1)
    coverTextureCache.forEach(texture => {
        texture.needsUpdate = true
    })
    for (let index = coverUploadQueue.length - 1; index >= 0; index -= 1) {
        const job = coverUploadQueue[index]
        if (job.gl !== gl) continue
        rejectQueuedCoverUpload(index, new Error('The WebGL renderer restarted before the cover was uploaded'))
    }
    scheduleCoverUploadPump()
}

function settleCoverLoadJob(job, fulfilled, value) {
    if (job.settled) return
    job.settled = true
    window.clearTimeout(job.startTimer)
    job.startTimer = 0
    activeCoverLoadJobs.delete(job)
    if (job.active) activeCoverLoads = Math.max(0, activeCoverLoads - 1)
    job.active = false
    job.controller = null
    if (fulfilled) job.resolve(value)
    else job.reject(value)
    scheduleCoverLoadWake(fulfilled ? 32 : 0)
}

function cancelCoverLoadJob(job, reason = museumAbortError()) {
    if (job.settled) return
    job.attempt += 1
    job.controller?.abort(reason)
    settleCoverLoadJob(job, false, reason)
}

function requeueCoverLoadJob(job, reason = museumAbortError('Museum artwork loading paused')) {
    if (job.settled) return
    // Invalidate the physical attempt before aborting it. Its eventual
    // rejection is then ignored, while the original logical promise remains
    // pending and is retried with a fresh controller after focus returns.
    job.attempt += 1
    window.clearTimeout(job.startTimer)
    job.startTimer = 0
    job.controller?.abort(reason)
    job.controller = null
    activeCoverLoadJobs.delete(job)
    if (job.active) activeCoverLoads = Math.max(0, activeCoverLoads - 1)
    job.active = false
    job.enqueuedAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (!coverLoadQueue.includes(job)) coverLoadQueue.push(job)
}

function suspendCoverPipelines() {
    coverPipelinePaused = true
    coverLoadWakeScheduled = false
    coverUploadPumpGeneration += 1
    coverUploadScheduled = false
    // Browsers may discard a pre-start timer or stall an image decoder while
    // occluded. Abort only that physical attempt and return its logical job to
    // the queue so no stale attempt can occupy a concurrency slot.
    for (const job of [...activeCoverLoadJobs]) requeueCoverLoadJob(job)
}

function cancelCoverPipelines() {
    coverPipelinePaused = true
    coverPipelineEpoch += 1
    coverLoadWakeScheduled = false
    for (const job of coverLoadQueue.splice(0)) cancelCoverLoadJob(job)
    for (const job of [...activeCoverLoadJobs]) cancelCoverLoadJob(job)
    for (const [key, pending] of coverTextureLoads) {
        if (pending.epoch < coverPipelineEpoch) coverTextureLoads.delete(key)
    }
}

function resumeCoverPipelines() {
    // A backgrounded browser is allowed to discard an outstanding animation
    // callback. Supersede that pump instead of trusting its global scheduled
    // flag, then resume both queues from their preserved jobs.
    if (!museumDocumentIsVisible()) {
        suspendCoverPipelines()
        return
    }
    coverUploadPumpGeneration += 1
    coverPipelinePaused = false
    coverUploadScheduled = false
    coverLoadWakeScheduled = false
    runCoverLoadQueue()
    scheduleCoverUploadPump()
    scheduleCoverCacheTrim()
    for (const handleResume of [...coverPipelineResumeWaiters]) handleResume()
}
// The album wings come in a file of their own, fetched with the hall's pictures
// (see the preload below): long before anybody can reach a painting.
// Once here it is used as it is: a lazy component is never there on its first
// render, even with its file loaded, and the wing's warm-up then found an empty
// room and left every shader to the frame the visitor stepped in (four seconds).
let albumWingComponent = null
// The wing's own group (named in MuseumAlbumWing).
const MUSEUM_ALBUM_WING = 'museum-album-wing'
const loadAlbumWing = () => import('../components/museum/MuseumAlbumWing').then(module => {
    albumWingComponent = module.default
    return module
})
const LateAlbumWing = lazy(loadAlbumWing)
function MuseumAlbumWing(props) {
    const [Wing] = useState(() => albumWingComponent ?? LateAlbumWing)
    return <Wing {...props} />
}
const MuseumDressing = lazy(() => import('../components/museum/MuseumDressing.jsx'))
const MuseumRoomFurnishings = lazy(() => import('../components/museum/MuseumDressing.jsx')
    .then(module => ({ default: module.MuseumRoomFurnishings })))

function isFirefoxBrowser() {
    return typeof navigator !== 'undefined' && /firefox\//i.test(navigator.userAgent || '')
}

function isWindowsFirefoxBrowser() {
    if (!isFirefoxBrowser()) return false
    const platform = navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || ''
    return /win/i.test(platform)
}

function coverLoadConcurrency() {
    // Firefox can defer several HTMLImageElement decodes and then release all
    // callbacks in one main-thread burst. Two concurrent decodes keep loading
    // progress visible and avoid that burst on Windows graphics drivers.
    return isFirefoxBrowser() ? 1 : DEFAULT_COVER_LOAD_CONCURRENCY
}

function pinCoverTexture(texture) {
    if (!texture) return
    pinnedCoverTextures.set(texture, (pinnedCoverTextures.get(texture) || 0) + 1)
}

function unpinCoverTexture(texture) {
    if (!texture) return
    const nextCount = Math.max(0, (pinnedCoverTextures.get(texture) || 1) - 1)
    if (nextCount) pinnedCoverTextures.set(texture, nextCount)
    else pinnedCoverTextures.delete(texture)
}

function coverCacheKey(album, targetWidth) {
    return `${album.albumId}:${targetWidth}:${album.coverImageUrl || album.coverThumbnailUrl || album.coverThumbKey || ''}`
}

function cachedCoverTexture(album, targetWidth) {
    const key = coverCacheKey(album, targetWidth)
    const cached = coverTextureCache.get(key) || null
    if (cached) {
        coverTextureCache.delete(key)
        coverTextureCache.set(key, cached)
    }
    return cached
}

function trimCoverTextureCache(maxEvictions = Number.POSITIVE_INFINITY) {
    const entries = [...coverTextureCache.entries()]
    const deviceMemory = typeof navigator === 'undefined' ? 8 : Number(navigator.deviceMemory || 8)
    const lowPower = usesTouchControls() || deviceMemory <= 4
    const budget = lowPower ? LOW_POWER_COVER_CACHE_BUDGET : DESKTOP_COVER_CACHE_BUDGET
    const entryBudget = lowPower ? LOW_POWER_COVER_CACHE_ENTRIES : DESKTOP_COVER_CACHE_ENTRIES
    let bytes = entries.reduce((total, [, texture]) => total + Number(texture?.userData?.museumBytes || 0), 0)
    let evicted = 0
    for (const [key, texture] of entries) {
        if (bytes <= budget && coverTextureCache.size <= entryBudget) break
        if ((coverTextureReferences.get(key) || 0) > 0 || (pinnedCoverTextures.get(texture) || 0) > 0) continue
        coverTextureCache.delete(key)
        bytes -= Number(texture?.userData?.museumBytes || 0)
        texture.userData.museumDisposed = true
        texture?.image?.close?.()
        texture?.dispose()
        evicted += 1
        if (evicted >= maxEvictions) break
    }
    return {
        evicted,
        overBudget: bytes > budget || coverTextureCache.size > entryBudget,
    }
}

function scheduleCoverCacheTrim(delay = 0) {
    if (coverCacheTrimScheduled || typeof window === 'undefined' || coverTextureCache.size === 0) return
    coverCacheTrimScheduled = true
    scheduleMuseumVisibleTask(() => {
        coverCacheTrimScheduled = false
        if (coverPipelinePaused) return
        if (museumInteractionIsBusy() || navigator.scheduling?.isInputPending?.()) {
            scheduleCoverCacheTrim(96)
            return
        }
        // Deleting several uploaded textures in one turn can be just as visible
        // as uploading one. Retire one unreferenced LRU entry per quiet frame.
        const result = trimCoverTextureCache(1)
        if (result.overBudget && result.evicted > 0) scheduleCoverCacheTrim(48)
    }, delay)
}

function enqueueCoverUpload(gl, texture, priority = 0) {
    if (!texture || coverTextureWasUploaded(gl, texture)) return Promise.resolve(texture)
    const pending = pendingCoverUploads.get(texture)
    if (pending) {
        if (pending.gl === gl) {
            // A speculative preview may become visible while its upload is
            // queued. Raise that exact job instead of leaving it idle-only.
            pending.priority = Math.max(pending.priority, priority)
            scheduleCoverUploadPump()
            return pending.promise
        }
        return pending.promise.catch(() => undefined).then(() => enqueueCoverUpload(gl, texture, priority))
    }
    pinCoverTexture(texture)
    let pendingRecord
    const upload = new Promise((resolve, reject) => {
        pendingRecord = { gl, texture, resolve, reject, priority, sequence: coverUploadSequence++ }
        pendingRecord.pending = pendingRecord
        coverUploadQueue.push(pendingRecord)
    })
    pendingRecord.promise = upload
    pendingCoverUploads.set(texture, pendingRecord)
    scheduleCoverUploadPump()
    return upload
}

// Album prints own their textures. Remove a queued upload as soon as its
// print leaves the room, before React disposes the texture.
async function uploadAlbumPrint(gl, texture, maxEdge, firstView, signal) {
    if (signal.aborted) throw museumAbortError()
    texture.userData.museumTargetWidth = maxEdge
    const priority = firstView ? MUSEUM_APPROACH_PRIORITY + 2 : MUSEUM_VISIBLE_COVER_PRIORITY
    const cancel = () => {
        const index = coverUploadQueue.findIndex(job => job.texture === texture)
        if (index >= 0) rejectQueuedCoverUpload(index, museumAbortError())
    }
    signal.addEventListener('abort', cancel)
    try {
        await enqueueCoverUpload(gl, texture, priority)
    } finally {
        signal.removeEventListener('abort', cancel)
    }
}

// Look-alikes made one shader, before anything of a scene is compiled.
function sharePrograms(root) {
    shareRepeatPrograms(root)
    shareRoomPrograms(root)
}

// The picture of the reflections is small and asked for first: long after
// everything else is there it is not slow but stuck, and nobody shall be kept
// outside for it. Then they are made here (makeMuseumReflections), in half a second.
const REFLECTIONS_PATIENCE = 1500
async function museumReflectionsReady(environment) {
    const { ready, giveUp } = environment?.userData ?? {}
    if (!ready) return
    let timer = 0
    const late = new Promise(resolve => { timer = window.setTimeout(resolve, REFLECTIONS_PATIENCE, true) })
    if (await Promise.race([ready, late]) === true) giveUp()
    window.clearTimeout(timer)
    await ready
}

// The start screen's panel, laid out from the first render on, in the camera's
// own terms: -1 to 1 across and up. A little is taken off its edges.
const UNSEEN = Object.freeze({ visibility: 'hidden' })
function museumStartPanel() {
    const box = document.querySelector('.museum-entry-panel')?.getBoundingClientRect()
    if (!box?.width) return null
    const across = x => x / window.innerWidth * 2 - 1
    const up = y => 1 - y / window.innerHeight * 2
    return { left: across(box.left + 6), right: across(box.right - 6), top: up(box.top + 6), bottom: up(box.bottom - 6) }
}

// Keeps what the panel covers out of the first frames, until it is built.
const museumCovered = {
    objects: [],
    masks: [],
    hide(objects) {
        museumCovered.show()
        museumCovered.objects = objects
        museumCovered.masks = objects.map(object => object.layers.mask)
        objects.forEach(object => object.layers.disableAll())
    },
    show() {
        museumCovered.objects.forEach((object, index) => { object.layers.mask = museumCovered.masks[index] })
        museumCovered.objects = museumCovered.masks = []
    },
}

// Draws `objects`, all that the camera sees, once into a single pixel, a program
// at a time, while the rest are still linking. Gives up after `patience`
// milliseconds without anything new to draw (a lost context never finishes
// linking): the first real frame then does what is left.
const WARM_VIEW_SLICE_MS = 24
// Nobody is walking yet: as many as fit in a frame or two, not one a frame as in
// the gallery. Waiting for the screen after each of eighty was half the time to
// the start screen.
function drawAsMuchAsFits(gl, draw) {
    const until = performance.now() + WARM_VIEW_SLICE_MS
    let drew = false
    for (;;) {
        const done = draw(gl)
        drew ||= draw.drew > 0
        if (done || !draw.drew || performance.now() > until) return { done, drew }
    }
}
async function warmMuseumView(gl, scene, camera, { objects, cancelled, nextFrame, patience = 2500 }) {
    if (!objects.length) return
    const draw = museumWarmDraw(scene, camera, { gl, objects })
    let moved = performance.now()
    try {
        while (!cancelled() && performance.now() - moved < patience) {
            await nextFrame()
            const { done, drew } = cancelled() ? { done: true } : drawAsMuchAsFits(gl, draw)
            if (drew) moved = performance.now()
            if (done) break
        }
    } finally {
        draw.cancel()
        // Nothing cast a shadow in these.
        gl.shadowMap.needsUpdate = true
    }
}

// The screen's own pace: the shortest of the frames since this was asked for, of
// which there have to be a few.
const FRAMES_FOR_PACE = 6
function watchMuseumPace(cancelled) {
    let shortest = Infinity
    let frames = 0
    let last = null
    const enough = new Promise(resolve => {
        const next = now => {
            if (last !== null && now - last > 3) shortest = Math.min(shortest, now - last)
            last = now
            frames += 1
            if (frames >= FRAMES_FOR_PACE) resolve()
            if (!watching || cancelled()) return resolve()
            window.requestAnimationFrame(next)
        }
        window.requestAnimationFrame(next)
    })
    let watching = true
    return { async shortest() { await enough; watching = false; return shortest } }
}

// Draws the first view a few times at one sharpness, and at the most this
// screen can use, and settles for what leaves room in a frame.
async function chooseMuseumSharpness(gl, scene, camera, { pace, cancelled }) {
    const context = gl.getContext()
    if (context.isContextLost()) return
    const { width, height } = gl.getSize(new THREE.Vector2())
    const profile = museumResolutionProfile({ touchMode: false, width, height, devicePixelRatio: window.devicePixelRatio, deviceMemory: navigator.deviceMemory,
        firefox: isFirefoxBrowser(), windowsFirefox: isWindowsFirefoxBrowser() })
    const refresh = await pace.shortest()
    if (cancelled()) return
    const pixel = new Uint8Array(4)
    const finished = () => context.readPixels(0, 0, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel)
    const cost = dpr => {
        gl.setPixelRatio(dpr)
        // The first one makes the buffers.
        gl.render(scene, camera)
        gl.render(scene, camera)
        finished()
        // The quickest of several: whatever else the computer is doing can only
        // make a frame look dearer than it is.
        let best = Infinity
        for (let index = 0; index < 6; index += 1) {
            const started = performance.now()
            gl.render(scene, camera)
            finished()
            best = Math.min(best, performance.now() - started)
        }
        return best
    }
    const dpr = museumMeasuredDpr(profile, cost, refresh)
    gl.setPixelRatio(dpr)
    museumSharpness.choose(dpr, museumFrameBudget(refresh))
}

// Three updates world matrices even for invisible descendants. Closed rooms
// and the gallery on the other side of a portal can skip that entire walk.
function updateVisibleGroupMatrices(force) {
    if (this.visible) THREE.Group.prototype.updateMatrixWorld.call(this, force)
}

// Draws a closed room once into a single pixel, one new shader program per
// step (museumWarmDraw): all sixteen in one frame stood the gallery still for
// most of a second as a visitor set off. `step` returns true once it is done.
// `only` picks among its objects.
function createMuseumRoomWarmup(gl, scene, camera, room, only = () => true) {
    const interior = scene.getObjectByName(`museum-interior-${room.id}`)
    const objects = []
    interior?.traverse(object => {
        if ((object.isMesh || object.isPoints || object.isLine || object.isSprite) && only(object)) objects.push(object)
    })
    if (!objects.length) return { step: () => true, heavy: () => false, idle: () => false, cancel() {} }
    const warmCamera = camera.clone()
    const depth = Math.max(3.2, Math.min(room.depth * 0.48, room.depth - 1.4))
    warmCamera.position.set(room.innerX + room.side * depth, 2.45, room.centerZ)
    warmCamera.lookAt(room.outerX - room.side * 0.7, 2.35, room.centerZ)
    // (A few at a time: the shapes and pictures of forty go up in one frame, and hold it.)
    const draw = museumWarmDraw(scene, warmCamera, { gl, objects, objectsPerStep: 8 })
    return {
        cancel: draw.cancel,
        heavy: () => isHeavy(draw),
        idle: () => draw.drew === 0,
        // Runs just before the normal scene draw, which replaces the warmup pixel.
        step() {
            const { visible } = interior
            interior.visible = true
            try {
                return withoutShadows(gl, draw)
            } finally {
                interior.visible = visible
            }
        },
    }
}

// How near its door (metres) somebody on the move has to be for a room to be
// got ready regardless, and how long (seconds) a view must rest to stand still.
const WARM_ROOM_WITHIN = 13
// What of a frame may go into steps while they are waited for.
const HURRY_MS = 5
const STANDS_STILL = 0.25
// Lit by the lamps, which is what makes a shader dear, and never asked for yet.
const isUnbuilt = (gl, object) => object.isMesh && [object.material].flat().some(material => material?.isMeshStandardMaterial && !gl.properties.get(material).currentProgram)
// What a step of a warmup may keep the graphics side busy with: a new shader or a large picture.
const isHeavy = draw => draw.fresh > 0 || draw.sent
// The hall's shadow map stays as it is: a warmup's draws only sample it.
function withoutShadows(gl, draw) {
    const { autoUpdate, needsUpdate } = gl.shadowMap
    gl.shadowMap.autoUpdate = gl.shadowMap.needsUpdate = false
    try {
        return draw(gl)
    } finally {
        gl.shadowMap.autoUpdate = autoUpdate
        gl.shadowMap.needsUpdate = needsUpdate
    }
}

function usesTouchControls() {
    if (typeof window === 'undefined') return false
    return Boolean(window.matchMedia?.('(pointer: coarse)').matches)
        || (window.innerWidth < 900 && (navigator.maxTouchPoints || 0) > 0)
}

function preferLowPowerArtwork(touchMode = usesTouchControls()) {
    const deviceMemory = typeof navigator === 'undefined' ? 8 : Number(navigator.deviceMemory || 8)
    return touchMode || navigator.connection?.saveData || deviceMemory <= 4

}

function safeSessionPosition(layout) {
    try {
        const value = JSON.parse(tabStorage.getItem(SESSION_KEY))
        if (
            Number.isFinite(value?.x)
            && Number.isFinite(value?.z)
            && isMuseumPositionWalkable(layout, value.x, value.z)
        ) return value
    } catch {
        // A fresh spawn is preferable to blocking the gallery on corrupt local state.
    }
    return { x: layout.spawn[0], z: layout.spawn[2] }
}

function configureTexture(source, { color = false, repeat = [1, 1], offset = [0, 0] } = {}) {
    const texture = shareTextureImage(source)
    texture.wrapS = THREE.RepeatWrapping
    texture.wrapT = THREE.RepeatWrapping
    texture.repeat.set(...repeat)
    texture.offset.set(...offset)
    texture.anisotropy = 4
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
    return texture
}

function createBakedOcclusionTexture({
    size = 128,
    edgeWidth = 0.18,
    edgeStrength = 0.24,
    lowerStrength = 0.1,
    upperStrength = 0.025,
} = {}) {
    const values = new Uint8Array(size * size)
    const denominator = Math.max(1, size - 1)
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const u = x / denominator
            const v = y / denominator
            const edgeDistance = Math.min(u, 1 - u, v, 1 - v)
            const edgeRamp = THREE.MathUtils.smoothstep(edgeDistance, 0, edgeWidth)
            const edgeOcclusion = 1 - (edgeStrength * (1 - edgeRamp))
            const verticalOcclusion = 1
                - (lowerStrength * Math.pow(1 - v, 2.2))
                - (upperStrength * Math.pow(v, 3.2))
            values[(y * size) + x] = Math.round(255 * Math.max(0.42, edgeOcclusion * verticalOcclusion))
        }
    }
    const texture = new THREE.DataTexture(values, size, size, THREE.RedFormat, THREE.UnsignedByteType)
    texture.minFilter = THREE.LinearMipmapLinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.generateMipmaps = true
    // AO maps default to the secondary UV channel. Museum shell geometry
    // intentionally shares its authored primary UVs, so use channel zero for
    // this lightweight baked edge/corner grounding pass.
    texture.channel = 0
    texture.needsUpdate = true
    return texture
}

function useMuseumMaterials() {
    // Decode sources without also eagerly uploading their unused default
    // sampler variants. The renderer uploads the configured, shared repeat textures.
    const loadedTextures = useLoader(THREE.TextureLoader, MATERIAL_SOURCE_URLS)
    const sources = useMemo(() => Object.fromEntries(
        MATERIAL_SOURCE_ENTRIES.map(([name], index) => [name, loadedTextures[index]]),
    ), [loadedTextures])
    const materials = useMemo(() => {
        // A single generic edge vignette made every surface respond like the
        // same flat card. These compact authored profiles ground walls at the
        // baseboard, floor panels at their perimeter, and narrow joinery at
        // seams without adding runtime lights or shadow-map churn.
        const plasterOcclusion = createBakedOcclusionTexture({
            edgeWidth: 0.2,
            edgeStrength: 0.22,
            lowerStrength: 0.17,
            upperStrength: 0.04,
        })
        const floorOcclusion = createBakedOcclusionTexture({
            edgeWidth: 0.13,
            edgeStrength: 0.3,
            lowerStrength: 0.04,
            upperStrength: 0.04,
        })
        const joineryOcclusion = createBakedOcclusionTexture({
            edgeWidth: 0.08,
            edgeStrength: 0.34,
            lowerStrength: 0.08,
            upperStrength: 0.06,
        })
        const wallpaperOcclusion = createBakedOcclusionTexture({
            edgeWidth: 0.22,
            edgeStrength: 0.17,
            lowerStrength: 0.12,
            upperStrength: 0.03,
        })
        return ({
        // Device class for optional surface detail (polish/mottling noise).
        // Not a texture; disposal below skips it.
        surface: { detail: !preferLowPowerArtwork() },
        rugs: { map: createMuseumRugAtlas() },
        plaster: {
            normalMap: configureTexture(sources.plasterNormal, { repeat: [5, 3] }),
            roughnessMap: configureTexture(sources.plasterRoughness, { repeat: [5, 3] }),
            aoMap: plasterOcclusion,
        },
        floor: {
            map: configureTexture(sources.woodColor, { color: true, repeat: [1, 1] }),
            normalMap: configureTexture(sources.woodNormal, { repeat: [1, 1] }),
            roughnessMap: configureTexture(sources.woodRoughness, { repeat: [1, 1] }),
            aoMap: floorOcclusion,
        },
        joinery: {
            map: configureTexture(sources.joineryColor, { color: true }),
            normalMap: configureTexture(sources.joineryNormal),
            roughnessMap: configureTexture(sources.joineryRoughness),
            aoMap: joineryOcclusion,
        },
        wallpaper: {
            map: configureTexture(sources.wallpaperColor, { color: true }),
            normalMap: configureTexture(sources.fabricNormal),
            roughnessMap: configureTexture(sources.fabricRoughness),
            aoMap: wallpaperOcclusion,
        },
        brass: {
            roughnessMap: configureTexture(sources.brassRoughness, { repeat: [4, 4] }),
        },
        ceramic: {
            roughnessMap: configureTexture(sources.ceramicRoughness, { repeat: [3, 3] }),
        },
        fabric: {
            normalMap: configureTexture(sources.fabricNormal, { repeat: [12, 8] }),
            roughnessMap: configureTexture(sources.fabricRoughness, { repeat: [12, 8] }),
        },
    })
    }, [sources])

    useEffect(() => () => {
        const textures = new Set(Object.values(materials).flatMap(material => Object.values(material)))
        textures.forEach(texture => texture?.isTexture && texture.dispose())
    }, [materials])
    return materials
}

const PLAIN_PLASTER = new Map()
function PlasterMaterial({ materials, color = HALL_PAINT, side, roughness = 0.88, textured = true }) {
    // Untextured plaster (piers, arch stones, ceilings) is one shared
    // material per colour across every doorway and room.
    if (!textured && side === undefined && roughness === 0.88) {
        if (!PLAIN_PLASTER.has(color)) PLAIN_PLASTER.set(color, applyMuseumFinish(new THREE.MeshStandardMaterial({ color, emissive: '#8d6f59', emissiveIntensity: 0.055, roughness, aoMapIntensity: 0 }), 'plaster'))
        return <primitive object={PLAIN_PLASTER.get(color)} attach="material" />
    }
    return (
        <meshStandardMaterial
            {...(textured ? materials.plaster : {})}
            color={color}
            emissive="#8d6f59"
            emissiveIntensity={0.055}
            roughness={roughness}
            normalScale={textured ? [0.23, 0.23] : undefined}
            aoMapIntensity={textured ? 0.58 : 0}
            side={side}
            {...(textured ? plasterFinish(materials, false) : null)}
        />
    )
}

// Stable per device class: every wall covering / plaster surface shares one
// program per vertex-colour variant, exactly as before the finish existed.
// The album wings hang the same damask in other colours: how bright the crimson
// cloth is at a point is how bright the dye is (w: 0 leaves it crimson).
const DAMASK_DYES = { crimson: { value: new THREE.Vector4(1, 1, 1, 0) }, green: { value: new THREE.Vector4(0.12, 0.56, 0.36, 1) }, blue: { value: new THREE.Vector4(0.09, 0.25, 0.62, 1) },
    plum: { value: new THREE.Vector4(0.46, 0.13, 0.36, 1) }, teal: { value: new THREE.Vector4(0.06, 0.42, 0.48, 1) }, ochre: { value: new THREE.Vector4(0.78, 0.48, 0.11, 1) }, slate: { value: new THREE.Vector4(0.27, 0.41, 0.58, 1) }, midnight: { value: new THREE.Vector4(0.1, 0.12, 0.42, 1) } }
// A category room is a deeper, dimmer place than a wing: its cloth is dyed lighter to look the same.
const ROOM_DYES = Object.fromEntries(Object.entries(DAMASK_DYES).map(([name, { value }]) => [name, { value: new THREE.Vector4(value.x * 2, value.y * 2, value.z * 2, value.w) }]))
function applyDamaskDye(shader, dye = DAMASK_DYES.crimson) {
    shader.uniforms.damaskDye = dye
    shader.fragmentShader = `uniform vec4 damaskDye;\n${shader.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.r * damaskDye.rgb, damaskDye.w);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = mix(totalEmissiveRadiance, totalEmissiveRadiance.r * damaskDye.rgb, damaskDye.w);')}`
}
// What a surface is in the shader all of them share (museumOneSurface).
const inOneSurface = (oneSurface, compile) => Object.assign(compile, { oneSurface })
const SURFACE_FINISH_PROPS = {
    wallcovering: [false, true].map(detail => ({
        onBeforeCompile: inOneSurface({ surface: 'wallcovering', bounce: true, detail }, function (shader) {
            applyBakedBounceToEmission(shader)
            applyMuseumWallcoveringFinish(shader, { detail })
            applyDamaskDye(shader, this.userData?.damaskDye)
        }),
        customProgramCacheKey: () => `${MUSEUM_SURFACE_FINISH_KEYS.wallcovering[detail ? 'detail' : 'base']()}-dyed`,
    })),
    plaster: [false, true].map(detail => ({
        onBeforeCompile: inOneSurface({ surface: 'plaster', bounce: true, detail }, shader => {
            applyBakedBounceToEmission(shader)
            applyMuseumPlasterFinish(shader, { detail })
        }),
        customProgramCacheKey: MUSEUM_SURFACE_FINISH_KEYS.plaster[detail ? 'detail' : 'base'],
    })),
    plasterUnlit: [false, true].map(detail => ({
        onBeforeCompile: inOneSurface({ surface: 'plaster', detail }, shader => applyMuseumPlasterFinish(shader, { detail })),
        customProgramCacheKey: () => `${MUSEUM_SURFACE_FINISH_KEYS.plaster[detail ? 'detail' : 'base']()}-direct`,
    })),
}
const surfaceDetail = materials => Number(materials.surface?.detail !== false)
const wallcoveringFinish = materials => SURFACE_FINISH_PROPS.wallcovering[surfaceDetail(materials)]
const plasterFinish = (materials, bakedBounce = true) => (
    SURFACE_FINISH_PROPS[bakedBounce ? 'plaster' : 'plasterUnlit'][surfaceDetail(materials)]
)

const SKYLIGHT_POOL = Object.freeze({ MUSEUM_SKYLIGHT_POOL: '' })

function applyBakedBounceToEmission(shader) {
    // The skylight's pool is baked as a strength (skylightPool, 0 where there
    // is none) and coloured live by the time of day: one shared uniform.
    shader.uniforms.museumSkylightPool = MUSEUM_SKY_UNIFORMS.skylightPool
    // Floors and papered walls with painted light have the define and the strength
    // whether or not there is a skylight: the hall's and the rooms' are one shader each.
    shader.vertexShader = `#ifdef MUSEUM_SKYLIGHT_POOL
        attribute float skylightPool;
        uniform vec3 museumSkylightPool;
    #endif
    ${shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
        #if defined(MUSEUM_SKYLIGHT_POOL) && (defined(USE_COLOR) || defined(USE_COLOR_ALPHA))
            vColor.rgb += skylightPool * museumSkylightPool;
        #endif`)}`
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
            totalEmissiveRadiance *= vColor.rgb;
        #endif
    `)
}

const WALLPAPER_TINTS = new Map()
function wallpaperTint(color) {
    if (!WALLPAPER_TINTS.has(color)) WALLPAPER_TINTS.set(color, new THREE.Color(color).multiplyScalar(2.8))
    return WALLPAPER_TINTS.get(color)
}

// An occlusion picture without any, for cloth that has its shade painted in: the same shader.
const UNSHADED = (() => {
    const texture = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType)
    texture.channel = 0
    texture.needsUpdate = true
    return texture
})()
function WallpaperMaterial({ materials, width, height, centerZ = 0, color = '#d8c8b4', side = THREE.FrontSide, shapeUv = false, phase = 0, reverseU = false, vertexColors = false, dye = null, dyes = DAMASK_DYES, tiled = false }) {
    const surfaceMaps = useMemo(() => {
        // (`tiled`: the geometry counts its own tiles of damask, so one set of pictures does for any length of wall.)
        const weaves = WALLPAPER_TILE_SIZE / MUSEUM_MATERIAL_TILE_METERS.fabric
        const transform = tiled ? { repeat: [weaves, weaves], offset: [0, 0] } : museumSurfaceTextureTransform({ width, height, center: centerZ, shapeUv, reverseU, phase, tileSize: MUSEUM_MATERIAL_TILE_METERS.fabric })
        return {
            normalMap: configureTexture(materials.wallpaper.normalMap, transform),
            roughnessMap: configureTexture(materials.wallpaper.roughnessMap, transform),
        }
    }, [materials.wallpaper, width, height, centerZ, shapeUv, reverseU, phase, tiled])
    useEffect(() => () => Object.values(surfaceMaps).forEach(texture => texture.dispose()), [surfaceMaps])
    const map = useMemo(() => {
        const next = shareTextureImage(materials.wallpaper.map)
        next.wrapS = THREE.RepeatWrapping
        next.wrapT = THREE.RepeatWrapping
        if (tiled) next.repeat.set(1, 1)
        else if (shapeUv) {
            next.repeat.set(1 / WALLPAPER_TILE_SIZE, 1 / WALLPAPER_TILE_SIZE)
            next.offset.set((centerZ / WALLPAPER_TILE_SIZE) + phase, phase * 0.37)
        } else {
            const horizontalRepeat = Math.max(0.35, width / WALLPAPER_TILE_SIZE)
            next.repeat.set(reverseU ? -horizontalRepeat : horizontalRepeat, Math.max(0.35, height / WALLPAPER_TILE_SIZE))
            next.offset.set((
                (reverseU ? centerZ + (width / 2) : centerZ - (width / 2))
                / WALLPAPER_TILE_SIZE
            ) + phase, phase * 0.37)
        }
        next.colorSpace = THREE.SRGBColorSpace
        next.anisotropy = 4
        return next
    }, [centerZ, height, materials.wallpaper.map, phase, reverseU, shapeUv, tiled, width])

    useEffect(() => () => map.dispose(), [map])

    return (
        <meshPhysicalMaterial
            map={map}
            {...surfaceMaps}
            normalScale={[0.25, 0.25]}
            aoMap={tiled ? UNSHADED : materials.wallpaper.aoMap}
            aoMapIntensity={0.46}
            // The oxblood damask is a dark cloth: lit as painted, everything
            // away from a lamp fell to black and its pattern with it.
            color={wallpaperTint(color)}
            emissiveMap={map}
            emissive="#d6a27b"
            emissiveIntensity={2.1}
            roughness={0.78}
            metalness={0}
            // Silk damask: the cloth lights up where it is seen edge-on, down
            // the length of a wall.
            sheen={0.55}
            sheenColor="#a8323f"
            sheenRoughness={0.5}
            side={side}
            vertexColors={vertexColors}
            defines={vertexColors ? SKYLIGHT_POOL : undefined}
            userData-damaskDye={dyes[dye ?? 'crimson']}
            {...wallcoveringFinish(materials)}
        />
    )
}

function BakedWallpaperSurface({
    materials,
    position,
    rotation,
    width,
    height,
    centerZ = 0,
    color,
    phase = 0,
    reverseU = false,
    fixtures = EMPTY_FIXTURES,
    skylights = EMPTY_FIXTURES,
    dye = null,
}) {
    const [worldX, worldY, worldZ] = position
    const wallRotationY = rotation?.[1] || 0
    const geometry = useMemo(() => {
        const horizontalSegments = Math.max(12, Math.min(46, Math.ceil(width / 0.9)))
        const verticalSegments = 12
        const wall = new THREE.PlaneGeometry(width, height, horizontalSegments, verticalSegments)
        const colors = new Float32Array(wall.attributes.position.count * 3)
        const pool = new Float32Array(wall.attributes.position.count)
        const vertex = { x: 0, y: 0 }
        const corners = wall.attributes.position.array
        for (let index = 0; index < wall.attributes.position.count; index += 1) {
            vertex.x = corners[index * 3]
            vertex.y = corners[index * 3 + 1]
            const irradiance = sampleBakedWallIrradiance({
                horizontal: vertex.x,
                vertical: vertex.y,
                width,
                height,
                mode: 'room',
                phase,
                fixtures,
            })
            if (skylights.length) pool[index] = sampleMuseumSkylightPool({
                skylights,
                x: worldX + vertex.x * Math.cos(wallRotationY),
                y: worldY + vertex.y,
                z: worldZ - vertex.x * Math.sin(wallRotationY),
            })
            colors[(index * 3)] = irradiance[0]
            colors[(index * 3) + 1] = irradiance[1]
            colors[(index * 3) + 2] = irradiance[2]
        }
        wall.setAttribute('color', new THREE.BufferAttribute(colors, 3))
        wall.setAttribute('skylightPool', new THREE.BufferAttribute(pool, 1))
        return wall
    }, [fixtures, height, phase, skylights, wallRotationY, width, worldX, worldY, worldZ])

    useEffect(() => () => geometry.dispose(), [geometry])

    return (
        <mesh receiveShadow position={position} rotation={rotation} geometry={geometry}>
            <WallpaperMaterial
                materials={materials}
                width={width}
                height={height}
                centerZ={centerZ}
                color={color}
                phase={phase}
                reverseU={reverseU}
                vertexColors
                dye={dye}
                dyes={ROOM_DYES}
            />
        </mesh>
    )
}

// The hall's papered walls and the plaster behind them (museumHallWalls), one draw each.
function HallWalls({ layout, materials, sconces }) {
    const stretches = useMemo(() => museumHallStretches(layout), [layout])
    const damask = useMemo(() => createMuseumHallDamask({ stretches, sconces, tile: WALLPAPER_TILE_SIZE, reach: museumPlainDoorReach(), end: {
        width: (MUSEUM_DIMENSIONS.hallHalfWidth * 2) - 0.28, height: MUSEUM_DIMENSIONS.hallHeight - 0.26, z: layout.hallBackZ + 0.135, fixtures: HALL_END_FIXTURES, tint: HALL_END_TINT,
    } }), [layout.hallBackZ, sconces, stretches])
    const plaster = useMemo(() => createMuseumHallPlaster(stretches, layout.hallBackZ), [layout.hallBackZ, stretches])
    useEffect(() => () => { damask.geometry.dispose(); plaster.dispose() }, [damask, plaster])
    useFrame(({ camera }) => {
        MUSEUM_HALL_SIGHT.look(camera)
        damask.show(camera.position, false, MUSEUM_HALL_SIGHT)
    })
    return <>
        <mesh name="museum-hall-damask" geometry={damask.geometry} receiveShadow>
            <WallpaperMaterial materials={materials} width={1} height={1} tiled vertexColors />
        </mesh>
        <mesh name="museum-hall-plaster" geometry={plaster}>
            <PlasterMaterial materials={materials} color={HALL_PAINT} textured={false} />
        </mesh>
    </>
}

function CeilingMaterial({ materials, hallLength }) {
    const ceilingMaps = useMemo(() => Object.fromEntries(
        Object.entries(materials.plaster).filter(([name]) => name === 'normalMap' || name === 'roughnessMap').map(([name, source]) => [name, configureTexture(source, {
            color: name === 'map',
            repeat: [3.5, Math.max(2, hallLength / 5.5)],
        })]),
    ), [hallLength, materials.plaster])
    useEffect(() => () => Object.values(ceilingMaps).forEach(texture => texture.dispose()), [ceilingMaps])
    return (
        <meshStandardMaterial
            {...ceilingMaps}
            normalScale={[0.09, 0.09]}
            color="#d4c8b4"
            emissive="#a38d71"
            emissiveIntensity={0.065}
            vertexColors
            {...plasterFinish(materials)}
            roughness={0.93}
            side={THREE.DoubleSide}
        />
    )
}

// Waxed oak only glints softly and warmly: at full strength the rough base
// layer's and the clearcoat's grazing Fresnel caught the key light and washed
// far parquet pale grey (looking down the hall toward the lobby). Polished stone keeps its full sheen.
const PARQUET_WOOD_SHEEN = /* glsl */`#include <lights_physical_fragment>
    if (!pqStone) {
        material.specularColor *= vec3(0.2, 0.16, 0.12);
        material.specularF90 *= 0.15;
        #ifdef USE_CLEARCOAT
            material.clearcoat *= 0.35;
        #endif
    }`

function FloorMaterial({
    materials,
    color = '#a18a73',
    vertexColors = false,
    width = 1,
    depth = 1,
    centerX = 0,
    centerZ = 0,
    pattern = 'field',
    inset = MUSEUM_PARQUET.inset.wing,
    stone = null,
    lamps = null,
}) {
    const floorMaps = useMemo(() => {
        const transform = museumFloorTextureTransform({ width, depth, centerX, centerZ })
        return Object.fromEntries(['map', 'normalMap', 'roughnessMap'].map(name => [
            name, configureTexture(materials.floor[name], { ...transform, color: name === 'map' }),
        ]))
    }, [materials.floor, width, depth, centerX, centerZ])
    useEffect(() => () => Object.values(floorMaps).forEach(texture => texture.dispose()), [floorMaps])
    // One stable uniform object per floor; every floor shares the program.
    const parquet = useMemo(() => {
        const uniforms = createMuseumParquetUniforms()
        const detail = materials.surface?.detail !== false
        return {
            uniforms,
            key: () => `${(detail ? MUSEUM_PARQUET_KEYS.detail : MUSEUM_PARQUET_KEYS.base)()}-sheen`,
            onBeforeCompile: inOneSurface({ surface: 'parquet', bounce: true, detail }, shader => {
                applyBakedBounceToEmission(shader)
                applyMuseumParquetFloor(shader, uniforms, { detail, lampGain: MUSEUM_SKY_UNIFORMS.lampGain })
                shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', PARQUET_WOOD_SHEEN)
            }),
        }
    }, [materials.surface])
    const stoneStart = stone?.[0]
    const stoneEnd = stone?.[1]
    useMemo(() => setMuseumParquetUniforms(parquet.uniforms, {
        width,
        depth,
        inset,
        fieldStart: pattern === 'threshold' ? 0 : MUSEUM_PARQUET.fieldStart,
        stone: Number.isFinite(stoneStart) && Number.isFinite(stoneEnd) ? [stoneStart, stoneEnd] : null,
        lamps,
    }), [depth, inset, lamps, parquet, pattern, stoneEnd, stoneStart, width])
    return (
        <meshPhysicalMaterial
            {...materials.floor}
            {...floorMaps}
            normalScale={[0.26, 0.26]}
            color={color}
            emissive="#5a3c28"
            emissiveIntensity={0.12}
            metalness={0}
            roughness={0.96}
            aoMapIntensity={0.5}
            // Waxed boards and honed stone: a clear polish over the grain.
            clearcoat={0.55}
            clearcoatRoughness={0.24}
            vertexColors={vertexColors}
            defines={vertexColors ? SKYLIGHT_POOL : undefined}
            onBeforeCompile={parquet.onBeforeCompile}
            customProgramCacheKey={parquet.key}
        />
    )
}

function BakedIrradianceFloor({
    position,
    size,
    materials,
    color = '#94704f',
    mode = 'room',
    fixtures = EMPTY_FIXTURES,
    occluders = EMPTY_FIXTURES,
    skylights = EMPTY_FIXTURES,
    lamps = null,
}) {
    const [width, depth] = size
    const [worldX, worldY, worldZ] = position
    const geometry = useMemo(() => {
        const { positions, normals, uvs, colors, indices } = buildBakedFloorGrid({
            tolerance: museumTouch() ? 0.03 : 0.018,
            width,
            depth,
            mode,
            fixtures,
            occluders,
        })
        const pool = new Float32Array(positions.length / 3)
        for (let index = 0; skylights.length && index < positions.length; index += 3) {
            pool[index / 3] = sampleMuseumSkylightPool({
                skylights, x: worldX + positions[index], y: worldY + positions[index + 1], z: worldZ + positions[index + 2],
            })
        }
        const floor = new THREE.BufferGeometry()
        floor.setAttribute('skylightPool', new THREE.Float32BufferAttribute(pool, 1))
        floor.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        floor.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
        floor.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
        floor.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
        floor.setIndex(indices)
        boundGeometry(floor)
        return floor
    }, [depth, fixtures, mode, occluders, skylights, width, worldX, worldY, worldZ])

    useEffect(() => () => geometry.dispose(), [geometry])
    // A floor longer than anyone can see is drawn only as far as that.
    const axis = depth >= width ? 2 : 0
    const stretch = useMemo(() => (Math.max(width, depth) > 60 ? museumStretch(geometry, axis) : null), [axis, depth, geometry, width])
    useFrame(({ camera }) => {
        if (!stretch) return
        const { along, reach } = museumDuskReach(camera, axis, axis ? worldX : worldZ, Math.min(width, depth) / 2)
        stretch(along - (axis ? worldZ : worldX), reach)
    })

    return (
        <mesh position={position} geometry={geometry} receiveShadow>
            <FloorMaterial
                materials={materials}
                color={color}
                vertexColors
                width={width}
                depth={depth}
                centerX={position[0]}
                centerZ={position[2]}
                inset={mode === 'hall' ? MUSEUM_PARQUET.inset.hall : MUSEUM_PARQUET.inset.room}
                stone={mode === 'hall' ? LOBBY_STONE_SPAN : null}
                lamps={lamps}
            />
        </mesh>
    )
}

function bakedFloorOccluder(item, originX, originZ, strength = 0.1) {
    const [width = 1, , depth = 1] = item?.size || []
    return {
        across: Number(((item?.position?.[0] || 0) - originX).toFixed(3)),
        along: Number(((item?.position?.[2] || 0) - originZ).toFixed(3)),
        radiusX: Number(Math.max(0.28, width * 0.5).toFixed(3)),
        radiusZ: Number(Math.max(0.28, depth * 0.5).toFixed(3)),
        // sampleBakedFloorIrradiance turns world offsets by +rotationY; Three
        // turns a prop's local axes by -rotationY into the world, so pass the
        // opposite angle to keep a turned easel's shadow under the easel.
        rotationY: Number((-(item?.rotationY || 0)).toFixed(4)),
        strength,
    }
}

function WoodMaterial({ materials, color = '#bba18b', roughness = 0.95 }) {
    return (
        <meshStandardMaterial
            {...materials.joinery}
            normalScale={[0.2, 0.2]}
            color={color}
            roughness={roughness}
            aoMapIntensity={0.46}
        />
    )
}

function getLabelTexture(title, subtitle = '', { width = 1024, height = 256, dark = true, photoPlaque = false } = {}) {
    const key = `${dark ? 'dark' : 'light'}:${width}:${height}:${title}:${subtitle}`
    const cached = !photoPlaque && labelTextureCache.get(key)
    if (cached) return cached

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (photoPlaque) drawMuseumPlaque(context, { title }, 0, 0, width, height)
    else drawMuseumSign(context, title, subtitle, width, height, dark)
    const next = new THREE.CanvasTexture(canvas)
    next.colorSpace = THREE.SRGBColorSpace
    // Museum labels are seen at steep angles and at several distances. One
    // cached mip chain prevents the sparkling, illegible text produced by a
    // single linear level while remaining negligible beside cover imagery.
    next.generateMipmaps = true
    next.minFilter = THREE.LinearMipmapLinearFilter
    next.magFilter = THREE.LinearFilter
    next.anisotropy = 2
    next.needsUpdate = true
    if (!photoPlaque) labelTextureCache.set(key, next)
    return next
}

function useLabelTexture(title, subtitle = '', options = {}) {
    const { width = 1024, height = 256, dark = true, photoPlaque = false } = options
    const texture = useMemo(
        () => getLabelTexture(title, subtitle, { width, height, dark, photoPlaque }),
        [dark, height, subtitle, title, width, photoPlaque],
    )
    useEffect(() => () => { if (photoPlaque) texture.dispose() }, [texture, photoPlaque])
    return texture
}

function createRoomPlaqueBatch(paintings) {
    const columns = Math.min(4, Math.max(1, paintings.length))
    const rows = Math.max(1, Math.ceil(paintings.length / columns))
    // Plaques occupy only a few hundred screen pixels even at interaction
    // distance. A compact atlas avoids allocating and uploading several large
    // canvases synchronously during Firefox's first scene commit while keeping
    // the title, date line and caption above their displayed resolution.
    // Tiles match the physical plaque's proportions so lettering is not stretched.
    const tileWidth = 448
    const tileHeight = Math.round(tileWidth * MUSEUM_PLAQUE.size[1] / MUSEUM_PLAQUE.size[0])
    const canvas = document.createElement('canvas')
    canvas.width = columns * tileWidth
    canvas.height = rows * tileHeight
    const context = canvas.getContext('2d')
    const parent = new THREE.Matrix4()
    // Keep the caption centered beneath the physical frame. Side-mounted
    // plaques inherited each painting's rotation and crossed the mat at
    // oblique viewing angles.
    const local = new THREE.Matrix4().makeTranslation(0, MUSEUM_ARTWORK_SURFACES.plaqueY, MUSEUM_ARTWORK_SURFACES.plaque)
    const rotation = new THREE.Quaternion()
    const position = new THREE.Vector3()
    const scale = new THREE.Vector3()
    const geometries = paintings.map((painting, index) => {
        const column = index % columns
        const row = Math.floor(index / columns)
        drawMuseumPlaque(context, museumPlaqueLines(painting.album), column * tileWidth, row * tileHeight, tileWidth, tileHeight)

        const geometry = new THREE.PlaneGeometry(...MUSEUM_PLAQUE.size)
        const uv = geometry.getAttribute('uv')
        for (let vertex = 0; vertex < uv.count; vertex += 1) {
            uv.setXY(
                vertex,
                (column + uv.getX(vertex)) / columns,
                ((rows - row - 1) + uv.getY(vertex)) / rows,
            )
        }
        uv.needsUpdate = true
        rotation.setFromEuler(new THREE.Euler(0, painting.rotationY, 0))
        scale.set(...(painting.scale || [1, 1, 1]))
        parent.compose(position.set(...painting.position), rotation, scale)
        geometry.applyMatrix4(parent.multiply(local))
        return geometry
    })
    const geometry = mergeGeometries(geometries, false)
    geometries.forEach(item => item.dispose())
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.generateMipmaps = true
    texture.minFilter = THREE.LinearMipmapLinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.anisotropy = 3
    texture.needsUpdate = true
    return { geometry, texture }
}

function RoomPlaqueBatch({ paintings }) {
    const batch = useMemo(() => (
        paintings.length ? createRoomPlaqueBatch(paintings) : null
    ), [paintings])
    useEffect(() => () => {
        batch?.geometry.dispose()
        batch?.texture.dispose()
    }, [batch])
    if (!batch) return null
    return (
        <mesh geometry={batch.geometry}>
            <meshBasicMaterial map={batch.texture} toneMapped={false} />
        </mesh>
    )
}

function museumPlaceholderColor(value, index = 0) {
    let hash = 2166136261
    for (const character of String(value || 'photograph')) {
        hash ^= character.charCodeAt(0)
        hash = Math.imul(hash, 16777619)
    }
    const palette = ['#8f7668', '#71858a', '#82758d', '#78866e', '#96736e', '#747889']
    return new THREE.Color(palette[Math.abs(hash + index) % palette.length])
}

function drawMuseumArtworkPlaceholder(context, painting, x, y, width, height, index) {
    const blurhash = painting?.album?.coverBlurhash
    if (blurhash) {
        try {
            // A 12 × 8 decode is enough for a deliberately soft continuity
            // layer. It keeps even archive-scale rooms cheap to prepare while
            // preserving each photograph's real palette and composition.
            const sampleWidth = 12
            const sampleHeight = 8
            const pixels = decodeBlurhash(blurhash, sampleWidth, sampleHeight, 0.85)
            const sample = document.createElement('canvas')
            sample.width = sampleWidth
            sample.height = sampleHeight
            sample.getContext('2d')?.putImageData(
                new ImageData(new Uint8ClampedArray(pixels), sampleWidth, sampleHeight),
                0,
                0,
            )
            context.imageSmoothingEnabled = true
            context.imageSmoothingQuality = 'low'
            context.drawImage(sample, x, y, width, height)
            context.fillStyle = 'rgba(238, 226, 210, 0.12)'
            context.fillRect(x, y, width, height)
            return
        } catch {
            // Malformed legacy hashes fall through to the deterministic wash.
        }
    }
    const base = museumPlaceholderColor(
        `${painting?.album?.category || ''}:${painting?.album?.title || painting?.id || index}`,
        index,
    )
    const start = `#${base.clone().offsetHSL(-0.025, 0.02, 0.12).getHexString()}`
    const end = `#${base.clone().offsetHSL(0.025, -0.03, -0.1).getHexString()}`
    const gradient = context.createLinearGradient(x, y, x + width, y + height)
    gradient.addColorStop(0, start)
    gradient.addColorStop(1, end)
    context.fillStyle = gradient
    context.fillRect(x, y, width, height)
}

function createRoomPlaceholderBatch(paintings) {
    const columns = Math.min(8, Math.max(1, Math.ceil(Math.sqrt(paintings.length * 1.5))))
    const rows = Math.max(1, Math.ceil(paintings.length / columns))
    const tileWidth = 96
    const tileHeight = 64
    const canvas = document.createElement('canvas')
    canvas.width = columns * tileWidth
    canvas.height = rows * tileHeight
    const context = canvas.getContext('2d')
    const parent = new THREE.Matrix4()
    // The inner frame lip ends at 0.1765. The old placeholder at 0.158
    // was inside that solid slab, so visitors saw a blank frame while loading.
    const local = new THREE.Matrix4().makeTranslation(0, 0, MUSEUM_ARTWORK_SURFACES.placeholder)
    const world = new THREE.Matrix4()
    const rotation = new THREE.Quaternion()
    const position = new THREE.Vector3()
    const scale = new THREE.Vector3()
    const geometries = paintings.map((painting, index) => {
        const column = index % columns
        const row = Math.floor(index / columns)
        drawMuseumArtworkPlaceholder(
            context,
            painting,
            column * tileWidth,
            row * tileHeight,
            tileWidth,
            tileHeight,
            index,
        )
        const geometry = new THREE.PlaneGeometry(2.66, 1.76)
        const uv = geometry.getAttribute('uv')
        for (let vertex = 0; vertex < uv.count; vertex += 1) {
            uv.setXY(
                vertex,
                (column + uv.getX(vertex)) / columns,
                ((rows - row - 1) + uv.getY(vertex)) / rows,
            )
        }
        uv.needsUpdate = true
        rotation.setFromEuler(new THREE.Euler(0, painting.rotationY, 0))
        scale.set(...(painting.scale || [1, 1, 1]))
        parent.compose(position.set(...painting.position), rotation, scale)
        world.multiplyMatrices(parent, local)
        geometry.applyMatrix4(world)
        return geometry
    })
    const geometry = mergeGeometries(geometries, false)
    geometries.forEach(item => item.dispose())
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.generateMipmaps = false
    texture.minFilter = THREE.LinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.anisotropy = 1
    texture.needsUpdate = true
    return { geometry, texture }
}

function RoomPlaceholderBatch({ paintings, visible = true }) {
    const batch = useMemo(() => (
        paintings.length ? createRoomPlaceholderBatch(paintings) : null
    ), [paintings])
    useEffect(() => () => {
        batch?.geometry.dispose()
        batch?.texture.dispose()
    }, [batch])
    if (!batch) return null
    return (
        <mesh geometry={batch.geometry} renderOrder={2} visible={visible}>
            <meshBasicMaterial map={batch.texture} toneMapped={false} />
        </mesh>
    )
}

function LabelPlane({ title, subtitle, position, rotation = [0, 0, 0], size = [3, 0.75], renderOrder = 0, depthTest = true, photoPlaque = false }) {
    const labelWidth = photoPlaque ? 640 : 1024
    const physicalAspect = Math.max(1, size[0] / Math.max(0.01, size[1]))
    const labelHeight = Math.max(160, Math.min(512, Math.round(labelWidth / physicalAspect)))
    const texture = useLabelTexture(title, subtitle, { width: labelWidth, height: labelHeight, photoPlaque })
    return (
        <mesh position={position} rotation={rotation} renderOrder={renderOrder}>
            <planeGeometry args={size} />
            <meshBasicMaterial map={texture} toneMapped={false} side={THREE.DoubleSide} depthTest={depthTest} />
        </mesh>
    )
}

const SIGN_FRAME_MATERIALS = new WeakMap()
const signFrameMaterial = brass => {
    if (!SIGN_FRAME_MATERIALS.has(brass)) {
        SIGN_FRAME_MATERIALS.set(brass, new THREE.MeshPhysicalMaterial({ ...brass, color: '#ffffff', vertexColors: true, metalness: 0.66, roughness: 0.34, clearcoat: 0.24 }))
    }
    return SIGN_FRAME_MATERIALS.get(brass)
}

function CategoryDoorSign({ room, side, centerZ, materials }) {
    const pose = museumDoorAssemblyPose(side, centerZ)
    // The back face touches the spandrel; every visible layer belongs to the
    // same shallow assembly, including when viewed from directly underneath.
    return (
        <group position={pose.sign} rotation={[0, pose.rotationY, 0]}>
            <mesh geometry={SIGN_BOARD.board} position={[0, 0, -0.19]} material={ARCH_MATERIALS.signBoard} castShadow />
            <DistantCloth near={SIGN_BOARD.bead} far={PLAIN_SIGN_BEAD} position={[0, 0, -0.19]} material={ARCH_MATERIALS.ornament} />
            {/* Moulded gilt frame with carved corner shells, shared by every sign. */}
            <mesh geometry={SIGN_FRAME_GEOMETRY} material={signFrameMaterial(materials.brass)} castShadow receiveShadow />
            {/* (The dark field behind the name is one of the hall's mouldings.) */}
            <LabelPlane
                title={room.name}
                subtitle={`${room.albums.length} ${room.albums.length === 1 ? 'album' : 'albums'}`}
                position={[0, 0, 0.081]}
                size={[2.88, 0.66]}
            />
        </group>
    )
}

function useUnavailableArtworkTexture(title, enabled) {
    const texture = useMemo(() => {
        if (!enabled || typeof document === 'undefined') return null
        const canvas = document.createElement('canvas')
        canvas.width = 512
        canvas.height = 320
        const context = canvas.getContext('2d')
        const gradient = context.createLinearGradient(0, 0, 512, 320)
        gradient.addColorStop(0, '#29231f')
        gradient.addColorStop(1, '#14110f')
        context.fillStyle = gradient
        context.fillRect(0, 0, 512, 320)
        context.strokeStyle = '#9b7747'
        context.lineWidth = 5
        context.strokeRect(18, 18, 476, 284)
        context.fillStyle = '#eee5d7'
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.font = '500 34px Georgia, serif'
        context.fillText(title, 256, 145, 420)
        context.fillStyle = '#a9957e'
        context.font = '500 18px Helvetica, Arial, sans-serif'
        context.fillText('PREVIEW UNAVAILABLE', 256, 196, 420)
        const next = new THREE.CanvasTexture(canvas)
        next.colorSpace = THREE.SRGBColorSpace
        next.generateMipmaps = false
        next.minFilter = THREE.LinearFilter
        next.magFilter = THREE.LinearFilter
        next.needsUpdate = true
        return next
    }, [enabled, title])
    useEffect(() => () => texture?.dispose(), [texture])
    return texture
}

async function optimizedCoverUrls(album, targetWidth = 960) {
    const canonicalCover = albumCoverUrl(album)
    const albumKey = [album.albumId, album.coverThumbnailUrl, album.coverThumbKey, album.coverImageUrl].join('|')
    let candidates = coverPreviewCandidateCache.get(albumKey)
    if (!candidates) {
        candidates = new Promise((resolve) => {
            let settled = false
            let timeout = 0
            const finish = (value) => {
                if (settled) return
                settled = true
                window.clearTimeout(timeout)
                resolve(value)
            }
            // Preview-manifest discovery is an optimization, never a reason to
            // strand one of the two cover-loading slots. Fall back to the
            // canonical/thumbnail URLs if an intermediary request stops settling.
            timeout = window.setTimeout(() => finish(''), 900)
            try {
                Promise.resolve(albumCoverPreviewSrcSet(album)).then(finish, () => finish(''))
            } catch {
                finish('')
            }
        })
            .then(srcSet => srcSet
                .split(',')
                .map((candidate) => {
                    const [url, widthToken = ''] = candidate.trim().split(/\s+/)
                    return { url, width: Number.parseInt(widthToken, 10) || 0 }
                })
                .filter(candidate => candidate.url))
        coverPreviewCandidateCache.set(albumKey, candidates)
    }
    const previews = [...await candidates]
        .sort((left, right) => (
            Math.abs(left.width - targetWidth) - Math.abs(right.width - targetWidth)
            || right.width - left.width
        ))
    const generatedPreviews = (targetWidth <= BASE_COVER_WIDTH ? previews.slice(0, 1) : previews)
        .map(candidate => candidate.url)
    return [...new Set((targetWidth <= BASE_COVER_WIDTH ? [
        // Decode the smallest generated preview for the first view.
        // Legacy thumbnails remain the guaranteed fallback when a generated
        // preview is unavailable.
        ...generatedPreviews,
        canonicalCover,
        album.coverThumbnailUrl,
        album.coverImageUrl,
    ] : [
        ...generatedPreviews,
        album.coverImageUrl,
        canonicalCover,
        album.coverThumbnailUrl,
    ]).filter(Boolean))]
}

function runCoverLoadQueue() {
    if (coverLoadQueue.length === 0) return
    // Browsers suspend animation and decoder work while a tab is backgrounded.
    // Leave queued work intact and let the visibility lifecycle restart it;
    // repeatedly arming timers here was both wasteful and prone to a stranded
    // "scheduled" flag after a long alt-tab.
    if (coverPipelinePaused || !museumDocumentIsVisible()) return
    // Foreground artwork can stream during a walk. Background jobs yield to input.
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const oldestWait = coverLoadQueue.reduce(
        (longest, job) => Math.max(longest, now - (job.enqueuedAt || now)),
        0,
    )
    const interactionBusy = museumInteractionIsBusy()
    const inputPending = Boolean(navigator.scheduling?.isInputPending?.())
    const canLoad = job => museumCoverLoadAllowed({
        width: job.targetWidth,
        priority: job.priority,
        interactionBusy,
        inputPending,
    })
    const hasInteractionSafeWork = coverLoadQueue.some(canLoad)
    if (
        (inputPending || interactionBusy)
        && oldestWait < 850
        && !(interactionBusy && hasInteractionSafeWork)
    ) {
        scheduleCoverLoadWake(72)
        return
    }
    if (inputPending || (interactionBusy && !hasInteractionSafeWork)) {
        scheduleCoverLoadWake(72)
        return
    }
    while (activeCoverLoads < coverLoadConcurrency() && coverLoadQueue.length > 0) {
        // The room the visitor most recently approached should not sit behind
        // stale work left over from the previous end of the hall.
        // Detail work for the room being entered outranks background previews.
        // Within the same tier, preserve scene order so the first visible rooms
        // are never starved behind the far end of the museum.
        coverLoadQueue.sort((left, right) => right.priority - left.priority || left.sequence - right.sequence)
        const eligibleIndex = coverLoadQueue.findIndex(canLoad)
        if (eligibleIndex < 0) {
            scheduleCoverLoadWake(72)
            break
        }
        const [job] = coverLoadQueue.splice(eligibleIndex, 1)
        if (!job || job.settled) continue
        job.active = true
        activeCoverLoads += 1
        activeCoverLoadJobs.add(job)
        const attempt = job.attempt + 1
        job.attempt = attempt
        const controller = new AbortController()
        job.controller = controller
        const completeAttempt = (fulfilled, value) => {
            if (job.settled || job.attempt !== attempt) return
            settleCoverLoadJob(job, fulfilled, value)
        }
        // GPU uploads have their own frame budget. Only a tiny network-start
        // stagger is needed here; long per-image timers delayed entire rooms.
        job.startTimer = window.setTimeout(() => {
            job.startTimer = 0
            if (job.settled || job.attempt !== attempt || controller.signal.aborted) return
            Promise.resolve()
                .then(() => job.task(controller.signal))
                .then(
                    value => completeAttempt(true, value),
                    cause => completeAttempt(false, cause),
                )
        }, activeCoverLoads > 1 ? 12 : 0)
    }
}

function enqueueCoverLoad(task, priority = 0, targetWidth = 0) {
    let queuedJob = null
    const request = new Promise((resolve, reject) => {
        queuedJob = {
            task,
            resolve,
            reject,
            priority,
            targetWidth,
            sequence: coverLoadSequence++,
            enqueuedAt: typeof performance !== 'undefined' ? performance.now() : Date.now(),
            controller: null,
            attempt: 0,
            active: false,
            settled: false,
            startTimer: 0,
        }
        coverLoadQueue.push(queuedJob)
        runCoverLoadQueue()
    })
    request.museumCoverLoadJob = queuedJob
    return request
}

function museumCoverCropRect(sourceWidth, sourceHeight) {
    const width = Math.max(1, Number(sourceWidth) || 1)
    const height = Math.max(1, Number(sourceHeight) || 1)
    const sourceAspect = width / height
    if (sourceAspect > COVER_FRAME_ASPECT) {
        const cropWidth = height * COVER_FRAME_ASPECT
        return {
            x: (width - cropWidth) / 2,
            y: 0,
            width: cropWidth,
            height,
        }
    }
    const cropHeight = width / COVER_FRAME_ASPECT
    return {
        x: 0,
        y: (height - cropHeight) / 2,
        width,
        height: cropHeight,
    }
}

function loadHtmlImage(url, highPriority = false, targetWidth = 0, signal, fit = false) {
    return new Promise((resolve, reject) => {
        const image = new Image()
        let settled = false
        let cancelProcessing = () => {}
        const cleanup = () => {
            window.clearTimeout(timeout)
            cancelProcessing()
            signal?.removeEventListener('abort', handleAbort)
            image.onload = null
            image.onerror = null
        }
        const finish = (fulfilled, value) => {
            if (settled) return
            settled = true
            cleanup()
            if (fulfilled) resolve(value)
            else reject(value)
        }
        const handleAbort = () => {
            image.src = ''
            finish(false, signal?.reason || museumAbortError())
        }
        const timeout = window.setTimeout(() => {
            image.src = ''
            finish(false, new Error('Museum cover timed out while decoding'))
        }, 5200)
        if (signal?.aborted) {
            handleAbort()
            return
        }
        signal?.addEventListener('abort', handleAbort, { once: true })
        image.crossOrigin = 'anonymous'
        image.decoding = 'async'
        image.fetchPriority = highPriority ? 'high' : 'low'
        image.onload = () => {
            // Yield canvas copies when the browser has pending input.
            window.clearTimeout(timeout)
            const processDecodedImage = () => {
                if (settled) return
                if (signal?.aborted) {
                    handleAbort()
                    return
                }
                if (navigator.scheduling?.isInputPending?.()) {
                    cancelProcessing = scheduleMuseumVisibleTask(processDecodedImage, 96)
                    return
                }
                const sourceWidth = image.naturalWidth || image.width
                const sourceHeight = image.naturalHeight || image.height
                if (targetWidth > 0 && sourceWidth > 0 && sourceHeight > 0) {
                    // Crop before upload so portrait and panoramic sources do not
                    // retain pixels that the physical landscape frame can never
                    // display. Firefox uses this canvas path to keep the crop and
                    // resize work out of WebGL's first texture bind.
                    const crop = fit ? { x: 0, y: 0, width: sourceWidth, height: sourceHeight } : museumCoverCropRect(sourceWidth, sourceHeight)
                    const size = museumDecodeSize(crop.width, crop.height, targetWidth, { fit, aspect: COVER_FRAME_ASPECT })
                    if (!size.resized) {
                        finish(true, image)
                        return
                    }
                    const canvas = document.createElement('canvas')
                    canvas.width = size.width
                    canvas.height = size.height
                    canvas.getContext('2d', { alpha: false })?.drawImage(
                        image,
                        crop.x,
                        crop.y,
                        crop.width,
                        crop.height,
                        0,
                        0,
                        canvas.width,
                        canvas.height,
                    )
                    finish(true, canvas)
                    return
                }
                finish(true, image)
            }
            processDecodedImage()
        }
        image.onerror = () => {
            finish(false, new Error('Museum cover could not be decoded'))
        }
        image.src = developmentMediaUrl(url)
    })
}

// `fit`: keep the whole picture, at most `targetWidth` on its long side (prints).
async function loadDecodedImage(url, highPriority = false, targetWidth = 0, signal, fit = false) {
    // Firefox can postpone a group of createImageBitmap decodes until the
    // compositor becomes idle, making a determinate loading bar appear frozen
    // before releasing one enormous upload burst. Its HTML image decoder is
    // independently scheduled and provides much steadier cold-start pacing.
    const firefox = typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent)
    if (firefox || typeof createImageBitmap !== 'function' || typeof fetch !== 'function') {
        return loadHtmlImage(url, highPriority, targetWidth, signal, fit)
    }
    const controller = new AbortController()
    let decoded = null
    let timedOut = false
    let timeoutFailure = null
    let rejectInterrupt = () => {}
    const interrupted = new Promise((_, reject) => {
        rejectInterrupt = reject
    })
    const handleAbort = () => {
        const reason = signal?.reason || museumAbortError()
        controller.abort(reason)
        rejectInterrupt(reason)
    }
    if (signal?.aborted) throw signal.reason || museumAbortError()
    signal?.addEventListener('abort', handleAbort, { once: true })
    const timeout = window.setTimeout(() => {
        timedOut = true
        timeoutFailure = new Error('Museum cover timed out while decoding')
        controller.abort(timeoutFailure)
        rejectInterrupt(timeoutFailure)
    }, highPriority ? 6500 : 4500)
    try {
        const response = await Promise.race([
            fetch(developmentMediaUrl(url), {
                cache: 'force-cache',
                credentials: 'omit',
                priority: highPriority ? 'high' : 'low',
                signal: controller.signal,
            }),
            interrupted,
        ])
        if (!response.ok) throw new Error(`Museum cover request failed (${response.status})`)
        const blob = await Promise.race([response.blob(), interrupted])
        if (signal?.aborted) throw signal.reason || museumAbortError()
        // With the size known from the file header, decode, crop and resize in
        // one call: the browser does all of it off the main thread. Resizing an
        // already decoded bitmap (below) runs on the main thread instead.
        const headerSize = targetWidth > 0
            ? imageHeaderSize(await Promise.race([blob.slice(0, 65536).arrayBuffer(), interrupted])) : null
        const headerCrop = headerSize && (fit ? { x: 0, y: 0, width: headerSize.width, height: headerSize.height }
            : museumCoverCropRect(headerSize.width, headerSize.height))
        const headerResize = headerCrop && museumDecodeSize(headerCrop.width, headerCrop.height, targetWidth, { fit, aspect: COVER_FRAME_ASPECT })
        if (headerResize?.resized) {
            const crop = headerCrop
            const request = createImageBitmap(blob, Math.round(crop.x), Math.round(crop.y), Math.round(crop.width), Math.round(crop.height), {
                imageOrientation: 'flipY',
                premultiplyAlpha: 'none',
                resizeWidth: headerResize.width,
                resizeHeight: headerResize.height,
                // Chrome resizes on the main thread: the high-quality filter
                // cost a print over 100 ms at a 4x CPU throttle.
                resizeQuality: fit ? 'medium' : 'high',
            })
            request.then((bitmap) => {
                if (timedOut || signal?.aborted) bitmap.close?.()
            }, () => {})
            return await Promise.race([request, interrupted])
        }
        const decodeRequest = createImageBitmap(blob, {
            // WebGL ignores Texture.flipY for ImageBitmap sources, so perform
            // the upload-space flip during off-thread decoding instead.
            imageOrientation: 'flipY',
            premultiplyAlpha: 'none',
        })
        decodeRequest.then((bitmap) => {
            if (timedOut || signal?.aborted) bitmap.close?.()
        }, () => {})
        decoded = await Promise.race([decodeRequest, interrupted])
        if (signal?.aborted) {
            decoded.close?.()
            decoded = null
            throw signal.reason || museumAbortError()
        }
        const decodedCrop = fit ? { x: 0, y: 0, width: decoded.width, height: decoded.height } : museumCoverCropRect(decoded.width, decoded.height)
        const decodedResize = museumDecodeSize(decodedCrop.width, decodedCrop.height, targetWidth, { fit, aspect: COVER_FRAME_ASPECT })
        if (targetWidth > 0 && decoded.width > 0 && decoded.height > 0 && decodedResize.resized) {
            const crop = decodedCrop
            const resizeRequest = createImageBitmap(
                decoded,
                crop.x,
                crop.y,
                crop.width,
                crop.height,
                {
                    resizeWidth: decodedResize.width,
                    resizeHeight: decodedResize.height,
                    resizeQuality: fit ? 'medium' : 'high',
                },
            )
            resizeRequest.then((bitmap) => {
                if (timedOut || signal?.aborted) bitmap.close?.()
            }, () => {})
            const resized = await Promise.race([resizeRequest, interrupted])
            decoded.close?.()
            decoded = null
            return resized
        }
        const result = decoded
        decoded = null
        return result
    } catch (cause) {
        decoded?.close?.()
        if (signal?.aborted) throw signal.reason || museumAbortError()
        if (timedOut) throw timeoutFailure || new Error('Museum cover timed out while decoding')
        // A timed-out request or a real HTTP miss will not improve by issuing
        // the same request again through an <img>. Only use that path when the
        // browser rejected fetch/ImageBitmap for compatibility reasons (most
        // notably older Safari CORS implementations).
        if (cause?.name === 'AbortError') {
            throw new Error('Museum cover request was interrupted', { cause })
        }
        if (/request failed/.test(cause?.message || '')) {
            throw cause
        }
        // Safari and cross-origin endpoints do not all expose ImageBitmap in
        // the same way. The async HTML image path remains a robust fallback.
        return loadHtmlImage(url, highPriority, targetWidth, signal, fit)
    } finally {
        window.clearTimeout(timeout)
        signal?.removeEventListener('abort', handleAbort)
    }
}

function requestMuseumCoverTexture(album, targetWidth = 960, priority = targetWidth) {
    const cacheKey = coverCacheKey(album, targetWidth)
    const cached = coverTextureCache.get(cacheKey)
    if (cached) return cached
    const pending = coverTextureLoads.get(cacheKey)
    if (pending?.epoch === coverPipelineEpoch) {
        if (pending.job && !pending.job.settled) {
            pending.job.priority = Math.max(pending.job.priority, priority)
            runCoverLoadQueue()
        }
        return pending.promise
    }
    if (pending) coverTextureLoads.delete(cacheKey)

    const requestEpoch = coverPipelineEpoch
    let requestRecord
    const queuedRequest = enqueueCoverLoad(async (signal) => {
        const urls = await optimizedCoverUrls(album, targetWidth)
        if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('museum-slow-covers') === '1') {
            await new Promise(resolve => window.setTimeout(resolve, 700))
        }
        let lastError = null
        for (const url of urls) {
            try {
                if (signal.aborted || requestEpoch !== coverPipelineEpoch) {
                    throw signal.reason || museumAbortError()
                }
                const image = await loadDecodedImage(url, targetWidth > BASE_COVER_WIDTH, targetWidth, signal)
                if (signal.aborted || requestEpoch !== coverPipelineEpoch) {
                    image?.close?.()
                    throw signal.reason || museumAbortError()
                }
                const texture = new THREE.Texture(image)
                texture.colorSpace = THREE.SRGBColorSpace
                // Generating mipmaps during a walk-through is a major source of
                // interaction-frame stalls. Linear filtering plus restrained
                // anisotropy stays crisp without that upload penalty.
                texture.minFilter = THREE.LinearFilter
                texture.magFilter = THREE.LinearFilter
                texture.generateMipmaps = false
                texture.anisotropy = targetWidth <= BASE_COVER_WIDTH ? 2 : 4
                texture.userData.museumCacheKey = cacheKey
                texture.userData.museumTargetWidth = targetWidth
                texture.userData.museumDisposed = false
                texture.userData.museumBytes = Math.round(
                    (image.width || image.naturalWidth || targetWidth)
                    * (image.height || image.naturalHeight || targetWidth)
                    * 4
                    * 1,
                )
                texture.needsUpdate = true
                coverTextureCache.delete(cacheKey)
                coverTextureCache.set(cacheKey, texture)
                return texture
            } catch (cause) {
                if (cause?.name === 'AbortError') throw cause
                lastError = cause
            }
        }
        throw lastError || new Error('Museum cover is unavailable')
    }, priority, targetWidth)
    const request = queuedRequest.finally(() => {
        if (coverTextureLoads.get(cacheKey) === requestRecord) coverTextureLoads.delete(cacheKey)
    })
    requestRecord = {
        epoch: requestEpoch,
        promise: request,
        job: queuedRequest.museumCoverLoadJob,
    }
    coverTextureLoads.set(cacheKey, requestRecord)
    return request
}

async function createMuseumCoverTexture(album, targetWidth = 960, priority = targetWidth) {
    const texture = await requestMuseumCoverTexture(album, targetWidth, priority)
    // Let shared decode consumers retain their texture before eviction runs.
    scheduleCoverCacheTrim()
    return texture
}

function developmentMediaUrl(value) {
    if (!import.meta.env.DEV || typeof value !== 'string') return value
    try {
        const parsed = new URL(value)
        if (parsed.hostname.endsWith('.cloudfront.net') || parsed.pathname.startsWith('/media/')) {
            return `${parsed.pathname}${parsed.search}`
        }
    } catch {
        return value
    }
    return value
}

function useCoverTexture(album, targetWidth, priority = targetWidth, onPermanentError) {
    const gl = useThree(state => state.gl)
    const cacheKey = coverCacheKey(album, targetWidth)
    const pendingLease = useRef(null)
    const [loaded, setLoaded] = useState(() => (
        museumArtworkFallbackWidths(targetWidth).map(width => cachedCoverTexture(album, width))
            .find(texture => texture && coverTextureWasUploaded(gl, texture)) || null
    ))

    useEffect(() => {
        let cancelled = false
        let cancelRetry = () => {}
        let retainedTexture = null
        let effectPendingLease = null
        if (!targetWidth) return undefined
        coverTextureConsumers.set(cacheKey, (coverTextureConsumers.get(cacheKey) || 0) + 1)
        const load = (attempt = 0) => {
            createMuseumCoverTexture(album, targetWidth, priority)
                // A room can fall out of the camera residency set while its
                // image is still decoding. Do not promote that stale texture
                // to the GPU after the consumer has gone away.
                .then((texture) => {
                    if (!cancelled) {
                        // Retain the decode across GPU upload and the React
                        // commit that attaches it to a painting. Otherwise an
                        // eviction timer can dispose a newly loaded texture in
                        // that gap and leave the artwork unavailable permanently.
                        pinCoverTexture(texture)
                        retainedTexture = texture
                        return enqueueCoverUpload(gl, texture, priority).catch((cause) => {
                            // Cleanup may already have released this hook's
                            // temporary lease while the shared upload was still
                            // pending. Release only the lease this effect still
                            // owns; the upload queue balances its own pin.
                            if (retainedTexture === texture) {
                                unpinCoverTexture(texture)
                                retainedTexture = null
                            }
                            throw cause
                        })
                    }
                    scheduleCoverCacheTrim()
                    return texture
                })
                .then(texture => {
                    if (cancelled) {
                        if (retainedTexture === texture) {
                            unpinCoverTexture(texture)
                            retainedTexture = null
                        }
                        return
                    }
                    // Transfer the temporary decode/upload pin into the
                    // component-owned pending lease before asking React to
                    // commit it. A functional state updater can be deferred;
                    // keeping the transfer inside that updater left a narrow
                    // unmount window where neither cleanup path owned the pin.
                    if (pendingLease.current && pendingLease.current !== texture) {
                        unpinCoverTexture(pendingLease.current)
                    }
                    pendingLease.current = texture
                    effectPendingLease = texture
                    retainedTexture = null
                    setLoaded((current) => {
                        if (current === texture) {
                            if (pendingLease.current === texture) {
                                unpinCoverTexture(texture)
                                pendingLease.current = null
                                effectPendingLease = null
                            }
                            return current
                        }
                        return texture
                    })
                    requestMuseumFrames(3)
                })
                .catch((cause) => {
                    if (cancelled) return
                    const transientRestart = cause?.name === 'AbortError'
                    if (import.meta.env.DEV && !transientRestart) {
                        const errors = JSON.parse(document.documentElement.dataset.museumCoverErrors || '[]')
                        errors.push({
                            albumId: album.albumId,
                            targetWidth,
                            attempt,
                            message: cause?.message || String(cause),
                        })
                        document.documentElement.dataset.museumCoverErrors = JSON.stringify(errors.slice(-40))
                    }
                    if (!transientRestart && attempt >= 2) {
                        onPermanentError?.()
                        return
                    }
                    cancelRetry()
                    cancelRetry = scheduleMuseumVisibleTask(
                        () => load(transientRestart ? attempt : attempt + 1),
                        transientRestart ? 0 : 500 * (attempt + 1),
                    )
                })
        }
        load()

        return () => {
            cancelled = true
            cancelRetry()
            const consumers = Math.max(0, (coverTextureConsumers.get(cacheKey) || 1) - 1)
            if (consumers) coverTextureConsumers.set(cacheKey, consumers)
            else {
                coverTextureConsumers.delete(cacheKey)
                // Do not decode old closeups after the visitor has left them.
                // Compact bases remain useful to look-ahead and startup owners.
                const pending = coverTextureLoads.get(cacheKey)
                if (targetWidth > BASE_COVER_WIDTH && pending?.job && !pending.job.settled) {
                    if (coverTextureLoads.get(cacheKey) === pending) coverTextureLoads.delete(cacheKey)
                    const index = coverLoadQueue.indexOf(pending.job)
                    if (index >= 0) coverLoadQueue.splice(index, 1)
                    cancelCoverLoadJob(pending.job)
                }
            }
            if (retainedTexture) {
                unpinCoverTexture(retainedTexture)
                retainedTexture = null
            }
            if (effectPendingLease && pendingLease.current === effectPendingLease) {
                unpinCoverTexture(effectPendingLease)
                pendingLease.current = null
                effectPendingLease = null
            }
        }
    }, [album, cacheKey, gl, onPermanentError, priority, targetWidth])

    const activeLoaded = targetWidth && !loaded?.userData?.museumDisposed ? loaded : null

    useLayoutEffect(() => {
        const referenceKey = activeLoaded?.userData?.museumCacheKey
        if (!referenceKey) return undefined
        coverTextureReferences.set(referenceKey, (coverTextureReferences.get(referenceKey) || 0) + 1)
        if (pendingLease.current === activeLoaded) {
            unpinCoverTexture(activeLoaded)
            pendingLease.current = null
        }
        return () => {
            const nextCount = Math.max(0, (coverTextureReferences.get(referenceKey) || 1) - 1)
            if (nextCount) coverTextureReferences.set(referenceKey, nextCount)
            else coverTextureReferences.delete(referenceKey)
            scheduleCoverCacheTrim()
        }
    }, [activeLoaded])

    useEffect(() => () => {
        if (pendingLease.current) {
            unpinCoverTexture(pendingLease.current)
            pendingLease.current = null
        }
    }, [])

    return activeLoaded
}

// Leaf burnished past what the brass maps give back, so a frame carries across the room.
const FRAME_LEAF = new THREE.Color(1.95, 1.78, 1.5)
// The moulded frames of one style (museumFrameStyles.js), chosen by album.
function GalleryFrames({ style, paintings, materials }) {
    const frames = useRef(null)
    const hung = useMemo(() => paintings.filter(painting => museumFrameStyle(painting.album.albumId) === style), [paintings, style])
    useEffect(() => {
        const matrix = new THREE.Matrix4()
        const rotation = new THREE.Quaternion()
        hung.forEach((painting, index) => {
            rotation.setFromEuler(new THREE.Euler(0, painting.rotationY, 0))
            frames.current.setMatrixAt(index, matrix.compose(new THREE.Vector3(...painting.position), rotation, new THREE.Vector3(...(painting.scale || [1, 1, 1]))))
        })
        frames.current.instanceMatrix.needsUpdate = true
        frames.current.computeBoundingSphere()
    }, [hung])
    return (
        <instancedMesh ref={frames} args={[GALLERY_FRAME_GEOMETRY.gilt[style], undefined, hung.length]} castShadow receiveShadow>
            <meshPhysicalMaterial
                {...materials.brass}
                {...NO_FINISH}
                color={FRAME_LEAF}
                vertexColors
                roughness={0.36}
                metalness={0.7}
                clearcoat={0.22}
                clearcoatRoughness={0.5}
            />
        </instancedMesh>
    )
}

function GalleryFrameShells({ paintings, materials, compact = false }) {
    const shadow = useRef(null)
    const mount = useRef(null)
    const glazing = useRef(null)

    useEffect(() => {
        const parent = new THREE.Matrix4()
        const local = new THREE.Matrix4()
        const matrix = new THREE.Matrix4()
        const position = new THREE.Vector3()
        const rotation = new THREE.Quaternion()
        const scale = new THREE.Vector3()
        const parentRotation = new THREE.Quaternion()
        const paintingScale = new THREE.Vector3()
        const batches = [
            // Keep the assembly physically coherent from the side. The former
            // 4.15 x 4.45 backing projected far beyond a 3.24 x 2.34 frame and
            // read as a second square slab behind every landscape photograph.
            [shadow.current, [0.025, -0.025, -0.116], [3.54, 2.64, 1]],
            // Backing board, linen liner, mount floor and the wall label's
            // body and reveal spacer are one shared matte geometry.
            [mount.current, [0, 0, 0], [1, 1, 1]],
            [glazing.current, [0, 0, MUSEUM_ARTWORK_SURFACES.glass], [2.7, 1.8, 1]],
        ]
        paintings.forEach((painting, index) => {
            parentRotation.setFromEuler(new THREE.Euler(0, painting.rotationY, 0))
            paintingScale.set(...(painting.scale || [1, 1, 1]))
            parent.compose(position.set(...painting.position), parentRotation, paintingScale)
            batches.forEach(([mesh, localPosition, localScale]) => {
                if (!mesh) return
                local.compose(position.set(...localPosition), rotation.identity(), scale.set(...localScale))
                matrix.multiplyMatrices(parent, local)
                mesh.setMatrixAt(index, matrix)
            })
        })
        batches.forEach(([mesh]) => {
            if (!mesh) return
            mesh.instanceMatrix.needsUpdate = true
            mesh.computeBoundingSphere?.()
        })
    }, [paintings])

    const count = paintings.length
    if (!count) return null
    return (
        <>
            {!compact && <instancedMesh ref={shadow} args={[undefined, undefined, count]} renderOrder={1}>
                <planeGeometry args={[1, 1]} />
                <meshBasicMaterial
                    color="#120d09"
                    transparent
                    opacity={0.42}
                    depthWrite={false}
                    onBeforeCompile={applyMuseumFrameContactShadow}
                />
            </instancedMesh>}
            <instancedMesh ref={mount} args={[GALLERY_FRAME_GEOMETRY.mount, undefined, count]} castShadow receiveShadow>
                <meshStandardMaterial {...materials.fabric} color="#ffffff" vertexColors roughness={0.88} normalScale={[0.35, 0.35]} />
            </instancedMesh>
            {[...new Set(paintings.map(painting => museumFrameStyle(painting.album.albumId)))].map(style => <GalleryFrames key={style} style={style} paintings={paintings} materials={materials} />)}
            {!compact && <instancedMesh ref={glazing} args={[undefined, undefined, count]} renderOrder={5}>
                <planeGeometry args={[1, 1]} />
                <meshPhysicalMaterial
                    color="#e8f0f2"
                    transparent
                    opacity={0.055}
                    depthWrite={false}
                    roughness={0.16}
                    metalness={0.04}
                    clearcoat={0.82}
                    clearcoatRoughness={0.14}
                    {...NO_FINISH}
                />
            </instancedMesh>}
        </>
    )
}

function InstancedPictureLights({ paintings }) {
    const brass = useRef(null)
    const diffusers = useRef(null)

    useEffect(() => {
        const matrix = new THREE.Matrix4()
        const position = new THREE.Vector3()
        const rotation = new THREE.Quaternion()
        const scale = new THREE.Vector3()
        const euler = new THREE.Euler()
        paintings.forEach((painting, index) => {
            rotation.setFromEuler(euler.set(0, painting.rotationY, 0))
            matrix.compose(position.set(...painting.position), rotation, scale.set(...(painting.scale || [1, 1, 1])))
            brass.current?.setMatrixAt(index, matrix)
            diffusers.current?.setMatrixAt(index, matrix)
        })
        for (const mesh of [brass.current, diffusers.current]) {
            if (!mesh) continue
            mesh.instanceMatrix.needsUpdate = true
            mesh.computeBoundingSphere?.()
        }
    }, [paintings])

    if (!paintings.length) return null
    // Wall rosettes, swan-neck arms, hood, end caps and knuckles share one
    // brass draw; the warm strip inside the hood is the second.
    return (
        <>
            <instancedMesh ref={brass} args={[PICTURE_LIGHT_GEOMETRY.brass, undefined, paintings.length]} castShadow>
                <meshPhysicalMaterial color="#ffffff" vertexColors metalness={0.74} roughness={0.28} roughnessMap={MUSEUM_EVEN_GLOSS} clearcoat={0.22} clearcoatRoughness={0.4} {...NO_FINISH} />
            </instancedMesh>
            <instancedMesh ref={diffusers} args={[PICTURE_LIGHT_GEOMETRY.diffuser, undefined, paintings.length]}>
                <meshBasicMaterial color="#ffd6a1" toneMapped={false} />
            </instancedMesh>
        </>
    )
}

function FixtureSpotLight({ pose, color, intensity, distance, angle, penumbra, roomId }) {
    const scene = useThree(state => state.scene)
    const light = useMuseumLampLight(intensity, roomId)
    const target = useMemo(() => new THREE.Object3D(), [])

    useLayoutEffect(() => {
        target.position.set(...pose.target)
        scene.add(target)
        if (light.current) {
            light.current.target = target
            light.current.position.set(...pose.source)
            light.current.updateMatrixWorld()
            target.updateMatrixWorld()
        }
        requestMuseumFrames(3)
        return () => scene.remove(target)
    }, [light, pose, scene, target])

    return (
        <spotLight
            ref={light}
            position={pose.source}
            color={color}
            intensity={intensity}
            distance={distance}
            decay={2}
            angle={angle}
            penumbra={penumbra}
            castShadow={false}
        />
    )
}

function RoomCeilingPracticalLights({ fixtureXs, fixtureCeilingY, room, qualityLighting, enabled }) {
    const liveSlots = useMemo(() => {
        const requested = qualityLighting ? 2 : 1
        return Array.from({ length: requested }, (_, slot) => {
            const fixtureIndex = museumArtworkLightIndex(fixtureXs.length, slot, requested)
            const selectedX = fixtureXs[fixtureIndex]
            const x = Number.isFinite(selectedX) ? selectedX : room.centerX
            return {
                enabled: enabled && Number.isFinite(selectedX),
                slot,
                pose: museumCeilingLightPose(x, room.centerZ, fixtureCeilingY),
            }
        })
    }, [enabled, fixtureCeilingY, fixtureXs, qualityLighting, room.centerX, room.centerZ])

    return liveSlots.map(({ enabled: slotEnabled, slot, pose }) => (
        <FixtureSpotLight
            key={`ceiling-practical-${slot}`}
            pose={pose}
            roomId={room.id}
            color="#f1cba2"
            intensity={slotEnabled ? (qualityLighting ? 48 : 34) : 0}
            distance={7.2}
            angle={0.74}
            penumbra={0.9}
        />
    ))
}

// Stands in for a picture not here yet, so that the material's shader is the
// one it will need: without any it was built twice, the second time in view.
let blankArtwork = null
function artworkDot() {
    if (!blankArtwork) {
        blankArtwork = new THREE.DataTexture(new Uint8Array([20, 18, 16, 255]), 1, 1)
        blankArtwork.colorSpace = THREE.SRGBColorSpace
        blankArtwork.needsUpdate = true
    }
    return blankArtwork
}

// The sharp layer of a painting appears as somebody walks up to it, and with it
// the need for its shader. This wears the same from the start, on no layer, so
// that only the start screen's warm-up ever draws it.
const NO_PAINTING = { id: 'stand-in', position: [0, -5, 0], rotationY: 0 }
function DetailPaintingStandIn() {
    const prepareMaterial = useCallback(shader => {
        prepareMuseumArtworkMaterial(shader, { museumPreviousMap: { value: null }, museumDetailBlend: { value: 1 } })
        applyPaintingRipple(shader, NO_PAINTING)
    }, [])
    return <mesh position={NO_PAINTING.position} ref={mesh => { if (mesh) mesh.layers.mask = 0 }}>
        <primitive object={MUSEUM_ARTWORK_PLANE_GEOMETRY} attach="geometry" />
        <meshBasicMaterial map={artworkDot()} onBeforeCompile={prepareMaterial} customProgramCacheKey={ARTWORK_BLEND_KEY}
            toneMapped={false} transparent depthWrite={false} opacity={0} />
    </mesh>
}

function BasePainting({ painting, active, priority, onTextureReady, onTexturePending, readinessVersion = 0 }) {
    const [baseFailed, setBaseFailed] = useState(false)
    const markBaseFailed = useCallback(() => setBaseFailed(true), [])
    const prepareMaterial = useCallback(shader => applyPaintingRipple(shader, painting), [painting])
    const baseTexture = useCoverTexture(
        painting.album,
        active ? BASE_COVER_WIDTH : 0,
        priority,
        markBaseFailed,
    )
    const unavailableTexture = useUnavailableArtworkTexture(painting.album.title, baseFailed)
    const displayedBaseTexture = baseTexture || (baseFailed ? unavailableTexture : null)
    const reportedReadiness = useRef(null)

    useLayoutEffect(() => {
        const readinessKey = `${painting.id}:${readinessVersion}`
        if (!active || !displayedBaseTexture) {
            reportedReadiness.current = null
            onTexturePending?.(painting.id)
            return
        }
        if (reportedReadiness.current === readinessKey) return
        reportedReadiness.current = readinessKey
        onTextureReady?.(painting.id)
    }, [active, displayedBaseTexture, onTexturePending, onTextureReady, painting.id, readinessVersion])

    return (
        <group
            visible={Boolean(displayedBaseTexture)}
            position={painting.position}
            rotation={[0, painting.rotationY, 0]}
            scale={painting.scale || [1, 1, 1]}
        >
            <mesh visible={Boolean(displayedBaseTexture)} position={[0, 0, MUSEUM_ARTWORK_SURFACES.base]} renderOrder={3}>
                <primitive object={MUSEUM_ARTWORK_PLANE_GEOMETRY} attach="geometry" />
                <meshBasicMaterial
                    map={displayedBaseTexture ?? artworkDot()}
                    onBeforeCompile={prepareMaterial}
                    customProgramCacheKey={PRINT_RIPPLE_KEY}
                    color="#ffffff"
                    toneMapped={false}
                    transparent
                    depthWrite={false}
                />
            </mesh>
        </group>
    )
}

function prepareMuseumArtworkMaterial(shader, blendUniforms) {
    Object.assign(shader.uniforms, blendUniforms)
    shader.fragmentShader = `uniform sampler2D museumPreviousMap;
uniform float museumDetailBlend;
${shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
// One draw for every tier. The extra sample runs only during the transition.
if (museumDetailBlend < 1.0) {
    vec3 previousColor = texture2D(museumPreviousMap, vMapUv).rgb;
    diffuseColor.rgb = mix(previousColor, diffuseColor.rgb, museumDetailBlend);
}`)}`
}

function DetailPainting({ painting, targetWidth }) {
    const detailTexture = useCoverTexture(painting.album, targetWidth, MUSEUM_APPROACH_PRIORITY)
    const detailMaterial = useRef(null)
    const transition = useRef({ displayed: null, previous: null, elapsed: MUSEUM_DETAIL_BLEND_SECONDS, revealElapsed: 0 })
    const blendUniforms = useMemo(() => ({
        museumPreviousMap: { value: null },
        museumDetailBlend: { value: 1 },
    }), [])
    const prepareMaterial = useCallback(shader => {
        prepareMuseumArtworkMaterial(shader, blendUniforms)
        applyPaintingRipple(shader, painting)
    }, [painting, blendUniforms])
    const loadedWidth = Number(detailTexture?.userData?.museumTargetWidth) || 0
    const displayTexture = loadedWidth > BASE_COVER_WIDTH ? detailTexture : null

    useLayoutEffect(() => {
        if (!displayTexture || !detailMaterial.current) return
        const current = transition.current
        if (current.displayed === displayTexture) return
        if (current.previous) unpinCoverTexture(current.previous)
        // Hold the actual previous tier until its blend completes. The hook
        // releases its reference when a new texture attaches; this short lease
        // prevents cache eviction from turning the old sampler black mid-fade.
        current.previous = current.displayed?.userData.museumDisposed ? null : current.displayed
        if (current.previous) pinCoverTexture(current.previous)
        blendUniforms.museumPreviousMap.value = current.previous || displayTexture
        blendUniforms.museumDetailBlend.value = current.previous ? 0 : 1
        // Keep the first reveal progressing if a cached sharp texture arrives
        // mid-reveal; promoting it must not suddenly make the layer opaque.
        current.displayed = displayTexture
        current.elapsed = 0
        requestMuseumFrames(3)
    }, [blendUniforms, displayTexture])
    useEffect(() => () => {
        const current = transition.current
        if (current.previous) unpinCoverTexture(current.previous)
        current.previous = null
        blendUniforms.museumPreviousMap.value = null
    }, [blendUniforms])
    useEffect(() => {
        if (!import.meta.env.DEV || !displayTexture) return undefined
        const current = JSON.parse(document.documentElement.dataset.museumDetailTextures || '{}')
        current[painting.id] = {
            targetWidth,
            sourceWidth: Number(displayTexture.image?.width || displayTexture.image?.naturalWidth || 0),
            sourceHeight: Number(displayTexture.image?.height || displayTexture.image?.naturalHeight || 0),
        }
        document.documentElement.dataset.museumDetailTextures = JSON.stringify(current)
        return () => {
            const latest = JSON.parse(document.documentElement.dataset.museumDetailTextures || '{}')
            if (latest[painting.id]?.targetWidth === targetWidth) delete latest[painting.id]
            document.documentElement.dataset.museumDetailTextures = JSON.stringify(latest)
        }
    }, [displayTexture, painting.id, targetWidth])
    useFrame((_, delta) => {
        const current = transition.current
        if (!displayTexture || !detailMaterial.current || current.elapsed >= MUSEUM_DETAIL_BLEND_SECONDS) return
        const progress = museumArtworkTransitionProgress(current.elapsed, current.revealElapsed, delta)
        current.elapsed = progress.elapsed
        current.revealElapsed = progress.revealElapsed
        detailMaterial.current.opacity = progress.opacity
        const blend = progress.blend
        if (current.previous) blendUniforms.museumDetailBlend.value = blend
        if (blend >= 1 && current.previous) {
            unpinCoverTexture(current.previous)
            current.previous = null
            blendUniforms.museumPreviousMap.value = current.displayed
        }
        requestMuseumFrames(2)
    })

    if (!displayTexture) return null
    return (
        <group
            position={painting.position}
            rotation={[0, painting.rotationY, 0]}
            scale={painting.scale || [1, 1, 1]}
        >
            <mesh ref={joinsOneFlat} position={[0, 0, MUSEUM_ARTWORK_SURFACES.detail]} renderOrder={4}>
                <primitive object={MUSEUM_ARTWORK_PLANE_GEOMETRY} attach="geometry" />
                <meshBasicMaterial
                    ref={detailMaterial}
                    map={displayTexture}
                    onBeforeCompile={prepareMaterial}
                    customProgramCacheKey={ARTWORK_BLEND_KEY}
                    color="#ffffff"
                    toneMapped={false}
                    transparent
                    depthWrite={false}
                    opacity={0}
                />
            </mesh>
        </group>
    )
}

function CameraAwareRoomPaintings({ room, paintings = room.paintings, active, foreground, allowDetail, inspectionWidth, onTexturePending, onTextureReady, readinessVersion }) {
    const camera = useThree(state => state.camera)
    const [detailSelection, setDetailSelection] = useState([])
    const detailSelectionRef = useRef([])
    const selectionKey = useRef('')
    const lastProbe = useRef(-1)
    const projection = useMemo(() => new THREE.Matrix4(), [])
    const frustum = useMemo(() => new THREE.Frustum(), [])
    const sphere = useMemo(() => new THREE.Sphere(new THREE.Vector3(), 2.5), [])
    const viewDirection = useMemo(() => new THREE.Vector3(), [])
    const toPainting = useMemo(() => new THREE.Vector3(), [])

    useEffect(() => {
        if (active && foreground && allowDetail) return undefined
        return scheduleMuseumVisibleTask(() => {
            selectionKey.current = ''
            detailSelectionRef.current = []
            setDetailSelection([])
        }, 0)
    }, [active, allowDetail, foreground])
    useEffect(() => {
        if (!import.meta.env.DEV) return
        const current = JSON.parse(document.documentElement.dataset.museumSelections || '{}')
        current[room.id] = {
            active,
            baseCount: active ? paintings.length : 0,
            detailCount: detailSelection.length,
            detailWidths: detailSelection.map(item => item.targetWidth),
            ids: detailSelection.map(item => item.painting.id),
        }
        document.documentElement.dataset.museumSelections = JSON.stringify(current)
    }, [active, detailSelection, paintings.length, room.id])

    useFrame((state) => {
        if (!active || !foreground || !allowDetail) return
        if (state.clock.elapsedTime - lastProbe.current < 0.16) return
        lastProbe.current = state.clock.elapsedTime
        camera.updateMatrixWorld()
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        frustum.setFromProjectionMatrix(projection)
        camera.getWorldDirection(viewDirection)

        const candidates = museumArtworkPreviewCandidates(paintings.map((painting) => {
            sphere.center.set(...painting.position)
            toPainting.copy(sphere.center).sub(camera.position)
            const distance = toPainting.length()
            const facing = distance > 0 ? viewDirection.dot(toPainting.multiplyScalar(1 / distance)) : 1
            const visible = frustum.intersectsSphere(sphere) && facing > -0.12
            return { painting, distance, facing, visible }
        }), new Set(detailSelectionRef.current.map(item => item.painting.id)))

        const next = candidates.slice(0, MAX_NEAR_COVERS)
            .map(({ painting }) => ({ painting, targetWidth: inspectionWidth }))
            .sort((left, right) => paintings.indexOf(left.painting) - paintings.indexOf(right.painting))
        const nextKey = next.map(item => `${item.painting.id}:${item.targetWidth}`).join('|')
        if (nextKey === selectionKey.current) return
        selectionKey.current = nextKey
        detailSelectionRef.current = next
        setDetailSelection(next)
    })

    return (
        <>
            {paintings.map((painting, paintingIndex) => (
                <BasePainting
                    key={painting.id}
                    painting={painting}
                    active={active}
                    priority={detailSelection.some(item => item.painting.id === painting.id)
                        ? MUSEUM_APPROACH_PRIORITY + 1 : 10000 + (paintings.length - paintingIndex)}
                    onTextureReady={onTextureReady}
                    onTexturePending={onTexturePending}
                    readinessVersion={readinessVersion}
                />
            ))}
            {detailSelection.map(({ painting, targetWidth }) => (
                <DetailPainting
                    key={`detail-${painting.id}`}
                    painting={painting}
                    targetWidth={targetWidth}
                />
            ))}
        </>
    )
}

function RoomWallpaperSurfaces({ room, paintings = room.paintings, shellCenterX, shellDepth, ceilingY, materials, wallThickness, skylights, color = '#d8cab8' }) {
    const outerRotationY = room.side < 0 ? Math.PI / 2 : -Math.PI / 2
    const { dye } = museumRoomCharacter(room)
    const roomPhase = useMemo(() => (
        [...room.id].reduce((total, character) => total + character.charCodeAt(0), 0) % 17
    ) / 17, [room.id])
    const pictureLightCoordinates = useMemo(() => Object.fromEntries(
        [-1, 1].map(direction => [direction, paintings
            .filter(painting => Math.sign(painting.normal?.[2] || 1) === -direction)
            .map(painting => painting.position[0] - shellCenterX)]),
    ), [paintings, shellCenterX])
    return (
        <>
            <BakedWallpaperSurface
                materials={materials}
                skylights={skylights}
                dye={dye}
                position={[
                    room.outerX - (room.side * ((wallThickness / 2) + WALL_SURFACE_GAP)),
                    ceilingY / 2,
                    room.centerZ,
                ]}
                rotation={[0, outerRotationY, 0]}
                width={Math.max(1, room.width - 0.32)}
                height={ceilingY - 0.28}
                centerZ={room.centerZ}
                color={color}
                phase={roomPhase}
                reverseU={room.side < 0}
            />
            {[-1, 1].map(direction => (
                <BakedWallpaperSurface
                    materials={materials}
                    skylights={skylights}
                    dye={dye}
                    key={direction}
                    position={[
                        shellCenterX,
                        ceilingY / 2,
                        room.centerZ + direction * ((room.width / 2) - ((wallThickness / 2) + WALL_SURFACE_GAP)),
                    ]}
                    rotation={[0, direction < 0 ? 0 : Math.PI, 0]}
                    width={Math.max(1, shellDepth - 0.28)}
                    height={ceilingY - 0.28}
                    centerZ={shellCenterX}
                    color={color}
                    phase={roomPhase}
                    reverseU={direction > 0}
                    fixtures={pictureLightCoordinates[direction]}
                />
            ))}
        </>
    )
}

function RoomSalonBays({ room, ceilingY, materials }) {
    const wallInset = (room.width / 2) - 0.27
    const salonSpan = room.depth / Math.max(1, room.benches.length)
    const roomVariant = useMemo(() => (
        [...room.id].reduce((total, character) => total + character.charCodeAt(0), 0) % 3
    ), [room.id])
    const accentColors = ['#a98253', '#92704b', '#b18a5b']

    return (
        <group>
            {room.benches.map((bench, index) => {
                const nextBench = room.benches[index + 1]
                const previousBench = room.benches[index - 1]
                // Salon ribs belong at the threshold between seating groups,
                // not through the centerline of a bench and its artwork. The
                // latter made the architecture visibly collide with picture
                // lights in long generated rooms.
                const x = nextBench
                    ? (bench.position[0] + nextBench.position[0]) / 2
                    : previousBench
                        ? bench.position[0] + ((bench.position[0] - previousBench.position[0]) / 2)
                        : bench.position[0]
                const salonStyle = (roomVariant + index) % 3
                const panelTone = ['#b9ad9e', '#a99d90', '#c4b7a7'][salonStyle]
                const localAccent = accentColors[salonStyle]
                const floorInlayWidth = Math.min(
                    [4.25, 4.85, 3.75][salonStyle],
                    Math.max(3.25, salonSpan * 0.58),
                )
                const pierWidth = [0.23, 0.29, 0.2][salonStyle]
                const medallionOuter = [0.48, 0.42, 0.54][salonStyle]
                return (
                    <group key={`${bench.id}-salon`}>
                        {/* A transverse ceiling rib and paired wall piers turn
                            a long generated gallery into a sequence of calm,
                            human-scale viewing salons. Everything hugs the
                            shell, so the architectural rhythm never creates
                            invisible collision or narrows the player route. */}
                        <mesh position={[x, ceilingY - 0.34, room.centerZ]} scale={[[0.28, 0.24, room.width - 0.46], [0.36, 0.2, room.width - 0.72], [0.22, 0.3, room.width - 0.38]][salonStyle]}>
                            <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                            <PlasterMaterial materials={materials} color={panelTone} roughness={0.9} />
                        </mesh>
                        <mesh position={[x, ceilingY - 0.48, room.centerZ]} rotation={[Math.PI / 2, 0, 0]}>
                            <ringGeometry args={[medallionOuter - 0.14, medallionOuter, 24]} />
                            <meshStandardMaterial {...museumFinish('brass')} color={localAccent} metalness={0.5} roughness={0.5} side={THREE.DoubleSide} />
                        </mesh>
                        <mesh position={[x, ceilingY - 0.475, room.centerZ]} rotation={[Math.PI / 2, 0, 0]}>
                            <circleGeometry args={[medallionOuter - 0.17, 24]} />
                            <PlasterMaterial materials={materials} color="#d9d0c5" roughness={0.92} />
                        </mesh>
                        {[-1, 1].map(direction => (
                            <group key={direction} position={[x, 2.72, room.centerZ + (direction * wallInset)]}>
                                <mesh scale={[pierWidth, [5.16, 4.82, 5.34][salonStyle], 0.2]}>
                                    <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                                    <PlasterMaterial materials={materials} color={panelTone} roughness={0.9} />
                                </mesh>
                                <mesh position={[0, 0, -direction * 0.112]} scale={[0.055, 4.44, 0.026]}>
                                    <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                                    <meshStandardMaterial {...museumFinish('brass')} color={localAccent} metalness={0.48} roughness={0.52} />
                                </mesh>
                                <mesh position={[0, 2.6, -direction * 0.02]} scale={[0.44, 0.22, 0.34]}>
                                    <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                                    <PlasterMaterial materials={materials} color="#d7cec2" roughness={0.9} />
                                </mesh>
                                <mesh position={[0, -2.52, -direction * 0.02]} scale={[0.48, 0.26, 0.38]}>
                                    <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                                    <PlasterMaterial materials={materials} color="#c8bcad" roughness={0.92} />
                                </mesh>
                            </group>
                        ))}
                        <mesh position={[x, 0.026, room.centerZ]}>
                            <boxGeometry args={[floorInlayWidth, 0.025, room.width - 1.05]} />
                            <meshStandardMaterial {...museumFinish('wood')} color={['#5c4434', '#4f4037', '#664a39'][salonStyle]} roughness={0.82} />
                        </mesh>
                        <mesh position={[x - (floorInlayWidth / 2), 0.045, room.centerZ]}>
                            <boxGeometry args={[0.035, 0.025, room.width - 1.1]} />
                            <meshStandardMaterial {...museumFinish('brass')} color={localAccent} metalness={0.42} roughness={0.58} />
                        </mesh>
                        <mesh position={[x + (floorInlayWidth / 2), 0.045, room.centerZ]}>
                            <boxGeometry args={[0.035, 0.025, room.width - 1.1]} />
                            <meshStandardMaterial {...museumFinish('brass')} color={localAccent} metalness={0.42} roughness={0.58} />
                        </mesh>
                    </group>
                )
            })}
        </group>
    )
}

// A velvet curtain, unit wide and high: deep, uneven pleats pinched at the
// heading and falling fuller to the floor, their valleys baked dark. The gold
// braid and bullion fringe at the foot ride the same folds.
function curtainPleat(across, down) {
    // Pleats wander a little, as gathered cloth does; no two are one width.
    const phase = across * Math.PI * 15 + Math.sin(across * 9.4 + 0.7) * 0.75 + Math.sin(across * 23) * 0.22 + down * Math.sin(across * 5.1) * 0.5
    const crest = 0.5 + 0.5 * Math.sin(phase)
    // Round crowns, narrow valleys.
    const pleat = Math.pow(crest, 0.62)
    const fullness = 0.62 + 0.38 * THREE.MathUtils.smoothstep(down, 0.02, 0.35)
    return { z: -0.055 + pleat * 0.112 * fullness + Math.sin(across * 11 + down * 4) * 0.007, shade: 0.3 + 0.7 * pleat }
}
function curtainSheet(rows, place, columns = 96) {
    const geometry = new THREE.PlaneGeometry(1, 1, columns, rows.length - 1)
    const positions = geometry.getAttribute('position')
    const uv = geometry.getAttribute('uv')
    const colors = new Float32Array(positions.count * 3)
    for (let index = 0; index < positions.count; index += 1) {
        const across = (index % (columns + 1)) / columns
        const down = rows[Math.floor(index / (columns + 1))]
        const { y, z, shade } = place(across, down)
        positions.setXYZ(index, across - 0.5, y, z)
        uv.setY(index, y + 0.5)
        colors.fill(shade, index * 3, index * 3 + 3)
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geometry.computeVertexNormals()
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
}
// (`plain`: a third of the folds' facets, for doorways further down the hall.)
function makePortalCurtainGeometry(plain = false) {
    return curtainSheet(plain ? [0, 0.1, 0.9, 1] : [0, 0.015, 0.04, 0.1, 0.2, 0.35, 0.5, 0.7, 0.85, 0.95, 1], (across, down) => {
        const { z, shade } = curtainPleat(across, down)
        // Darker under the rail, and again where the cloth gathers on the floor.
        const ends = (0.55 + 0.45 * THREE.MathUtils.smoothstep(down, 0, 0.12)) * (1 - 0.25 * THREE.MathUtils.smoothstep(down, 0.9, 1))
        return { y: 0.5 - down, z, shade: shade * ends }
    }, plain ? 42 : 96)
}
function makePortalCurtainHemGeometry(plain = false) {
    const foot = curtainSheet(plain ? [0.952, 0.972, 0.999] : [0.952, 0.96, 0.966, 0.972, 0.985, 0.999], (across, down) => {
        const { z, shade } = curtainPleat(across, down)
        // Braid above (proud, with a groove), fringe below it.
        const braid = down < 0.97
        const thread = braid ? 1 : 0.62 + 0.38 * Math.sin(across * Math.PI * 96)
        return { y: 0.5 - down, z: z + (down === 0.96 ? 0.013 : 0.008), shade: (0.45 + 0.55 * shade) * thread }
    }, plain ? 42 : 96)
    // The same braid runs up both upright edges, on the same folds.
    const edges = [0, 1].map(side => {
        const columns = plain ? 2 : 3
        const rows = plain ? 1 : 7
        const edge = new THREE.PlaneGeometry(1, 1, columns, rows)
        const positions = edge.getAttribute('position')
        const colors = new Float32Array(positions.count * 3)
        for (let index = 0; index < positions.count; index += 1) {
            const step = (index % (columns + 1)) / columns
            const across = side ? 1 - 0.03 * (1 - step) : 0.03 * step
            const down = 0.004 + 0.95 * Math.floor(index / (columns + 1)) / rows
            const { z, shade } = curtainPleat(across, down)
            positions.setXYZ(index, across - 0.5, 0.5 - down, z + (step > 0 && step < 1 ? 0.016 : 0.004))
            colors.fill((0.55 + 0.45 * shade) * (step > 0 && step < 1 ? 1 : 0.7), index * 3, index * 3 + 3)
        }
        edge.setAttribute('color', new THREE.BufferAttribute(colors, 3))
        edge.computeVertexNormals()
        return edge
    })
    const merged = mergeGeometries([foot, ...edges], false)
    ;[foot, ...edges].forEach(part => part.dispose())
    merged.computeBoundingSphere()
    return merged
}

// A name board: a flat panel with scooped corners, back at z 0, and gilding on
// its face (a bead following the outline; with `ornaments`, a rosette in each
// scoop and a small crest over and under the middle).
function makePlacardParts(width, height, { scoop, thickness, bead, ornaments = false, plain = false }) {
    const outline = inset => {
        const [w, h, r] = [width / 2 - inset, height / 2 - inset, scoop + (inset ? 0.02 : 0)]
        const shape = new THREE.Shape()
        shape.moveTo(-w + r, -h)
        shape.lineTo(w - r, -h)
        shape.absarc(w, -h, r, Math.PI, Math.PI / 2, true)
        shape.lineTo(w, h - r)
        shape.absarc(w, h, r, -Math.PI / 2, -Math.PI, true)
        shape.lineTo(-w + r, h)
        shape.absarc(-w, h, r, 0, -Math.PI / 2, true)
        shape.lineTo(-w, -h + r)
        shape.absarc(-w, -h, r, Math.PI / 2, 0, true)
        return shape
    }
    const board = new THREE.ExtrudeGeometry(outline(0.02), { depth: thickness - 0.014, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.014, bevelSegments: 1, curveSegments: 6, steps: 1 })
    const ring = (inset, wide) => {
        const shape = outline(inset)
        shape.holes.push(outline(inset + wide))
        return new THREE.ExtrudeGeometry(shape, { depth: plain ? 0.011 : 0.006, bevelEnabled: !plain, bevelSize: 0.004, bevelThickness: 0.005, bevelSegments: 1, curveSegments: plain ? 2 : 6, steps: 1 }).translate(0, 0, thickness)
    }
    const gilding = [ring(bead, 0.022)]
    if (ornaments) {
        gilding.push(ring(bead + 0.055, 0.008))
        const petal = new THREE.SphereGeometry(1, 6, 4)
        const flower = (x, y, size) => {
            for (let index = 0; index < 8; index += 1) {
                const angle = index * Math.PI / 4
                gilding.push(petal.clone().scale(size * 0.42, size * 0.2, size * 0.14).rotateZ(angle).translate(x + Math.cos(angle) * size * 0.55, y + Math.sin(angle) * size * 0.55, thickness + 0.008))
            }
            gilding.push(petal.clone().scale(size * 0.26, size * 0.26, size * 0.24).translate(x, y, thickness + 0.012))
        }
        for (const x of [-1, 1]) for (const y of [-1, 1]) flower(x * (width / 2 - bead - 0.33), y * (height / 2 - bead - 0.33), 0.125)
        for (const y of [-1, 1]) {
            flower(0, y * (height / 2 - bead - 0.2), 0.085)
            // Laurel sprays running out from the crest.
            for (const side of [-1, 1]) for (let leaf = 0; leaf < 9; leaf += 1) {
                const [t, up] = [leaf / 8, leaf % 2 ? 1 : -1]
                gilding.push(petal.clone().scale(0.062 - 0.022 * t, 0.018, 0.012).rotateZ(side * (0.18 + up * 0.5))
                    .translate(side * (0.14 + t * 0.86), y * (height / 2 - bead - 0.2) + up * 0.022 - y * 0.05 * t * t, thickness + 0.006))
            }
        }
        petal.dispose()
    }
    const parts = gilding.map(part => (part.index ? part.toNonIndexed() : part))
    const merged = mergeGeometries(parts, false)
    merged.computeBoundingSphere()
    gilding.forEach(part => part.dispose())
    return { board, bead: merged }
}

// Swags over the hall's end wall: three falls of velvet between rosettes on a
// gilt pole, a pleated tail at each end and short ones between, all fringed.
// In the wall's frame (pole at y 0), within 0.17 m of it.
function makeEndWallDrape(plain = false) {
    const cloth = []
    const fringe = []
    const sheet = (list, columns, rows, place) => {
        const plane = new THREE.PlaneGeometry(1, 1, columns, rows)
        const positions = plane.getAttribute('position')
        const colors = new Float32Array(positions.count * 3)
        for (let index = 0; index < positions.count; index += 1) {
            const [x, y, z, shade] = place((index % (columns + 1)) / columns, Math.floor(index / (columns + 1)) / rows)
            positions.setXYZ(index, x, y, z)
            colors.fill(shade, index * 3, index * 3 + 3)
        }
        plane.setAttribute('color', new THREE.BufferAttribute(colors, 3))
        plane.computeVertexNormals()
        list.push(plane)
    }
    const span = 2.72
    const fall = (across, v) => {
        // Folds hang in catenaries from both rosettes, deeper toward the hem.
        const bow = 4 * across * (1 - across)
        const fold = Math.sin(v * Math.PI * 9 + bow * 1.2)
        const loose = Math.sin(Math.PI * Math.min(1, v * 1.05 + 0.05))
        return { y: -0.02 - v * (0.2 + 0.78 * bow ** 0.85), z: 0.05 + (0.035 + 0.045 * bow) * loose + 0.024 * fold * (0.35 + 0.65 * bow), shade: (0.5 + 0.5 * (fold * 0.5 + 0.5)) * (0.75 + 0.25 * bow) }
    }
    for (const middle of [-span, 0, span]) {
        sheet(cloth, plain ? 6 : 16, plain ? 12 : 27, (across, v) => { const { y, z, shade } = fall(across, v); return [middle + (across - 0.5) * span, y, z, shade] })
        sheet(fringe, plain ? 8 : 32, plain ? 1 : 2, (across, v) => { const { y, z, shade } = fall(across, 1); return [middle + (across - 0.5) * span, y + 0.02 - v * 0.13, z + 0.008, (0.6 + 0.4 * shade) * (v > 0.2 ? 0.72 + 0.28 * Math.sin(across * 300) : 1.1)] })
    }
    const tail = (x, wide, long, slant) => {
        const place = (across, v) => {
            const pleat = Math.sin(across * Math.PI * 7)
            // Stepped hem: longest at the outside.
            const length = long * (1 - 0.45 * (slant > 0 ? 1 - across : slant < 0 ? across : Math.abs(across - 0.5) * 2))
            return [x + (across - 0.5) * wide * (0.75 + 0.35 * v), 0.03 - v * length, 0.09 + 0.036 * pleat, (0.45 + 0.55 * (pleat * 0.5 + 0.5))]
        }
        sheet(cloth, 21, 5, place)
        sheet(fringe, 21, 1, (across, v) => { const at = place(across, 1); return [at[0], at[1] + 0.02 - v * 0.1, at[2] + 0.006, 0.6 + 0.4 * at[3]] })
    }
    tail(-span * 1.5 - 0.02, 0.62, 1.75, -1)
    tail(span * 1.5 + 0.02, 0.62, 1.75, 1)
    tail(-span / 2, 0.34, 0.78, 0)
    tail(span / 2, 0.34, 0.78, 0)
    const pole = new THREE.CylinderGeometry(0.036, 0.036, span * 3 + 0.5, 12).rotateZ(Math.PI / 2).translate(0, 0.05, 0.085)
    const brass = [pole]
    for (const x of [-1.5, -0.5, 0.5, 1.5]) {
        brass.push(new THREE.SphereGeometry(0.085, 14, 8).scale(1, 1, 0.45).translate(x * span, 0.02, 0.15), new THREE.TorusGeometry(0.095, 0.016, 6, 20).translate(x * span, 0.02, 0.14))
    }
    for (const side of [-1, 1]) brass.push(new THREE.SphereGeometry(0.07, 12, 9).translate(side * (span * 1.5 + 0.27), 0.05, 0.085))
    const join = list => {
        const merged = mergeGeometries(list, false)
        list.forEach(part => part.dispose())
        merged.computeBoundingSphere()
        return merged
    }
    return { cloth: join(cloth), fringe: join(fringe), brass: join(brass) }
}

// The brass round a doorway: the line inside its arch and a strip up either pier.
const DOORWAY_BRASS = (() => {
    const strip = new THREE.BoxGeometry()
    const across = (MUSEUM_DIMENSIONS.doorwayWidth + MUSEUM_PORTAL.bandWidth) / 2
    return mergeMuseumPlacedParts([[PORTAL_ARCH_REVEAL_GEOMETRY, [0, 0, MUSEUM_PORTAL.depth]],
        ...[-1, 1].map(direction => [strip, [direction * across, 1.38, MUSEUM_PORTAL.depth + 0.004], [0.045, 2.02, 0.012]])])
})()

// (The walls round it are HallWalls; its stone and panels the hall's mouldings.)
function DoorWall({ side, centerZ, room, materials }) {
    const wallX = side * MUSEUM_DIMENSIONS.hallHalfWidth
    const rotationY = side < 0 ? Math.PI / 2 : -Math.PI / 2
    const { trim } = museumDoorAssemblyPose(side, centerZ)

    return (
        <group>
            <MuseumWithinReach x={wallX} z={centerZ} to={museumPlainDoorReach()}>
                <mesh geometry={DOORWAY_BRASS} material={ARCH_MATERIALS.doorBrass} position={trim} rotation={[0, rotationY, 0]} dispose={null} />
                <CategoryDoorSign room={room} side={side} centerZ={centerZ} materials={materials} />
            </MuseumWithinReach>
            <MuseumWithinReach x={wallX} z={centerZ} from={museumPlainDoorReach()}>
                <mesh geometry={FAR_DOORWAY_GEOMETRY} material={FAR_DOORWAY_MATERIAL} position={trim} rotation={[0, rotationY, 0]} />
            </MuseumWithinReach>
        </group>
    )
}

function FarDoorWall({ side, centerZ }) {
    const wallX = side * MUSEUM_DIMENSIONS.hallHalfWidth

    return (
        <group>
            {/* The dado runs on as three raised walnut panels on a painted
                ground, all within the 0.06 m the hall-far-wall-panel collider
                reserves in front of the wall face. */}
            <group position={[wallX - side * (HALL_WALL_THICKNESS / 2), 0, centerZ]} rotation={[0, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0]}>
                <mesh position={[0, 1.35, 0.01]} scale={[MUSEUM_DIMENSIONS.baySpacing - 0.84, 2.12, 0.02]}>
                    <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                    <meshStandardMaterial {...museumFinish('plaster')} color="#9c8c78" roughness={0.84} />
                </mesh>
                <HallRaisedPanels panels={FAR_WALL_PANELS} depths={FAR_WALL_DEPTHS} offset={0.02} />
            </group>
        </group>
    )
}

const FAR_WALL_PANELS = [-1, 0, 1].map(index => ({ x: index * 5.17, y: 1.42, width: 5.03, height: 1.72 }))
const FAR_WALL_DEPTHS = [0.018, 0.012, 0.01]
const END_WALL_PANELS = [-1, 0, 1].map(index => ({ x: index * 3.047, y: 1.42, width: 2.907, height: 1.72 }))

// Raised panels in a wall's local frame (+z out of the face), `offset` in
// front of it: frame, painted field and walnut veneer, one draw each.
function HallRaisedPanels({ panels, depths, offset = 0 }) {
    const layers = useMemo(() => createMuseumRaisedPanels(panels, depths, ARCHITECTURAL_ROUNDED_BOX), [panels, depths])
    useEffect(() => () => layers.forEach(geometry => geometry.dispose()), [layers])
    return (
        <group position={[0, 0, offset]}>
            <mesh geometry={layers[0]} material={ARCH_MATERIALS.panelFrame} receiveShadow />
            <mesh geometry={layers[1]} material={ARCH_MATERIALS.panelField} />
            <mesh geometry={layers[2]} material={museumVeneerMaterial()} />
        </group>
    )
}

// The terminal wall: the dado's panels, its rail and a gilt surround that
// frames the archive's name, all within 0.2 m of the wall (its walk stop).
const END_WALL_SURROUND = (() => {
    const [width, height, bar] = [6.3, 1.92, 0.07]
    const parts = [[0, height / 2, width + bar, bar], [0, -height / 2, width + bar, bar], [width / 2, 0, bar, height], [-width / 2, 0, bar, height]]
        .map(([x, y, w, h]) => ARCHITECTURAL_ROUNDED_BOX.clone().scale(w, h, 0.035).translate(x, y, 0.0175).toNonIndexed())
    const merged = mergeGeometries(parts, false)
    parts.forEach(part => part.dispose())
    return merged
})()
const END_WALL_DEPTHS = [0.025, 0.018, 0.014]
const HALL_END_FIXTURES = museumHallEndSconces().map(sconce => sconce.x)
// The far wall's cloth, a shade off the side walls'.
const HALL_END_TINT = (() => { const [end, side] = ['#d0bfab', '#d8c8b4'].map(hex => new THREE.Color(hex)); return [end.r / side.r, end.g / side.g, end.b / side.b] })()

function HallEndWallDado({ z }) {
    return (
        <group position={[0, 0, z]}>
            <HallRaisedPanels panels={END_WALL_PANELS} depths={END_WALL_DEPTHS} />
            <mesh position={[0, 2.36, 0.02]} scale={[9.04, 0.07, 0.04]}>
                <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                <meshStandardMaterial {...museumFinish('plaster')} color="#8f806d" roughness={0.74} />
            </mesh>
            <group position={[0, 6.12, 0.005]}>
                <DistantCloth near={END_WALL_DRAPE.cloth} far={PLAIN_END_DRAPE.cloth} material={ARCH_MATERIALS.drape} />
                <DistantCloth near={END_WALL_DRAPE.fringe} far={PLAIN_END_DRAPE.fringe} material={ARCH_MATERIALS.curtainHem} />
                <mesh geometry={END_WALL_DRAPE.brass} material={ARCH_MATERIALS.ornament} />
            </group>
            <mesh geometry={END_WALL_SURROUND} position={[0, 3.82, 0]}>
                <meshPhysicalMaterial {...museumFinish('brass')} color="#9b7747" metalness={0.54} roughness={0.38} clearcoat={0.2} />
            </mesh>
        </group>
    )
}

// Memoized: its props never change after the hall is built, and crossing a
// portal re-renders the hall (streamArtwork flips) in the middle of the jump.
const DistanceManagedDoorWall = memo(function DistanceManagedDoorWall({ side, centerZ, room, materials }) {
    if (!room) return <FarDoorWall side={side} centerZ={centerZ} />
    return <DoorWall side={side} centerZ={centerZ} room={room} materials={materials} />
})

const curtainPush = { open: 0, at: 0 }

// Hangings (and other things made in two versions) drawn plainer from far down the hall.
function DistantCloth({ near, far, beyond = museumTouch() ? 7 : 17, ...props }) {
    const cloth = useRef(null)
    useFrame(({ camera }) => {
        const at = cloth.current.matrixWorld.elements
        cloth.current.geometry = Math.hypot(at[12] - camera.position.x, at[14] - camera.position.z) > beyond ? far : near
    })
    return <mesh ref={cloth} geometry={near} dispose={null} {...props} />
}

function AnimatedPortalGate({ roomId, side, centerZ, open, onPassabilityChange, onClosedChange }) {
    const leftPanel = useRef(null)
    const rightPanel = useRef(null)
    const progress = useRef(open ? 1 : 0)
    const passable = useRef(false)
    const closed = useRef(!open)
    const rotationY = side < 0 ? Math.PI / 2 : -Math.PI / 2
    // The layout gives the open bunches their colliders from these values.
    const { panelWidth, bunchedScale, jambInset } = MUSEUM_PORTAL_CURTAIN
    const closedOffset = (panelWidth / 2) - 0.025
    const openOffset = (MUSEUM_DIMENSIONS.doorwayWidth / 2) - ((panelWidth * bunchedScale) / 2) - jambInset

    const reportPassability = useCallback((value) => {
        if (passable.current === value) return
        passable.current = value
        onPassabilityChange?.(roomId, value)
    }, [onPassabilityChange, roomId])
    const reportClosed = useCallback((value) => {
        if (closed.current === value) return
        closed.current = value
        onClosedChange?.(roomId, value)
    }, [onClosedChange, roomId])
    useLayoutEffect(() => {
        onClosedChange?.(roomId, progress.current === 0)
    }, [onClosedChange, roomId])
    useEffect(() => {
        if (!open) reportPassability(false)
        else reportClosed(false)
        requestMuseumFrames(4)
    }, [open, reportClosed, reportPassability])
    useEffect(() => () => onPassabilityChange?.(roomId, false), [onPassabilityChange, roomId])
    // Walking briskly past, the curtains billow away from the visitor a
    // little and swing back: one damped swing about their rail.
    const sway = useRef({ angle: 0, speed: 0, still: true })
    // How far the foot of the cloth trails its rail as it is drawn (m): it lags,
    // catches up, swings past and settles.
    const hem = useRef({ lag: 0, speed: 0, x: null })
    // Somebody else walking through while it is closed here parts the cloth
    // round themselves, and it falls shut behind them.
    const slit = useRef({ width: 0, at: 0 })
    const panelMatrix = useMemo(() => new THREE.Matrix4(), [])
    const gentle = useMemo(() => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, [])
    useFrame(({ camera }, frameDelta) => {
        const delta = Math.min(frameDelta, 0.05)
        const swing = sway.current
        const gateX = side * (MUSEUM_DIMENSIONS.hallHalfWidth + MUSEUM_PORTAL_CURTAIN.depth)
        const dx = camera.position.x - gateX
        const dz = camera.position.z - centerZ
        const near = Math.hypot(dx, dz)
        if (near < 7 || !swing.still) {
            // The gate faces the hall along +local z, which is -side in world x.
            const facing = -side * dx
            const hurry = MUSEUM_AMBIENT_UNIFORMS.museumVisitor.value.w
            // The curtains hang a few metres in from the hall: reach along the
            // hall and across from the doorway separately.
            const along = Math.max(0, 1 - Math.abs(dz) / 2.6)
            const across = THREE.MathUtils.clamp(1 - (Math.abs(facing) - 3) / 4, 0, 1)
            const push = gentle ? 0 : hurry * along * across * Math.sign(facing || 1)
            swing.speed += (push * 1.6 - swing.angle * 14 - swing.speed * 2.2) * delta
            swing.angle = THREE.MathUtils.clamp(swing.angle + swing.speed * delta, -0.09, 0.09)
            swing.still = Math.abs(swing.angle) < 0.0005 && Math.abs(swing.speed) < 0.001 && push === 0
            if (swing.still) swing.angle = swing.speed = 0
            for (let direction = -1; direction <= 1; direction += 2) {
                const panel = direction < 0 ? leftPanel.current : rightPanel.current
                if (!panel) continue
                // Hung from the rail: turn about the top edge, not the middle.
                const angle = swing.angle * (1 + direction * 0.18)
                panel.rotation.x = angle
                panel.position.z = -2.08 * Math.sin(angle)
            }
        }
        const target = open ? 1 : 0
        const drawing = progress.current !== target
        if (drawing) {
            progress.current = THREE.MathUtils.damp(
                progress.current,
                target,
                // Brisk enough that a boosting wheelchair meets an open doorway.
                open ? 9 : 7.5,
                Math.min(frameDelta, 0.05),
            )
            if (Math.abs(progress.current - target) < 0.001) progress.current = target
            else requestMuseumFrames(2)
        }
        const cloth = hem.current
        const part = slit.current
        const push = progress.current < 0.6 && near < 45
            ? museumCurtainPush(gateX, centerZ, MUSEUM_DIMENSIONS.doorwayWidth / 2, performance.now(), curtainPush) : null
        const wanted = push?.open ?? 0
        // The slit runs along the rail to wherever they come through.
        if (wanted > 0) part.at = part.width < 0.02 ? side * push.at : THREE.MathUtils.damp(part.at, side * push.at, 10, delta)
        const parted = wanted > 0 || part.width > 0
        if (parted) {
            part.width = THREE.MathUtils.damp(part.width, wanted, wanted > part.width ? 16 : 5, delta)
            if (wanted === 0 && part.width < 0.004) part.width = 0
            requestMuseumFrames(2)
        }
        if (drawing || cloth.lag || cloth.x === null || parted) {
            const eased = progress.current * progress.current * (3 - (2 * progress.current))
            const place = THREE.MathUtils.lerp(closedOffset, openOffset, eased)
            const wide = THREE.MathUtils.lerp(1, bunchedScale, eased)
            if (cloth.x !== null && delta > 0 && !gentle) {
                const pace = THREE.MathUtils.clamp((place - cloth.x) / delta, -5, 5)
                cloth.speed += ((-pace * 0.17 - cloth.lag) * 62 - cloth.speed * 5.2) * delta
                cloth.lag = THREE.MathUtils.clamp(cloth.lag + cloth.speed * delta, -0.5, 0.5)
                if (!drawing && Math.abs(cloth.lag) < 0.002 && Math.abs(cloth.speed) < 0.01) cloth.lag = cloth.speed = 0
                else requestMuseumFrames(2)
            }
            cloth.x = place
            for (const [panel, direction] of [[leftPanel.current, -1], [rightPanel.current, 1]]) {
                if (!panel) continue
                // Its edge by the jamb stays; the other goes to the slit.
                const shift = part.at * Math.min(1, part.width * 1.6) * (1 - eased)
                const breadth = wide + direction * -shift / panelWidth
                panel.position.x = direction * place + shift / 2
                // Gathered to `breadth`, and sheared so the foot trails the rail.
                const trail = direction * (cloth.lag * (0.35 + 0.65 * Math.min(1, wide * 1.6)) + part.width * 0.62 * (1 - eased))
                panelMatrix.set(breadth, -trail / 4.16, 0, trail / 2, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)
                panel.children[0].matrix.copy(panelMatrix)
                panel.children[0].matrixWorldNeedsUpdate = true
            }
        }
        reportPassability(open && progress.current >= MUSEUM_PORTAL_CURTAIN.passableProgress)
        reportClosed(!open && progress.current === 0)
    })

    const renderPanel = (direction, ref) => (
        <group ref={ref} position={[direction * closedOffset, 2.075, 0]}>
            <group matrixAutoUpdate={false}>
                <DistantCloth near={PORTAL_CURTAIN_GEOMETRY} far={PLAIN_CURTAIN_GEOMETRY} scale={[panelWidth, 4.16, 1]} material={ARCH_MATERIALS.curtain} receiveShadow />
                <DistantCloth near={PORTAL_CURTAIN_HEM_GEOMETRY} far={PLAIN_CURTAIN_HEM_GEOMETRY} scale={[panelWidth, 4.16, 1]} material={ARCH_MATERIALS.curtainHem} />
            </group>
        </group>
    )

    return (
        <group
            position={[
                side * (MUSEUM_DIMENSIONS.hallHalfWidth + MUSEUM_PORTAL_CURTAIN.depth),
                0,
                centerZ,
            ]}
            rotation={[0, rotationY, 0]}
        >
            <mesh position={[0, 4.2, -0.01]} scale={[MUSEUM_DIMENSIONS.doorwayWidth + 0.22, 0.16, 0.18]} material={ARCH_MATERIALS.curtainRail} castShadow>
                <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
            </mesh>
            {renderPanel(-1, leftPanel)}
            {renderPanel(1, rightPanel)}
        </group>
    )
}

function VaultedCeiling({ layout, centerZ, materials, fixtures }) {
    const { geometry, stretch } = useMemo(() => {
        const radius = MUSEUM_VAULT.radius
        const start = Math.acos(MUSEUM_DIMENSIONS.hallHalfWidth / radius)
        const end = Math.PI - start
        const count = 24
        const frontZ = centerZ + (layout.hallLength / 2)
        // Stop the vault just in front of the terminal wall. Ending on the
        // exact same plane produced the striped/hatched z-fighting visible at
        // the back of the corridor.
        const backZ = centerZ - (layout.hallLength / 2) + 0.14
        const positions = []
        const uvs = []
        const colors = []
        const indices = []
        const depthSegments = Math.min(96, Math.max(8, Math.ceil(layout.hallLength / 1.8)))
        for (let row = 0; row <= depthSegments; row += 1) {
            const z = frontZ + (backZ - frontZ) * row / depthSegments
            for (let index = 0; index <= count; index += 1) {
                const ratio = index / count
                const angle = start + (ratio * (end - start))
                const x = radius * Math.cos(angle)
                positions.push(x, museumVaultHeightAt(x), z)
                colors.push(...sampleBakedVaultIrradiance({ x, z, halfWidth: MUSEUM_DIMENSIONS.hallHalfWidth, fixtures }))
                uvs.push(ratio, row / depthSegments)
                if (row < depthSegments && index < count) {
                    const current = row * (count + 1) + index
                    const next = current + count + 1
                    indices.push(current, current + 1, next, current + 1, next + 1, next)
                }
            }
        }
        const shell = new THREE.BufferGeometry()
        shell.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        shell.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
        shell.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
        shell.setIndex(indices)
        shell.computeVertexNormals()
        return { geometry: shell, stretch: museumStretch(shell, 2) }
    }, [centerZ, fixtures, layout.hallLength])
    useEffect(() => () => geometry.dispose(), [geometry])
    useFrame(({ camera }) => {
        const { along, reach } = museumDuskReach(camera)
        stretch(along, reach)
    })

    // Transverse arches, coffers, rosettes, medallions, the impost cornice
    // and the pilasters carrying them are MuseumHallMoldings.
    return (
        <group>
            <mesh geometry={geometry} receiveShadow>
                <CeilingMaterial materials={materials} hallLength={layout.hallLength} />
            </mesh>
            <MuseumHallMoldings layout={layout} />
            <MuseumVaultPaintings layout={layout} />
        </group>
    )
}

function RoomFocalLandmark({ room, materials }) {
    const landmark = room.landmark
    const [x, , z] = landmark?.position || [0, 0, 0]
    const [landmarkCollisionWidth, landmarkHeight] = landmark?.size || [2.8, 3.8, 4.6]
    const landmarkWidth = Math.min(2.55, landmarkCollisionWidth)
    const scaleFactor = Math.max(0.86, Math.min(1.34, landmarkHeight / 3.8))
    const backdropX = x + (room.side * 0.74 * scaleFactor)
    const backdropWidth = Math.max(3.35, landmarkWidth * 1.48)
    const backdropHeight = Math.max(4.05, landmarkHeight * 1.08)
    const nicheGeometry = useMemo(() => {
        const width = Math.min(backdropWidth - 0.58, 2.7)
        const height = Math.min(backdropHeight - 0.52, 3.46)
        const springY = 0.18
        const archRise = Math.min(width * 0.48, 1.16)
        const shape = new THREE.Shape()
        shape.moveTo(-width / 2, -height / 2)
        shape.lineTo(width / 2, -height / 2)
        shape.lineTo(width / 2, springY)
        for (let segment = 0; segment <= 28; segment += 1) {
            const angle = (Math.PI * segment) / 28
            shape.lineTo(
                Math.cos(angle) * (width / 2),
                springY + (Math.sin(angle) * archRise),
            )
        }
        shape.lineTo(-width / 2, -height / 2)
        shape.closePath()
        const geometry = new THREE.ExtrudeGeometry(shape, {
            depth: 0.09,
            bevelEnabled: true,
            bevelSegments: 3,
            bevelSize: 0.045,
            bevelThickness: 0.035,
            curveSegments: 28,
            steps: 1,
        })
        geometry.translate(0, 0, -0.045)
        geometry.computeVertexNormals()
        return geometry
    }, [backdropHeight, backdropWidth])

    useEffect(() => () => {
        nicheGeometry.dispose()
    }, [nicheGeometry])
    if (!landmark) return null
    return (
        <group position={[0, 0, 0]}>
            {/* A freestanding focal wall gives the sculpture a readable
                silhouette in archive-scale rooms without adding a new light
                or requiring the actual end wall to be visible. The shallow
                dimensional shell and brass reveal keep it convincing from the
                side while leaving generous circulation on both sides. */}
            <group position={[backdropX, backdropHeight / 2, z]}>
                <mesh scale={[0.18, backdropHeight, backdropWidth]} castShadow receiveShadow>
                    <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                    <meshPhysicalMaterial
                        {...materials.joinery}
                        color="#755047"
                        emissive="#23120f"
                        emissiveIntensity={0.14}
                        roughness={0.62}
                        metalness={0.05}
                        clearcoat={0.12}
                        clearcoatRoughness={0.7}
                    />
                </mesh>
                <mesh
                    position={[-room.side * 0.11, 0, 0]}
                    scale={[0.04, backdropHeight - 0.24, backdropWidth - 0.24]}
                >
                    <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                    <meshPhysicalMaterial {...museumFinish('brass')} color="#ad8250" metalness={0.68} roughness={0.3} clearcoat={0.24} />
                </mesh>
                <mesh position={[-room.side * 0.145, 0, 0]} scale={[0.026, backdropHeight - 0.44, backdropWidth - 0.44]}>
                    <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                    <meshStandardMaterial {...museumFinish('cloth')} color="#66423a" emissive="#1d0e0c" emissiveIntensity={0.12} roughness={0.68} />
                </mesh>
                {/* Deep side stiles plus projecting crown/plinth returns turn
                    the illuminated field into architecture instead of a dark
                    card. The same shallow module is reused across rooms. */}
                {[-1, 1].map(direction => (
                    <mesh
                        key={`focal-stile-${direction}`}
                        position={[-room.side * 0.2, 0, direction * ((backdropWidth / 2) - 0.14)]}
                        scale={[0.34, backdropHeight + 0.12, 0.24]}
                        castShadow
                        receiveShadow
                    >
                        <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                        <meshPhysicalMaterial {...materials.joinery} color="#34211d" roughness={0.57} clearcoat={0.18} />
                    </mesh>
                ))}
                {[-1, 1].map(direction => (
                    <mesh
                        key={`focal-rail-${direction}`}
                        position={[-room.side * 0.21, direction * ((backdropHeight / 2) - 0.14), 0]}
                        scale={[0.36, 0.22, backdropWidth + 0.12]}
                        castShadow
                        receiveShadow
                    >
                        <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                        <meshPhysicalMaterial {...materials.joinery} color="#30201b" roughness={0.56} clearcoat={0.16} />
                    </mesh>
                ))}
            </group>
            {/* The focal sculpture sits inside a shallow, genuinely extruded
                arched niche rather than a rectangular glow card. Closely
                layered beveled shells form a brass reveal, warm inset field,
                and dark inner return that remain dimensional from oblique
                views without another transparent plane or live light. */}
            <group
                position={[backdropX - (room.side * 0.185), backdropHeight * 0.49, z]}
                rotation={[0, room.side < 0 ? Math.PI / 2 : -Math.PI / 2, 0]}
            >
                <mesh geometry={nicheGeometry} scale={[1.08, 1.08, 1]} castShadow receiveShadow>
                    <meshPhysicalMaterial {...museumFinish('brass')} color="#a77a45" metalness={0.62} roughness={0.32} clearcoat={0.28} />
                </mesh>
                <mesh geometry={nicheGeometry} position={[0, 0, 0.085]} scale={[0.94, 0.94, 0.72]} receiveShadow>
                    <meshPhysicalMaterial
                        {...museumFinish('plaster')}
                        color="#5a342c"
                        emissive="#321711"
                        emissiveIntensity={0.12}
                        roughness={0.69}
                        clearcoat={0.1}
                    />
                </mesh>
                <mesh geometry={nicheGeometry} position={[0, 0, 0.145]} scale={[0.81, 0.81, 0.48]} receiveShadow>
                    <meshPhysicalMaterial
                        {...museumFinish('plaster')}
                        color="#2c1c19"
                        emissive="#190b08"
                        emissiveIntensity={0.06}
                        roughness={0.78}
                        clearcoat={0.04}
                    />
                </mesh>
            </group>
            <group position={[x, 0, z]} scale={[landmarkWidth / 2.35, scaleFactor, landmarkWidth / 2.35]}>
                <mesh position={[0, 0.39, 0]} scale={[1.55, 0.78, 1.55]} castShadow receiveShadow>
                    <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                    <PlasterMaterial materials={materials} color="#bdb2a4" textured={false} />
                </mesh>
                <mesh position={[0, 0.83, 0]} scale={[1.7, 0.12, 1.7]} castShadow receiveShadow>
                    <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                    <meshPhysicalMaterial {...museumFinish('brass')} color="#8f6b42" metalness={0.5} roughness={0.4} clearcoat={0.22} />
                </mesh>
                {landmark.variant === 0 && (
                    <mesh position={[0, 1.7, 0]} rotation={[0.22, 0.48, 0.06]} castShadow>
                        <torusKnotGeometry args={[0.52, 0.14, 64, 10, 2, 3]} />
                        <meshPhysicalMaterial {...museumFinish('brass')} color="#a47843" metalness={0.82} roughness={0.22} clearcoat={0.3} />
                    </mesh>
                )}
                {landmark.variant === 1 && (
                    <group position={[0, 1.62, 0]}>
                        {[
                            [0, 0, 0, 0.18, 0.2, 0],
                            [0, 0.12, 0, 1.18, 0.36, 0.2],
                            [0, -0.1, 0, 0.74, 1.02, -0.18],
                        ].map((entry, index) => (
                            <mesh key={index} position={entry.slice(0, 3)} rotation={entry.slice(3)} castShadow>
                                <torusGeometry args={[0.58 - (index * 0.035), 0.075, 10, 42]} />
                                <meshPhysicalMaterial
                                    {...museumFinish('brass')}
                                    color={index === 1 ? '#c3a36e' : '#8e673c'}
                                    metalness={0.78}
                                    roughness={0.25}
                                    clearcoat={0.28}
                                />
                            </mesh>
                        ))}
                    </group>
                )}
                {landmark.variant === 2 && (
                    <group position={[0, 1.5, 0]} rotation={[0, 0.36, 0]}>
                        <mesh rotation={[0.18, 0, -0.42]} castShadow>
                            <capsuleGeometry args={[0.22, 1.18, 8, 14]} />
                            <meshPhysicalMaterial {...museumFinish('brass')} color="#a68259" metalness={0.62} roughness={0.3} clearcoat={0.32} />
                        </mesh>
                        <mesh position={[0.16, 0.55, 0.05]} scale={[0.5, 0.8, 0.5]} castShadow>
                            <sphereGeometry args={[0.55, 18, 12]} />
                            <meshPhysicalMaterial {...museumFinish('brass')} color="#c0a57c" metalness={0.48} roughness={0.34} clearcoat={0.28} />
                        </mesh>
                        <mesh position={[-0.22, -0.48, -0.08]} scale={[0.62, 0.45, 0.62]} castShadow>
                            <sphereGeometry args={[0.48, 18, 12]} />
                            <meshPhysicalMaterial {...museumFinish('brass')} color="#795735" metalness={0.66} roughness={0.28} clearcoat={0.3} />
                        </mesh>
                    </group>
                )}
            </group>
        </group>
    )
}

const CategoryRoom = memo(function CategoryRoom({ room, roomIndex, shadowsEnabled, constructed, prepared, active, gateRequested, detailed, materials, inspectionWidth, onGatePassabilityChange }) {
    const roomWidth = room.width
    const skylights = useMemo(() => museumRoomSkylights(room), [room])
    const outerWallX = room.outerX
    const wallThickness = MUSEUM_DIMENSIONS.roomWallThickness
    const ceilingY = MUSEUM_DIMENSIONS.roomCeilingY
    const ceilingFixtureY = MUSEUM_DIMENSIONS.roomFixtureY
    const lightXs = useMemo(() => museumRoomCeilingFixtureXs(room, 4), [room])
    const visibleLightXs = useMemo(() => museumSkylightCeilingFixtureXs(room, 4), [room])
    const chandeliers = useMemo(() => visibleLightXs.map(x => [x, room.centerZ]), [room.centerZ, visibleLightXs])
    const endPlacardPose = useMemo(() => museumEndWallPlacardPose(room), [room])
    const { depth: shellDepth, centerX: shellCenterX } = museumRoomShell(room)
    const runnerMaps = useMemo(() => Object.fromEntries(
        Object.entries(materials.fabric).map(([name, texture]) => [name, configureTexture(texture, {
            // The segmented runner's UVs are in metres.
            repeat: [1 / MUSEUM_MATERIAL_TILE_METERS.fabric, 1 / MUSEUM_MATERIAL_TILE_METERS.fabric],
        })]),
    ), [materials.fabric])
    useEffect(() => () => Object.values(runnerMaps).forEach(texture => texture.dispose()), [runnerMaps])
    const runnerCarpet = useMemo(() => layMuseumRunnerCarpet(shareTextureImage(museumHallCarpetTexture(museumRoomCharacter(room).dye)), room.centerZ), [room])
    useEffect(() => () => runnerCarpet.dispose(), [runnerCarpet])
    // The runner stops short of each salon rug, so rug fringe and bound
    // edges lie on the parquet rather than sinking into the runner pile.
    const runner = useMemo(() => createMuseumRoomRunnerGeometry(room, shellCenterX, Math.max(1, shellDepth - 0.48)), [room, shellCenterX, shellDepth])
    useEffect(() => () => {
        runner.fabric?.dispose()
        runner.edges?.dispose()
    }, [runner])
    const ribXs = useMemo(() => museumRoomRibXs(room), [room])
    const roomFloorFixtures = useMemo(
        () => lightXs.map(x => Number((x - room.centerX).toFixed(3))),
        [lightXs, room.centerX],
    )
    // The ceiling lamps, and the picture lights along both walls, in the polish.
    const roomFloorLamps = useMemo(() => ({ axis: 'x', rows: [
        { at: room.centerZ, y: ceilingFixtureY - 1.36, size: 0.95, gain: 0.9, along: visibleLightXs },
        ...[-1, 1].map(side => ({ at: room.centerZ + side * (roomWidth / 2 - 0.55), y: 3.9, size: 0.5, gain: 0.75,
            along: room.paintings.filter(painting => Math.sign(painting.position[2] - room.centerZ) === side).map(painting => painting.position[0]) })),
    ] }), [ceilingFixtureY, room.centerZ, room.paintings, roomWidth, visibleLightXs])
    const roomFloorOccluders = useMemo(() => [
        ...room.benches.map(item => bakedFloorOccluder(item, room.centerX, room.centerZ, 0.14)),
        ...room.plants.map(item => bakedFloorOccluder(item, room.centerX, room.centerZ, 0.075)),
        ...(room.displays || EMPTY_FIXTURES).map(item => bakedFloorOccluder(item, room.centerX, room.centerZ, 0.15)),
    ], [room.benches, room.centerX, room.centerZ, room.displays, room.plants])
    const thresholdDepth = ROOM_SHELL_INSET + HALL_WALL_THICKNESS + 0.18
    const thresholdCenterX = room.innerX + (room.side * ((ROOM_SHELL_INSET - HALL_WALL_THICKNESS) / 2))
    const roomPaintingIds = useMemo(
        () => new Set(room.paintings.map(painting => painting.id)),
        [room.paintings],
    )
    const readinessResetId = room.paintings[0]?.id
    const readinessRef = useRef({ active: false, ids: new Set() })
    const baseReadyRef = useRef(false)
    const [baseReady, setBaseReady] = useState(false)
    const readinessVersion = active ? 1 : 0
    const [allowDetail, setAllowDetail] = useState(false)
    const [gateClosed, setGateClosed] = useState(true)
    const handleGateClosedChange = useCallback((roomId, value) => {
        if (roomId === room.id) setGateClosed(value)
    }, [room.id])
    // Door architecture and the room shell must change in the same React
    // commit. Deferring residency through a timer let the open portal render
    // for one frame before its interior, which read as a black flash at the
    // threshold on fast machines and as an empty room on slower ones.
    // Fully inactive interiors stay behind an opaque physical gate and do not
    // enter the render list. A retiring room remains furnished only through
    // its short closing interval, preventing an empty doorway without paying
    // the long-session cost of rendering every concealed room.
    const interiorResident = retainMuseumRoomPresentation(active, gateClosed)
    const baseReadyCount = baseReady ? roomPaintingIds.size : 0
    const roomReady = active && baseReady
    const gateOpen = prepared && museumRoomGateOpen({ active, requested: gateRequested })
    // Nearby rooms can stream their prints behind a closed curtain. Draw the
    // interior from the first opening frame through the final closing frame.
    const interiorVisible = gateOpen || !gateClosed
    const publishBaseReady = useCallback((nextReady) => {
        if (baseReadyRef.current === nextReady) return
        baseReadyRef.current = nextReady
        setBaseReady(nextReady)
    }, [])
    const resetPaintingReadiness = useCallback(() => {
        const current = readinessRef.current
        if (!current.active && current.ids.size === 0 && !baseReadyRef.current) return
        readinessRef.current = { active: false, ids: new Set() }
        publishBaseReady(false)
    }, [publishBaseReady])
    const markPaintingReady = useCallback((paintingId) => {
        if (!active) {
            if (paintingId === readinessResetId) resetPaintingReadiness()
            return
        }
        if (!roomPaintingIds.has(paintingId)) return
        let current = readinessRef.current
        if (!current.active) {
            current = { active: true, ids: new Set() }
            readinessRef.current = current
        }
        if (current.ids.has(paintingId)) return
        // The set belongs exclusively to this room readiness cycle. Mutating it
        // avoids cloning and rerendering the entire room once for every cover;
        // React only needs the single transition when all base covers are ready.
        current.ids.add(paintingId)
        if (current.ids.size >= roomPaintingIds.size) publishBaseReady(true)
    }, [active, publishBaseReady, readinessResetId, resetPaintingReadiness, roomPaintingIds])
    const markPaintingPending = useCallback((paintingId) => {
        if (!active) {
            if (paintingId === readinessResetId) resetPaintingReadiness()
            return
        }
        let current = readinessRef.current
        if (!current.active) {
            current = { active: true, ids: new Set() }
            readinessRef.current = current
        }
        if (current.ids.delete(paintingId) || baseReadyRef.current) publishBaseReady(false)
    }, [active, publishBaseReady, readinessResetId, resetPaintingReadiness])
    useEffect(() => {
        if (!import.meta.env.DEV) return
        const current = JSON.parse(document.documentElement.dataset.museumRooms || '{}')
        current[room.id] = {
            constructed,
            prepared,
            active,
            gateRequested,
            gateOpen,
            interiorVisible,
            roomReady,
            baseReady: baseReadyCount,
            required: roomPaintingIds.size,
        }
        document.documentElement.dataset.museumRooms = JSON.stringify(current)
    }, [active, baseReadyCount, constructed, prepared, gateOpen, gateRequested, interiorVisible, room.id, roomPaintingIds.size, roomReady])
    useEffect(() => {
        if (!active || !detailed) {
            return scheduleMuseumVisibleTask(() => setAllowDetail(false), 0)
        }
        // Start sharpening the nearest wall as the visitor approaches the room.
        return scheduleMuseumVisibleTask(() => setAllowDetail(true), 120)
    }, [active, detailed])
    const roomVariant = useMemo(() => (
        [...room.id].reduce((total, character) => total + character.charCodeAt(0), 0) % 4
    ), [room.id])
    const roomTint = ['#d8cab8', '#c9cbbd', '#d3c2bb', '#c7bdaf'][roomVariant]
    // Mirrored static pairs (side walls, their contact shadows and corner
    // pilasters, the portal returns), one draw each.
    const pairs = useMemo(() => {
        const box = ARCHITECTURAL_ROUNDED_BOX
        const wall = new THREE.BoxGeometry(shellDepth, ceilingY, wallThickness)
        const strip = new THREE.BoxGeometry(Math.max(0.5, shellDepth - 0.3), 0.02, 0.12)
        const both = place => [-1, 1].map(place)
        const geometries = Object.fromEntries(Object.entries({
            walls: both(direction => [wall, [shellCenterX, ceilingY / 2, room.centerZ + direction * (roomWidth / 2)]]),
            contact: both(direction => [strip, [shellCenterX, 0.012, room.centerZ + direction * ((roomWidth / 2) - 0.245)]]),
            pilasters: both(direction => [box, [outerWallX - (room.side * 0.15), ceilingY / 2, room.centerZ + direction * ((roomWidth / 2) - 0.16)], [0.16, ceilingY - 0.2, 0.2]]),
            // Each portal return is a jamb lining with a plinth block, a
            // capital and a raised panel facing the opening, all one draw.
            returns: both(direction => {
                // Proud of the hall wall's plaster end, which it covers.
                const z = room.centerZ + (direction * ((MUSEUM_DIMENSIONS.doorwayWidth / 2) + 0.095))
                const proud = [thresholdCenterX + room.side * 0.01, z + direction * 0.01]
                return [[PLAIN_ROUNDED_BOX, [thresholdCenterX, 1.34, z], [thresholdDepth, 2.68, 0.22]],
                    [PLAIN_ROUNDED_BOX, [proud[0], 0.13, proud[1]], [thresholdDepth + 0.02, 0.26, 0.24]],
                    [PLAIN_ROUNDED_BOX, [proud[0], 2.62, proud[1]], [thresholdDepth + 0.02, 0.12, 0.24]],
                    [PLAIN_ROUNDED_BOX, [thresholdCenterX, 1.42, z - direction * 0.112], [Math.max(0.2, thresholdDepth - 0.2), 2.0, 0.014]]]
            }).flat(),
        }).map(([name, list]) => [name, mergeMuseumPlacedParts(list)]))
        wall.dispose()
        strip.dispose()
        return geometries
    }, [ceilingY, outerWallX, room.centerZ, room.side, roomWidth, shellCenterX, shellDepth, thresholdCenterX, thresholdDepth, wallThickness])
    useEffect(() => () => Object.values(pairs).forEach(geometry => geometry.dispose()), [pairs])
    // Static batches are built once, with distant rooms staggered after entry.
    // Once prepared, activation only changes visibility and cover residency.
    const presentationPaintings = room.paintings
    return (
        <group>
            <MuseumWithinReach x={room.innerX} z={room.centerZ} to={museumPlainDoorReach()}>
                <mesh position={[thresholdCenterX, -0.02, room.centerZ]} scale={[thresholdDepth, 0.16, MUSEUM_DIMENSIONS.doorwayWidth - 0.18]} receiveShadow>
                    <primitive object={THRESHOLD_FLOOR_GEOMETRY} attach="geometry" />
                    <FloorMaterial materials={materials} color="#a18a73" width={thresholdDepth} depth={MUSEUM_DIMENSIONS.doorwayWidth - 0.18} centerX={thresholdCenterX} centerZ={room.centerZ} pattern="threshold" inset={0} />
                </mesh>
                <mesh position={[thresholdCenterX, 0.055, room.centerZ]} scale={[thresholdDepth - 0.08, 0.025, MUSEUM_DIMENSIONS.doorwayWidth - 0.38]} material={ARCH_MATERIALS.thresholdBrass}>
                    <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                </mesh>
                <mesh geometry={pairs.returns} material={ARCH_MATERIALS.returns} />
            </MuseumWithinReach>
            {/* Deferred interiors remain behind closed physical gates. Once built,
                their presentation stays resident and visibility remains cheap. */}
            {constructed && <group updateMatrixWorld={updateVisibleGroupMatrices} visible={interiorVisible} name={`museum-interior-${room.id}`}>
                <MuseumRoomFurnishings room={room} roomIndex={roomIndex} materials={materials} shadowsEnabled={shadowsEnabled} />
                <BakedIrradianceFloor
                    position={[room.centerX, -0.11, room.centerZ]}
                    size={[room.depth, roomWidth]}
                    materials={materials}
                    color="#cbb093"
                    fixtures={roomFloorFixtures}
                    occluders={roomFloorOccluders}
                    skylights={skylights}
                    lamps={roomFloorLamps}
                />
            {runner.fabric && <mesh geometry={runner.fabric} receiveShadow>
                <meshStandardMaterial {...runnerMaps} map={runnerCarpet} normalScale={[0.26, 0.26]} color="#d8c8c4" roughness={0.96} />
            </mesh>}
            {runner.edges && <mesh geometry={runner.edges}>
                {/* (Lacquered, however thinly, like the hall's: one shader for both.) */}
                <meshPhysicalMaterial {...museumFinish('brass')} color="#a47a43" metalness={0.48} roughness={0.42} clearcoat={0.001} />
            </mesh>}
            <mesh position={[shellCenterX, ceilingY, room.centerZ]}>
                <boxGeometry args={[shellDepth, 0.18, roomWidth]} />
                <PlasterMaterial materials={materials} color="#e9e2d8" textured={false} />
            </mesh>
            <MuseumRoomArchitecture room={room} shellCenterX={shellCenterX} shellDepth={shellDepth} ribXs={ribXs} fixtureXs={visibleLightXs} />
            <MuseumCofferedCeiling room={room} />
            <MuseumSkylights room={room} />
            <mesh position={[outerWallX, ceilingY / 2, room.centerZ]}>
                <boxGeometry args={[wallThickness, ceilingY, roomWidth]} />
                <PlasterMaterial materials={materials} color={ROOM_PAINT} />
            </mesh>
            <RoomWallpaperSurfaces
                room={room}
                paintings={presentationPaintings}
                skylights={skylights}
                shellCenterX={shellCenterX}
                shellDepth={shellDepth}
                ceilingY={ceilingY}
                materials={materials}
                wallThickness={wallThickness}
                color={roomTint}
            />
            <mesh geometry={pairs.walls}>
                <PlasterMaterial materials={materials} color={ROOM_PAINT} />
            </mesh>
            {/* Contact shadow along the profiled skirting (face 0.184 m from
                the wall line): narrow, so the parquet's oak border reads beyond it. */}
            <mesh geometry={pairs.contact}>
                <meshBasicMaterial color="#160f0c" transparent opacity={0.32} depthWrite={false} />
            </mesh>
            <mesh geometry={pairs.pilasters} material={ARCH_MATERIALS.pilaster} />
            <group position={endPlacardPose.backing}>
                {/* A walnut board with scooped corners, a field of the ceiling's
                    blue-green cloth inside its gilding, turned to face the room. */}
                <group rotation={[0, endPlacardPose.rotationY, 0]} position={[-room.side * -0.03, 0, 0]}>
                    <mesh geometry={END_PLACARD.board} material={ARCH_MATERIALS.signBoard} receiveShadow />
                    <mesh position={[0, 0, 0.052]} scale={[5.28, 1.88, 0.006]} material={placardField(museumRoomCharacter(room).dye)}>
                        <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                    </mesh>
                    <mesh geometry={END_PLACARD.bead} material={ARCH_MATERIALS.ornament} />
                </group>
            </group>
            <LabelPlane
                title={room.name}
                subtitle={`${room.albums.length} ${room.albums.length === 1 ? 'collection' : 'collections'}`}
                position={endPlacardPose.label}
                rotation={[0, endPlacardPose.rotationY, 0]}
                size={[4.25, 0.94]}
            />
            <GalleryFrameShells
                paintings={presentationPaintings}
                materials={materials}
            />
            <RoomPlaqueBatch paintings={presentationPaintings} />
            <RoomPlaceholderBatch paintings={presentationPaintings} />
            <InstancedPictureLights paintings={presentationPaintings} />
            <CameraAwareRoomPaintings
                room={room}
                paintings={presentationPaintings}
                active={interiorResident}
                foreground={detailed}
                allowDetail={allowDetail}
                inspectionWidth={inspectionWidth}
                onTexturePending={markPaintingPending}
                onTextureReady={markPaintingReady}
                readinessVersion={readinessVersion}
            />
            <MuseumChandeliers positions={chandeliers} ceilingY={ceilingFixtureY} materials={materials} />
            </group>}
            <MuseumWithinReach x={room.innerX} z={room.centerZ} to={museumPlainDoorReach()}>
            <AnimatedPortalGate
                roomId={room.id}
                side={room.side}
                centerZ={room.centerZ}
                open={gateOpen}
                onPassabilityChange={onGatePassabilityChange}
                onClosedChange={handleGateClosedChange}
            />
            </MuseumWithinReach>
        </group>
    )
})

const MainHall = memo(function MainHall({ layout, streamArtwork, preparedRooms, activeRoomId, activeRoomIds, materials, reflectionsEnabled, shadowsEnabled, inspectionWidth, onGatePassabilityChange }) {
    const hallCenterZ = (MUSEUM_DIMENSIONS.lobbyFrontZ + layout.hallBackZ) / 2
    const bayCount = Math.max(1, Math.ceil(layout.rooms.length / 2))
    const bays = useMemo(() => Array.from({ length: bayCount }, (_, index) => ({
        centerZ: MUSEUM_DIMENSIONS.firstBayZ - (index * MUSEUM_DIMENSIONS.baySpacing),
        left: layout.rooms.find(room => room.bay === index && room.side === -1),
        right: layout.rooms.find(room => room.bay === index && room.side === 1),
    })), [bayCount, layout.rooms])
    const activeRoomList = useMemo(() => {
        const roomById = new Map(layout.rooms.map(room => [room.id, room]))
        return [...new Set([activeRoomId, ...(activeRoomIds || [])].filter(Boolean))]
            .map(id => roomById.get(id))
            .filter(Boolean)
            // Prepare both doors in the current bay. Only activeRoomId is
            // allowed to request its curtain; the paired room remains ready
            // and closed until the visitor actually approaches it.
            .slice(0, 2)
    }, [activeRoomId, activeRoomIds, layout.rooms])
    const residentRooms = useMemo(
        () => new Set(activeRoomList.map(room => room.id)),
        [activeRoomList],
    )
    const detailedRoom = useMemo(
        () => layout.rooms.find(room => room.id === activeRoomId) || null,
        [activeRoomId, layout.rooms],
    )
    // Keep a fixed light count in Three's renderer. Mounting spotlights only as
    // a room became detailed changed shader defines during a walking frame and
    // forced every lit material to compile a new program on the spot.
    const practicalRoom = detailedRoom || layout.rooms[0]
    const practicalFixtureXs = useMemo(
        () => (practicalRoom ? museumRoomCeilingFixtureXs(practicalRoom, 4) : EMPTY_FIXTURES),
        [practicalRoom],
    )
    // Keep fixtures between the transverse ceiling ribs. Their matching light
    // sources are stationary so illumination cannot jump or flash while walking.
    const ceilingLights = useMemo(() => [7, ...bays.map(bay => bay.centerZ)]
        .filter(z => z > layout.hallBackZ), [bays, layout.hallBackZ])
    const chandelierPositions = useMemo(() => ceilingLights.map(z => [0, z]), [ceilingLights])
    const hallSconcePlacements = useMemo(() => museumHallSconcePlacements(layout), [layout])
    const decals = useMemo(() => museumGalleryDecals(layout, { ceilingLights, sconces: hallSconcePlacements }),
        [layout, ceilingLights, hallSconcePlacements])
    const hallFloorFixtures = useMemo(
        () => ceilingLights.map(z => z - hallCenterZ),
        [ceilingLights, hallCenterZ],
    )
    // What the polish mirrors: the chandeliers down the middle, and the sconces
    // along either wall.
    const hallFloorLamps = useMemo(() => ({ axis: 'z', rows: [
        { at: 0, y: museumVaultHeightAt(0) - 1.36, size: 0.95, gain: 1, along: ceilingLights },
        ...[-1, 1].map(side => ({ at: side * 4.25, y: 3.8, size: 0.24, gain: 0.8, along: hallSconcePlacements.filter(sconce => sconce.side === side).map(sconce => sconce.z) })),
    ] }), [ceilingLights, hallSconcePlacements])
    const hallFloorOccluders = useMemo(() => [
        bakedFloorOccluder(layout.desk, 0, hallCenterZ, 0.16),
        ...layout.dressing.lobbyPlants.map(item => bakedFloorOccluder(item, 0, hallCenterZ, 0.075)),
        ...layout.dressing.hallPlants.map(item => bakedFloorOccluder(item, 0, hallCenterZ, 0.075)),
        ...layout.dressing.displays.filter(item => !item.roomId).map(item => bakedFloorOccluder(item, 0, hallCenterZ, 0.15)),
    ], [hallCenterZ, layout.desk, layout.dressing.displays, layout.dressing.hallPlants, layout.dressing.lobbyPlants])
    return (
        <group>
            <BakedIrradianceFloor
                position={[0, -0.11, hallCenterZ]}
                size={[MUSEUM_DIMENSIONS.hallHalfWidth * 2, layout.hallLength]}
                materials={materials}
                color="#cbb093"
                mode="hall"
                fixtures={hallFloorFixtures}
                occluders={hallFloorOccluders}
                lamps={hallFloorLamps}
            />
            <VaultedCeiling layout={layout} centerZ={hallCenterZ} materials={materials} fixtures={ceilingLights} />
            <HallWalls layout={layout} materials={materials} sconces={hallSconcePlacements} />
            {bays.map(bay => (
                <group key={bay.centerZ}>
                    <DistanceManagedDoorWall
                        side={-1}
                        centerZ={bay.centerZ}
                        room={bay.left}
                        materials={materials}
                    />
                    <DistanceManagedDoorWall
                        side={1}
                        centerZ={bay.centerZ}
                        room={bay.right}
                        materials={materials}
                    />
                </group>
            ))}
            <HallEndWallDado z={layout.hallBackZ + 0.135} />
            {/* A shallow terminal frame physically separates the perpendicular
                surfaces, so texture sampling can never expose a coplanar seam. */}
            {[-1, 1].map(side => (
                <mesh
                    key={`terminal-pilaster-${side}`}
                    position={[side * (MUSEUM_DIMENSIONS.hallHalfWidth - 0.16), MUSEUM_DIMENSIONS.hallHeight / 2, layout.hallBackZ + 0.18]}
                    material={ARCH_MATERIALS.pilaster}
                >
                    <boxGeometry args={[0.24, MUSEUM_DIMENSIONS.hallHeight - 0.12, 0.18]} />
                </mesh>
            ))}
            <group position={[0, 3.82, layout.hallBackZ + 0.205]}>
                <mesh position={[0, 0, -0.025]} scale={[5.35, 1.16, 0.11]} castShadow receiveShadow>
                    <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                    <meshPhysicalMaterial
                        {...materials.joinery}
                        color="#9b7747"
                        metalness={0.54}
                        roughness={0.38}
                        clearcoat={0.2}
                    />
                </mesh>
                <mesh position={[0, 0, 0.055]} scale={[5.08, 0.9, 0.055]} material={ARCH_MATERIALS.signField}>
                    <primitive object={ARCHITECTURAL_ROUNDED_BOX} attach="geometry" />
                </mesh>
                <LabelPlane
                    title="Ian Truong Photography"
                    subtitle="The virtual archive"
                    position={[0, 0, 0.12]}
                    size={[4.82, 0.76]}
                    renderOrder={22}
                />
            </group>
            {layout.rooms.map((room, roomIndex) => (
                <CategoryRoom
                    key={room.id}
                    room={room}
                    roomIndex={roomIndex}
                    shadowsEnabled={shadowsEnabled}
                    constructed={preparedRooms.constructed.has(room.id)}
                    prepared={preparedRooms.ready.has(room.id)}
                    active={residentRooms.has(room.id)}
                    gateRequested={activeRoomId === room.id}
                    detailed={streamArtwork && activeRoomId === room.id}
                    materials={materials}
                    inspectionWidth={inspectionWidth}
                    onGatePassabilityChange={onGatePassabilityChange}
                />
            ))}
            {practicalRoom && (
                <RoomCeilingPracticalLights
                    fixtureXs={practicalFixtureXs}
                    fixtureCeilingY={MUSEUM_DIMENSIONS.roomFixtureY}
                    room={practicalRoom}
                    qualityLighting={reflectionsEnabled}
                    enabled={Boolean(detailedRoom)}
                />
            )}
            <MuseumChandeliers
                sight={MUSEUM_HALL_SIGHT}
                positions={chandelierPositions}
                ceilingY={museumVaultHeightAt(0)}
                materials={materials}
            />
            <MuseumDressing
                layout={layout}
                materials={materials}
                LabelPlane={LabelPlane}
                PlasterMaterial={PlasterMaterial}
                WoodMaterial={WoodMaterial}
                reflectionsEnabled={reflectionsEnabled}
            />
            <MuseumDecalSet {...decals} />
        </group>
    )
})

function focusedPainting(layout, wing, camera, direction, reach = 2.9) {
    camera.getWorldDirection(direction)
    let best = null
    let bestScore = Number.POSITIVE_INFINITY
    const groups = wing ? [wing.portals, museumEnterablePrints(wing)] : layout.rooms
        .filter(room => Math.abs(room.centerZ - camera.position.z) <= room.width / 2 + reach
            && Math.abs(room.centerX - camera.position.x) <= room.depth / 2 + reach)
        .map(room => room.paintings)
    for (const paintings of groups) {
        for (const painting of paintings) {
            const dx = painting.position[0] - camera.position.x
            const dy = painting.position[1] - camera.position.y
            const dz = painting.position[2] - camera.position.z
            const distanceSquared = dx * dx + dy * dy + dz * dz
            if (distanceSquared > reach * reach) continue
            const distance = Math.sqrt(distanceSquared)
            const inverseDistance = distance > 0 ? 1 / distance : 0
            const alignment = (
                (direction.x * dx * inverseDistance)
                + (direction.y * dy * inverseDistance)
                + (direction.z * dz * inverseDistance)
            )
            if (alignment < 0.8) continue
            const [normalX = 0, normalY = 0, normalZ = 1] = painting.normal || []
            const frontFacing = -(
                (normalX * dx * inverseDistance)
                + (normalY * dy * inverseDistance)
                + (normalZ * dz * inverseDistance)
            )
            if (frontFacing < 0.08) continue
            const score = distance + ((1 - alignment) * 7)
            if (score < bestScore) {
                best = painting
                bestScore = score
            }
        }
    }
    return best
}

// What pressing E (or tapping) on the focused painting, print or portal does.
function museumPortalPrompt(focused, wing) {
    if (focused.kind === 'prop') return focused.label
    if (focused.isPhotoExit) return <>Back to <strong>{wing?.album?.title ?? 'the album'}</strong></>
    if (focused.isExit) return 'Return to gallery'
    if (focused.isPrint) return <>Step into <strong>this photo</strong></>
    return <>Jump into <strong>{focused.album.title}</strong></>
}

const MUSEUM_CAMERA_VIEW_KEY = 'museum-camera-view'

function readMuseumCameraView(storage) {
    try {
        return storage.getItem(MUSEUM_CAMERA_VIEW_KEY) === 'third' ? 'third' : 'first'
    } catch {
        return 'first'
    }
}

function writeMuseumCameraView(storage, view) {
    try {
        storage.setItem(MUSEUM_CAMERA_VIEW_KEY, view)
    } catch {
        // Private browsing: the choice lasts for this visit.
    }
}

function museumSeatActionLabel({ riding, bench }) {
    if (riding) return 'Get out'
    if (bench === 'seated') return 'Stand up'
    return bench === 'nearby' ? 'Sit on bench' : 'Ride wheelchair'
}

function MuseumTouchControls({ input, onPause, riding, thirdPerson = false, onThirdPerson }) {
    const stick = useRef(null)
    const knob = useRef(null)
    const lastLook = useRef({ x: 0, y: 0 })
    const [crouching, setCrouching] = useState(() => input.current.crouch.wanted)
    // Jumping, emotes and wheelchairs stand the visitor up; keep the toggle honest.
    useEffect(() => {
        const timer = window.setInterval(() => setCrouching(input.current.crouch.wanted), 250)
        return () => window.clearInterval(timer)
    }, [input])

    const resetMovement = () => {
        input.current.moveX = 0
        input.current.moveY = 0
        if (knob.current) knob.current.style.transform = 'translate3d(0, 0, 0)'
    }

    const updateMovement = (event) => {
        const rect = stick.current?.getBoundingClientRect()
        if (!rect) return
        const radius = Math.min(rect.width, rect.height) * 0.34
        const rawX = event.clientX - (rect.left + (rect.width / 2))
        const rawY = event.clientY - (rect.top + (rect.height / 2))
        const length = Math.hypot(rawX, rawY)
        const scale = length > radius ? radius / length : 1
        const x = rawX * scale
        const y = rawY * scale
        input.current.moveX = x / radius
        input.current.moveY = y / radius
        markMuseumInteractionBusy()
        if (knob.current) knob.current.style.transform = `translate3d(${x}px, ${y}px, 0)`
    }

    useEffect(() => () => {
        input.current.moveX = 0
        input.current.moveY = 0
        input.current.lookX = 0
        input.current.lookY = 0
        resetMuseumJump(input.current.jump)
    }, [input])

    return (
        <div className="museum-touch-controls">
            <div
                className="museum-look-zone"
                aria-label="Drag to look around"
                onPointerDown={(event) => {
                    event.preventDefault()
                    lastLook.current = { x: event.clientX, y: event.clientY }
                    event.currentTarget.setPointerCapture(event.pointerId)
                }}
                onPointerMove={(event) => {
                    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
                    input.current.lookX += event.clientX - lastLook.current.x
                    input.current.lookY += event.clientY - lastLook.current.y
                    markMuseumInteractionBusy()
                    lastLook.current = { x: event.clientX, y: event.clientY }
                }}
            >
                <span>Drag to look</span>
            </div>
            <div
                ref={stick}
                className="museum-joystick"
                aria-label="Movement joystick"
                onPointerDown={(event) => {
                    event.preventDefault()
                    event.currentTarget.setPointerCapture(event.pointerId)
                    updateMovement(event)
                }}
                onPointerMove={(event) => {
                    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
                    updateMovement(event)
                }}
                onPointerUp={resetMovement}
                onPointerCancel={resetMovement}
                onLostPointerCapture={resetMovement}
            >
                <div ref={knob} className="museum-joystick-knob" />
                <span>Move</span>
            </div>
            {!riding && <button
                className="museum-touch-jump"
                type="button"
                aria-label="Jump"
                onPointerDown={(event) => {
                    event.preventDefault()
                    event.currentTarget.setPointerCapture(event.pointerId)
                    standMuseumCrouch(input.current.crouch)
                    setCrouching(false)
                    pressMuseumJump(input.current.jump)
                    markMuseumInteractionBusy()
                }}
                onPointerUp={() => releaseMuseumJump(input.current.jump)}
                onPointerCancel={() => releaseMuseumJump(input.current.jump)}
                onLostPointerCapture={() => releaseMuseumJump(input.current.jump)}
                onClick={(event) => {
                    // Keyboard and assistive activation have no pointer-down.
                    if (event.detail !== 0) return
                    standMuseumCrouch(input.current.crouch)
                    setCrouching(false)
                    pressMuseumJump(input.current.jump)
                    releaseMuseumJump(input.current.jump)
                }}
            >
                <span aria-hidden="true">↑</span>
                Jump
            </button>}
            {!riding && <button
                className="museum-touch-crouch"
                type="button"
                aria-pressed={crouching}
                onClick={() => {
                    input.current.emote = null
                    toggleMuseumCrouch(input.current.crouch)
                    setCrouching(input.current.crouch.wanted)
                    markMuseumInteractionBusy()
                }}
            >
                <span aria-hidden="true">↓</span>
                Crouch
            </button>}
            {onThirdPerson && <button className="museum-touch-view" type="button" aria-pressed={thirdPerson}
                onClick={() => onThirdPerson(!thirdPerson)}>
                Third person
            </button>}
            <button className="museum-touch-pause" type="button" onClick={onPause}>Pause</button>
        </div>
    )
}

function addMouseLook(input, x, y) {
    if (input.current.emoteWheelOpen) return
    if (!x && !y) return
    markMuseumInteractionBusy()
    const deltaX = THREE.MathUtils.clamp(x, -96, 96)
    const deltaY = THREE.MathUtils.clamp(y, -96, 96)
    input.current.lookX = THREE.MathUtils.clamp(input.current.lookX + deltaX, -240, 240)
    input.current.lookY = THREE.MathUtils.clamp(input.current.lookY + deltaY, -240, 240)
}

function MuseumDragLook({ input }) {
    const lastPoint = useRef(null)
    return <div className="museum-drag-look" onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        lastPoint.current = { x: event.clientX, y: event.clientY }
    }} onPointerMove={event => {
        if (!lastPoint.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return
        addMouseLook(input, event.clientX - lastPoint.current.x, event.clientY - lastPoint.current.y)
        lastPoint.current = { x: event.clientX, y: event.clientY }
    }} onLostPointerCapture={() => { lastPoint.current = null }} />
}

// How far a visitor can look up or down (radians, about 77 degrees): far
// enough to take in a skylight or the floor, short of flipping over.
const MUSEUM_LOOK_PITCH = 1.35

function NativePointerLockControls({ input, onLock, onUnlock }) {
    const gl = useThree(state => state.gl)

    useEffect(() => {
        let lockedAt = 0
        let ownedLock = false
        const handleLockChange = () => {
            input.current.lookX = 0
            input.current.lookY = 0
            if (document.pointerLockElement === gl.domElement) {
                ownedLock = true
                lockedAt = performance.now()
                onLock()
            } else if (ownedLock) {
                ownedLock = false
                onUnlock()
            }
        }
        const handleMouseMove = (event) => {
            if (document.pointerLockElement !== gl.domElement) return
            // Safari and Firefox can emit a synthetic relative-mouse burst
            // immediately after pointer lock. Dropping that short handshake
            // window prevents the one-event 90-degree camera snap.
            if (performance.now() - lockedAt < 70) return
            addMouseLook(input, Number(event.movementX) || 0, Number(event.movementY) || 0)
        }
        document.addEventListener('pointerlockchange', handleLockChange)
        document.addEventListener('mousemove', handleMouseMove)
        return () => {
            document.removeEventListener('pointerlockchange', handleLockChange)
            document.removeEventListener('mousemove', handleMouseMove)
        }
    }, [gl, input, onLock, onUnlock])

    return null
}

// Third person: the camera R3F owns stays at the player's eyes, so movement,
// collisions, focus and the shared pose are unchanged. A second camera placed
// behind the shoulder draws the frame (MuseumViewRenderer). It swings out and
// back with an eased blend, pulls in at once when something is in the way and
// eases back out, and never leaves the space the eyes can already reach.
function placeThirdPersonView(view, camera, world, passableRoomIds, yaw, pitch, delta, seated = false, riding = false) {
    const config = MUSEUM_THIRD_PERSON
    view.progress = THREE.MathUtils.clamp(view.progress + (view.wanted ? 1 : -1) * delta / config.transition, 0, 1)
    const amount = museumThirdPersonBlend(view.progress)
    if (!view.wanted && view.progress > 0) view.requestFrames?.(2)
    if (amount <= 0.001) {
        view.active = false
        view.selfVisible = false
        view.arm = config.distance
        return
    }
    const pivot = camera.position
    const space = seated ? museumWorldWithoutBenches(world) : world
    const minY = seated ? config.benchMinY : riding ? config.chairMinY : config.minY
    const target = museumThirdPersonCamera(space, pivot, yaw, pitch, config.distance, amount, passableRoomIds, minY)
    // Keep frames coming while the view swings or the arm eases back out.
    if (amount < 1 && view.wanted || view.arm < target.length - 0.005) view.requestFrames?.(2)
    view.arm = museumThirdPersonArm(Math.min(view.arm ?? config.distance, config.distance), target.length, delta)
    const placed = museumThirdPersonCamera(space, pivot, yaw, pitch, view.arm, amount, passableRoomIds, minY)
    const viewCamera = view.camera ??= camera.clone()
    viewCamera.position.set(placed.x, placed.y, placed.z)
    // Steady in third person: the first-person sway and roll ease away.
    view.look.setFromEuler(view.euler.set(pitch, yaw, 0, 'YXZ'))
    viewCamera.quaternion.copy(camera.quaternion).slerp(view.look, amount)
    if (viewCamera.fov !== camera.fov || viewCamera.aspect !== camera.aspect || viewCamera.near !== camera.near) {
        Object.assign(viewCamera, { fov: camera.fov, aspect: camera.aspect, near: camera.near, far: camera.far })
        viewCamera.updateProjectionMatrix()
    }
    view.active = true
    view.selfVisible = Math.hypot(placed.x - pivot.x, placed.y - pivot.y, placed.z - pivot.z) > config.hideSelfWithin
}

function PlayerController({ layout, wing, startAtPainting, enabled, retainMovement, passableRoomIds, touchMode, touchInput, preferences, motionSuppressed, developmentJump, chairs, ride, visitorPose, selfPose, thirdPerson, onThirdPerson, visitorColliders, onEmoteStatus, onWheelchairStatus, onActiveRoom, onNearbyRooms, onFocusedPainting, onApproachPainting, onOpenAlbum }) {
    const camera = useThree(state => state.camera)
    const initialTouchMode = useRef(touchMode)
    const wheelchairStatus = useRef('')
    const collisionCache = useRef(null)
    const keys = useRef(new Set())
    const lastRoom = useRef(null)
    const lastNearbyRooms = useRef('')
    const lastFocused = useRef(null)
    const approachProbe = useRef({ time: -Infinity, painting: null })
    const lastSavedAt = useRef(0)
    const lastProbeAt = useRef(0)
    const lastProbePosition = useRef(null)
    const gaitPhase = useRef(0)
    const lastFootstep = useRef(-1)
    const footstepAudio = useRef(null)
    const lookYaw = useRef(0)
    const lookPitch = useRef(0)
    const cameraRoll = useRef(0)
    const cameraPitchOffset = useRef(0)
    const cameraYawOffset = useRef(0)
    const previousSpeed = useRef(0)
    const chairSpeed = useRef(0)
    const parkedChair = useRef(null)
    // { seat, world } while sitting on a bench (see museumBenches).
    const benchSeat = useRef(null)
    const parkedSequence = useRef(0)
    const pendingBoard = useRef(null)
    const lookReady = useRef(false)
    const jumpProbe = useRef({ elapsed: 0, peak: 0, takeoffs: 0, landings: 0, steps: 0, lastReport: -1 })
    const touchEuler = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), [])
    const forward = useMemo(() => new THREE.Vector3(), [])
    const right = useMemo(() => new THREE.Vector3(), [])
    const movement = useMemo(() => new THREE.Vector3(), [])
    const velocity = useMemo(() => new THREE.Vector3(), [])
    const focusDirection = useMemo(() => new THREE.Vector3(), [])
    useEffect(() => {
        if (enabled) {
            footstepAudio.current ??= createMuseumFootstepAudio()
            footstepAudio.current?.context.resume?.().catch(() => {})
            return undefined
        }
        if (footstepAudio.current) return undefined
        // Opening the sound device holds the page for 140 ms, and longer on a
        // busy machine. Do it in an idle moment behind the start screen, or at
        // the latest on the press that starts the walk, never in its first
        // frames. The enabling click still resumes it, inside the same gesture.
        const idle = typeof window.requestIdleCallback === 'function' ? callback => window.requestIdleCallback(callback, { timeout: 2500 }) : callback => window.setTimeout(callback, 120)
        let waiting = true
        const prepare = () => {
            if (footstepAudio.current) return
            footstepAudio.current = createMuseumFootstepAudio()
            if (footstepAudio.current) prepareMuseumSound(footstepAudio.current.context, idle)
        }
        idle(() => { if (waiting) prepare() })
        window.addEventListener('pointerdown', prepare, { capture: true, once: true })
        window.addEventListener('keydown', prepare, { capture: true, once: true })
        return () => {
            waiting = false
            window.removeEventListener('pointerdown', prepare, { capture: true })
            window.removeEventListener('keydown', prepare, { capture: true })
        }
    }, [enabled])

    useEffect(() => () => {
        footstepAudio.current?.context?.close?.().catch(() => {})
        footstepAudio.current = null
    }, [])

    useEffect(() => {
        const returningFromAlbum = tabStorage.getItem(RETURN_KEY) === 'true'
        tabStorage.removeItem(RETURN_KEY)
        const restored = returningFromAlbum
            ? safeSessionPosition(layout)
            : { x: layout.spawn[0], z: layout.spawn[2] }
        camera.position.set(restored.x, layout.spawn[1], restored.z)
        if (returningFromAlbum) {
            camera.lookAt(restored.x, layout.spawn[1], restored.z - 1)
        } else {
            camera.lookAt(layout.desk.position[0], layout.desk.surfaceY + 0.24, layout.desk.position[2])
        }
        // Publish the restored residency before controls are enabled. A return
        // from an album can place the camera deep inside a large room, where
        // waiting for the first input frame would otherwise prepare only the
        // entrance behind the visitor and then visibly upgrade the room.
        const painting = startAtPainting && !returningFromAlbum ? firstMuseumPainting(layout) : null
        if (painting) {
            if (startAtPainting === 'avatar-view') {
                const { cameraX, cameraZ, avatarX, avatarZ } = museumAvatarPreviewView(painting)
                camera.position.set(cameraX, layout.spawn[1], cameraZ)
                camera.lookAt(avatarX, 1.04, avatarZ)
            } else {
                const watching = startAtPainting === 'portal-view'
                const [x, y, z] = painting.position
                const [nx, , nz] = painting.normal
                const distance = watching ? 3.55 : 2.25
                const sideways = watching ? 2.35 : 0
                camera.position.set(x + nx * distance + nz * sideways, layout.spawn[1], z + nz * distance - nx * sideways)
                camera.lookAt(x + nx * (watching ? 0.95 : 0), y - (watching ? 0.56 : 0), z + nz * (watching ? 0.95 : 0))
            }
            restored.x = camera.position.x
            restored.z = camera.position.z
        }
        const restoredRoom = nearestMuseumRoom(layout, restored)
        const restoredNearbyRooms = nearbyMuseumRoomIds(layout, restored, initialTouchMode.current ? 15 : 20)
        lastRoom.current = restoredRoom
        lastNearbyRooms.current = restoredNearbyRooms.join('|')
        onActiveRoom(restoredRoom)
        onNearbyRooms(restoredNearbyRooms)
    }, [camera, layout, onActiveRoom, onNearbyRooms, startAtPainting])

    useEffect(() => {
        if (!enabled) {
            // The previous rendered frame contains procedural gait pitch/yaw.
            // Restore the visitor-authored look before clearing those offsets so
            // repeated pause/background cycles cannot absorb sway into the view.
            // Skip this on the initial disabled mount, where the authored lobby
            // camera.lookAt should remain untouched.
            if (lookReady.current) {
                camera.rotation.set(lookPitch.current, lookYaw.current, 0, 'YXZ')
            }
            lookReady.current = false
            touchInput.current.lookX = 0
            touchInput.current.lookY = 0
            if (!retainMovement) keys.current.clear()
            lastFocused.current = null
            wheelchairStatus.current = null
            touchInput.current.wheelchairAction = false
            touchInput.current.emote = null
            resetMuseumJump(touchInput.current.jump)
            velocity.set(0, 0, 0)
            chairSpeed.current = 0
            previousSpeed.current = 0
            cameraPitchOffset.current = 0
            cameraYawOffset.current = 0
            cameraRoll.current = 0
            // A pause keeps a crouch; portals and seats stand the visitor up.
            camera.position.y = ride.current ? MUSEUM_WHEELCHAIR.eyeHeight
                : benchSeat.current ? benchSeat.current.seat.seatY + MUSEUM_BENCH.eyeAboveSeat
                    : layout.spawn[1] - touchInput.current.crouch.amount * MUSEUM_CROUCH.eyeDrop
            return
        }
        touchEuler.setFromQuaternion(camera.quaternion, 'YXZ')
        lookYaw.current = touchEuler.y
        lookPitch.current = THREE.MathUtils.clamp(touchEuler.x, -MUSEUM_LOOK_PITCH, MUSEUM_LOOK_PITCH)
        cameraRoll.current = 0
        cameraPitchOffset.current = 0
        cameraYawOffset.current = 0
        previousSpeed.current = 0
        camera.rotation.order = 'YXZ'
        camera.rotation.set(lookPitch.current, lookYaw.current, 0, 'YXZ')
        touchInput.current.lookX = 0
        touchInput.current.lookY = 0
        lookReady.current = true
    }, [camera, enabled, retainMovement, layout.spawn, ride, touchEuler, touchInput, velocity])

    useEffect(() => {
        const onKeyDown = (event) => {
            if (event.defaultPrevented || event.isComposing || museumKeyboardTargetsControl(event)) return
            if (touchInput.current.emoteWheelOpen) return
            if (!enabled) {
                if (retainMovement && MUSEUM_MOVEMENT_KEYS.has(event.code)) keys.current.add(event.code)
                return
            }
            keys.current.add(event.code)
            if (event.code === 'KeyF' && !event.repeat) {
                event.preventDefault()
                touchInput.current.wheelchairAction = true
            }
            if (event.code === 'KeyV' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && thirdPerson) {
                event.preventDefault()
                onThirdPerson?.(!thirdPerson.current.wanted)
                markMuseumInteractionBusy()
            }
            if (event.code === 'KeyC' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
                event.preventDefault()
                if (ride.current) return
                touchInput.current.emote = null
                toggleMuseumCrouch(touchInput.current.crouch)
                markMuseumInteractionBusy()
            }
            if (event.code === 'Space') {
                event.preventDefault()
                if (ride.current) return
                if (!event.repeat) {
                    touchInput.current.emote = null
                    // Jumping stands up out of a crouch.
                    standMuseumCrouch(touchInput.current.crouch)
                    pressMuseumJump(touchInput.current.jump)
                    markMuseumInteractionBusy()
                }
            }
            if (!event.repeat && MUSEUM_MOVEMENT_KEYS.has(event.code)) markMuseumInteractionBusy()
            if (event.code === 'KeyE' && !event.repeat) {
                const painting = focusedPainting(layout, wing, camera, focusDirection)
                if (painting) {
                    touchInput.current.emote = null
                    onOpenAlbum(painting)
                } else {
                    focusedMuseumProp(wing || layout, camera.position, focusDirection)?.use()
                }
            }
        }
        const onKeyUp = (event) => {
            keys.current.delete(event.code)
            if (event.code === 'Space') releaseMuseumJump(touchInput.current.jump)
        }
        window.addEventListener('keydown', onKeyDown)
        window.addEventListener('keyup', onKeyUp)
        return () => {
            window.removeEventListener('keydown', onKeyDown)
            window.removeEventListener('keyup', onKeyUp)
        }
    }, [camera, enabled, retainMovement, focusDirection, layout, wing, onOpenAlbum, ride, touchInput, thirdPerson, onThirdPerson])

    useFrame((state, frameDelta) => {
        if (!enabled) return
        const delta = Math.min(frameDelta, 0.05)
        const jump = touchInput.current.jump
        const world = wing || layout
        const nearbyVisitors = visitorColliders?.current?.world === world ? visitorColliders.current : null
        const occupiedElsewhere = nearbyVisitors?.riddenChairIds
        const availableChairs = occupiedElsewhere?.size
            ? chairs.filter(chair => chair.id === ride.current || !occupiedElsewhere.has(chair.id)) : chairs
        function collisionLayout() {
            const cached = collisionCache.current
            const remainingChairs = availableChairs === chairs ? '' : availableChairs.map(chair => chair.id).join('|')
            const parkingRevision = nearbyVisitors?.parkingRevision
            if (cached?.world !== world || cached.chairs !== chairs || cached.rider !== ride.current
                || cached.remainingChairs !== remainingChairs || cached.parkingRevision !== parkingRevision) {
                collisionCache.current = { world, chairs, rider: ride.current, remainingChairs, parkingRevision,
                    layout: museumWheelchairCollisionLayout(world, availableChairs, ride.current) }
            }
            return collisionCache.current.layout
        }
        if (import.meta.env.DEV && developmentJump) {
            // Exercise the actual input latch and controller, including holding
            // through contact and retrying in air, without native pointer lock.
            const probe = jumpProbe.current
            probe.elapsed += delta
            const t = probe.elapsed
            const pressed = (t >= 0.15 && t < 1.2)
                || (t >= 1.3 && t < 1.4)
                || (t >= 1.5 && t < 1.6)
                || (t >= 2.2 && t < 2.3)
            if (pressed) pressMuseumJump(jump)
            else releaseMuseumJump(jump)
        }
        // Shared visits: the room decides who sits in each chair. Board only
        // once it grants the claim, and stand up if it gave the seat away.
        const seats = visitorColliders?.current?.wheelchairs ?? null
        function sitIn(chair) {
            ride.current = chair.id
            parkedChair.current = null
            camera.position.x = chair.position[0]
            camera.position.z = chair.position[2]
            // Face the parked chair's direction when sitting down.
            lookYaw.current = chair.rotationY
            lookPitch.current = -0.12
            camera.rotation.set(lookPitch.current, lookYaw.current, 0, 'YXZ')
        }
        const canSit = chair => isMuseumWheelchairPositionWalkable(
            museumWheelchairCollisionLayout(world, availableChairs, chair.id),
            chair.position[0], chair.position[2],
        ) && museumWheelchairPathClear(world, availableChairs, chair, camera.position,
            { x: chair.position[0], z: chair.position[2] }, passableRoomIds.current)
        // Benches: nobody claims a seat, so sit only where no one else is, and
        // on a tie (two visitors sat at once) the later id gets back up.
        const takenSeats = () => new Set((nearbyVisitors?.positions ?? []).map(visitor => visitor.seat).filter(Boolean))
        function sitOnBench(seat) {
            benchSeat.current = { seat, world }
            standMuseumCrouch(touchInput.current.crouch, true)
            resetMuseumJump(jump)
            velocity.set(0, 0, 0)
            camera.position.x = seat.x + seat.facing.x * 0.06
            camera.position.z = seat.z + seat.facing.z * 0.06
            lookYaw.current = seat.yaw
            lookPitch.current = -0.04
        }
        function standFromBench() {
            const { seat } = benchSeat.current
            const others = nearbyVisitors?.positions ?? []
            const spot = museumBenchStandPosition(seat, (x, z) => isMuseumVisitorPositionWalkable(collisionLayout(), x, z)
                && others.every(other => Math.hypot(other.x - x, other.z - z) >= MUSEUM_VISITOR_RADIUS + (other.radius ?? MUSEUM_VISITOR_RADIUS)))
            if (!spot) {
                onEmoteStatus?.('Someone is in the way. Stand up when they move.')
                return false
            }
            benchSeat.current = null
            camera.position.x = spot.x
            camera.position.z = spot.z
            return true
        }
        if (benchSeat.current && (benchSeat.current.world !== world || ride.current)) benchSeat.current = null
        if (ride.current && seats?.status(ride.current).state === 'revoked') {
            onEmoteStatus?.('Another visitor took this wheelchair while you were reconnecting.')
            touchInput.current.wheelchairAction = true
        }
        if (pendingBoard.current) {
            const { chairId, world: claimWorld, at } = pendingBoard.current
            const claim = seats && claimWorld === world ? seats.status(chairId).state : null
            const chair = availableChairs.find(candidate => candidate.id === chairId)
            if (claim === 'granted') {
                pendingBoard.current = null
                if (chair && !ride.current && jump.grounded && canSit(chair) && Math.hypot(chair.position[0] - camera.position.x,
                    chair.position[2] - camera.position.z) < MUSEUM_WHEELCHAIR.interactionDistance + 0.6) {
                    sitIn(chair)
                    velocity.set(0, 0, 0)
                    chairSpeed.current = 0
                    previousSpeed.current = 0
                } else seats.cancel(chairId)
            } else if (claim === 'denied') {
                pendingBoard.current = null
                onEmoteStatus?.('Someone else is riding that wheelchair.')
            } else if (claim !== 'pending' || state.clock.elapsedTime - at > 4) {
                pendingBoard.current = null
                seats?.cancel(chairId)
            }
        }
        if (touchInput.current.wheelchairAction) {
            touchInput.current.wheelchairAction = false
            touchInput.current.emote = null
            const occupied = chairs.find(chair => chair.id === ride.current)
            if (benchSeat.current) standFromBench()
            else if (occupied) {
                const exit = museumWheelchairExitPosition(world, availableChairs, occupied, passableRoomIds.current)
                if (exit) {
                    camera.position.x = exit.x
                    camera.position.z = exit.z
                    lookYaw.current = occupied.rotationY
                    if (visitorPose) {
                        parkedSequence.current = Math.max(Date.now(), parkedSequence.current + 1)
                        parkedChair.current = { world, pose: { id: occupied.id, x: occupied.position[0], z: occupied.position[2],
                            yaw: occupied.rotationY, wheelAngle: occupied.wheelAngle, turnAngle: occupied.turnAngle,
                            sequence: parkedSequence.current } }
                    }
                    ride.current = null
                    collisionCache.current = null
                } else {
                    onWheelchairStatus({ riding: true, blocked: true })
                    wheelchairStatus.current = 'blocked'
                }
            } else if (jump.grounded) {
                forward.set(0, 0, -1).applyQuaternion(camera.quaternion)
                const chair = focusedMuseumWheelchair(availableChairs, camera.position, forward)
                if (chair && !pendingBoard.current && canSit(chair)) {
                    const claim = seats ? seats.claim(chair.id) : 'granted'
                    if (claim === 'granted') sitIn(chair)
                    else if (claim === 'denied') onEmoteStatus?.('Someone else is riding that wheelchair.')
                    else pendingBoard.current = { chairId: chair.id, world, at: state.clock.elapsedTime }
                } else if (!chair) {
                    const seat = focusedMuseumBenchSeat(world, camera.position, forward, takenSeats())
                    if (seat) sitOnBench(seat)
                }
            }
            resetMuseumJump(jump)
            velocity.set(0, 0, 0)
            chairSpeed.current = 0
            previousSpeed.current = 0
            cameraRoll.current = 0
            cameraPitchOffset.current = 0
            cameraYawOffset.current = 0
        }
        const occupied = chairs.find(chair => chair.id === ride.current)
        const riding = Boolean(occupied)
        const crouch = touchInput.current.crouch
        if (riding) standMuseumCrouch(crouch, true)
        if (benchSeat.current) {
            // Jump, or a tie for the seat, stands up; crouching waits until then.
            const mine = benchSeat.current.seat.id
            // `order` is 1 when the other visitor's id sorts before this one's.
            const tied = (nearbyVisitors?.positions ?? []).some(visitor => visitor.seat === mine && visitor.order === 1)
            if (jump.requested || tied) {
                jump.requested = false
                standFromBench()
            }
            standMuseumCrouch(crouch, true)
        }
        if (riding) resetMuseumJump(jump)
        else advanceMuseumJump(jump, delta)
        if (!lookReady.current) {
            touchEuler.setFromQuaternion(camera.quaternion, 'YXZ')
            lookYaw.current = touchEuler.y
            lookPitch.current = THREE.MathUtils.clamp(touchEuler.x, -MUSEUM_LOOK_PITCH, MUSEUM_LOOK_PITCH)
            lookReady.current = true
        }
        const lookSensitivity = (touchMode ? 0.003 : 0.0024) * preferences.sensitivity
        const frameLookX = THREE.MathUtils.clamp(touchInput.current.lookX, -720, 720)
        const frameLookY = THREE.MathUtils.clamp(touchInput.current.lookY, -720, 720)
        const wheelOpen = touchInput.current.emoteWheelOpen
        const forwardKeys = wheelOpen ? 0 : Number(keys.current.has('KeyW') || keys.current.has('ArrowUp'))
            - Number(keys.current.has('KeyS') || keys.current.has('ArrowDown')) - (touchMode ? touchInput.current.moveY : 0)
        const sideKeys = wheelOpen ? 0 : Number(keys.current.has('KeyD') || keys.current.has('ArrowRight'))
            - Number(keys.current.has('KeyA') || keys.current.has('ArrowLeft')) + (touchMode ? touchInput.current.moveX : 0)
        // Walking off a bench stands up first; until then the seat holds still.
        if (benchSeat.current && Math.hypot(forwardKeys, sideKeys) > 0.08) standFromBench()
        const seated = benchSeat.current?.seat ?? null
        const forwardInput = seated ? 0 : forwardKeys
        const sideInput = seated ? 0 : sideKeys
        const moveRequested = Math.hypot(forwardInput, sideInput) > 0.08
        const touchMagnitude = touchMode
            ? Math.min(1, Math.hypot(touchInput.current.moveX, touchInput.current.moveY))
            : 0
        const sprintKey = keys.current.has('ShiftLeft') || keys.current.has('ShiftRight')
        // Sprinting stands up out of a crouch. A full joystick push only
        // sprints while standing, so crouch-walking on a phone stays crouched.
        if (sprintKey && moveRequested && !riding) standMuseumCrouch(crouch)
        const boosting = sprintKey || (touchMagnitude > 0.9 && !crouch.wanted)
        const emoteRequest = museumEmote(touchInput.current.emoteRequest)
        const visitors = nearbyVisitors?.positions
        if (emoteRequest) {
            touchInput.current.emoteRequest = null
            if (touchInput.current.emote?.id === emoteRequest.id && !emoteRequest.duration) {
                touchInput.current.emote = null
                onEmoteStatus?.('')
            } else if (seated) {
                onEmoteStatus?.('Stand up to play an emote.')
            } else if (!jump.grounded) {
                onEmoteStatus?.('Land before starting an emote.')
            } else if (riding && !emoteRequest.seated) {
                onEmoteStatus?.('Get out of the wheelchair for this emote.')
            } else if (!museumEmoteFits(collisionLayout(), camera.position, emoteRequest, riding, lookYaw.current)) {
                onEmoteStatus?.('Move into an open spot to play this emote.')
            } else {
                touchInput.current.emote = { id: emoteRequest.id, startedAt: Date.now(), yaw: lookYaw.current }
                standMuseumCrouch(crouch)
                if (!emoteRequest.speed) {
                    velocity.set(0, 0, 0)
                    chairSpeed.current = 0
                }
                onEmoteStatus?.(emoteRequest.speed ? 'Griddy · Sprint to stop' : emoteRequest.label)
            }
        }
        let emote = museumEmoteAt(touchInput.current.emote)?.emote
        // A standing emote keeps checking its footprint (a wheelchair can be
        // parked into it). The Griddy travels like walking and only needed
        // room to start, so it never sticks to or stops at a wall.
        if (!emote || !jump.grounded || (moveRequested && (!emote.speed || boosting))
            || (!emote.speed && !museumEmoteFits(collisionLayout(), camera.position, emote, riding, touchInput.current.emote.yaw))) {
            touchInput.current.emote = null
            emote = null
        }
        lookYaw.current -= frameLookX * lookSensitivity
        if (riding) lookYaw.current -= THREE.MathUtils.clamp(sideInput, -1, 1) * MUSEUM_WHEELCHAIR.steeringSpeed * delta
        lookYaw.current = THREE.MathUtils.euclideanModulo(lookYaw.current + Math.PI, Math.PI * 2) - Math.PI
        lookPitch.current = THREE.MathUtils.clamp(
            lookPitch.current - (frameLookY * lookSensitivity),
            -MUSEUM_LOOK_PITCH,
            MUSEUM_LOOK_PITCH,
        )
        touchInput.current.lookX = 0
        touchInput.current.lookY = 0
        const crouched = advanceMuseumCrouch(crouch, delta)
        const speed = emote?.speed ?? (boosting ? 5.3 : 3.25) * THREE.MathUtils.lerp(1, MUSEUM_CROUCH.speedScale, crouched)
        const drive = occupied ? stepMuseumWheelchairDrive(occupied.rotationY, lookYaw.current, chairSpeed.current,
            THREE.MathUtils.clamp(forwardInput, -1, 1), boosting, delta) : null
        camera.rotation.set(lookPitch.current, lookYaw.current, cameraRoll.current, 'YXZ')
        forward.set(0, 0, -1).applyQuaternion(camera.quaternion)
        forward.y = 0
        forward.normalize()
        right.set(-forward.z, 0, forward.x)
        movement.set(0, 0, 0)
        movement.addScaledVector(forward, forwardInput)
        movement.addScaledVector(right, sideInput)
        const moving = movement.lengthSq() > 0.0001
        const movementScale = touchMode && touchMagnitude > 0 ? Math.max(0.18, touchMagnitude) : 1
        if (moving) movement.normalize().multiplyScalar(speed * movementScale)
        // A slightly heavier acceleration curve keeps first-person movement
        // from reading as a frictionless camera dolly while preserving precise
        // stopping at paintings and portal thresholds.
        const response = moving ? (touchMode ? 8.8 : 9.2) : 11.2
        velocity.x = THREE.MathUtils.damp(velocity.x, moving ? movement.x : 0, response, delta)
        velocity.z = THREE.MathUtils.damp(velocity.z, moving ? movement.z : 0, response, delta)
        const frameMovementX = drive?.x ?? velocity.x * delta
        const frameMovementZ = drive?.z ?? velocity.z * delta
        const previousPositionX = camera.position.x
        const previousPositionZ = camera.position.z
        if (Math.abs(frameMovementX) + Math.abs(frameMovementZ) > (drive ? 0.0000001 : 0.0001)) {
            const position = { x: previousPositionX, z: previousPositionZ }
            const collision = museumMovementWorld(collisionLayout(), world, position, Boolean(drive))
            const movementDelta = { x: frameMovementX, z: frameMovementZ }
            const next = drive
                ? rollMuseumWheelchair(collision, position, movementDelta, passableRoomIds.current, visitors)
                : moveMuseumVisitor(collision, position, movementDelta, MUSEUM_VISITOR_RADIUS, passableRoomIds.current, visitors)
            if (Math.abs(next.x - camera.position.x - frameMovementX) > 0.001) velocity.x *= 0.24
            if (Math.abs(next.z - camera.position.z - frameMovementZ) > 0.001) velocity.z *= 0.24
            camera.position.x = next.x
            camera.position.z = next.z
        }
        // Ease out of a visitor this player really overlaps after both bumped
        // into each other's late images (see museumVisitorSeparation).
        const push = seated ? { x: 0, z: 0 }
            : museumVisitorSeparation(camera.position, riding ? MUSEUM_WHEELCHAIR.radius : MUSEUM_VISITOR_RADIUS, visitors, delta)
        if (push.x || push.z) {
            const free = museumMovementWorld(collisionLayout(), world, camera.position, Boolean(drive))
            const next = drive ? rollMuseumWheelchair(free, camera.position, push, passableRoomIds.current, visitors)
                : moveMuseumVisitor(free, camera.position, push, MUSEUM_VISITOR_RADIUS, passableRoomIds.current, visitors)
            camera.position.x = next.x
            camera.position.z = next.z
        }
        const actualSpeed = Math.hypot(
            camera.position.x - previousPositionX,
            camera.position.z - previousPositionZ,
        ) / Math.max(delta, 1 / 240)
        if (actualSpeed > 0.12 || !jump.grounded || Math.abs(frameLookX) + Math.abs(frameLookY) > 0.5) {
            markMuseumInteractionBusy()
        }
        if (occupied && drive) {
            occupied.position[0] = camera.position.x
            occupied.position[2] = camera.position.z
            occupied.rotationY = lookYaw.current
            occupied.turnAngle += drive.turn
            const distance = (camera.position.x - previousPositionX) * drive.forwardX
                + (camera.position.z - previousPositionZ) * drive.forwardZ
            occupied.wheelAngle -= distance / MUSEUM_WHEELCHAIR.wheelRadius
            // Keep momentum along the clear side of a contact. Repeatedly
            // feeding the forward projection into acceleration made glancing
            // hits brake the chair as hard as a head-on stop.
            chairSpeed.current = actualSpeed > 0.001 ? drive.speed : 0
        }
        if (visitorPose || selfPose) {
            const own = { world, x: seated ? seated.x : camera.position.x, z: seated ? seated.z : camera.position.z,
                yaw: seated ? seated.yaw : emote && !emote.speed ? touchInput.current.emote.yaw : lookYaw.current, height: jump.height, speed: actualSpeed,
                windup: museumJumpWindup(jump), crouch: crouched, seat: seated?.id ?? null,
                emote: emote ? { id: emote.id, startedAt: touchInput.current.emote.startedAt } : null,
                wheelchair: occupied ? { id: occupied.id, wheelAngle: occupied.wheelAngle, turnAngle: occupied.turnAngle } : null,
                parkedWheelchair: parkedChair.current?.world === world ? parkedChair.current.pose : null }
            if (visitorPose) visitorPose.current = own
            if (selfPose) selfPose.current = own
        }
        const gaitStrength = riding || motionSuppressed || !jump.grounded ? 0 : THREE.MathUtils.clamp(actualSpeed / 3.25, 0, 1.35)
        const motionStrength = gaitStrength * preferences.bobStrength
        if (jump.grounded) gaitPhase.current += actualSpeed * delta * 2.35
        const footstepIndex = Math.floor(gaitPhase.current / Math.PI)
        if (!riding && jump.grounded && (jump.landed || (actualSpeed > 0.48 && footstepIndex !== lastFootstep.current))) {
            lastFootstep.current = footstepIndex
            playMuseumFootstep(
                footstepAudio.current,
                footstepIndex,
                jump.landed ? 0.75 : actualSpeed / 3.25,
                preferences.footstepVolume * (jump.landed ? 0.8 : 1) * THREE.MathUtils.lerp(1, MUSEUM_CROUCH.footstepVolume, crouched),
                wing ? 'wood' : museumFloorSurface(layout, camera.position),
            )
            if (import.meta.env.DEV && developmentJump) jumpProbe.current.steps += 1
        }
        const stepWave = Math.sin(gaitPhase.current * 2)
        const heelStrike = Math.pow(Math.max(0, stepWave), 8)
        // A crouched walk is a shorter, lower step with less head bob.
        const headBob = ((stepWave * 0.052) - (heelStrike * 0.018)) * motionStrength * (1 - 0.45 * crouched)
        const breathing = riding || motionSuppressed || !jump.grounded
            ? 0
            : Math.sin(state.clock.elapsedTime * 1.45) * 0.004 * preferences.bobStrength
        const landing = museumLandingOffset(jump, motionSuppressed ? 0 : preferences.bobStrength)
        camera.position.y = riding ? MUSEUM_WHEELCHAIR.eyeHeight
            : seated ? seated.seatY + MUSEUM_BENCH.eyeAboveSeat + breathing
                : layout.spawn[1] - crouched * MUSEUM_CROUCH.eyeDrop + jump.height + headBob + breathing + landing
        const lateralVelocity = (velocity.x * right.x) + (velocity.z * right.z)
        const lateralLean = THREE.MathUtils.clamp(lateralVelocity / Math.max(1, speed), -1, 1)
        const targetRoll = moving && !riding && jump.grounded && !motionSuppressed
            ? ((Math.sin(gaitPhase.current) * 0.019 * gaitStrength) - (lateralLean * 0.013)) * preferences.bobStrength
            : 0
        cameraRoll.current = THREE.MathUtils.damp(cameraRoll.current, targetRoll, 9.5, delta)
        const acceleration = delta > 0
            ? THREE.MathUtils.clamp((actualSpeed - previousSpeed.current) / delta, -8, 8)
            : 0
        previousSpeed.current = actualSpeed
        const targetPitch = moving && !riding && jump.grounded && !motionSuppressed
            ? ((Math.sin((gaitPhase.current * 2) + 0.7) * 0.012 * gaitStrength) - (acceleration * 0.00115))
                * preferences.bobStrength
            : 0
        cameraPitchOffset.current = THREE.MathUtils.damp(
            cameraPitchOffset.current,
            targetPitch,
            moving ? 12 : 8,
            delta,
        )
        const targetYaw = moving && !riding && jump.grounded && !motionSuppressed
            ? ((Math.sin(gaitPhase.current) * 0.011) + (lateralLean * 0.0055))
                * gaitStrength
                * preferences.bobStrength
            : 0
        cameraYawOffset.current = THREE.MathUtils.damp(
            cameraYawOffset.current,
            targetYaw,
            moving ? 11 : 8,
            delta,
        )
        camera.rotation.set(
            THREE.MathUtils.clamp(lookPitch.current + cameraPitchOffset.current, -MUSEUM_LOOK_PITCH, MUSEUM_LOOK_PITCH),
            lookYaw.current + cameraYawOffset.current,
            cameraRoll.current,
            'YXZ',
        )
        const baseFov = touchMode ? Math.max(68, preferences.fov) : preferences.fov
        const targetFov = baseFov + (speed > 4 ? 2 * gaitStrength : 0)
        const nextFov = THREE.MathUtils.damp(camera.fov, targetFov, 7, delta)
        if (Math.abs(camera.fov - nextFov) > 0.01) {
            camera.fov = nextFov
            camera.updateProjectionMatrix()
        }
        if (thirdPerson) placeThirdPersonView(thirdPerson.current, camera, collisionLayout(), passableRoomIds.current,
            lookYaw.current, THREE.MathUtils.clamp(lookPitch.current, -MUSEUM_LOOK_PITCH, MUSEUM_LOOK_PITCH), delta, Boolean(seated), riding)

        if (import.meta.env.DEV && developmentJump) {
            const probe = jumpProbe.current
            probe.peak = Math.max(probe.peak, jump.height)
            if (jump.tookOff) probe.takeoffs += 1
            if (jump.landed) probe.landings += 1
            if (probe.elapsed - probe.lastReport >= 0.1 && probe.lastReport < 3.5) {
                probe.lastReport = probe.elapsed
                document.documentElement.dataset.museumJumpProbe = JSON.stringify({
                    status: probe.elapsed >= 3.4 ? 'complete' : 'running',
                    elapsed: probe.elapsed,
                    peak: probe.peak,
                    height: jump.height,
                    eyeHeight: camera.position.y,
                    grounded: jump.grounded,
                    takeoffs: probe.takeoffs,
                    landings: probe.landings,
                    steps: probe.steps,
                    motionSuppressed,
                })
            }
        }

        if (state.clock.elapsedTime - lastProbeAt.current > 0.05) {
            const probeElapsed = state.clock.elapsedTime - lastProbeAt.current
            lastProbeAt.current = state.clock.elapsedTime
            if (!wing) {
                const position = { x: camera.position.x, z: camera.position.z }
                // Faster than a sprint (a boosting wheelchair), wake the room
                // ahead early so its curtain is open by the time you reach it.
                const last = lastProbePosition.current
                lastProbePosition.current = position
                const speedX = last ? (position.x - last.x) / probeElapsed : 0
                const speedZ = last ? (position.z - last.z) / probeElapsed : 0
                const fast = Math.hypot(speedX, speedZ) > 5.6 && probeElapsed < 0.5
                const room = nearestMuseumRoom(layout, fast ? { x: position.x + speedX * 0.6, z: position.z + speedZ * 0.6 } : position)
                    ?? nearestMuseumRoom(layout, position)
                if (room !== lastRoom.current) {
                    lastRoom.current = room
                    onActiveRoom(room)
                }
                const nearbyRooms = nearbyMuseumRoomIds(layout, position, touchMode ? 15 : 20)
                const nearbyKey = nearbyRooms.join('|')
                if (nearbyKey !== lastNearbyRooms.current) {
                    lastNearbyRooms.current = nearbyKey
                    onNearbyRooms(nearbyRooms)
                }
            }
            forward.set(0, 0, -1).applyQuaternion(camera.quaternion)
            const nearbyChair = riding || seated ? null : focusedMuseumWheelchair(availableChairs, camera.position, forward)
            const nearbySeat = riding || seated || nearbyChair || !jump.grounded ? null
                : focusedMuseumBenchSeat(world, camera.position, forward, takenSeats())
            const bench = seated ? 'seated' : nearbySeat ? 'nearby' : null
            const statusKey = riding ? 'riding' : seated ? 'seated' : (nearbyChair?.id || (nearbySeat ? `seat:${nearbySeat.id}` : ''))
            if (statusKey !== wheelchairStatus.current && !(wheelchairStatus.current === 'blocked' && riding && !moving)) {
                wheelchairStatus.current = statusKey
                onWheelchairStatus({ riding, nearby: Boolean(nearbyChair), bench })
            }
            const focusedPrint = focusedPainting(layout, wing, camera, focusDirection)
            // Paintings and portals first; otherwise a bell, a camera, a fire.
            const nextFocused = focusedPrint ?? focusedMuseumProp(world, camera.position, focusDirection)
            if (nextFocused?.id !== lastFocused.current?.id || nextFocused?.label !== lastFocused.current?.label) {
                lastFocused.current = nextFocused
                onFocusedPainting(nextFocused)
            }
            const approach = approachProbe.current
            if (!wing && (focusedPrint || state.clock.elapsedTime - approach.time >= 0.25)) {
                approach.time = state.clock.elapsedTime
                // Start fetching while the player approaches a print inside
                // its room. The interaction prompt retains its shorter reach.
                const inside = !focusedPrint && layout.rooms.some(room =>
                    Math.abs(room.centerX - camera.position.x) < room.depth / 2
                    && Math.abs(room.centerZ - camera.position.z) < room.width / 2)
                const candidate = focusedPrint || (inside ? focusedPainting(layout, null, camera, focusDirection, 6) : null)
                if (candidate !== approach.painting) {
                    approach.painting = candidate
                    onApproachPainting(candidate)
                }
            }
        }
        if (!wing && state.clock.elapsedTime - lastSavedAt.current > 0.8) {
            lastSavedAt.current = state.clock.elapsedTime
            tabStorage.setItem(SESSION_KEY, JSON.stringify({
                x: camera.position.x,
                z: camera.position.z,
            }))
        }
    })

    return null
}

function PreviewCamera({ mode, roomIndex, layout }) {
    const camera = useThree(state => state.camera)
    useEffect(() => {
        const room = layout.rooms[roomIndex] || layout.rooms[0]
        if (mode === 'skylight' && room) {
            const skylight = museumRoomSkylights(room)[0]
            if (skylight) {
                camera.position.set(skylight.position[0] - room.side * 3.6, 2.1, room.centerZ - 1.4)
                camera.lookAt(skylight.position[0], 4.6, skylight.position[2])
            }
        } else if (mode === 'inspect' && room?.paintings.length) {
            const painting = room.paintings[0]
            const [normalX = 0, , normalZ = 1] = painting.normal || []
            camera.position.set(
                painting.position[0] + (normalX * 2.25),
                layout.spawn[1],
                painting.position[2] + (normalZ * 2.25),
            )
            camera.lookAt(...painting.position)
        } else if (mode === 'plaques' && room) {
            const painting = room.paintings[0]
            camera.position.set(painting.position[0] - room.side * 1.8, 1.65, painting.position[2] + 1.2)
            camera.lookAt(painting.position[0] + room.side * 11, 1.8, painting.position[2])
        } else if (mode === 'arch' && room) {
            camera.position.set(room.innerX - room.side * 1.45, 1.8, room.centerZ + 2.65)
            camera.lookAt(room.innerX, 3, room.centerZ + 2.3)
        } else if (mode === 'sign' && room) {
            camera.position.set(0, 1.7, room.centerZ + 0.65)
            camera.lookAt(room.innerX - room.side * 0.18, MUSEUM_PORTAL.signHeight, room.centerZ)
        } else if (mode === 'plant' && room) {
            const plant = room.plants[0]
            camera.position.set(plant.position[0] - room.side * 1.6, 1.7, plant.position[2] + 1.45)
            camera.lookAt(plant.position[0], 0.95, plant.position[2])
        } else if (mode === 'display' || mode === 'sculpture') {
            const display = layout.dressing.displays.find(item => !item.roomId && item.kind === (mode === 'sculpture' ? 'sculpture' : 'console'))
            if (display) {
                const side = Math.sign(display.position[0])
                camera.position.set(display.position[0] - side * 2.8, 1.7, display.position[2] + 2.3)
                camera.lookAt(display.position[0], 1.1, display.position[2])
            }
        } else if (mode === 'room' && room) {
            const x = room.innerX + (room.side * 4.2)
            camera.position.set(x, 2.25, room.centerZ - 4.15)
            camera.lookAt(x + (room.side * 5.5), 2.5, room.centerZ + 1.35)
        } else if (mode === 'join' && room) {
            camera.position.set(room.innerX + room.side * 1.8, 1.65, room.centerZ + room.width / 2 - 1.3)
            camera.lookAt(room.innerX + room.side * 0.12, 1.5, room.centerZ + room.width / 2 - 0.14)
        } else if (mode === 'end' && room) {
            const placard = museumEndWallPlacardPose(room)
            camera.position.set(
                room.outerX - (room.side * 5.2),
                2.5,
                room.centerZ,
            )
            camera.lookAt(...placard.label)
        } else if (mode === 'portal' && room) {
            const approachOffset = Math.min(1.5, Math.max(0.8, (room.width / 2) - 2.6))
            camera.position.set(
                room.side * (MUSEUM_DIMENSIONS.hallHalfWidth - 3.8),
                2.05,
                room.centerZ + approachOffset,
            )
            camera.lookAt(room.innerX + (room.side * 1.1), 2.15, room.centerZ)
        } else if (mode === 'entrance') {
            camera.position.set(0, 2.1, 9.4)
            camera.lookAt(0, 4.8, MUSEUM_DIMENSIONS.lobbyFrontZ)
        } else if (mode === 'reception') {
            camera.position.set(3.05, 2.5, 8.5)
            camera.lookAt(0, layout.desk.surfaceY + 0.16, layout.desk.position[2])
        } else if (mode === 'hall') {
            camera.position.set(0, 1.95, 1.5)
            camera.lookAt(0, 2.3, MUSEUM_DIMENSIONS.firstBayZ - 14)
        } else {
            camera.position.set(...layout.spawn)
            camera.lookAt(layout.desk.position[0], layout.desk.surfaceY + 0.24, layout.desk.position[2])
        }
        camera.updateProjectionMatrix()
    }, [camera, layout, mode, roomIndex])
    return null
}

function CameraPreferenceSync({ preferences, touchMode }) {
    const camera = useThree(state => state.camera)
    useEffect(() => {
        const nextFov = touchMode ? Math.max(68, preferences.fov) : preferences.fov
        if (Math.abs(camera.fov - nextFov) < 0.01) return
        camera.fov = nextFov
        camera.updateProjectionMatrix()
        requestMuseumFrames(2)
    }, [camera, preferences.fov, touchMode])
    return null
}

function AnticipatoryRoomPreloader({ layout, activeRoomId, activeRoomIds, enabled }) {
    const gl = useThree(state => state.gl)
    useEffect(() => {
        if (!enabled || !layout.rooms.length || navigator.connection?.saveData) return undefined

        let cancelled = false
        let cancelScheduled = () => {}
        const currentRoom = layout.rooms.find(room => room.id === activeRoomId)
            || layout.rooms.find(room => (activeRoomIds || []).includes(room.id))
            || layout.rooms[0]
        // Active paintings own their base textures. Spend the speculative
        // budget on the closest neighboring rooms once the visitor enters.
        const candidateRooms = prioritizeMuseumPreloadRooms(layout.rooms, currentRoom.id, 3)
            .filter(room => room.id !== currentRoom.id && !activeRoomIds?.includes(room.id))
        const jobs = museumPreloadPaintings(candidateRooms, MAX_ANTICIPATORY_BASE_COVERS)
            .map((painting, index) => ({
                album: painting.album,
                width: BASE_COVER_WIDTH,
                priority: INTERACTION_SAFE_COVER_PRIORITY + 500 - index,
            }))

        const uniqueJobs = [...new Map(
            jobs.map(job => [`${job.album.albumId}:${job.width}`, job]),
        ).values()].slice(0, MAX_ANTICIPATORY_BASE_COVERS).filter((job) => {
            const cached = cachedCoverTexture(job.album, job.width)
            return !cached || !coverTextureWasUploaded(gl, cached)
        })
        const pause = isFirefoxBrowser() ? 80 : 24
        const schedule = (callback, delay = 0) => {
            if (cancelled) return
            cancelScheduled()
            cancelScheduled = scheduleMuseumVisibleTask(
                () => callback(null),
                Math.max(16, delay),
            )
        }
        const runCovers = async (index = 0) => {
            if (cancelled || index >= uniqueJobs.length) return
            const job = uniqueJobs[index]
            await createMuseumCoverTexture(job.album, job.width, job.priority)
                .then(texture => cancelled ? undefined : enqueueCoverUpload(gl, texture, job.priority))
                .catch(() => undefined)
            if (cancelled) return
            schedule(() => runCovers(index + 1), pause)
        }
        schedule(() => runCovers(), 220)

        return () => {
            cancelled = true
            cancelScheduled()
        }
    }, [activeRoomId, activeRoomIds, enabled, gl, layout])

    return null
}

function DevelopmentPerformanceProbe({ enabled }) {
    const gl = useThree(state => state.gl)
    const getThree = useThree(state => state.get)
    const samples = useRef([])
    // Lets a scripted walk steer from the live camera instead of the
    // once-per-second summary below. Development-only (museum-perf=1).
    useEffect(() => {
        window.museumPerfThree = getThree
        return () => { delete window.museumPerfThree }
    }, [getThree])
    const lifetime = useRef({ maxMs: 0, over25: 0, over50: 0, total: 0 })
    const lastPublishedAt = useRef(0)
    const previousFrameAt = useRef(null)
    useEffect(() => {
        const reset = () => { previousFrameAt.current = null; samples.current = [] }
        reset()
        window.addEventListener('blur', reset)
        window.addEventListener('focus', reset)
        document.addEventListener('visibilitychange', reset)
        return () => {
            window.removeEventListener('blur', reset)
            window.removeEventListener('focus', reset)
            document.removeEventListener('visibilitychange', reset)
        }
    }, [enabled])
    useFrame((state) => {
        const now = performance.now()
        const previous = previousFrameAt.current
        previousFrameAt.current = enabled ? now : null
        if (!enabled || previous === null) return
        const elapsedMs = now - previous
        samples.current.push(elapsedMs)
        if (samples.current.length > 180) samples.current.shift()
        lifetime.current.maxMs = Math.max(lifetime.current.maxMs, elapsedMs)
        lifetime.current.over25 += Number(elapsedMs > 25)
        lifetime.current.over50 += Number(elapsedMs > 50)
        lifetime.current.total += 1
        if (state.clock.elapsedTime - lastPublishedAt.current < 1 || samples.current.length < 30) return
        lastPublishedAt.current = state.clock.elapsedTime
        const ordered = [...samples.current].sort((left, right) => left - right)
        const pick = ratio => ordered[Math.min(ordered.length - 1, Math.floor(ordered.length * ratio))]
        const cacheBytes = [...coverTextureCache.values()].reduce(
            (total, texture) => total + Number(texture?.userData?.museumBytes || 0),
            0,
        )
        document.documentElement.dataset.museumPerf = JSON.stringify({
            rendererFrame: gl.info.render.frame,
            dpr: gl.getPixelRatio(),
            drawingBuffer: [gl.domElement.width, gl.domElement.height],
            antialias: gl.getContext().getContextAttributes()?.antialias,
            cameraPosition: state.camera.position.toArray(),
            cameraQuaternion: state.camera.quaternion.toArray(),
            medianMs: Number(pick(0.5).toFixed(2)),
            p95Ms: Number(pick(0.95).toFixed(2)),
            p99Ms: Number(pick(0.99).toFixed(2)),
            maxMs: Number(ordered.at(-1).toFixed(2)),
            lifetimeMaxMs: Number(lifetime.current.maxMs.toFixed(2)),
            lifetimeOver25: lifetime.current.over25,
            lifetimeOver50: lifetime.current.over50,
            lifetimeFrames: lifetime.current.total,
            calls: gl.info.render.calls,
            triangles: gl.info.render.triangles,
            textures: gl.info.memory.textures,
            coverCacheEntries: coverTextureCache.size,
            coverCacheMb: Number((cacheBytes / (1024 * 1024)).toFixed(1)),
            referencedCoverTextures: coverTextureReferences.size,
            queuedCoverLoads: coverLoadQueue.length,
            queuedCoverUploads: coverUploadQueue.length,
            interactionBusy: museumInteractionIsBusy(),
            lastCoverUploadMs: Number(lastCoverUploadDuration.toFixed(2)),
            coverUploadsDuringInteraction,
        })
    })
    return null
}

function DevelopmentMuseumTour({ layout, onActiveRoom, onNearbyRooms }) {
    const camera = useThree(state => state.camera)
    const gl = useThree(state => state.gl)
    const state = useRef({
        circuit: 0,
        roomIndex: 0,
        phase: 0,
        phaseStartedAt: 0,
        phaseStart: null,
        portalFailures: [],
        focusFailures: [],
        maxTextures: 0,
        maxCalls: 0,
        maxTriangles: 0,
        traversalChecks: new Set(),
        activeRoomId: undefined,
        nearbyKey: '',
    })
    const target = useMemo(() => new THREE.Vector3(), [])
    const lookAt = useMemo(() => new THREE.Vector3(), [])

    useFrame((frameState) => {
        const tour = state.current
        const room = layout.rooms[tour.roomIndex]
        if (!room || tour.circuit >= 3) {
            document.documentElement.dataset.museumTour = JSON.stringify({
                status: 'complete',
                circuits: Math.min(3, tour.circuit),
                portalFailures: tour.portalFailures,
                focusFailures: tour.focusFailures,
                maxTextures: tour.maxTextures,
                maxCalls: tour.maxCalls,
                maxTriangles: tour.maxTriangles,
            })
            return
        }
        if (!tour.phaseStartedAt) {
            tour.phaseStartedAt = frameState.clock.elapsedTime
            tour.phaseStart = camera.position.clone()
        }
        const elapsed = frameState.clock.elapsedTime - tour.phaseStartedAt
        const hallX = room.side * (MUSEUM_DIMENSIONS.hallHalfWidth - 1.25)
        const entranceX = room.innerX - (room.side * 0.42)
        const insideX = room.innerX + (room.side * 2.5)
        const deepX = room.innerX + (room.side * Math.max(4.6, room.depth - 2.2))
        const focusPainting = room.paintings[Math.min(1, Math.max(0, room.paintings.length - 1))]
        const focusNormal = focusPainting?.normal || [0, 0, 1]
        const focusPosition = focusPainting
            ? [
                focusPainting.position[0] + (focusNormal[0] * 2.35),
                layout.spawn[1],
                focusPainting.position[2] + (focusNormal[2] * 2.35),
            ]
            : [insideX, layout.spawn[1], room.centerZ - 1.1]
        const phases = [
            { duration: 0.62, position: [hallX, layout.spawn[1], room.centerZ + 1.1] },
            { duration: 0.52, position: [entranceX, layout.spawn[1], room.centerZ] },
            { duration: 0.9, position: [insideX, layout.spawn[1], room.centerZ] },
            { duration: 0.8, position: [deepX, layout.spawn[1], room.centerZ + 1.3] },
            { duration: 0.76, position: focusPosition },
            { duration: 0.9, position: [hallX, layout.spawn[1], room.centerZ] },
        ]
        const phase = phases[tour.phase]

        if (tour.phase === 2) {
            const checkKey = `${tour.circuit}:${room.id}`
            if (!tour.traversalChecks.has(checkKey)) {
                const probe = moveMuseumPosition(
                    layout,
                    { x: entranceX, z: room.centerZ },
                    { x: insideX - entranceX, z: 0 },
                    0.35,
                    new Set([room.id]),
                )
                const enteredDepth = (probe.x - room.innerX) * room.side
                if (enteredDepth < 1.6) tour.portalFailures.push(`${tour.circuit + 1}:${room.id}:collision`)
                tour.traversalChecks.add(checkKey)
            }
        }
        target.set(...phase.position)

        const progress = THREE.MathUtils.smoothstep(Math.min(1, elapsed / phase.duration), 0, 1)
        camera.position.lerpVectors(tour.phaseStart, target, progress)
        if (progress < 0.995) markMuseumInteractionBusy()
        if (tour.phase <= 1) {
            lookAt.set(room.innerX + (room.side * 2.5), 2.4, room.centerZ)
        } else if (tour.phase <= 3) {
            lookAt.set(room.outerX - (room.side * 0.8), 2.45, room.centerZ)
        } else if (tour.phase === 4 && focusPainting) {
            lookAt.set(...focusPainting.position)
        } else {
            lookAt.set(0, 2.25, room.centerZ)
        }
        camera.lookAt(lookAt)

        if (tour.phase === 4 && focusPainting && elapsed > phase.duration * 0.94) {
            const checkKey = `${tour.circuit}:${room.id}:focus`
            if (!tour.traversalChecks.has(checkKey)) {
                const resolved = focusedPainting(layout, null, camera, lookAt)
                const resolvedInRoom = resolved && room.paintings.some(painting => painting.id === resolved.id)
                if (!resolvedInRoom) {
                    tour.focusFailures.push(`${tour.circuit + 1}:${room.id}:${resolved?.id || 'none'}`)
                }
                tour.traversalChecks.add(checkKey)
            }
        }

        const position = { x: camera.position.x, z: camera.position.z }
        const nextActiveRoomId = nearestMuseumRoom(layout, position)
        if (nextActiveRoomId !== tour.activeRoomId) {
            tour.activeRoomId = nextActiveRoomId
            onActiveRoom(nextActiveRoomId)
        }
        const nearbyRooms = nearbyMuseumRoomIds(layout, position, 20)
        const nearbyKey = nearbyRooms.join('|')
        if (nearbyKey !== tour.nearbyKey) {
            tour.nearbyKey = nearbyKey
            onNearbyRooms(nearbyRooms)
        }
        tour.maxTextures = Math.max(tour.maxTextures, gl.info.memory.textures)
        tour.maxCalls = Math.max(tour.maxCalls, gl.info.render.calls)
        tour.maxTriangles = Math.max(tour.maxTriangles, gl.info.render.triangles)
        document.documentElement.dataset.museumTour = JSON.stringify({
            status: 'running',
            circuit: tour.circuit + 1,
            room: room.name,
            roomIndex: tour.roomIndex,
            phase: tour.phase,
            roomResident: nearbyRooms.includes(room.id),
            portalFailures: tour.portalFailures,
            focusFailures: tour.focusFailures,
            textures: gl.info.memory.textures,
            maxTextures: tour.maxTextures,
            calls: gl.info.render.calls,
            triangles: gl.info.render.triangles,
            coverLoads: activeCoverLoads,
            coverQueue: coverLoadQueue.length,
            uploadQueue: coverUploadQueue.length,
            uploadScheduled: coverUploadScheduled,
        })

        if (elapsed < phase.duration) return
        tour.phase += 1
        if (tour.phase >= phases.length) {
            tour.phase = 0
            tour.roomIndex += 1
            if (tour.roomIndex >= layout.rooms.length) {
                tour.roomIndex = 0
                tour.circuit += 1
            }
        }
        tour.phaseStartedAt = frameState.clock.elapsedTime
        tour.phaseStart = camera.position.clone()
    })

    return null
}

function RendererHealth({ input, onPause, onStatus }) {
    const gl = useThree(state => state.gl)
    const resumePending = useRef(false)
    const resumeStartFrame = useRef(-1)
    const resumeWatchdog = useRef(0)
    const resumeKickTimer = useRef(0)
    const forcedRecovery = useRef(false)

    useEffect(() => addAfterEffect(() => {
        if (
            !resumePending.current
            || forcedRecovery.current
            || gl.getContext?.().isContextLost?.()
        ) return
        // Global after-effects run only after R3F's gl.render() returned. Pair
        // that completion point with this renderer's counter so another canvas
        // cannot accidentally acknowledge our own stalled resume probe.
        if ((gl.info?.render?.frame ?? -1) <= resumeStartFrame.current) return
        resumePending.current = false
        resumeStartFrame.current = -1
        window.clearTimeout(resumeWatchdog.current)
        window.clearTimeout(resumeKickTimer.current)
        // The parent is already healthy during a normal focus resume. Avoid
        // writing an optimistic status here: a simultaneous warmup failure may
        // have requested a renderer restart during this same completed frame.
    }), [gl])

    useEffect(() => {
        const canvas = gl.domElement
        const cancelResumeProbe = () => {
            resumePending.current = false
            resumeStartFrame.current = -1
            window.clearTimeout(resumeWatchdog.current)
            window.clearTimeout(resumeKickTimer.current)
        }
        const resetInput = () => {
            input.current.moveX = 0
            input.current.moveY = 0
            input.current.lookX = 0
            input.current.lookY = 0
            resetMuseumJump(input.current.jump)
        }
        const resume = () => {
            if (!museumDocumentIsVisible() || forcedRecovery.current) return
            resetInput()
            resumeCoverPipelines()
            if (gl.getContext?.().isContextLost?.()) {
                cancelResumeProbe()
                forcedRecovery.current = true
                onStatus('recovering')
                return
            }
            try {
                gl.resetState?.()
            } catch {
                cancelResumeProbe()
                forcedRecovery.current = true
                onStatus('restart')
                return
            }
            cancelResumeProbe()
            resumeStartFrame.current = gl.info?.render?.frame ?? -1
            resumePending.current = true
            resumeWatchdog.current = window.setTimeout(() => {
                if (!resumePending.current) return
                resumePending.current = false
                forcedRecovery.current = true
                onStatus('restart')
            }, 900)
            requestMuseumFrames(3)
            resumeKickTimer.current = window.setTimeout(() => requestMuseumFrames(2), 40)
        }
        const handleVisibility = () => {
            if (!museumDocumentIsVisible()) {
                cancelResumeProbe()
                resetInput()
                suspendCoverPipelines()
                onPause()
                return
            }
            resume()
        }
        const handleBlur = () => {
            cancelResumeProbe()
            resetInput()
            onPause()
        }
        const handlePageSuspend = () => {
            cancelResumeProbe()
            resetInput()
            suspendCoverPipelines()
            onPause()
        }
        const handlePageShow = () => {
            // Pointer lock is not preserved through BFCache/page restoration.
            // Reconcile the React control state before restarting render/I/O.
            onPause()
            resume()
        }
        const handleLost = (event) => {
            // Opt in to WebGL's restoration path and immediately cover the
            // browser's transparent/default framebuffer. Without this veil a
            // transient driver reset appears as a full-screen white flash.
            event.preventDefault()
            cancelResumeProbe()
            forcedRecovery.current = true
            resetInput()
            onPause()
            suspendCoverPipelines()
            invalidateRendererCoverUploads(gl)
            onStatus('recovering')
        }
        const handleRestored = () => {
            cancelResumeProbe()
            forcedRecovery.current = true
            invalidateRendererCoverUploads(gl)
            // PMREM targets and driver-owned texture handles are not reliable
            // after a context restoration. Remount the renderer and rebuild
            // the exact saved viewpoint instead of declaring a partial restore
            // healthy after an unrelated browser animation callback.
            onStatus('restart')
        }
        canvas.addEventListener('webglcontextlost', handleLost, false)
        canvas.addEventListener('webglcontextrestored', handleRestored, false)
        document.addEventListener('visibilitychange', handleVisibility)
        document.addEventListener('freeze', handlePageSuspend)
        window.addEventListener('blur', handleBlur)
        window.addEventListener('focus', resume)
        window.addEventListener('pagehide', handlePageSuspend)
        window.addEventListener('pageshow', handlePageShow)
        // On initial mount the first draw can include expensive driver work.
        // The restore watchdog is for an interrupted renderer, not a cold one.
        resumeCoverPipelines()
        requestMuseumFrames(2)
        return () => {
            cancelResumeProbe()
            forcedRecovery.current = false
            canvas.removeEventListener('webglcontextlost', handleLost, false)
            canvas.removeEventListener('webglcontextrestored', handleRestored, false)
            document.removeEventListener('visibilitychange', handleVisibility)
            document.removeEventListener('freeze', handlePageSuspend)
            window.removeEventListener('blur', handleBlur)
            window.removeEventListener('focus', resume)
            window.removeEventListener('pagehide', handlePageSuspend)
            window.removeEventListener('pageshow', handlePageShow)
            suspendCoverPipelines()
            invalidateRendererCoverUploads(gl)
        }
    }, [gl, input, onPause, onStatus])
    return null
}

// An album wing adds its own warm sky fill. Folding it into this one sky
// light (hemisphere light is linear in colour x intensity) keeps the wing's
// light count equal to the gallery's, so its shaders are the gallery's own.
const WING_SKY_FILL = { sky: '#c6b198', ground: '#564438', intensity: 0.44 }
function combinedSky(touchMode, wing) {
    const intensity = touchMode ? 0.4 : 0.37
    if (!wing) return ['#cbc2b4', '#241713', intensity]
    const total = intensity + WING_SKY_FILL.intensity
    const mix = (base, extra) => new THREE.Color(base).multiplyScalar(intensity)
        .add(new THREE.Color(extra).multiplyScalar(WING_SKY_FILL.intensity)).multiplyScalar(1 / total)
    return [mix('#cbc2b4', WING_SKY_FILL.sky), mix('#241713', WING_SKY_FILL.ground), total]
}

// The gallery always carries its room's ceiling spotlights (one, or two with
// quality lighting). The wing carries the same number, dark, for the same reason.
function MuseumSpotlightSlots({ count }) {
    return Array.from({ length: count }, (_, slot) => <spotLight key={slot} intensity={0} castShadow={false} />)
}

function MuseumBaseLights({ touchMode, wing = false }) {
    const sky = useMemo(() => combinedSky(touchMode, wing), [touchMode, wing])
    // Time of day: brighter and cooler by day, lamplit at night.
    const base = useMemo(() => ({
        ambient: touchMode ? 0.32 : 0.31, ambientColor: '#efd4ac', sky: sky[0], ground: sky[1], hemisphere: sky[2],
        directional: touchMode ? 0.42 : 0.44, directionalColor: '#ead8bd',
    }), [sky, touchMode])
    const { ambient, hemisphere, directional } = useMuseumDaylightRig(base)
    return (
        <>
            <ambientLight ref={ambient} intensity={touchMode ? 0.32 : 0.31} color="#efd4ac" />
            {/* The former cool back-fill directional is folded into a slightly
                cooler, stronger sky term: one fewer punctual light for every
                lit fragment, which matters most on phone GPUs. */}
            <hemisphereLight ref={hemisphere} args={sky} />
            <directionalLight
                ref={directional}
                position={[-6, 10, 12]}
                intensity={touchMode ? 0.42 : 0.44}
                color="#ead8bd"
                castShadow={false}
            />
        </>
    )
}

const MuseumScene = memo(function MuseumScene({ layout, controlsEnabled, sceneReady, wing, preparedWing, rehearsalRoom, trip, portalBusy, veil, startAtPainting, onRest, onCross, onArrive, touchMode, touchInput, preferences, motionSuppressed, visualPreview, developmentTour, developmentJump, developmentPerf, localMultiplayer, showDemoVisitors, portalDemo, avatarPreview, avatarPreviewSeated, previewEmote, demoCrowd, multiplayerUrl, playerAvatarId, roomStatusOverride, onRoomStatus, onRoomVisitors, onEmoteStatus, previewMode, previewRoomIndex, onWheelchairStatus, onSceneReady, onViewReady, onRendererStatus, onResolutionChange, onPause, onLock, onUnlock, onActiveRoom, onNearbyRooms, onFocusedPainting, onApproachPainting, onOpenAlbum, thirdPerson, thirdPersonOn, onThirdPerson, doorsRef }) {
    // Two world slots beside the gallery: the album wing, and a photo room
    // stepped into from one of its prints. Inside a photo room its album stays
    // mounted (hidden), so walking back out is instant and lands at the print.
    const albumCandidate = wing || trip?.destination || preparedWing
    // A new wing mounts in a deferred render that React spreads over several
    // frames, rather than inside the key press (or the approach) that asks for it.
    const albumWing = useDeferredValue(isMuseumPhotoRoom(albumCandidate) ? albumCandidate.returnTo : albumCandidate)
    // (One that was not got ready beside its print is built once the passage rests
    // before the photograph, not beside the plunge.)
    const [restedAt, setRestedAt] = useState(null)
    const ahead = isMuseumPhotoRoom(trip?.destination) ? trip.destination : null
    const rest = useCallback(() => {
        setRestedAt(ahead)
        onRest(ahead)
    }, [ahead, onRest])
    const photoWorld = isMuseumPhotoRoom(wing) ? wing : ahead && (restedAt === ahead || trip.phase !== 'jump' || museumPhotoRoomWarmup.ready.has(ahead)) ? ahead : null
    // The photo room in use, else the one kept built beside its album
    // (useMuseumRoomRehearsal). It mounts hidden, so React builds it at idle
    // priority a slice at a time, and is revealed a deferred render later.
    // (On the way into one that was not: the last stays till the passage rests, letting go
    // of it takes time as well.)
    const onTheWay = useMuseumRoomOnTheWay(ahead && !photoWorld ? ahead : null)
    const beside = ahead && !photoWorld ? [trip.beside, onTheWay] : [rehearsalRoom]
    const keptRooms = photoWorld ? [photoWorld] : [...new Set(beside)].filter(room => room && room.returnTo === albumWing)
    const keptRoom = keptRooms.at(-1)
    const roomOnStage = useDeferredValue(photoWorld)
    // (In a photo room everything moves, and what it is made of is there.)
    const away = Boolean(photoWorld || trip)
    useEffect(() => {
        museumTaken('away', away)
        return () => museumTaken('away', false)
    }, [away])
    const keptRoomHolder = useRef(null)
    const albumScene = useRef(null)
    const warmView = useRef(null)
    const wingWarmup = useRef(null)
    const chairs = useMemo(() => museumWheelchairsAsLeft(layout, museumVisitorSpace(layout)), [layout])
    const ride = useRef(null)
    const visitorPose = useRef(null)
    const selfPose = useRef(null)
    // The player's own avatar loads the first time third person is used.
    const [selfAvatarWanted, setSelfAvatarWanted] = useState(thirdPersonOn)
    if (thirdPersonOn && !selfAvatarWanted) setSelfAvatarWanted(true)
    const visitorArrivalRef = useRef(null)
    const visitorColliders = useRef(null)
    const announceVisitorArrival = useCallback((portal, target, orientation) => {
        visitorArrivalRef.current = {
            paintingId: portal.id,
            x: target.x,
            z: target.z,
            yaw: new THREE.Euler().setFromQuaternion(orientation, 'YXZ').y,
        }
    }, [])
    // Chair positions and occupancy belong to a visit, separate from the cached scenery.
    const visitingAlbum = wing || trip?.destination || trip?.returnTo
    // Rebuilt on each visit, with every chair where it was last left (also
    // for the album shown behind a photo room and on the way back to it).
    const stagedChairs = useMemo(() => albumWing && visitingAlbum !== albumWing
        ? museumWheelchairsAsLeft(albumWing, museumVisitorSpace(albumWing), false) : [], [albumWing, visitingAlbum])
    // Photo rooms have no wheelchairs.
    const { chairs: albumChairs, ride: wingRide } = useMemo(() => ({
        chairs: visitingAlbum && !isMuseumPhotoRoom(visitingAlbum) ? museumWheelchairsAsLeft(visitingAlbum, museumVisitorSpace(visitingAlbum)) : [],
        ride: { current: null },
    }), [visitingAlbum])
    const photoTheme = photoWorld ? museumPhotoTheme(photoWorld.theme) : null
    const fog = isMuseumPhotoRoom(wing) ? photoTheme.fog : wing ? { color: '#151310', near: 1e5, far: 2e5 } : { color: '#151310', near: 30, far: 120 }
    const materials = useMuseumMaterials()
    const spotlightSlots = !touchMode && !isFirefoxBrowser() ? 2 : 1
    // (Before anything here is given its shader.)
    useMemo(() => setMuseumCeilingLamps(spotlightSlots), [spotlightSlots])
    const gl = useThree(state => state.gl)
    const scene = useThree(state => state.scene)
    const stageData = useMemo(() => ({ gallery: scene }), [scene])
    const camera = useThree(state => state.camera)
    // How far the graphics side has got with what it was last given, and whether
    // somebody is on the move: a new shader can hold up a frame, unseen while the
    // view stands still. An album waits for that (they stop to look at its
    // painting) unless they are on their way in; a room, until they come near its door.
    const exploring = controlsEnabled.locked || visualPreview || developmentTour || developmentJump
    const [pace] = useState(() => createGraphicsPace(gl))
    const lastPose = useRef({ look: new THREE.Quaternion(), at: new THREE.Vector3(), still: 0 })
    const walking = useRef(exploring)
    const travelling = useRef(false)
    useEffect(() => {
        walking.current = exploring
        travelling.current = Boolean(trip)
    }, [exploring, trip])
    const onTheMove = useCallback(() => walking.current && lastPose.current.still < STANDS_STILL, [])
    useEffect(() => {
        const room = albumScene.current
        if (!albumWing || !room) return
        let cancelled = false
        const arrivalCamera = camera.clone()
        arrivalCamera.position.set(...albumWing.spawn)
        arrivalCamera.rotation.set(0, 0, 0)
        room.environment = scene.environment
        room.environmentIntensity = scene.environmentIntensity
        // The wing is compiled and drawn as its own scene: give it the
        // gallery's fog (pushed far away while inside), or every material gets
        // a second, fogless shader that compiles on the way in.
        room.fog = scene.fog
        // Prepare the exact shader variants the room uses when it becomes
        // visible. The gallery lighting includes an environment reflection map.
        // A task after the wing mounts, so mounting and compiling are two
        // shorter tasks instead of one long frame.
        // A few programs per frame (compileInSlices), so the GPU is not busy
        // with all of them at once in the middle of the portal flight.
        let timer = 0
        const prepare = () => {
            if (cancelled) return
            // Not before the wing is there (its file may still be on its way):
            // an empty room is ready at once, and the visitor pays for it.
            if (!room.getObjectByName(MUSEUM_ALBUM_WING)) {
                timer = window.setTimeout(prepare, 50)
                return
            }
            sharePrograms(room)
            const unhurried = { mark: pace.mark, behind: () => !travelling.current && (pace.behind() || onTheMove()) }
            void compileInSlices(gl, room, arrivalCamera, arrivalCamera, { cancelled: () => cancelled, pace: unhurried })
                .then(() => cancelled ? undefined : gl.compileAsync(room, arrivalCamera)).then(() => {
                    if (!cancelled) warmView.current = arrivalCamera
                })
        }
        timer = window.setTimeout(prepare, 0)
        return () => {
            cancelled = true
            window.clearTimeout(timer)
            warmView.current = null
            wingWarmup.current?.cancel()
            wingWarmup.current = null
        }
    }, [albumWing, camera, gl, onTheMove, pace, scene])
    useFrame(() => {
        const arrivalCamera = warmView.current
        if (!arrivalCamera) return
        if (wing || !albumScene.current) {
            warmView.current = null
            wingWarmup.current?.cancel()
            wingWarmup.current = null
            return
        }
        // Exercise the first view's buffers and texture bindings before the
        // handoff, a slice of the wing per frame (museumWarmDraw). The normal
        // museum draw replaces this pixel in the same frame.
        requestMuseumFrames(2)
        if (pace.behind(travelling.current ? 2 : 1) || (!travelling.current && onTheMove())) return
        wingWarmup.current ??= museumWarmDraw(albumScene.current, arrivalCamera, { gl })
        const done = wingWarmup.current(gl)
        if (isHeavy(wingWarmup.current)) pace.mark()
        if (!done) return
        warmView.current = null
        wingWarmup.current = null
    })
    const pendingRoomWarmup = useRef(null)
    const pendingRoom = useRef(null)
    const givesWay = useCallback(() => {
        if (!onTheMove()) return false
        const room = pendingRoom.current
        return !room || Math.hypot(room.innerX - camera.position.x, room.centerZ - camera.position.z) > WARM_ROOM_WITHIN
    }, [camera, onTheMove])
    // For compileInSlices.
    const gently = useMemo(() => ({ mark: pace.mark, behind: () => pace.behind() || givesWay() }), [pace, givesWay])
    // Draws something once, a step in a frame. `make` returns { step, heavy, idle, cancel }.
    // One at a time. `hurry`: whatever the pace, with one more waiting in line at the
    // graphics side: as quick as all at once, and no frame waits for the lot.
    const warmInFrames = useCallback((make, signal, { hurry = false } = {}) => new Promise((resolve, reject) => {
        let warmup = null
        const stop = () => {
            pendingRoomWarmup.current = null
            signal.removeEventListener('abort', cancel)
        }
        const cancel = () => {
            stop()
            warmup?.cancel()
            resolve()
        }
        pendingRoomWarmup.current = () => {
            const started = performance.now()
            try {
                // (In a hurry, as many as fit in: most of the wait was for the next frame.)
                for (let done = false; !done;) {
                    if (pace.behind(hurry ? 2 : 1) || (!hurry && givesWay())) return
                    warmup ??= make()
                    done = warmup.step()
                    if (warmup.heavy()) pace.mark()
                    // (Nothing linked yet: asked again in the next frame. It gives up after so
                    // many tries, and in a hurry had made them all in two: the street in the
                    // doors then held up whoever turned round for a sixth of a second.)
                    if (!done && (!hurry || warmup.idle() || performance.now() - started > HURRY_MS)) return
                }
            } catch (error) {
                stop()
                warmup?.cancel()
                reject(error)
                return
            }
            stop()
            resolve()
        }
        signal.addEventListener('abort', cancel, { once: true })
        requestMuseumFrames()
    }), [givesWay, pace])
    // What the start screen did not wait for. First what its panel covers and
    // what is behind the visitor (the street in the front doors' glass), as fast
    // as it will go: nobody sets off before all they can see from there, turning
    // round, is there (onViewReady). Then what is hidden: the cat, a wheelchair's
    // flames, a few shaders to a frame; the rooms come after, behind their curtains.
    const restOfScene = useRef(null)
    useEffect(() => {
        if (!sceneReady) return undefined
        const stop = new AbortController()
        const cancelled = () => stop.signal.aborted
        const drawOnce = objects => warmInFrames(() => {
            const draw = museumWarmDraw(scene, camera, { gl, objects })
            return { step: () => withoutShadows(gl, draw), heavy: () => isHeavy(draw), idle: () => draw.drew === 0, cancel: draw.cancel }
        }, stop.signal, { hurry: true })
        const finish = async () => {
            const refresh = touchMode ? null : watchMuseumPace(cancelled)
            const covered = museumCovered.objects
            sharePrograms(scene)
            const around = [...covered, ...museumFirstView(scene, camera).behind]
            gl.compile(museumPartOfScene(scene, around), camera)
            await drawOnce(around)
            if (cancelled()) return
            // The room behind the first door is up by now, and somebody who sets off
            // at once is there in seconds. The one or two materials only a room has
            // hold up a frame for a tenth of a second each: here nobody sees it.
            const next = layout.rooms.find(room => scene.getObjectByName(`museum-interior-${room.id}`))
            if (next) {
                const interior = scene.getObjectByName(`museum-interior-${next.id}`)
                sharePrograms(interior)
                const lit = []
                interior.traverse(object => { if (isUnbuilt(gl, object)) lit.push(object) })
                gl.compile(museumPartOfScene(scene, lit), camera)
                const chosen = new Set(lit)
                await warmInFrames(() => createMuseumRoomWarmup(gl, scene, camera, next, object => chosen.has(object)), stop.signal, { hurry: true })
            }
            if (cancelled()) return
            museumCovered.show()
            gl.shadowMap.needsUpdate = true
            if (!touchMode) await chooseMuseumSharpness(gl, scene, camera, { pace: refresh, cancelled })
            if (cancelled()) return
            onViewReady()
            // (A room may have come up meanwhile.)
            sharePrograms(scene)
            const { hidden } = museumFirstView(scene, camera)
            await compileInSlices(gl, museumPartOfScene(scene, hidden), camera, camera, { cancelled, pace: gently })
            if (!cancelled()) void kindleMuseumRooms(() => walking.current).catch(() => {})
        }
        restOfScene.current = finish().catch(() => {
            // Whatever is left builds as it comes into view.
            museumCovered.show()
            onViewReady()
        })
        return () => {
            stop.abort()
            museumCovered.show()
        }
    }, [camera, gently, gl, layout.rooms, onViewReady, scene, sceneReady, touchMode, warmInFrames])
    const prepareRoom = useCallback(async (room, signal) => {
        await waitForMuseumVisible(signal)
        pendingRoom.current = room
        await restOfScene.current
        if (signal.aborted) return
        const interior = scene.getObjectByName(`museum-interior-${room.id}`)
        if (interior) {
            sharePrograms(interior)
            const inside = []
            interior.traverse(object => inside.push(object))
            await compileInSlices(gl, museumPartOfScene(scene, inside), camera, camera, { cancelled: () => signal.aborted, pace: gently })
        }
        if (signal.aborted) return
        // Room preparation is serial. Aborting a visit also releases a job
        // waiting for the next frame while the canvas is paused.
        await warmInFrames(() => createMuseumRoomWarmup(gl, scene, camera, room), signal)
    }, [gl, scene, camera, gently, warmInFrames])
    useFrame((_, delta) => {
        const pose = lastPose.current
        pose.still += delta
        const [turned, went] = [1 - Math.abs(pose.look.dot(camera.quaternion)), pose.at.distanceToSquared(camera.position)]
        if (turned > 1e-7 || went > 1e-6) pose.still = 0
        // (A hand resting on the mouse is not moving.)
        if (turned > 1e-6 || went > 4e-6) museumMoved()
        pose.look.copy(camera.quaternion)
        pose.at.copy(camera.position)
        if (!pendingRoomWarmup.current) return
        requestMuseumFrames(2)
        pendingRoomWarmup.current()
    })
    const preparationFailed = useCallback(() => onRendererStatus?.('restart'), [onRendererStatus])
    // (From behind the start screen on: most of it is done before the first step.)
    const prepareNearby = sceneReady && !wing && !portalBusy
    const preparedRooms = useMuseumPreparation({
        rooms: layout.rooms,
        initialIds: controlsEnabled.activeRoomIds,
        nearbyIds: controlsEnabled.activeRoomIds,
        enabled: prepareNearby,
        busy: museumInteractionIsBusy,
        prepare: prepareRoom,
        onError: preparationFailed,
    })
    const cinematicShadows = !touchMode && !isFirefoxBrowser()
    const lowPowerArtwork = useMemo(
        () => preferLowPowerArtwork(touchMode),
        [touchMode],
    )
    const inspectionWidth = lowPowerArtwork ? MUSEUM_LOW_POWER_INSPECTION_WIDTH : MUSEUM_INSPECTION_COVER_WIDTH
    const passableRoomIds = useRef(new Set())
    const handleGatePassabilityChange = useCallback((roomId, passable) => {
        if (passable) passableRoomIds.current.add(roomId)
        else passableRoomIds.current.delete(roomId)
    }, [])
    // (For the page: the speed test walks through them.)
    useEffect(() => { doorsRef.current = passableRoomIds.current }, [doorsRef])
    // The collision sweep (tests/browser/museum-collision-sweep.mjs) tests the
    // controller's own world, chairs and open gates. Development-only.
    useEffect(() => {
        if (!import.meta.env.DEV || !developmentPerf) return undefined
        window.museumPerfWorld = () => ({ world: wing || layout, chairs: wing ? albumChairs : chairs,
            ride: (wing ? wingRide : ride).current, passableRoomIds: passableRoomIds.current })
        return () => { delete window.museumPerfWorld }
    }, [developmentPerf, wing, layout, albumChairs, chairs, wingRide])
    return (
        <>
            <MuseumFrameDriver
                onFirstFrame={onSceneReady}
                continuous={Boolean(trip || exploring)}
            />
            <MuseumAdaptiveResolution
                enabled={sceneReady && !portalBusy && Boolean(controlsEnabled.locked || visualPreview || developmentTour || developmentJump)}
                touchMode={touchMode}
                firefox={isFirefoxBrowser()}
                windowsFirefox={isWindowsFirefoxBrowser()}
                requestFrames={requestMuseumFrames}
                onDprChange={onResolutionChange}
            />
            <color attach="background" args={[INK]} />
            {/* Always attached (pushed out of sight inside a wing): adding or
                removing fog changes every shader in the scene. */}
            <fog attach="fog" args={['#151310', 30, 120]} color={fog.color} near={fog.near} far={fog.far} />
            <group updateMatrixWorld={updateVisibleGroupMatrices} visible={!wing}>
                <MuseumBaseLights touchMode={touchMode} />
                <MainHall
                    streamArtwork={!wing}
                    layout={layout}
                    preparedRooms={preparedRooms}
                    activeRoomId={controlsEnabled.activeRoomId}
                    activeRoomIds={controlsEnabled.activeRoomIds}
                    materials={materials}
                    // Firefox uses the lower-cost reflection path on every OS. Its
                    // WebGL shader compilation behavior is the limiting capability,
                    // not only the Windows user-agent combination.
                    reflectionsEnabled={!touchMode && !isFirefoxBrowser()}
                    shadowsEnabled={cinematicShadows}
                    inspectionWidth={inspectionWidth}
                    onGatePassabilityChange={handleGatePassabilityChange}
                />
                <MuseumAtmosphere layout={layout} roomId={controlsEnabled.activeRoomId} motionSuppressed={motionSuppressed || touchMode} />
                <MuseumGalleryHappenings layout={layout} motionSuppressed={motionSuppressed}
                    place={!wing ? 'gallery' : isMuseumPhotoRoom(wing) ? 'away' : 'wing'} />
                <MuseumGalleryProps layout={layout} active={!wing} />
                <MuseumCat layout={layout} active={!wing} pose={selfPose} />
                <DetailPaintingStandIn />
                <MuseumWheelchairs chairs={chairs} ride={ride} world={layout}
                    visitorCollidersRef={localMultiplayer ? visitorColliders : null} />
            </group>
            {albumWing && <group updateMatrixWorld={updateVisibleGroupMatrices} visible={wing === albumWing}>
                <MuseumStage ref={albumScene} userData={stageData}>
                    <MuseumBaseLights touchMode={touchMode} wing />
                    <MuseumSpotlightSlots count={spotlightSlots} />
                    <MuseumWheelchairs chairs={visitingAlbum === albumWing ? albumChairs : stagedChairs} ride={wingRide} world={albumWing}
                        visitorCollidersRef={localMultiplayer ? visitorColliders : null} />
                    <Suspense fallback={null}><MuseumAlbumWing key={albumWing.album.albumId} wing={albumWing} visible={wing === albumWing}
                        preparingArrival={trip?.destination === albumWing && wing !== albumWing}
                        drawPlaceholder={drawMuseumArtworkPlaceholder} materials={materials} Floor={FloorMaterial} Label={LabelPlane}
                        Wallpaper={WallpaperMaterial} inspectionWidth={inspectionWidth} loadImage={loadDecodedImage} uploadTexture={uploadAlbumPrint} requestFrames={requestMuseumFrames} /></Suspense>
                </MuseumStage>
            </group>}
            {albumWing && wing === albumWing && !trip && !touchMode && <MuseumRoomsAhead wing={albumWing} />}
            {keptRoom && <MuseumRoomWarmup holder={keptRoomHolder} room={keptRoom} active={onTheWay === keptRoom || (!trip && !isMuseumPhotoRoom(wing))} onTheWay={onTheWay === keptRoom}
                requestFrames={requestMuseumFrames} />}
            {keptRooms.map(room => <group key={museumVisitorSpace(room)} ref={room === keptRoom ? keptRoomHolder : null} updateMatrixWorld={updateVisibleGroupMatrices} visible={wing === room}>
                <Activity mode={roomOnStage && roomOnStage === room ? 'visible' : 'hidden'}>
                    <Suspense fallback={null}>
                        <MuseumPhotoRoom world={room} visible={wing === room}
                            spotlightSlots={spotlightSlots} touchMode={touchMode} loadImage={loadDecodedImage} uploadTexture={uploadAlbumPrint}
                            requestFrames={requestMuseumFrames} drawPlaceholder={drawMuseumArtworkPlaceholder} />
                    </Suspense>
                </Activity>
            </group>)}
            <RendererHealth input={touchInput} onPause={onPause} onStatus={onRendererStatus} />
            <CameraPreferenceSync preferences={preferences} touchMode={touchMode} />
            <AnticipatoryRoomPreloader
                layout={layout}
                activeRoomId={controlsEnabled.activeRoomId}
                activeRoomIds={controlsEnabled.activeRoomIds}
                enabled={prepareNearby}
            />
            {developmentPerf && <DevelopmentPerformanceProbe
                enabled={sceneReady && !portalBusy && Boolean(controlsEnabled.locked || visualPreview || developmentTour || developmentJump)}
            />}
            {visualPreview && <PreviewCamera mode={previewMode} roomIndex={previewRoomIndex} layout={layout} />}
            {import.meta.env.DEV && developmentTour && sceneReady && (
                <DevelopmentMuseumTour
                    layout={layout}
                    onActiveRoom={onActiveRoom}
                    onNearbyRooms={onNearbyRooms}
                />
            )}
            {!visualPreview && !developmentTour && (
                <>
                    <PlayerController
                        layout={layout}
                        wing={wing}
                        startAtPainting={startAtPainting}
                        enabled={!portalBusy && (controlsEnabled.locked || (developmentJump && sceneReady))}
                        retainMovement={controlsEnabled.locked && portalBusy}
                        passableRoomIds={passableRoomIds}
                        touchMode={touchMode}
                        touchInput={touchInput}
                        preferences={preferences}
                        motionSuppressed={motionSuppressed}
                        developmentJump={developmentJump}
                        chairs={wing ? albumChairs : chairs}
                        ride={wing ? wingRide : ride}
                        visitorPose={localMultiplayer ? visitorPose : null}
                        selfPose={selfPose}
                        thirdPerson={thirdPerson}
                        onThirdPerson={onThirdPerson}
                        visitorColliders={localMultiplayer ? visitorColliders : null}
                        onEmoteStatus={onEmoteStatus}
                        onWheelchairStatus={onWheelchairStatus}
                        onActiveRoom={onActiveRoom}
                        onNearbyRooms={onNearbyRooms}
                        onFocusedPainting={onFocusedPainting}
                        onApproachPainting={onApproachPainting}
                        onOpenAlbum={onOpenAlbum}
                    />
                    {!touchMode && !developmentJump && <NativePointerLockControls input={touchInput} onLock={onLock} onUnlock={onUnlock} />}
                </>
            )}
            {localMultiplayer && MuseumLocalVisitors && <Suspense fallback={null}>
                <MuseumLocalVisitors
                    world={wing || layout}
                    chairs={wing ? albumChairs : chairs}
                    playerPose={visitorPose}
                    playerArrivalRef={visitorArrivalRef}
                    visitorCollidersRef={visitorColliders}
                    active={sceneReady && controlsEnabled.locked && !portalBusy}
                    trip={trip}
                    reducedMotion={motionSuppressed}
                    portalDemo={portalDemo}
                    avatarPreview={avatarPreview}
                    avatarPreviewSeated={avatarPreviewSeated}
                    previewEmote={previewEmote}
                    showDemos={showDemoVisitors}
                    demoCrowd={demoCrowd}
                    multiplayerUrl={multiplayerUrl}
                    avatarId={playerAvatarId}
                    statusOverride={roomStatusOverride}
                    onStatus={onRoomStatus}
                    onVisitors={onRoomVisitors}
                    touchMode={touchMode}
                    footstepVolume={preferences.footstepVolume}
                    requestFrames={requestMuseumFrames}
                    view={thirdPerson}
                />
            </Suspense>}
            {selfAvatarWanted && <Suspense fallback={null}>
                <MuseumSelfAvatar
                    world={wing || layout}
                    chairs={wing ? albumChairs : chairs}
                    pose={selfPose}
                    view={thirdPerson}
                    avatarId={playerAvatarId}
                    reducedMotion={motionSuppressed}
                    lightTextures={Boolean(touchMode)}
                    requestFrames={requestMuseumFrames}
                />
            </Suspense>}
            <MuseumViewRenderer view={thirdPerson} travelling={Boolean(trip)} />
            <MuseumSoundscape kind={!exploring ? null : wing ? (isMuseumPhotoRoom(wing) ? wing.theme : 'wing') : 'gallery'}
                level={preferences.roomSoundVolume} />
            <MuseumFlashBursts active={!isMuseumPhotoRoom(wing)} />
            <MuseumPaintingPassage trip={trip} veil={veil} reducedMotion={motionSuppressed} onRest={rest} onCross={onCross}
                onReveal={localMultiplayer ? announceVisitorArrival : undefined} onArrive={onArrive}
                view={thirdPerson} world={wing || layout} passableRoomIds={passableRoomIds} />
        </>
    )
})

function CatalogStatus({ error, onRetry }) {
    return (
        <div className="museum-loading museum-loading--error" role="alert">
            <span className="museum-loading-mark">IT</span>
            <h1>The gallery could not open</h1>
            <p>{error}</p>
            <button type="button" onClick={onRetry}>Try again</button>
            <Link to="/explore" state={{ restoreScroll: '/explore' }}>Back to Explore</Link>
        </div>
    )
}

// As soon as this is here: the page has most of a second to go before it can draw.
const CANVAS_RESIZE = { debounce: 0 }
const STOPPED_MS = 120
const HALL_PATIENCE_MS = 8000
if (supportsImmersiveGallery()) kindleMuseumAhead({ antialias: !isFirefoxBrowser(), touch: usesTouchControls() })

export default function ImmersiveGalleryDesktop() {
    const previewParams = import.meta.env.DEV ? new URLSearchParams(window.location.search) : null
    const forceTouchPreview = previewParams?.get('museum-touch') === '1'
    const avatarPreviewMode = previewParams?.get('museum-avatars') === '1'
    const [avatarId, setAvatarId] = useState(() => previewParams?.get('museum-avatar') ?? MUSEUM_AVATARS[0].id)
    const [avatarPreviewSeated, setAvatarPreviewSeated] = useState(false)
    const [previewEmote, setPreviewEmote] = useState(null)
    const [emoteStatus, setEmoteStatus] = useState('')
    const avatarPreview = avatarPreviewMode ? MUSEUM_AVATARS.find(avatar => avatar.id === avatarId) ?? MUSEUM_AVATARS[0] : null
    // ?museum-multiplayer=1 (tabs on this machine) or =ws://127.0.0.1:8787/room.
    const developmentMultiplayer = avatarPreviewMode || Boolean(museumMultiplayerTarget(previewParams))
    const multiplayerAvailable = Boolean(MuseumLocalVisitors) && (developmentMultiplayer || Boolean(MULTIPLAYER_URL))
    const [joinMode, setJoinMode] = useState(() => readMuseumJoinMode(persistentStorage))
    const [playerAvatarId, setPlayerAvatarId] = useState(() => readMuseumAvatarId(persistentStorage))
    const [roomStatus, setRoomStatus] = useState(null)
    // Other visitors exploring now: in any world, and in this one.
    const [roomOthers, setRoomOthers] = useState(NO_ROOM_OTHERS)
    // Shared rooms: which hosted room, this visitor's id, the resting time,
    // and a join link (?join=<room>-<id>) being followed.
    const [roomDetails, setRoomDetails] = useState(null)
    const [followResult, setFollowResult] = useState(null)
    const [inviteStatus, setInviteStatus] = useState('')
    const [joinTarget, setJoinTarget] = useState(() => parseMuseumJoin(window.location.search))
    const followedAlbum = useRef(false)
    const handleRoomStatus = useCallback((status, details) => {
        if (status) setRoomStatus(status)
        if (!details) return
        const { follow, ...rest } = details
        if (Object.keys(rest).length) setRoomDetails(rest)
        if (follow) setFollowResult(follow)
    }, [])
    // Opening a friend's link means joining them, whatever was chosen before.
    // (A walk that measures itself goes alone: nobody should meet it.)
    const [speedTest] = useState(() => museumSpeedTestWanted())
    const localMultiplayer = !speedTest && (avatarPreviewMode || (multiplayerAvailable && (joinMode === 'together' || Boolean(joinTarget))))
    const roomStatusOverride = developmentMultiplayer ? previewParams.get('museum-room-status') : null
    const roomView = avatarPreviewMode ? null
        : museumRoomStatusView({ mode: localMultiplayer ? 'together' : 'alone', status: roomStatus, ...roomOthers,
            room: roomDetails?.room, rooms: roomDetails?.rooms, restingUntil: roomDetails?.restingUntil })
    const chooseJoinMode = useCallback(mode => {
        setJoinMode(mode)
        // An explicit choice outranks the join link the page opened with.
        setJoinTarget(null)
        setRoomStatus(null)
        setRoomOthers(NO_ROOM_OTHERS)
        setRoomDetails(null)
        writeMuseumJoinMode(persistentStorage, mode)
    }, [])
    const choosePlayerAvatar = useCallback(id => {
        setPlayerAvatarId(id)
        writeMuseumAvatarId(persistentStorage, id)
    }, [])
    const portalDemo = developmentMultiplayer && previewParams?.get('museum-portal-demo') === '1'
    const startMode = previewParams?.get('museum-start')
    const startAtPainting = avatarPreviewMode ? 'avatar-view'
        : portalDemo || startMode === 'portal-view' ? 'portal-view' : startMode === 'painting'
    const fixturePreference = previewParams?.get('museum-fixture')
    // Development: every print opens this photo-room theme.
    const developmentPhotoTheme = import.meta.env.DEV ? previewParams?.get('museum-photo-theme') ?? null : null
    const useDevelopmentFixture = fixturePreference === '1' || ['archive', 'names', 'long', 'one', 'many'].includes(fixturePreference) || (developmentMultiplayer && fixturePreference !== '0')
    const [showDemoVisitors, setShowDemoVisitors] = useState(() => previewParams?.get('museum-demo-visitors') !== '0')
    const demoCrowd = museumDemoCrowdCount(previewParams?.get('museum-demo-visitors'))
    const [albums, setAlbums] = useState(() => (
        useDevelopmentFixture ? developmentMuseumFixtureAlbums(fixturePreference) : null
    ))
    const [error, setError] = useState('')
    const [loadVersion, setLoadVersion] = useState(0)
    const [playMode, setPlayMode] = useState(null)
    const locked = playMode !== null
    const wantsToPlay = useRef(false)
    const { getIdToken } = useAuth()
    const [wing, setWing] = useState(null)
    const [preparedWing, setPreparedWing] = useState(null)
    const lastAlbum = useRef(null)
    const [trip, setTrip] = useState(null)
    const [loadingAlbum, setLoadingAlbum] = useState(false)
    const [portalError, setPortalError] = useState('')
    const portalRequest = useRef(null)
    const cancelledAlbumId = useRef(null)
    const veil = useRef(null)
    const portalBusy = loadingAlbum || Boolean(trip)
    const [activeRoomId, setActiveRoomId] = useState(null)
    const [activeRoomIds, setActiveRoomIds] = useState(null)
    const [focused, setFocused] = useState(null)
    const rehearsalRoom = useMuseumRoomRehearsal({ wing, trip, focused, override: developmentPhotoTheme })
    // The desk camera's flash, in the face of whoever pressed it.
    const [cameraFlash, setCameraFlash] = useState(0)
    useEffect(() => {
        const flash = () => setCameraFlash(count => count + 1)
        window.addEventListener('museum-camera-flash', flash)
        return () => window.removeEventListener('museum-camera-flash', flash)
    }, [])
    const [approachPainting, setApproachPainting] = useState(null)
    const [wheelchairStatus, setWheelchairStatus] = useState({ riding: false, nearby: false })
    const [sceneReady, setSceneReady] = useState(false)
    // The room being built while they rest before its photograph (museumPassagePace).
    const [steppingInto, setSteppingInto] = useState(null)
    // All they can see from the entrance is there, turning round as well: only then
    // does the loading screen go. A start panel with a hall still to come behind it
    // had people press Begin and wonder.
    const [hallReady, setHallReady] = useState(false)
    const [sceneVeilVisible, setSceneVeilVisible] = useState(true)
    const [rendererStatus, setRendererStatus] = useState('ok')
    const [rendererVersion, setRendererVersion] = useState(0)
    const [touchMode, setTouchMode] = useState(() => forceTouchPreview || usesTouchControls())
    // Drawing-buffer ratio, owned by MuseumAdaptiveResolution on every device.
    const [rendererDpr, setRendererDpr] = useState(() => museumResolutionProfile({
        touchMode,
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio,
        deviceMemory: navigator.deviceMemory,
        firefox: isFirefoxBrowser(),
        windowsFirefox: isWindowsFirefoxBrowser(),
    }).initialDpr)
    const [preferences, setPreferences] = useState(() => readMuseumPreferences(persistentStorage, PREFERENCES_KEY))
    const reducedMotion = useReducedMotionPreference()
    const [motionOverride, setMotionOverride] = useState(() => {
        try {
            return persistentStorage.getItem(MOTION_OVERRIDE_KEY) === 'true'
        } catch {
            return false
        }
    })
    const touchInput = useRef({ moveX: 0, moveY: 0, lookX: 0, lookY: 0, jump: createMuseumJumpState(), crouch: createMuseumCrouchState() })
    // First or third person, remembered in this browser.
    const [thirdPersonOn, setThirdPersonOn] = useState(() => readMuseumCameraView(persistentStorage) === 'third')
    const thirdPerson = useRef(null)
    thirdPerson.current ??= { wanted: thirdPersonOn, progress: 0, arm: MUSEUM_THIRD_PERSON.distance, active: false,
        selfVisible: false, camera: null, look: new THREE.Quaternion(), euler: new THREE.Euler(), requestFrames: requestMuseumFrames }
    // Development only: browser checks read where the frame is drawn from.
    useEffect(() => {
        if (import.meta.env.DEV) window.__museumView = thirdPerson.current
    }, [])
    const chooseThirdPerson = useCallback(on => {
        thirdPerson.current.wanted = on
        requestMuseumFrames(2)
        setThirdPersonOn(on)
        writeMuseumCameraView(persistentStorage, on ? 'third' : 'first')
    }, [])

    const chooseEmote = useCallback(id => {
        if (!avatarPreviewMode) {
            touchInput.current.emoteRequest = id
            return
        }
        const emote = museumEmote(id)
        if (avatarPreviewSeated && !emote.seated) {
            setEmoteStatus('Switch to standing to preview this emote.')
            return
        }
        setEmoteStatus('')
        const startedAt = Date.now()
        setPreviewEmote(previous => previous?.id === id && !emote.duration ? null : { id, startedAt })
        requestMuseumFrames(90)
    }, [avatarPreviewMode, avatarPreviewSeated])

    useEffect(() => {
        if (!emoteStatus) return
        const timeout = window.setTimeout(() => setEmoteStatus(''), 2600)
        return () => window.clearTimeout(timeout)
    }, [emoteStatus])

    useEffect(() => {
        // Start the room materials alongside the catalog request. The canvas
        // consumes the same loader cache when the floor plan becomes available.
        useLoader.preload(THREE.TextureLoader, MATERIAL_SOURCE_URLS)
        loadAlbumWing().catch(() => {})
        resumeCoverPipelines()
        return () => cancelCoverPipelines()
    }, [])

    const cancelPortalRequest = useCallback(() => {
        if (portalRequest.current) {
            cancelledAlbumId.current = portalRequest.current.albumId
            portalRequest.current.controller.abort()
        }
        portalRequest.current = null
        setLoadingAlbum(false)
    }, [])
    useEffect(() => {
        if (!loadingAlbum) return
        const onCancelKey = event => {
            if (event.code !== 'KeyE' || event.repeat || event.isComposing || event.defaultPrevented
                || museumKeyboardTargetsControl(event) || !portalRequest.current) return
            event.preventDefault()
            cancelPortalRequest()
        }
        window.addEventListener('keydown', onCancelKey, true)
        return () => window.removeEventListener('keydown', onCancelKey, true)
    }, [loadingAlbum, cancelPortalRequest])
    useEffect(() => () => portalRequest.current?.controller.abort(), [])
    const pauseGallery = useCallback(() => {
        wantsToPlay.current = false
        cancelPortalRequest()
        touchInput.current.emoteRequest = null
        touchInput.current.emote = null
        setPreviewEmote(null)
        if (document.pointerLockElement) document.exitPointerLock?.()
        touchInput.current.moveX = 0
        touchInput.current.moveY = 0
        touchInput.current.lookX = 0
        touchInput.current.lookY = 0
        resetMuseumJump(touchInput.current.jump)
        setPlayMode(null)
        setFocused(null)
    }, [cancelPortalRequest, setFocused])
    const handleLock = useCallback(() => {
        if (wantsToPlay.current) setPlayMode('mouse')
        else document.exitPointerLock?.()
    }, [])

    useEffect(() => {
        if (playMode !== 'drag') return
        const pauseOnEscape = event => {
            if (event.key === 'Escape') pauseGallery()
        }
        window.addEventListener('keydown', pauseOnEscape)
        return () => window.removeEventListener('keydown', pauseOnEscape)
    }, [pauseGallery, playMode])

    useEffect(() => {
        persistMuseumPreferences(persistentStorage, PREFERENCES_KEY, preferences)
    }, [preferences])

    useEffect(() => {
        if (!hallReady) return undefined
        // (Once it has faded: .museum-loading--scene.)
        const timer = window.setTimeout(() => setSceneVeilVisible(false), 480)
        return () => window.clearTimeout(timer)
    }, [hallReady])
    useEffect(() => {
        if (!sceneReady) return undefined
        // (Whatever keeps it: nobody waits for ever.)
        const timer = window.setTimeout(() => setHallReady(true), HALL_PATIENCE_MS)
        return () => window.clearTimeout(timer)
    }, [sceneReady])

    useEffect(() => {
        if (rendererStatus === 'ok') return undefined
        return scheduleMuseumVisibleTask(() => {
            // PlayerController consumes this one-shot marker to restore the
            // last saved position when the Canvas is rebuilt after a driver
            // reset. Without it, recovery teleported the camera to the lobby
            // while room residency still described the old location.
            tabStorage.setItem(RETURN_KEY, 'true')
            pauseGallery()
            setWing(null)
            setPreparedWing(null)
            lastAlbum.current = null
            setTrip(null)
            setSceneReady(false)
            setHallReady(false)
            setSceneVeilVisible(true)
            setRendererVersion(version => version + 1)
            setRendererStatus('ok')
        }, rendererStatus === 'restart' ? 40 : 1200)
    }, [pauseGallery, rendererStatus])

    useEffect(() => {
        const pointer = window.matchMedia?.('(pointer: coarse)')
        const update = () => setTouchMode(forceTouchPreview || usesTouchControls())
        pointer?.addEventListener?.('change', update)
        window.addEventListener('resize', update)
        return () => {
            pointer?.removeEventListener?.('change', update)
            window.removeEventListener('resize', update)
        }
    }, [forceTouchPreview])

    useEffect(() => {
        if (useDevelopmentFixture) return undefined
        const controller = new AbortController()
        const request = import.meta.env.DEV && typeof window.fetch !== 'function'
            ? new Promise((resolve, reject) => {
                const xhr = new XMLHttpRequest()
                xhr.open('GET', '/api/public/albums?type=photo&limit=100')
                xhr.onload = () => {
                    if (xhr.status < 200 || xhr.status >= 300) {
                        reject(new Error(`Catalog request failed (${xhr.status})`))
                        return
                    }
                    try {
                        const payload = JSON.parse(xhr.responseText)
                        resolve(payload?.items || payload || [])
                    } catch (cause) {
                        reject(cause)
                    }
                }
                xhr.onerror = () => reject(new Error('The local catalog proxy is unavailable.'))
                controller.signal.addEventListener('abort', () => xhr.abort(), { once: true })
                xhr.send()
            })
            : museumAlbums({ signal: controller.signal })
        request
            .then(setAlbums)
            .catch((cause) => {
                if (cause?.name !== 'AbortError') setError(cause?.message || 'The photo catalog is unavailable.')
            })
        return () => controller.abort()
    }, [loadVersion, useDevelopmentFixture])

    const catalog = useMemo(() => buildMuseumCatalog(albums || []), [albums])
    const layout = useMemo(() => buildMuseumLayout(catalog), [catalog])
    const previewMode = previewParams?.get('museum-preview') || ''
    const previewRoomIndex = Number.parseInt(previewParams?.get('museum-room') || '0', 10) || 0
    const developmentTour = import.meta.env.DEV && previewParams?.get('museum-tour') === '1'
    const developmentJump = import.meta.env.DEV && previewParams?.get('museum-jump') === '1'
    const developmentPerf = import.meta.env.DEV && previewParams?.get('museum-perf') === '1'
    const roomPreviewModes = useMemo(() => ['skylight', 'room', 'inspect', 'portal', 'end', 'join', 'plaques', 'arch', 'sign', 'plant'], [])
    const visualPreview = import.meta.env.DEV && ['lobby', 'hall', 'entrance', 'reception', 'display', 'sculpture', ...roomPreviewModes].includes(previewMode)
    const initialActiveRoomIds = useMemo(
        () => initialMuseumRoomIds(
            layout,
            tabStorage.getItem(RETURN_KEY) === 'true'
                ? safeSessionPosition(layout)
                : { x: layout.spawn[0], z: layout.spawn[2] },
            touchMode ? 15 : 20,
            1,
        ),
        [layout, touchMode],
    )
    const previewRoomId = visualPreview && roomPreviewModes.includes(previewMode)
        ? layout.rooms[previewRoomIndex]?.id
        : null
    const previewRoomIds = useMemo(() => previewRoomId ? [previewRoomId] : [], [previewRoomId])
    const renderedActiveRoomIds = visualPreview ? previewRoomIds : (activeRoomIds ?? initialActiveRoomIds)
    const renderedActiveRoomId = previewRoomId ?? activeRoomId
    // Keep one room ready. Both paths use the viewing API's freshness and access
    // checks; reuse the GPU scene only while it represents the same response.
    const prepareAlbum = useCallback((album, data) => {
        const previous = lastAlbum.current
        if (previous?.album === album && previous.data === data) return previous.destination
        const destination = buildMuseumAlbumWing(data.album ? { ...album, ...data.album } : album, data.images || [])
        lastAlbum.current = { album, data, destination }
        setPreparedWing(destination)
        return destination
    }, [])
    useEffect(() => {
        const album = approachPainting?.album
        if (cancelledAlbumId.current !== album?.albumId) cancelledAlbumId.current = null
        if (cancelledAlbumId.current || !locked || !album?.albumId || wing || portalBusy || useDevelopmentFixture || navigator.connection?.saveData) return
        const controller = new AbortController()
        let cancelScheduled = scheduleMuseumVisibleTask(async () => {
            try {
                const data = await fetchAlbumForViewing(album.albumId, getIdToken, { signal: controller.signal })
                const prepareWhenStill = () => {
                    if (controller.signal.aborted || portalRequest.current) return
                    // (As soon as they have stopped: whoever steps in a moment later
                    // had all of it built in the middle of the flight.)
                    if (!museumStandsStill(STOPPED_MS)) {
                        cancelScheduled = scheduleMuseumVisibleTask(prepareWhenStill, 50)
                        return
                    }
                    prepareAlbum(album, data)
                }
                prepareWhenStill()
            } catch { /* Entry owns retries and visible error messages. */ }
        }, 150)
        return () => {
            cancelScheduled()
            controller.abort()
        }
    }, [approachPainting, locked, wing, portalBusy, useDevelopmentFixture, getIdToken, prepareAlbum])

    const openAlbum = useCallback(async painting => {
        if (portalRequest.current || trip || !painting) return
        setPortalError('')
        if (painting.isExit && wing) {
            setFocused(null)
            standMuseumCrouch(touchInput.current.crouch, true)
            // A photo room returns to its album, in front of the print.
            setTrip({ painting, destination: null, returnTo: isMuseumPhotoRoom(wing) ? wing.returnTo : null, phase: 'jump' })
            return
        }
        if (painting.isPrint && wing && !isMuseumPhotoRoom(wing)) {
            setFocused(null)
            standMuseumCrouch(touchInput.current.crouch, true)
            const destination = museumRehearsedRoom(rehearsalRoom, wing, painting, developmentPhotoTheme)
            preloadMuseumPhotoTheme(destination.theme)
            // (`beside`: the room that stands there whole. One that React is still at,
            // in the background, would have it go on in the middle of the plunge.)
            const { built, ready } = museumPhotoRoomWarmup
            const beside = rehearsalRoom && (built.has(rehearsalRoom) || ready.has(rehearsalRoom)) ? rehearsalRoom : null
            setTrip({ painting, destination, beside, phase: 'jump' })
            return
        }
        const album = painting.album
        if (!album?.albumId || wing) return
        const controller = new AbortController()
        cancelledAlbumId.current = null
        portalRequest.current = { controller, albumId: album.albumId }
        setLoadingAlbum(true)
        try {
            const fixture = useDevelopmentFixture && album.albumId.startsWith('museum-fixture-')
            const data = fixture
                ? { images: Array.from({ length: album.developmentImageCount ?? 2 },
                    (_, index) => ['/images/heroes/photo-1280.jpg', '/images/heroes/video-1280.jpg'][index % 2]) }
                : await fetchAlbumForViewing(album.albumId, getIdToken, { signal: controller.signal })
            if (controller.signal.aborted) return
            const destination = prepareAlbum(album, data)
            setFocused(null)
            standMuseumCrouch(touchInput.current.crouch, true)
            setTrip({ painting, destination, phase: 'jump' })
            if (!fixture) trackAlbumView(album.albumId)
        } catch {
            if (!controller.signal.aborted) setPortalError('This album could not load. Interact with its painting to try again.')
        } finally {
            if (portalRequest.current?.controller === controller) {
                portalRequest.current = null
                setLoadingAlbum(false)
            }
        }
    }, [trip, wing, useDevelopmentFixture, getIdToken, setFocused, prepareAlbum, developmentPhotoTheme, rehearsalRoom])
    // Join links: open the friend's album the normal way once the walk has
    // started; MuseumLocalVisitors then places this visitor beside them.
    useEffect(() => {
        const albumId = followResult?.found ? museumAlbumIdOfSpace(followResult.space) : null
        if (!albumId || followResult.placed !== undefined || followedAlbum.current || wing || !locked || !sceneReady || portalBusy) return undefined
        // A beat after the walk starts, so the jump reads as travelling there.
        const timer = window.setTimeout(() => {
            followedAlbum.current = true
            const painting = layout.rooms.flatMap(room => room.paintings).find(candidate => candidate.album?.albumId === albumId)
            if (painting) openAlbum(painting)
            else setFollowResult(result => ({ ...result, missingAlbum: true, placed: false }))
        }, 400)
        return () => window.clearTimeout(timer)
    }, [followResult, wing, locked, sceneReady, portalBusy, layout, openAlbum])
    useEffect(() => {
        if (!museumFollowMessage(followResult) && !inviteStatus) return undefined
        const timer = window.setTimeout(() => {
            setInviteStatus('')
            if (museumFollowMessage(followResult)) setFollowResult(null)
        }, 6000)
        return () => window.clearTimeout(timer)
    }, [followResult, inviteStatus])
    const copyInvite = useCallback(async () => {
        const link = museumJoinLink(window.location.href, { room: roomDetails?.room ?? 1, invite: roomDetails?.invite })
        if (!link) return
        try {
            await navigator.clipboard.writeText(link)
            setInviteStatus('Link copied. Whoever opens it joins you here.')
        } catch {
            setInviteStatus(`Share this link to join you: ${link}`)
        }
    }, [roomDetails])
    // Looking at a print starts downloading the room it opens onto.
    useEffect(() => {
        if (focused?.isPrint && wing && !isMuseumPhotoRoom(wing)) {
            void wantMuseumPhotoTheme(museumPhotoThemeFor(wing.album.albumId, focused, developmentPhotoTheme).id)?.catch(() => {})
        }
    }, [focused, wing, developmentPhotoTheme])
    const crossPortal = useCallback(() => {
        setWing(trip.destination ?? trip.returnTo ?? null)
        setWheelchairStatus({ riding: false, nearby: false })
        setTrip({ ...trip, phase: 'reveal' })
    }, [trip, setWheelchairStatus])
    const finishPortal = useCallback(() => {
        markMuseumInteractionBusy()
        setTrip(null)
    }, [])
    useEffect(() => {
        if (!portalError) return
        const timer = window.setTimeout(() => setPortalError(''), 6000)
        return () => window.clearTimeout(timer)
    }, [portalError])
    const handleSceneReady = useCallback(() => setSceneReady(true), [setSceneReady])
    const handleViewReady = useCallback(() => setHallReady(true), [])
    const updatePreference = useCallback((key, value) => {
        if (key === 'bobStrength') {
            const override = Number(value) > 0
            setMotionOverride(override)
            try {
                persistentStorage.setItem(MOTION_OVERRIDE_KEY, override ? 'true' : 'false')
            } catch {
                // Storage can be denied in private browsing; the live setting
                // still applies for this gallery session.
            }
        }
        setPreferences(current => ({ ...current, [key]: Number(value) }))
    }, [setMotionOverride, setPreferences])
    const startWalk = useCallback(() => {
        wantsToPlay.current = true
        // Keep a random first avatar once someone has been seen with it.
        if (localMultiplayer && !avatarPreviewMode) writeMuseumAvatarId(persistentStorage, playerAvatarId)
        setPlayMode(touchMode ? 'touch' : 'drag')
        if (touchMode || avatarPreviewMode) return
        const canvas = document.querySelector('.museum-canvas canvas')
        if (!canvas) return
        canvas.tabIndex = -1
        canvas.focus({ preventScroll: true })
        // Start with a working drag camera, including in embedded browsers
        // that reject pointer lock or never report a result. A native lock
        // event upgrades the same walk-through to free mouse look.
        try {
            canvas.requestPointerLock?.()?.catch?.(() => {})
        } catch {
            // Older implementations can reject synchronously.
        }
    }, [touchMode, avatarPreviewMode, localMultiplayer, playerAvatarId])
    const startPanel = !speedTest && !locked && !portalBusy && !visualPreview && !developmentTour && !developmentJump
    const controlsEnabled = useMemo(() => ({
        locked,
        activeRoomId: renderedActiveRoomId,
        activeRoomIds: renderedActiveRoomIds,
    }), [locked, renderedActiveRoomId, renderedActiveRoomIds])
    const motionSuppressed = reducedMotion && !motionOverride
    // The M map of the space the visitor is in (MuseumMap reads the camera and visitors through mapThree).
    const mapThree = useRef(null)
    const doorsRef = useRef(null)
    const [mapOpen, setMapOpen] = useMuseumMap(sceneReady && locked && !avatarPreviewMode && !visualPreview && !developmentTour)
    const canvasCamera = useMemo(() => ({
        fov: touchMode ? Math.max(68, preferences.fov) : preferences.fov,
        near: 0.08,
        far: 220,
        position: layout.spawn,
    }), [layout.spawn, preferences.fov, touchMode])
    const canvasPerformance = useMemo(() => ({ min: 0.45, max: 1, debounce: 240 }), [])
    const resolutionProfile = useMemo(() => museumResolutionProfile({
        touchMode,
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio,
        deviceMemory: navigator.deviceMemory,
        firefox: isFirefoxBrowser(),
        windowsFirefox: isWindowsFirefoxBrowser(),
    }), [touchMode])
    const canvasGl = useMemo(() => ({
        // MSAA everywhere except Firefox on Windows and Android, where it once
        // caused a cold-start hitch (see museumResolutionProfile).
        antialias: resolutionProfile.antialias,
        powerPreference: 'high-performance',
        alpha: false,
        stencil: false,
    }), [resolutionProfile.antialias])
    const handleCanvasCreated = useCallback(({ gl, get }) => {
        mapThree.current = get
        setMuseumKitRenderer(gl)
        // Three's shader error check makes four synchronous GPU-process round
        // trips per new program, stalling each first draw (70 ms per album
        // wing at 6x CPU throttling). A failed program renders the same either
        // way; only development needs the console diagnostics.
        gl.debug.checkShaderErrors = import.meta.env.MODE === 'development'
        setMuseumRenderer(gl, touchMode)
        // (Asked now, for the mouldings: any later the page stands still for the
        // answer until the graphics side is through with all it has been given.)
        gl.extensions.has('WEBGL_multi_draw')
        void kindleMuseumShaders(gl).catch(() => {})
    }, [touchMode])
    // What the speed test has to hand, as of now.
    const speedStage = useRef(null)
    useEffect(() => {
        if (speedTest) speedStage.current = { three: mapThree.current, input: touchInput, lookScale: (touchMode ? 0.003 : 0.0024) * preferences.sensitivity,
            world: wing || layout, busy: portalBusy, walking: locked, openAlbum, doors: doorsRef, thirdPerson, showThirdPerson: chooseThirdPerson }
    })
    const startSpeedTest = useCallback(() => {
        wantsToPlay.current = true
        setPlayMode(touchMode ? 'touch' : 'drag')
    }, [touchMode])
    if (error) return <CatalogStatus error={error} onRetry={() => {
        setError('')
        setAlbums(null)
        setLoadVersion(value => value + 1)
    }} />
    if (albums && !catalog.length) return <CatalogStatus error="There are no public photo albums to display yet." onRetry={() => setLoadVersion(value => value + 1)} />

    return (
        <div className={`museum-experience${touchMode ? ' museum-experience--touch' : ''}`} aria-label="Ian Truong Photography immersive gallery">
            {/* (The start panel can be read while the list of albums is on its way.) */}
            {albums && <Canvas
                key={rendererVersion}
                className="museum-canvas"
                camera={canvasCamera}
                // Fiber reapplies this prop when the parent renders. Keep it
                // in sync with the governor so controls/album state updates
                // cannot reset the drawing buffer to its starting resolution.
                dpr={rendererDpr}
                // The gallery owns its RAF lifecycle so a browser-discarded
                // hidden-tab callback can never strand Fiber's module-global
                // loop. MuseumFrameDriver advances continuously only during
                // play and otherwise renders short settling bursts.
                frameloop="never"
                performance={canvasPerformance}
                // Only photo rooms have a light that casts (roomShadows).
                shadows={touchMode ? false : 'percentage'}
                // (It waits 50 ms before it takes in its size, also the first.)
                resize={CANVAS_RESIZE}
                gl={canvasGl}
                onCreated={handleCanvasCreated}
            >
                <Suspense fallback={null}>
                    <MuseumScene
                        layout={layout}
                        controlsEnabled={controlsEnabled}
                        sceneReady={sceneReady}
                        wing={wing}
                        preparedWing={preparedWing}
                        rehearsalRoom={rehearsalRoom}
                        trip={trip}
                        portalBusy={portalBusy}
                        veil={veil}
                        onRest={setSteppingInto}
                        onCross={crossPortal}
                        onArrive={finishPortal}
                        startAtPainting={startAtPainting}
                        touchMode={touchMode}
                        touchInput={touchInput}
                        preferences={preferences}
                        motionSuppressed={motionSuppressed}
                        visualPreview={visualPreview}
                        developmentTour={developmentTour}
                        developmentJump={developmentJump}
                        developmentPerf={developmentPerf}
                        localMultiplayer={localMultiplayer}
                        portalDemo={portalDemo}
                        avatarPreview={avatarPreview}
                        avatarPreviewSeated={avatarPreviewSeated}
                        previewEmote={previewEmote}
                        onEmoteStatus={setEmoteStatus}
                        showDemoVisitors={developmentMultiplayer && showDemoVisitors}
                        multiplayerUrl={MULTIPLAYER_URL}
                        playerAvatarId={playerAvatarId}
                        roomStatusOverride={roomStatusOverride}
                        onRoomStatus={handleRoomStatus}
                        onRoomVisitors={setRoomOthers}
                        demoCrowd={demoCrowd}
                        previewMode={previewMode}
                        previewRoomIndex={previewRoomIndex}
                        onWheelchairStatus={setWheelchairStatus}
                        onSceneReady={handleSceneReady}
                        onViewReady={handleViewReady}
                        onRendererStatus={setRendererStatus}
                        onResolutionChange={setRendererDpr}
                        onPause={pauseGallery}
                        onLock={handleLock}
                        onUnlock={pauseGallery}
                        onActiveRoom={setActiveRoomId}
                        onNearbyRooms={setActiveRoomIds}
                        onFocusedPainting={setFocused}
                        onApproachPainting={setApproachPainting}
                        onOpenAlbum={openAlbum}
                        thirdPerson={thirdPerson}
                        thirdPersonOn={thirdPersonOn}
                        onThirdPerson={chooseThirdPerson}
                        doorsRef={doorsRef}
                    />
                </Suspense>
            </Canvas>}
            {playMode === 'drag' && !touchMode && !portalBusy && <MuseumDragLook input={touchInput} />}
            {rendererStatus !== 'ok' && (
                <div className="museum-renderer-recovery" role="status" aria-live="polite">
                    <span className="museum-loading-mark">IT</span>
                    <p>Restoring the gallery…</p>
                </div>
            )}
            {sceneVeilVisible && <MuseumLoading leaving={hallReady} />}
            <div className="museum-topbar" data-travelling={Boolean(trip)}>
                <Link to="/explore" state={{ restoreScroll: '/explore' }}>← Exit gallery</Link>
                <div aria-live="polite" aria-atomic="true">
                    <strong>{isMuseumPhotoRoom(wing) ? museumPhotoTheme(wing.theme).name : wing ? wing.album.title : 'Ian Truong Photography'}</strong>
                    <span>{avatarPreviewMode ? 'Player model preview' : developmentMultiplayer && !MULTIPLAYER_URL ? 'Local multiplayer preview' : isMuseumPhotoRoom(wing) ? `${wing.album.title} · photo ${wing.print.index + 1}` : wing ? `${wing.count} ${wing.count === 1 ? 'photograph' : 'photographs'}` : albums && `${catalog.length} rooms · ${catalog.reduce((sum, category) => sum + category.albums.length, 0)} albums`}</span>
                </div>
                {locked && <MuseumRoomStatus view={roomView} />}
            </div>
            {avatarPreview && locked && !wing && !portalBusy && (
                <div className="museum-avatar-picker">
                    <label htmlFor="museum-avatar-choice">Player model</label>
                    <SiteSelect id="museum-avatar-choice" options={MUSEUM_AVATAR_OPTIONS} value={avatarPreview.id} onChange={setAvatarId} />
                    <label>
                        <input type="checkbox" checked={avatarPreviewSeated} onChange={event => { setAvatarPreviewSeated(event.target.checked); setPreviewEmote(null) }} />
                        Wheelchair
                    </label>
                </div>
            )}
            {localMultiplayer && (
                <MuseumEmoteWheel enabled={sceneReady && locked && !portalBusy} inputRef={touchInput}
                    touchMode={touchMode} preview={avatarPreviewMode} onSelect={chooseEmote} />
            )}
            {localMultiplayer && locked && emoteStatus && <div className="museum-emote-status" role="status">{emoteStatus}</div>}
            {/* (Under the start panel nobody could see it; what tests the gallery takes it for the walk's beginning.) */}
            {sceneReady && !portalBusy && (locked || visualPreview || developmentTour || developmentJump) && <div className="museum-crosshair" aria-hidden="true" />}
            {hallReady && <MuseumPromptsAhead />}
            {cameraFlash > 0 && <div key={cameraFlash} className={`museum-camera-flash${motionSuppressed ? ' museum-camera-flash--soft' : ''}`} aria-hidden="true" />}
            {sceneReady && locked && !portalBusy && (wheelchairStatus.riding || wheelchairStatus.nearby || wheelchairStatus.bench) && (
                <div className="museum-wheelchair-hud" role="status">
                    {wheelchairStatus.riding && <strong>{touchMode ? 'Turbo wheelchair · Joystick to drive and steer' : 'Turbo wheelchair · W/S to drive · A/D to steer · Shift to boost'}</strong>}
                    {wheelchairStatus.bench === 'seated' && <strong>{touchMode ? 'Seated · Move the joystick to stand up' : 'Seated · Move or jump to stand up'}</strong>}
                    {touchMode ? <button type="button" onClick={() => { touchInput.current.wheelchairAction = true }}>
                        {museumSeatActionLabel(wheelchairStatus)}
                    </button> : <span><kbd>F</kbd> {museumSeatActionLabel(wheelchairStatus)}</span>}
                    {wheelchairStatus.blocked && <span>Move to an open spot to get out.</span>}
                </div>
            )}
            {sceneReady && focused && locked && !portalBusy && (touchMode ? (
                <button className="museum-interaction museum-interaction--touch" type="button"
                    onClick={() => (focused.kind === 'prop' ? focused.use() : openAlbum(focused))}>
                    {museumPortalPrompt(focused, wing)}
                </button>
            ) : (
                <div className="museum-interaction" role="status">
                    <span>E</span>
                    <p>{museumPortalPrompt(focused, wing)}</p>
                </div>
            ))}
            {!touchMode && !portalBusy && (
                <div className="museum-controls-legend" aria-hidden="true">
                    <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> {wheelchairStatus.riding ? 'Drive / steer' : 'Move'}</span>
                    <span><kbd>{playMode === 'drag' ? 'Drag' : 'Mouse'}</kbd> Look</span>
                    <span><kbd>Shift</kbd> {wheelchairStatus.riding ? 'Turbo boost' : 'Walk faster'}</span>
                    <span><kbd>E</kbd> Use</span>
                    <span><kbd>F</kbd> Ride / sit / get up</span>
                    {!wheelchairStatus.riding && <span><kbd>Space</kbd> Jump</span>}
                    {!wheelchairStatus.riding && <span><kbd>C</kbd> Crouch</span>}
                    <span><kbd>V</kbd> {thirdPersonOn ? 'First person' : 'Third person'}</span>
                    {localMultiplayer && <span><kbd>B</kbd> Hold for emotes</span>}
                    <span><kbd>M</kbd> Map</span>
                    <span><kbd>Esc</kbd> Pause</span>
                </div>
            )}
            {sceneReady && touchMode && locked && !portalBusy && !visualPreview && !developmentJump && (
                <MuseumTouchControls input={touchInput} riding={wheelchairStatus.riding} onPause={pauseGallery}
                    thirdPerson={thirdPersonOn} onThirdPerson={chooseThirdPerson} />
            )}
            {sceneReady && touchMode && locked && !portalBusy && !visualPreview && !developmentJump && (
                <button type="button" className="museum-touch-map" aria-expanded={mapOpen} onClick={() => setMapOpen(open => !open)}>Map</button>
            )}
            {mapOpen && !portalBusy && <Suspense fallback={null}>
                <MuseumMap world={wing || layout} three={mapThree} touchMode={touchMode} onClose={() => setMapOpen(false)} />
            </Suspense>}
            {/* Laid out from the start, so that what it will cover can wait (museumStartPanel). */}
            {startPanel && (
                <div className="museum-entry-panel" style={hallReady ? undefined : UNSEEN}>
                    <span className="museum-entry-number">The virtual archive</span>
                    <h1>{wing || activeRoomId ? 'Gallery paused' : 'Enter the gallery'}</h1>
                    <p>
                        {wing && !wing.count ? 'This album has no photographs yet. Use the return painting at either end to leave.' : wing ? 'Walk up to the photographs to look closer. Use the return painting at either end to go back to the museum.' : <>{developmentMultiplayer && useDevelopmentFixture ? 'Explore the museum with the demo collection.' : 'Explore rooms from the live photography archive.'} Two turbo wheelchairs are parked just behind reception; {touchMode ? 'tap Ride' : 'press F'} nearby to hop in. Look toward a framed album and {touchMode ? 'tap its prompt to jump through.' : 'press E to jump through it.'}</>}
                    </p>
                    {multiplayerAvailable && !avatarPreviewMode && (
                        <MuseumJoinOptions mode={joinTarget ? 'together' : joinMode} onModeChange={chooseJoinMode} avatarId={playerAvatarId}
                            onAvatarChange={choosePlayerAvatar} hint={roomView?.hint} />
                    )}
                    {localMultiplayer && roomView?.invite && roomDetails?.invite && (
                        <button type="button" className="museum-invite" onClick={copyInvite}>Copy a link to join me</button>
                    )}
                    <button
                        id="museum-enter"
                        type="button"
                        onClick={startWalk}
                        disabled={!hallReady}
                    >
                        {wing || activeRoomId ? 'Continue exploring' : 'Begin walk-through'}
                    </button>
                    <div>{touchMode ? 'Joystick to move · Drag to look · Tap Jump to hop · Crouch to duck down' : <><kbd>WASD</kbd> to move · <kbd>Mouse</kbd> to look · <kbd>Space</kbd> to jump · <kbd>C</kbd> to crouch · <kbd>V</kbd> to switch view · <kbd>Esc</kbd> to pause</>}</div>
                    {developmentMultiplayer && localMultiplayer && <div className="museum-local-preview-options">
                        <label><input type="checkbox" checked={showDemoVisitors}
                            onChange={event => setShowDemoVisitors(event.target.checked)} /> Show demo visitors</label>
                        <p>Open this page in a second tab in the same browser to control another visitor.</p>
                    </div>}
                    <details className="museum-experience-settings linen-disclosure">
                        <summary>Experience settings</summary>
                        <div>
                            <label>
                                <span>Look sensitivity <output>{Math.round(preferences.sensitivity * 100)}%</output></span>
                                <input type="range" min="0.45" max="1.8" step="0.05" value={preferences.sensitivity} onChange={event => updatePreference('sensitivity', event.target.value)} />
                            </label>
                            <label>
                                <span>
                                    Walking motion <output>{reducedMotion && !motionOverride
                                        ? 'Off — system setting'
                                        : `${Math.round(preferences.bobStrength * 100)}%`}</output>
                                </span>
                                <input type="range" min="0" max="1" step="0.01" value={preferences.bobStrength} onChange={event => updatePreference('bobStrength', event.target.value)} />
                            </label>
                            <label>
                                <span>Field of view <output>{preferences.fov}°</output></span>
                                <input type="range" min="56" max="82" step="1" value={preferences.fov} onChange={event => updatePreference('fov', event.target.value)} />
                            </label>
                            <label>
                                <span>Footsteps <output>{Math.round(preferences.footstepVolume * 100)}%</output></span>
                                <input type="range" min="0" max="1" step="0.05" value={preferences.footstepVolume} onChange={event => updatePreference('footstepVolume', event.target.value)} />
                            </label>
                            <label>
                                <span>Room sound <output>{Math.round(preferences.roomSoundVolume * 100)}%</output></span>
                                <input type="range" min="0" max="1" step="0.05" value={preferences.roomSoundVolume} onChange={event => updatePreference('roomSoundVolume', event.target.value)} />
                            </label>
                        </div>
                    </details>
                </div>
            )}
            {speedTest && <Suspense fallback={null}><MuseumSpeedTest stage={speedStage} ready={hallReady} onStart={startSpeedTest} onEnd={pauseGallery} /></Suspense>}
            {/* (Only seen where it takes a moment: .museum-stepping-into.) */}
            {trip && trip.destination && trip.destination === steppingInto && (
                <div className="museum-stepping-into" data-leaving={trip.phase !== 'jump'} role="status">
                    <span>Stepping into</span>
                    <strong>{museumPhotoTheme(steppingInto.theme).name}</strong>
                </div>
            )}
            {loadingAlbum && (
                <div className="museum-portal-status" role="status">
                    Opening the album… <button type="button" onClick={cancelPortalRequest} aria-keyshortcuts="E">
                        {!touchMode && <><kbd>E</kbd>{' '}</>}Cancel
                    </button>
                </div>
            )}
            {portalError && <div className="museum-portal-status" role="alert">{portalError}</div>}
            {!portalError && !loadingAlbum && (inviteStatus || museumFollowMessage(followResult)) && (
                <div className="museum-portal-status" role="status">{inviteStatus || museumFollowMessage(followResult)}</div>
            )}
            {trip && motionSuppressed && <div ref={veil} className="museum-portal-veil museum-portal-veil--fade" aria-hidden="true" />}
        </div>
    )
}
