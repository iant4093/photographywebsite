import * as THREE from 'three'
import { GLSL_NOISE } from '../kit'
import { MUSEUM_BLEND_GLSL, oneBlend, ownBlend } from '../../museumOneBlend'

// A family of small effects as one shader with a switch. Each keeps its own
// source (a vertex and a fragment `main`); here they are put side by side,
// what they share is written once, and `part` says which one a material is.
// One program is built where there would be one for each.

const tidy = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
const DECLARED = /\b(uniform|varying|attribute)\s+(\w+)\s+([^;]+);/g
const PICTURE = /\buniform\s+sampler\w+\s+(\w+)\s*;/g
const FUNCTION = /^\s*(?:float|int|bool|void|vec[234]|mat[234])\s+(\w+)\s*\([^;{]*\)\s*\{/gm

// A picture only some parts look at still has to be named by the others, with
// none: left out, the shader reads whatever was used last, and where that is a
// shadow map the browser refuses to draw the thing at all.
export const noPictures = (...shaders) => {
    const names = new Set(shaders.flatMap(text => [...text.matchAll(PICTURE)].map(([, name]) => name)))
    return () => Object.fromEntries([...names].map(name => [name, { value: null }]))
}

function together(sources, libraries, opening = '', closing = '') {
    const declared = new Map()
    const functions = new Set()
    let shared = ''
    for (const library of libraries) if (sources.some(source => source.includes(library)) && !shared.includes(library)) shared += library
    const bodies = sources.map((source, part) => {
        const bare = libraries.reduce((text, library) => text.replace(library, ''), source)
        const body = tidy(bare).replace(DECLARED, (_, kind, type, names) => {
            for (const name of names.split(',').map(text => text.trim())) {
                const line = `${kind} ${type}`
                if (declared.has(name) && declared.get(name) !== line) throw new Error(`"${name}" is both ${declared.get(name)} and ${line}`)
                declared.set(name, line)
            }
            return ''
        })
        for (const [, name] of body.matchAll(FUNCTION)) {
            if (name === 'main') continue
            if (functions.has(name)) throw new Error(`"${name}" is written twice`)
            functions.add(name)
        }
        return body.replace(/void\s+main\s*\(\s*(?:void)?\s*\)/, `void part${part}()`)
    })
    const choose = sources.map((_, part) => (part === sources.length - 1 ? `part${part}();` : `if (part < ${part}.5) part${part}();`)).join(' else ')
    return `uniform float part;\n${[...declared].map(([name, line]) => `${line} ${name};`).join('\n')}\n${shared}\n${bodies.join('\n')}\nvoid main() { ${opening}${choose}${closing} }`
}

// `parts`: { name: { vertex, fragment } }. Returns make(name, options), a
// ShaderMaterial of that part; `options` as three's, with `uniforms` (its
// own). Its `side` is a number here too, and solid ones share with see-through
// ones. `culled`: only ever seen from the front (the screens, a world), so
// nothing need be looked at from behind and left out. What is see-through is laid
// over what is behind it in one way, light or not (oneBlend).
const FACING = 'if (seenFrom * (gl_FrontFacing ? 1.0 : -1.0) < 0.0) discard; '
export function oneShader(parts, { libraries = [GLSL_NOISE], culled = false } = {}) {
    const names = Object.keys(parts)
    const all = Object.values(parts)
    const vertexShader = together(all.map(part => part.vertex), libraries)
    const fragmentShader = `${culled ? '' : 'uniform float seenFrom;\n'}${MUSEUM_BLEND_GLSL}\n${together(all.map(part => part.fragment), libraries, culled ? '' : FACING, ' gl_FragColor = museumBlended(gl_FragColor);')}`
    const pictures = noPictures(vertexShader, fragmentShader)
    return (name, { uniforms = {}, side = THREE.FrontSide, transparent = false, blending = transparent ? THREE.NormalBlending : THREE.NoBlending, ...options } = {}) => {
        const part = names.indexOf(name)
        if (part < 0) throw new Error(`No part called ${name}`)
        const facing = side === THREE.DoubleSide ? 0 : side === THREE.BackSide ? -1 : 1
        const material = new THREE.ShaderMaterial({ fog: false, toneMapped: false, ...options, vertexShader, fragmentShader, transparent, blending, side: culled ? THREE.FrontSide : THREE.DoubleSide,
            uniforms: { ...pictures(), ...uniforms, part: { value: part }, ...(culled ? {} : { seenFrom: { value: facing } }) } })
        material.uniforms.museumBlend = transparent ? oneBlend(material) : ownBlend()
        return material
    }
}
