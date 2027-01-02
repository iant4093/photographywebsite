import * as THREE from 'three'
import { MUSEUM_BLEND_GLSL, oneBlend, ownBlend } from '../../museumOneBlend'
import { noPictures } from './roomShaders'

// Several small looks (motes, sparks, glows, films) in one shader, told apart
// by a number. What a small look costs a visitor is the building of its shader,
// which holds up a frame on a first visit, and a room once had twenty of them.
// `looks`: { name: { vertex, fragment } }, each written as it would be on its
// own; `shared`: functions several of them call; `placing`: those only their
// vertices do (they read attributes). Uniforms and attributes of one name are
// one, so they must be of one type (a test sees to it); varyings are each
// look's own, laid over one another.
const DECLARED = /\b(uniform|attribute|varying)\s+(\w+)\s+([^;]+);/g

export function shaderFamily(looks, { shared = '', placing = '' } = {}) {
    const names = Object.keys(looks)
    const outer = { uniform: new Map(), attribute: new Map() }
    const carried = new Map()
    const take = (code, own) => code.replace(DECLARED, (_, kind, type, list) => {
        for (const entry of list.split(',').map(name => name.trim())) {
            const [, name, size = ''] = entry.match(/^(\w+)\s*(\[.*\])?$/)
            if (kind === 'varying') {
                if (own.has(name)) continue
                const number = [...own.values()].filter(other => other.startsWith(`v_${type}_`)).length
                own.set(name, `v_${type}_${number}`)
                carried.set(`v_${type}_${number}`, type)
                continue
            }
            const before = outer[kind].get(name)
            if (before && before !== `${type} ${name}${size}`) throw new Error(`${kind} ${name} is of two types`)
            outer[kind].set(name, `${type} ${name}${size}`)
        }
        return ''
    })
    const [common, places] = [shared, placing].map(code => take(code, new Map()))
    const written = names.map((name, index) => {
        const own = new Map()
        const [vertex, fragment] = [looks[name].vertex, looks[name].fragment].map((code, stage) => take(code, own)
            .replace(/\bvoid\s+main\s*\(\s*(void)?\s*\)/, `void look${index}${stage ? 'Seen' : 'Placed'}()`))
        const renamed = code => [...own].reduce((text, [from, to]) => text.replace(new RegExp(`\\b${from}\\b`, 'g'), to), code)
        return { vertex: renamed(vertex), fragment: renamed(fragment) }
    })
    const lines = (kind, map) => [...map.values()].map(entry => `${kind} ${entry};`).join('\n')
    const varyings = [...carried].map(([name, type]) => `varying ${type} ${name};`).join('\n')
    const head = `uniform int look;\n${lines('uniform', outer.uniform)}\n${varyings}`
    // The shader with only `used` of the looks in it (their numbers stay the same).
    const madeOf = new Map()
    const only = used => {
        const numbers = names.map((_, index) => index).filter(index => used.has(names[index]))
        const key = numbers.join()
        if (!madeOf.has(key)) {
            const pick = end => numbers.map(index => `if (look == ${index}) look${index}${end}();`).join('\n    else ')
            const bodies = stage => numbers.map(index => written[index][stage]).join('\n')
            madeOf.set(key, {
                looks: new Set(used),
                vertexShader: `${lines('attribute', outer.attribute)}\n${head}\n${common}\n${places}\n${bodies('vertex')}\nvoid main() {\n    ${pick('Placed')}\n}`,
                fragmentShader: `${head}\n${common}\n${MUSEUM_BLEND_GLSL}\n${bodies('fragment')}\nvoid main() {\n    ${pick('Seen')}\n    gl_FragColor = museumBlended(gl_FragColor);\n}`,
            })
        }
        return madeOf.get(key)
    }
    const { vertexShader, fragmentShader } = only(new Set(names))
    return { names, carried: [...outer.attribute.keys()], vertexShader, fragmentShader, only, latest: null, pictures: noPictures(vertexShader, fragmentShader) }
}

const familyOf = new WeakMap()
const wear = (material, { vertexShader, fragmentShader }) => {
    if (material.vertexShader === vertexShader) return
    Object.assign(material, { vertexShader, fragmentShader })
    material.needsUpdate = true
}

