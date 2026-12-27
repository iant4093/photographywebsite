import { use, useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
// The deep path: drei's barrel pulls in VideoTexture's dynamic hls.js import,
// which drags Vite's preload helper (and three and hls with it) into the site entry.
import { useGLTF } from '@react-three/drei/core/Gltf.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { MUSEUM_AVATARS } from '../../utils/museumAvatars'
import { museumGroundShadowSwatch } from './museumGroundShadows'
import { createMuseumQuietMoments, museumLightsOf } from './museumQuietMoments'
import { prepareMuseumVisitor } from './museumVisitorPrograms'
import { museumSceneTextures } from './museumCompileSlices'
import { assembleAvatarRig } from './museumAvatarRig'

// Phones get each avatar's textures at no more than this many pixels a side:
// a quarter of the GPU memory for 1536 px heads and hair, which a crowd of
// ten different avatars otherwise pushes past 300 MB.
const LIGHT_TEXTURE_SIZE = 768
const lightened = new WeakMap()

async function resizeTexture(texture, transparent) {
    const image = texture.image
    const largest = Math.max(image?.width ?? 0, image?.height ?? 0)
    if (largest <= LIGHT_TEXTURE_SIZE) return
    const width = Math.round(image.width * LIGHT_TEXTURE_SIZE / largest)
    const height = Math.round(image.height * LIGHT_TEXTURE_SIZE / largest)
    let resized
    try {
        // Keeps straight alpha, which a 2D canvas would premultiply.
        resized = await createImageBitmap(image, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high',
            premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'none' })
        if (resized.width !== width) {
            resized.close()
            resized = null
        }
    } catch {
        resized = null
    }
    if (!resized && !transparent) {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        canvas.getContext('2d')?.drawImage(image, 0, 0, width, height)
        resized = canvas
    }
    if (!resized) return
    image.close?.()
    texture.image = resized
    texture.needsUpdate = true
}

// Runs once per loaded model, before any instance first draws it.
function lightenAvatarTextures(gltf) {
    if (!lightened.has(gltf)) {
        const textures = new Map()
        gltf.scene.traverse(object => {
            if (!object.isMesh) return
            for (const material of [object.material].flat()) {
                for (const value of Object.values(material)) {
                    if (!value?.isTexture || !value.image) continue
                    const known = textures.get(value.source)
                    textures.set(value.source, { texture: value, transparent: Boolean(known?.transparent || material.transparent) })
                }
            }
        })
        lightened.set(gltf, Promise.all([...textures.values()].map(({ texture, transparent }) => resizeTexture(texture, transparent)))
            .catch(() => {}))
    }
    return lightened.get(gltf)
}
// The models' geometry and animation are meshopt-compressed (EXT_meshopt_compression).
// drei's own meshopt switch would use three-stdlib's older decoder; hand the
// loader three's, which ships in this lazy gallery chunk rather than the site entry.
const withMeshopt = loader => loader.setMeshoptDecoder(MeshoptDecoder)

// However many walk in together, a frame gives them this long (ms) between them,
// and sends one picture at most to the graphics card.
const ASSEMBLY_MS = 4
const assembly = { frame: -1, until: 0, sent: false }

function assemblyTurn(clock) {
    if (assembly.frame !== clock.elapsedTime) {
        assembly.frame = clock.elapsedTime
        assembly.until = performance.now() + ASSEMBLY_MS
        assembly.sent = false
    }
    return assembly
}

// The very first draw of each of their shaders holds the page for a tenth of a
// second on a first visit, however it is sliced. Nobody notices that standing
// still, so those draws wait for such a moment, one at a time.
const firstDraws = createMuseumQuietMoments()

