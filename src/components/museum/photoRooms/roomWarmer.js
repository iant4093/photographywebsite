import * as THREE from 'three'
import { museumWarmDraw } from '../museumCompileSlices'
import { createGraphicsPace } from './graphicsPace'
import { shareRoomPrograms } from './sharePrograms'

// Gets a photo room ready for its first frame, a little at a time, while it is
// still out of sight: at the print (MuseumRoomWarmup), and whatever is left of
// it in the passage (MuseumPhotoRoom). Its shapes and pictures go up by
// weight, then its shadow map, then every object is drawn once, one new
// shader at a time; and nothing heavy is handed over before the graphics side
// has done with the last (graphicsPace).

const MB = 1024 * 1024
const [LEAST, MOST] = [0.5 * MB, 8 * MB]

// ---------------------------------------------------------------- shapes

// A shape goes up with the first draw of it, all at once: a room's casters,
// drawn into its shadow map in a handful of steps, are sixteen megabytes in
// one frame. three sends what it finds in a scene before it asks whether that
// can be seen, so a carrier nobody sees takes them up in loads of any size.
const carrier = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ visible: false }))
carrier.frustumCulled = false
const hold = new THREE.Scene()
hold.add(carrier)
const camera = new THREE.PerspectiveCamera()
const sent = new WeakSet()
const dataOf = attribute => (attribute?.isInterleavedBufferAttribute ? attribute.data : attribute)
// Let go of, a shape would have to be sent again. (One listener for all: a
// shape shared by every visit does not collect another at each.)
const letGo = ({ target }) => { for (const attribute of Object.values(target.attributes)) sent.delete(dataOf(attribute)) }

export function shapesToSend(scene) {
    const found = new Set()
    const list = []
    const add = (attribute, geometry) => {
        const data = dataOf(attribute)
        if (!data?.array || found.has(data) || sent.has(data)) return
        found.add(data)
        list.push({ attribute, data, geometry, bytes: data.array.byteLength })
    }
    scene.traverse(object => {
        if (!object.isMesh && !object.isPoints && !object.isLine) return
        // (Not their indices: those must go up as such, with the draw.)
        for (const attribute of Object.values(object.geometry?.attributes ?? {})) add(attribute, object.geometry)
        if (object.isInstancedMesh) { add(object.instanceMatrix); add(object.instanceColor) }
    })
    return list
}

function send(gl, load) {
    carrier.geometry.attributes = Object.fromEntries(load.map(({ attribute }, index) => [`load${index}`, attribute]))
    const { autoClear } = gl
    gl.autoClear = false
    try {
        gl.render(hold, camera)
    } finally {
        gl.autoClear = autoClear
        carrier.geometry.attributes = {}
    }
    for (const { data, geometry } of load) {
        sent.add(data)
        geometry?.addEventListener('dispose', letGo)
    }
}

// Takes from the front of a list what fits, but always one: `weight` of each.
export function loadOf(list, space, weight) {
    let count = 0
    let bytes = 0
    while (count < list.length && (!count || bytes + weight(list[count]) <= space)) bytes += weight(list[count++])
    return { load: list.splice(0, count), bytes }
}

// (Nothing, where it is up already.)
const pictureBytes = gl => texture => (gl.properties?.get(texture).__version === texture.version ? 0 : weightOf(texture))
const weightOf = ({ image, generateMipmaps }) => (image?.width ?? 0) * (image?.height ?? 0) * (generateMipmaps ? 5.4 : 4)

// ---------------------------------------------------------------- the first draws

// The dearest shaders first: what is drawn while somebody still stands at the
// print is not left for the passage, and what is left there is light. (By what
// three writes for each kind, and the length of what is written here.)
function dearness(material) {
    if (material.isMeshStandardMaterial) return material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile ? 60 : 85
    return material.isShaderMaterial ? 15 + material.fragmentShader.length / 180 : 15
}
export function dearestFirst(scene) {
    const objects = []
    scene.traverse(object => {
        if (!object.isMesh && !object.isPoints && !object.isSprite && !object.isLine) return
        objects.push([Math.max(0, ...[object.material].flat().filter(Boolean).map(dearness)), object])
    })
    return objects.sort(([a], [z]) => z - a).map(([, object]) => object)
}

