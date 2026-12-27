import { ShaderChunk, ShaderLib } from 'three'

// Surfaces with code of their own (lava, drifts of snow, sand under water): each
// is three's lit shader with a few lines put in at the same few places, and each
// was built whole. This takes several and writes one, with every one's lines at
// each place, and a number that says whose are meant. Nothing about them need be
// known here: what one adds is found by giving it three's shader with its places
// marked. Whatever cannot be told apart safely keeps a shader of its own.
const BASE = ShaderLib.physical
const INCLUDE = /#include <(\w+)>/g
const marked = text => `/*@*/${text.replace(INCLUDE, (include, name) => `/*<${name}*/${include}/*${name}>*/`)}`
const PLACE = /\/\*<(\w+)\*\/([\s\S]*?)\/\*\1>\*\//g
const DECLARED = /\b(uniform|varying|attribute)\s+((?:lowp|mediump|highp)\s+)?(\w+)\s+([^;]+);/g
const TYPE = '(?:float|int|bool|vec[234]|ivec[234]|bvec[234]|mat[234])'
const FUNCTION = new RegExp(`(^|\\n)\\s*(?:void|${TYPE})\\s+(\\w+)\\s*\\([^;{)]*\\)\\s*\\{`, 'g')
const CONSTANT = new RegExp(`(^|\\n)\\s*const\\s+${TYPE}\\s+(\\w+)\\s*(?:\\[[^\\]]*\\])?\\s*=`, 'g')
const MACRO = /(^|\n)\s*#define\s+(\w+)/g
const LOCAL = new RegExp(`^(\\s*)(${TYPE}|PhysicalMaterial|IncidentLight)\\s+(\\w+)\\s*(=|;|,)`)
const LIST = new RegExp(`^\\s*${TYPE}\\s+\\w+\\s*\\[`)
const bare = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
const outsideMain = name => name === 'common' || name.includes('_pars_') || name.endsWith('_pars') || name === 'iridescence_fragment' || name === 'cube_uv_reflection_fragment' || name === 'packing'