// `patience`: how long (s) this one may be kept waiting for a quiet moment
// before it is drawn regardless (forever for a rehearsal, not at all for oneself).
// Not long, and with somebody close by (`near`) not at all: until they are drawn
// they are in nobody's way, and whoever walks on would walk into them.
export default function MuseumVisitorAvatar({ avatar, eyeHeight, visitorId, actorRef, lightTextures = false, requestFrames, patience = 0.8, near = null }) {
    const gltf = useGLTF(`/assets/museum/avatars/${avatar.id}.glb?v=4`, false, false, withMeshopt)
    // Every visitor shares the cached model, so its textures shrink once.
    if (lightTextures) use(lightenAvatarTextures(gltf))
    const mount = useRef(null)
    // Handed over, and so shown, once drawing them holds up no frame (museumVisitorPrograms).
    const arriving = useRef(null)
    const gl = useThree(state => state.gl)
    const camera = useThree(state => state.camera)
    const world = useThree(state => state.scene)
    useLayoutEffect(() => {
        const arrival = arriving.current = { building: assembleAvatarRig(gltf, eyeHeight, visitorId, avatar.id), actor: null, visitor: null, waited: 0, linking: false, again: 0,
            pictures: museumSceneTextures(gltf.scene) }
        requestFrames(2)
        return () => {
            arriving.current = null
            actorRef.current = null
            arrival.visitor?.dispose()
            arrival.actor?.scene.removeFromParent()
            arrival.actor?.dispose()
        }
    }, [actorRef, avatar.id, eyeHeight, gltf, requestFrames, visitorId])
    useFrame(({ clock }, delta) => {
        const arrival = arriving.current
        if (!arrival || arrival.shown) return
        requestFrames(2)
        const turn = assemblyTurn(clock)
        if (!arrival.actor) {
            while (performance.now() < turn.until) {
                const step = arrival.building.next()
                if (!step.done) continue
                arrival.actor = step.value
                mount.current.add(arrival.actor.scene)
                break
            }
        }
        // Their pictures, so that the first draw of them finds them there.
        while (arrival.pictures.length && !turn.sent) {
            const picture = arrival.pictures.pop()
            if (gl.properties?.get(picture).__version === picture.version) continue
            gl.initTexture(picture)
            turn.sent = true
        }
        if (!arrival.actor || arrival.pictures.length) return
        if (arrival.linking) {
            arrival.waited += delta
            if (!firstDraws.may(clock.elapsedTime, camera, arrival.waited > patience) && !near?.current) return
        }
        // (Not for ever: somewhere with lamps coming and going, as they are will do.)
        const lights = museumLightsOf(world)
        if (arrival.visitor && arrival.lights !== lights && arrival.again < 12) {
            arrival.again += 1
            arrival.visitor.dispose()
            arrival.visitor = null
        }
        arrival.lights = lights
        // With the patch of shade beneath them, which is drawn for everybody at once.
        arrival.visitor ??= prepareMuseumVisitor(gl, world, camera, { traverse(see) {
            arrival.actor.scene.traverse(see)
            see(museumGroundShadowSwatch())
        } })
        // (The first step only asks for the shaders, which is cheap: they are put
        // together in the background, and it is what comes after that waits.)
        arrival.linking = true
        const { frame } = gl.info.render
        const ready = arrival.visitor.step()
        if (gl.info.render.frame !== frame) firstDraws.drew(clock.elapsedTime)
        if (!ready) return
        arrival.shown = true
        actorRef.current = arrival.actor
    })
    return <group ref={mount} rotation-y={Math.PI} />
}

// The ten share four shaders between them: skin, clothes, hair, and clothes with
// a hem that swings. Only Mei and Olivia wear all four.
const REHEARSING = MUSEUM_AVATARS.find(({ id }) => id === 'mei') ?? MUSEUM_AVATARS[0]

// Somebody else is about, though not here yet: one body is put together out of
// sight and its shaders drawn once, whenever this visitor stands still, so that
// whoever then walks in holds up nothing. It stays, or the shaders would go with
// the last one to leave.
export function MuseumVisitorRehearsal({ eyeHeight, lightTextures, requestFrames }) {
    const actor = useRef(null)
    return <group visible={false}>
        <MuseumVisitorAvatar avatar={REHEARSING} eyeHeight={eyeHeight} visitorId="rehearsal" actorRef={actor} lightTextures={lightTextures}
            requestFrames={requestFrames} patience={Infinity} />
    </group>
}