// ---------------------------------------------------------------- the warmer

// What is lit looks its shadow up as it is drawn.
const looksUpShadows = object => object.receiveShadow || [object.material].flat().some(material => material?.lights)

// `shadows(how)` draws some of the shadow map and says when it is all there (null:
// it waits for its shaders); `linked()` whether every shader has been asked for.
export function createRoomWarmer(gl, scene, view, { shadows = () => true, linked = () => true, pace = createGraphicsPace(gl) } = {}) {
    // Its look-alikes made one, before anything of it is compiled. (The theme's
    // code can come after the room itself, for somebody who steps straight in:
    // it then missed this, and kept ten shaders more than it needs all visit.)
    shareRoomPrograms(scene, 'room')
    const pictures = []
    let shapes = null
    let shaded = false
    let draw = null
    // As much at once as this machine takes in its stride.
    let space = MB
    let loaded = false
    let making = false
    // Whether the last step came to nothing, and whether all has been drawn.
    let idle = false
    let whole = false
    // What has been drawn, and wearing what: when the photograph comes a few things
    // are made anew, and would have their first draw on arrival.
    const known = new Map()
    let rounds = 3
    const unknown = () => dearestFirst(scene).filter(object => known.get(object) !== object.material)
    const begin = objects => {
        objects.forEach(object => known.set(object, object.material))
        return museumWarmDraw(scene, view, { gl, settled: linked, objects })
    }
    return {
        picture(texture) { pictures.push(texture) },
        // Whether a shader is being made right now.
        making: () => making && pace.behind(1),
        // Once a frame until it says true. `line`: how much may be owed at once,
        // one while somebody looks or flies, and every frame is seen; two where
        // they are waiting for the room. `hurried`: they are, so shapes go up
        // with their draws, whatever they weigh. `light`: no new shaders now.
        step({ line = 1, hurried = false, light = false } = {}) {
            if (whole && !pictures.length) return true
            idle = pace.behind(line)
            if (idle) return false
            if (hurried) {
                for (const texture of pictures.splice(0, 3)) gl.initTexture(texture)
            } else {
                if (loaded) space = Math.min(MOST, Math.max(LEAST, pace.waits > 1 ? space / 2 : pace.waits ? space : space * 2))
                loaded = false
                shapes ??= shapesToSend(scene)
                let bytes = 0
                if (shapes.length) {
                    const taken = loadOf(shapes, space, shape => shape.bytes)
                    send(gl, taken.load)
                    bytes += taken.bytes
                }
                if (pictures.length && bytes < space / 2) {
                    const taken = loadOf(pictures, space - bytes, pictureBytes(gl))
                    taken.load.forEach(texture => gl.initTexture(texture))
                    bytes += taken.bytes
                }
                if (bytes > space / 4) {
                    loaded = true
                    making = false
                    pace.mark()
                    return false
                }
            }
            // The shadow map first: a draw that samples a map not yet made is
            // skipped by the driver, and prepares nothing. (While its shaders are
            // still being linked, what casts and takes no shadow can go on.)
            if (!shaded) {
                const went = shadows({ hurried })
                shaded = went === true
                if (went !== null) pace.mark()
                if (went !== null || !hurried) return false
            }
            draw ??= begin(unknown())
            whole = draw(gl, { light, except: shaded ? null : looksUpShadows })
            making = draw.fresh > 0
            if (making) pace.mark()
            idle = !draw.drew
            const late = whole && rounds ? unknown() : []
            if (late.length) {
                rounds -= 1
                whole = false
                draw = begin(late)
            }
            return whole && !pictures.length
        },
        // As many steps as fit in `ms`, for whoever is waiting: most of the wait was for
        // the next frame.
        steps(how, ms) {
            const started = performance.now()
            let done = this.step(how)
            while (!done && !idle && performance.now() - started < ms) done = this.step(how)
            return done
        },
        // Whether the graphics side is through with all of it.
        through: () => !pace.behind(1),
        cancel() {
            draw?.cancel()
            pace.forget()
        },
    }
}