// What a shape's corners carry is built into the shader by the graphics side: the
// sparks, lamps and snowflakes of one roof, each with numbers of their own, had it
// build one shader six times, a third of a second with nothing drawn. So all shapes
// that one shader draws in one way carry the same, the rest of it nothing.
// (Copies are left out: there is seldom more than one kind of them.)
// Again once the photograph is there: some glow in its colour, and are shaped anew.
export function evenShapes(root) {
    const ways = new Map()
    root.traverse(object => {
        const family = familyOf.get(object.material)
        if (!family || object.isInstancedMesh || !object.geometry?.getAttribute('position')) return
        if (!ways.has(family)) ways.set(family, new Map())
        const way = `${object.isPoints ? 'points' : object.isLine ? 'line' : 'faces'}|${object.material.transparent}`
        if (!ways.get(family).has(way)) ways.get(family).set(way, [])
        ways.get(family).get(way).push(object)
    })
    for (const [family, kinds] of ways) for (const alike of kinds.values()) {
        for (const name of [...family.carried, 'normal', 'uv']) {
            const pattern = alike.map(({ geometry }) => geometry.getAttribute(name)).filter(Boolean).sort((a, z) => z.itemSize - a.itemSize)[0]
            if (!pattern) continue
            for (const { geometry } of alike) {
                const own = geometry.getAttribute(name)
                if (own?.itemSize !== pattern.itemSize) geometry.setAttribute(name, asWideAs(pattern, own, geometry.getAttribute('position').count))
            }
        }
    }
}
// What is left out of a corner's numbers reads as 0, and as 1 in the fourth place.
function asWideAs({ itemSize, normalized, array: { constructor: List } }, own, count) {
    const wide = new List(count * itemSize)
    if (own) for (let at = 0; at < count; at += 1) for (let place = 0; place < itemSize; place += 1) wide[at * itemSize + place] = place < own.itemSize ? own.array[at * own.itemSize + place] : place === 3 ? 1 : 0
    return new THREE.BufferAttribute(wide, itemSize, normalized)
}

// The first thing drawn with a shader waits for all of it to be built, for every
// way of blending: with twenty looks in one, a fifth of a second. So a room's
// materials wear one with only the looks that room has. Run once it is together;
// call what it returns when the room goes.
export function trimFamilies(root) {
    const worn = new Map()
    root.traverse(({ material }) => {
        for (const each of [material].flat()) {
            const family = each && familyOf.get(each)
            if (!family) continue
            if (!worn.has(family)) worn.set(family, new Set())
            worn.get(family).add(each)
        }
    })
    evenShapes(root)
    for (const [family, materials] of worn) {
        family.latest = family.only(new Set([...materials].map(({ name }) => name)))
        materials.forEach(material => wear(material, family.latest))
    }
    return () => { for (const family of worn.keys()) family.latest = null }
}

// A material of the family. The settings that would make a second shader of it
// are the same for all: seen from the front only (see `bothSides`), fog and
// tone mapping left to the looks that want them, and a solid one says so by
// `solid` (it writes what it covers and blends with nothing). Light and veils are
// laid over what is behind them in one way (oneBlend), or the graphics side makes
// the shader ready again for each: what is solid hides what is behind it, and keeps
// its own.
export function lookMaterial(family, look, { uniforms = {}, solid = false, ...settings } = {}) {
    const number = family.names.indexOf(look)
    if (number < 0) throw new Error(`No look called ${look}`)
    // On its own till its room is together (`trimFamilies`); one made later wears what the others there do.
    const { vertexShader, fragmentShader } = family.latest?.looks.has(look) ? family.latest : family.only(new Set([look]))
    const material = new THREE.ShaderMaterial({
        name: look, uniforms: { ...family.pictures(), ...uniforms, look: { value: number } }, vertexShader, fragmentShader, fog: false,
        ...(solid ? { transparent: false, blending: THREE.NoBlending } : { transparent: true, depthWrite: false }), ...settings,
    })
    material.uniforms.museumBlend = solid ? ownBlend() : oneBlend(material)
    familyOf.set(material, family)
    return material
}

// A shape seen from both sides by a material that draws only fronts: every
// triangle twice, its back first. `normal` too, for a family whose shapes have them.
export function bothSides(geometry) {
    if (geometry.userData.bothSides) return geometry
    const index = geometry.index ? [...geometry.index.array] : Array.from({ length: geometry.getAttribute('position').count }, (_, at) => at)
    const back = []
    for (let at = 0; at < index.length; at += 3) back.push(index[at], index[at + 2], index[at + 1])
    geometry.setIndex([...back, ...index])
    geometry.userData.bothSides = true
    return geometry
}
export function withNormals(geometry) {
    // (Of the same kind as three's own shapes have: see `evenShapes`.)
    if (!geometry.getAttribute('normal')) geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 3), 3))
    return geometry
}