// Names declared at the top of a piece of `main` (not inside braces), and the
// piece with those declarations taken out: they are named outside instead, so
// that it can stand inside an `if`. null where one is too odd to move.
function lift(code) {
    const found = new Map()
    let depth = 0
    let odd = false
    const text = code.split('\n').map(line => {
        const at = depth
        depth += line.split('{').length - line.split('}').length
        if (at || /^\s*#/.test(line)) return line
        // Several statements in one line: each by itself.
        return line.split(/(?<=;)(?![^(]*\))/).map(statement => {
            if (/^\s*const\b/.test(statement) || LIST.test(statement)) odd = true
            const match = statement.match(LOCAL)
            if (!match) return statement
            const [whole, space, type, name, then] = match
            if (then === ',' || (found.has(name) && found.get(name) !== type)) odd = true
            found.set(name, type)
            return then === ';' ? `${space}${statement.slice(whole.length)}` : `${space}${name} =${statement.slice(whole.length)}`
        }).join('')
    }).join('\n')
    return odd || depth ? null : { text, found }
}

// What one material's code adds, place by place. null: it does more than that.
export function litParts(compile, material) {
    const shader = { uniforms: {}, vertexShader: marked(BASE.vertexShader), fragmentShader: marked(BASE.fragmentShader) }
    compile.call(material, shader)
    const read = (text, base) => {
        const start = text.indexOf('/*@*/')
        if (start < 0) return null
        const places = new Map()
        const rest = text.slice(start + 5).replace(PLACE, (_, name, code) => {
            if (code.trim() !== `#include <${name}>`) places.set(name, code)
            return `#include <${name}>`
        })
        return rest === base ? { head: text.slice(0, start), places } : null
    }
    const vertex = read(shader.vertexShader, BASE.vertexShader)
    const fragment = read(shader.fragmentShader, BASE.fragmentShader)
    if (!vertex || !fragment) return null
    const all = [fragment.head, ...fragment.places.values(), vertex.head, ...vertex.places.values()].join('\n')
    if (/\b(struct|precision|layout|flat|samplerCube|sampler2DShadow|usampler2D)\b|#define\s+(USE_|NUM_|STANDARD|PHYSICAL)|#extension/.test(all)) return null
    return { vertex, fragment }
}
export const onlyMoves = parts => Boolean(parts) && !parts.fragment.head.trim() && !parts.fragment.places.size

// `entries`: [{ key, parts }]. Returns { fragmentShader, of: Map(key → { number, vertexShader, uniforms, pictures }) }, or null.
// `chunk(name)`: three's piece for a place, as the shared lit shader has it.
export function mixLit(entries, chunk = name => ShaderChunk[name]) {
    const shared = new Map()
    const slots = new Map()
    const bodies = []
    // The names three's own code at a place gives, that what follows reads.
    const chunkOf = new Map()
    const own = name => {
        if (!chunkOf.has(name)) chunkOf.set(name, lift(chunk(name)))
        return chunkOf.get(name)
    }
    for (const [index, { key, parts }] of entries.entries()) {
        const number = index + 1
        const suffix = `m${number}`
        const names = new Map()
        const uniforms = []
        const pictures = []
        const attributes = []
        const counts = {}
        const varyings = new Map()
        const take = code => bare(code).replace(DECLARED, (_, kind, __, type, list) => {
            for (const entry of list.split(',').map(text => text.trim())) {
                const [, name, size = ''] = entry.match(/^(\w+)\s*(\[\s*\d+\s*\])?$/) ?? []
                if (!name) throw new Error(`"${entry}" is declared oddly`)
                if (kind === 'attribute') attributes.push(`attribute ${type} ${name}${size};`)
                else if (kind === 'uniform') {
                    names.set(name, `${name}${suffix}`)
                    if (!uniforms.some(other => other.name === name)) uniforms.push({ name, type, size })
                    if (type.startsWith('sampler') && !pictures.includes(name)) pictures.push(name)
                } else if (!varyings.has(name)) {
                    if (size) throw new Error('A list is handed on')
                    counts[type] = (counts[type] ?? 0) + 1
                    const slot = `vMix_${type}_${counts[type]}`
                    varyings.set(name, slot)
                    slots.set(slot, type)
                    names.set(name, slot)
                }
            }
            return ''
        })
        const stage = ({ head, places }) => ({ head: take(head), places: new Map([...places].map(([name, code]) => [name, take(code)])) })
        const fragment = stage(parts.fragment)
        const vertex = stage(parts.vertex)
        const pieces = new Map()
        for (const [name, code] of fragment.places) {
            if (outsideMain(name)) continue
            const base = own(name)
            // (Three's own piece of this place, where it is kept, goes in the way it goes in for everybody.)
            const lifted = lift(code.replace(`#include <${name}>`, '/**/#include <own>'))
            if (!base || !lifted) throw new Error(`The code at ${name} cannot be moved`)
            for (const [local, type] of lifted.found) if (!base.found.has(local)) names.set(local, `${local}${suffix}`), shared.set(`${local}${suffix}`, type)
            for (const [local, type] of base.found) shared.set(local, type)
            pieces.set(name, lifted.text)
        }
        const outside = [fragment.head, ...[...fragment.places].filter(([name]) => outsideMain(name)).map(([name, code]) => code.replace(`#include <${name}>`, ''))].join('\n')
        for (const code of [outside, ...pieces.values()]) for (const pattern of [FUNCTION, CONSTANT, MACRO]) for (const [, , name] of code.matchAll(pattern)) names.set(name, `${name}${suffix}`)
        const renamed = code => code.replace(/(\.?)\b([A-Za-z_]\w*)\b/g, (text, dot, name) => (dot || !names.has(name) ? text : names.get(name)))
        bodies.push({ key, number, suffix, uniforms, pictures, attributes, vertex, varyings, outside: renamed(outside), pieces: new Map([...pieces].map(([name, code]) => [name, renamed(code)])) })
    }
    const lines = [...slots].map(([name, type]) => `varying ${type} ${name};`).join('\n')
    const everyUniform = bodies.flatMap(({ uniforms, suffix }) => uniforms.map(({ name, type, size }) => `uniform ${type} ${name}${suffix}${size};`)).join('\n')
    const locals = [...shared].map(([name, type]) => `${type} ${name};`).join('\n')
    const fragmentShader = BASE.fragmentShader.replace(INCLUDE, (include, name) => {
        if (name === 'common') return `${include}\nuniform int museumMix;\n${lines}\n${everyUniform}`
        // (After all that three names itself: they may call it.)
        if (name === 'clipping_planes_pars_fragment') return `${include}\n${locals}\n${bodies.map(({ outside }) => outside).join('\n')}`
        const here = bodies.filter(({ pieces }) => pieces.has(name))
        if (!here.length) return include
        const base = own(name).text
        return `${here.map(({ number, pieces }) => `if ( museumMix == ${number} ) {\n${pieces.get(name).replace('/**/#include <own>', () => base)}\n}`).join(' else ')} else {\n${base}\n}\n`
    })
    const of = new Map(bodies.map(({ key, number, suffix, uniforms, pictures, attributes, vertex, varyings }) => {
        const renamed = code => code.replace(/(\.?)\b([A-Za-z_]\w*)\b/g, (text, dot, name) => (dot || !varyings.has(name) ? text : varyings.get(name)))
        const text = BASE.vertexShader.replace(INCLUDE, (include, name) => {
            const code = vertex.places.has(name) ? renamed(vertex.places.get(name)) : include
            // (What it reads first: its own functions, put in here, already do.)
            return name === 'common' ? `${lines}\n${uniforms.map(({ name: uniform, type, size }) => `uniform ${type} ${uniform}${size};`).join('\n')}\n${[...new Set(attributes)].join('\n')}\n${code}\n${renamed(vertex.head)}` : code
        }).replace(/void main\(\) \{/, start => `${start}\n${[...slots].map(([name, type]) => `${name} = ${type}( 0.0 );`).join('\n')}`)
        return [key, { number, suffix, vertexShader: text, uniforms: uniforms.map(({ name }) => name), pictures }]
    }))
    return { fragmentShader, of, pictures: bodies.flatMap(({ pictures, suffix }) => pictures.map(name => `${name}${suffix}`)) }
}
