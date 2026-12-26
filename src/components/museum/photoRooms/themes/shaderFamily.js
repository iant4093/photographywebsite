import * as THREE from 'three'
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
    const pick = end => names.map((_, index) => `if (look == ${index}) look${index}${end}();`).join('\n    else ')
    const head = `uniform int look;\n${lines('uniform', outer.uniform)}\n${varyings}`
    const vertexShader = `${lines('attribute', outer.attribute)}\n${head}\n${common}\n${places}\n${written.map(look => look.vertex).join('\n')}\nvoid main() {\n    ${pick('Placed')}\n}`
    const fragmentShader = `${head}\n${common}\n${written.map(look => look.fragment).join('\n')}\nvoid main() {\n    ${pick('Seen')}\n}`
    return { names, vertexShader, fragmentShader, pictures: noPictures(vertexShader, fragmentShader) }
}

// A material of the family. The settings that would make a second shader of it
// are the same for all: seen from the front only (see `bothSides`), fog and
// tone mapping left to the looks that want them, and a solid one says so by
// `solid` (it writes what it covers and blends with nothing).
export function lookMaterial(family, look, { uniforms = {}, solid = false, ...settings } = {}) {
    const number = family.names.indexOf(look)
    if (number < 0) throw new Error(`No look called ${look}`)
    return new THREE.ShaderMaterial({
        name: look, uniforms: { ...family.pictures(), ...uniforms, look: { value: number } }, vertexShader: family.vertexShader, fragmentShader: family.fragmentShader, fog: false,
        ...(solid ? { transparent: false, blending: THREE.NoBlending } : { transparent: true, depthWrite: false }), ...settings,
    })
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
    if (!geometry.getAttribute('normal')) geometry.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(geometry.getAttribute('position').count * 4), 4, true))
    return geometry
}
