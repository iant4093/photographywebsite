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

// `shadows()` draws some of the shadow map and says when it is all there;
// `linked()` whether every shader has been asked for.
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
    return {
        picture(texture) { pictures.push(texture) },
        // Whether a shader is being made right now.
        making: () => making && pace.behind(1),
        // Whether another step now would come to nothing: the graphics side is still at
        // the last one, or what is left waits for its shaders to be linked.
        busy: () => pace.behind(1) || draw?.drew === 0,
        // Once a frame until it says true. `line`: how much may be owed at once,
        // one while somebody looks or flies, and every frame is seen; two where
        // they are waiting for the room. `hurried`: they are, so shapes go up
        // with their draws, whatever they weigh. `light`: no new shaders now.
        step({ line = 1, hurried = false, light = false } = {}) {
            if (pace.behind(line)) return false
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
            // skipped by the driver, and prepares nothing.
            if (!shaded) {
                shaded = shadows()
                pace.mark()
                return false
            }
            draw ??= museumWarmDraw(scene, view, { gl, settled: linked, objects: dearestFirst(scene) })
            const done = draw(gl, { light })
            making = draw.fresh > 0
            if (making) pace.mark()
            return done && !pictures.length
        },
        cancel() {
            draw?.cancel()
            pace.forget()
        },
    }
}
