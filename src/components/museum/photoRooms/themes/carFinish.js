import * as THREE from 'three'
import { signTexture } from '../kit'
import { nightEnvironment } from './DriveInNight'
import { surface } from './roomSurfaces'

// What every solid part of the cars, and everyone in them, is made of: one
// material, so the whole lot is one draw and one shader. How each part shines
// goes with its shape (`finished`), and what is printed on some of them (number
// plates, a hubcap's rings) is on one sheet.
//            rough, metal, how much of the night it mirrors, light of its own
// (1: the screen's in the cabin, as the material's emission; below 0: that much, whatever the material's)
const FINISHES = { paint: [0.13, 0.42, 1.5, 0], chrome: [0.13, 1, 1.6, 0], cap: [0.16, 1, 1.6, -0.23], lens: [0.1, 0.4, 1.6, -0.12], rubber: [0.8, 0, 1, 0], vinyl: [0.6, 0, 1, 1],
    plate: [0.5, 0.2, 1, 0], timber: [0.45, 0, 0.5, 0], cloth: [0.75, 0, 1, 0] }
export const isFinish = name => name in FINISHES

const PARS = 'varying vec4 vFinish;'
export function finishMaterial({ map = carSheet(), finish = null, detail = { mottle: 0.06, grime: 0.18, grimeColor: '#5a4e42', chips: 0, rust: 0, pits: 0.08, bump: 0.15 }, ...parameters } = {}) {
    const material = new THREE.MeshStandardMaterial({ map, envMap: nightEnvironment(), roughness: 1, metalness: 1, ...parameters })
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 finish; ${PARS}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish;')
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${PARS}`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= vFinish.x;')
            .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= vFinish.y;')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vFinish.w < 0.0 ? vec3(0.62, 0.69, 0.78) * sampledDiffuseColor.rgb * -vFinish.w : totalEmissiveRadiance * vFinish.w;')
            .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nradiance *= vFinish.z; iblIrradiance *= vFinish.z;')
    }
    material.customProgramCacheKey = () => 'car-finish'
    // Shapes that say nothing of it all have this one.
    if (finish) Object.assign(material, { vertexColors: true, defaultAttributeValues: { color: [1, 1, 1], finish: FINISHES[finish] } })
    return surface(material, 'paint', { local: true, ...detail })
}

// Eight number plates, from here and from over the state line; a hubcap's
// pressed rings, bright and dark, along the lathe's profile, so it reads as
// chrome even at night; and white, for everything with nothing on it.
export const PLATES = [['5K-218', 'SUNSHINE STATE', '#d9b548', '#2a2414'], ['RJN 404', 'LAKE COUNTRY', '#26406e', '#f0e6c8'], ['2B-7719', 'SUNSHINE STATE', '#d9b548', '#2a2414'], ['MOON 1', 'LAND OF PINES', '#e8e2d0', '#2f6a46'],
    ['7H-036', 'SUNSHINE STATE', '#d9b548', '#2a2414'], ['DOT 55', 'LAKE COUNTRY', '#26406e', '#f0e6c8'], ['9C-481', 'SUNSHINE STATE', '#d9b548', '#2a2414'], ['ELM 962', 'LAND OF PINES', '#e8e2d0', '#2f6a46']]
const RINGS = [[0, 0.18, 0.95], [0.18, 0.26, 0.25], [0.26, 0.48, 0.7], [0.48, 0.54, 0.2], [0.54, 0.78, 0.55], [0.78, 0.86, 0.15], [0.86, 1, 0.8]]
const SHEET = 512
const carSheet = () => signTexture('drivein-car-sheet', SHEET, SHEET / 2, (context, width, height) => {
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    PLATES.forEach(([number, state, ground, ink], index) => {
        context.save()
        context.translate(index % 2 * 128, Math.floor(index / 2) * 64)
        context.fillStyle = ground
        context.fillRect(0, 0, 128, 64)
        context.strokeStyle = context.fillStyle = ink
        context.lineWidth = 3
        context.strokeRect(4, 4, 120, 56)
        context.textAlign = 'center'
        context.font = 'bold 11px "Trebuchet MS", sans-serif'
        context.fillText(state, 64, 18)
        context.font = 'bold 28px "Arial Narrow", "Trebuchet MS", sans-serif'
        context.fillText(number, 64, 48)
        context.restore()
    })
    for (const [from, to, level] of RINGS) {
        // (As light, not as paint: the sheet is a picture.)
        context.fillStyle = `#${new THREE.Color(level, level, level * 0.98).getHexString()}`
        context.fillRect(272, from * height, 64, (to - from) * height)
    }
})
const RING_U = 304 / SHEET
const WHITE_U = 432 / SHEET

const dressed = new WeakMap()
// The shape with its finish on it, and its place on the sheet (`timber` keeps its own: it wears the wood's).
export function finished(geometry, finish) {
    if (dressed.has(geometry)) return dressed.get(geometry)
    const { count } = geometry.getAttribute('position')
    const result = new THREE.BufferGeometry()
    result.setAttribute('position', geometry.getAttribute('position'))
    result.setAttribute('normal', geometry.getAttribute('normal'))
    result.setIndex(geometry.index)
    const uv = geometry.getAttribute('uv')
    const places = new Float32Array(count * 2)
    for (let index = 0; index < count; index += 1) {
        const [u, v] = [uv?.getX(index) ?? 0, uv?.getY(index) ?? 0]
        places.set(finish === 'plate' ? [u / 2, v] : finish === 'timber' ? [u, v] : finish === 'cap' ? [RING_U, THREE.MathUtils.clamp(v, 0.01, 0.99)] : [WHITE_U, 0.5], index * 2)
    }
    result.setAttribute('uv', new THREE.BufferAttribute(places, 2))
    result.setAttribute('finish', new THREE.BufferAttribute(new Float32Array(count * 4).map((_, index) => FINISHES[finish][index % 4]), 4))
    dressed.set(geometry, result)
    return result
}
