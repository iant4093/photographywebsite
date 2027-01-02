import * as THREE from 'three'
import { MUSEUM_BLEND_GLSL, oneBlend } from './museumOneBlend'
import { described } from './museumOneShader'

// The small lights and films of a scene (glows, beams, sparkles, panes) as one
// shader. Each is a few lines, and a first visit still pays the same fixed
// price for every one: there were twenty in the hall alone. This takes all it
// finds, puts their code side by side with their names kept apart, and tells
// them apart by a number. A material keeps its own uniforms (the same objects,
// under a second name), so whatever moves them goes on doing so.
const DECLARED = /\b(uniform|varying|attribute)\s+((?:lowp|mediump|highp)\s+)?(\w+)\s+([^;]+);/g
const FUNCTION = /(^|\n)\s*(?:(?:lowp|mediump|highp)\s+)?(?:float|int|bool|void|vec[234]|mat[234])\s+(\w+)\s*\([^;{)]*\)\s*\{/g
const CONSTANT = /(^|\n)\s*const\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+(\w+)\s*(?:\[[^\]]*\])?\s*=/g
const MACRO = /(^|\n)\s*#define\s+(\w+)/g
const PARTS_INCLUDE = /#include <(\w*pars\w*|common|packing)>/g
const bare = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')

// Only what stands by itself: nothing three adds to by lights, colours or clipping.
export function canShareEffect(material) {
    return material?.type === 'ShaderMaterial' && !material.isRawShaderMaterial && !material.lights && !material.clipping && !material.vertexColors && !material.wireframe
        && material.glslVersion === null && !material.alphaToCoverage && !material.alphaTest && !Object.values(material.extensions ?? {}).some(Boolean)
        && material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile && !/\b(struct|precision|layout|flat)\b/.test(material.vertexShader + material.fragmentShader)
        && (material.fog || !/fog/i.test(material.vertexShader + material.fragmentShader))
}

// (How many, where that has a name: the list is named outside of where the name is known.)
function sizeOf(material, name) {
    const [, size] = `${material.vertexShader}\n${material.fragmentShader}`.match(new RegExp(`(?:#define\\s+${name}\\s+|const\\s+int\\s+${name}\\s*=\\s*)(\\d+)`)) ?? [null, material.defines?.[name]]
    if (!/^\d+$/.test(`${size}`)) throw new Error(`How many are ${name}?`)
    return size
}
function part(material, number) {
    const sizes = name => sizeOf(material, name)
    const uniforms = new Map()
    const attributes = new Map()
    const varyings = new Map()
    const counts = {}
    const includes = { vertex: new Set(), fragment: new Set() }
    const names = new Map()
    const take = (source, stage) => bare(source).replace(PARTS_INCLUDE, (include) => {
        includes[stage].add(include)
        return ''
    }).replace(DECLARED, (_, kind, __, type, list) => {
        for (const entry of list.split(',').map(text => text.trim())) {
            const [, name, many] = entry.match(/^(\w+)\s*(?:\[\s*(\w+)\s*\])?$/)
            const size = many ? `[${/^\d+$/.test(many) ? many : sizes(many)}]` : ''
            if (kind === 'attribute') attributes.set(name, `${type} ${name}${size}`)
            else if (kind === 'uniform') {
                uniforms.set(name, { type, size })
                names.set(name, `e${number}_${name}`)
            } else if (!varyings.has(name)) {
                const slot = `${type}${size}`
                counts[slot] = (counts[slot] ?? 0) + 1
                varyings.set(name, { type, size, name: `v_${type}${size.replace(/\W/g, '')}_${counts[slot]}` })
                names.set(name, varyings.get(name).name)
            }
        }
        return ''
    })
    const [vertex, fragment] = [take(material.vertexShader, 'vertex'), take(material.fragmentShader, 'fragment')]
    const macros = new Set(Object.keys(material.defines ?? {}))
    for (const code of [vertex, fragment]) {
        for (const [, , name] of code.matchAll(MACRO)) macros.add(name)
        for (const pattern of [FUNCTION, CONSTANT]) for (const [, , name] of code.matchAll(pattern)) names.set(name, `e${number}_${name}`)
    }
    names.set('main', `effect_${number}`)
    // (What a material keeps out of the gallery's own tone stays out of it.)
    const own = code => (material.toneMapped ? code : code.replaceAll('#include <tonemapping_fragment>', ''))
    const renamed = code => own(code).replace(/(\.?)\b([A-Za-z_]\w*)\b/g, (text, dot, name) => (dot || !names.has(name) ? text : names.get(name)))
    const defines = Object.entries(material.defines ?? {}).map(([name, value]) => `#define ${name} ${value}\n`).join('')
    const wrapped = code => `${defines}${renamed(code)}\n${[...macros].map(name => `#undef ${name}\n`).join('')}`
    return { number, uniforms, attributes, varyings, includes, vertex: wrapped(vertex), fragment: wrapped(fragment), names }
}

// `parts` as one: { vertexShader, fragmentShader, pictures }.
function together(parts) {
    const attributes = new Map()
    for (const { attributes: own } of parts) for (const [name, text] of own) {
        attributes.set(name, text)
    }
    const varyings = new Map(parts.flatMap(({ varyings: own }) => [...own.values()]).map(({ type, size, name }) => [name, `varying ${type} ${name}${size};`]))
    const uniforms = parts.flatMap(({ uniforms: own, names }) => [...own].map(([name, { type, size }]) => `uniform ${type} ${names.get(name)}${size};`))
    const includes = stage => [...new Set(parts.flatMap(({ includes: own }) => [...own[stage]]))].join('\n')
    const choose = parts.map(({ number }) => `if (museumEffect == ${number}) effect_${number}();`).join('\nelse ')
    const head = `uniform int museumEffect;\n${uniforms.join('\n')}\n${[...varyings.values()].join('\n')}\n`
    return {
        vertexShader: `${includes('vertex')}\n${[...attributes.values()].map(text => `attribute ${text};`).join('\n')}\n${head}${parts.map(({ vertex }) => vertex).join('\n')}\nvoid main() {\n${choose}\n}`,
        fragmentShader: `${includes('fragment')}\n${head}${MUSEUM_BLEND_GLSL}\n${parts.map(({ fragment }) => fragment).join('\n')}\nvoid main() {\n${choose}\ngl_FragColor = museumBlended( gl_FragColor );\n}`,
        // A picture only some look at has to be named by the rest, with none.
        pictures: parts.flatMap(({ uniforms: own, names }) => [...own].filter(([, { type }]) => type.startsWith('sampler')).map(([name]) => names.get(name))),
    }
}

// A shape has sixteen places for what its corners carry; three's own take up to eight.
const THREES = new Set(['position', 'normal', 'uv', 'instanceMatrix', 'instanceColor'])
const places = attributes => [...attributes].reduce((sum, [name, text]) => sum + (THREES.has(name) ? 0 : text.startsWith('mat4') ? 4 : text.startsWith('mat3') ? 3 : 1), 0)
const MOST = 9000
// The gallery's own, that are there as soon as its code is: put together before
// there is a scene, and built ahead (museumKindling). `as`: what wears it
// (a mesh, points, or a repeated one). `unseen`: not to be seen from the entrance.
export const museumEarlyEffects = []
export function earlyEffect(material, as = 'mesh', { unseen = false } = {}) {
    museumEarlyEffects.push({ material, as, unseen })
    return material
}

const families = new Map()
const signature = ({ vertexShader, fragmentShader, defines, toneMapped }) => `${vertexShader}\n#\n${fragmentShader}\n#\n${JSON.stringify(defines ?? {})}${toneMapped}`

function wear(material, { family, part: { number, names, uniforms } }) {
    // (Several may have been given one and the same list.)
    material.uniforms = { ...material.uniforms }
    for (const name of uniforms.keys()) if (material.uniforms[name]) material.uniforms[names.get(name)] = material.uniforms[name]
    for (const name of family.pictures) material.uniforms[name] ??= { value: null }
    material.uniforms.museumEffect = { value: number }
    material.uniforms.museumBlend = oneBlend(material)
    Object.assign(material, { vertexShader: family.vertexShader, fragmentShader: family.fragmentShader, defines: {}, isRawShaderMaterial: true })
    material.onBeforeCompile = (shader, renderer) => {
        // (The gallery's own tone is in the code of those that want it, whoever is built first.)
        Object.assign(shader, { toneMapping: renderer.getRenderTarget?.() ? THREE.NoToneMapping : renderer.toneMapping, isRawShaderMaterial: false, doubleSided: false, flipSided: false, opaque: false })
        if (shader.instancing) shader.instancingColor = true
        // (All or none: fog is only looked at by those that ask for it.)
        shader.useFog = shader.fog
    }
    material.customProgramCacheKey = function () { return `museum-effects|${described(this, 'flat')}` }
    material.needsUpdate = true
}

export function shareOneEffect(scene) {
    const fresh = new Map()
    const known = []
    scene.traverse(object => {
        if (!(object.isMesh || object.isPoints) || object.userData.standIn) return
        // Repeated ones have their places in the shader's own words.
        // (Sparkles are drawn another way than faces: together, each shader is made ready twice.)
        const kind = object.isPoints ? 'p' : object.isInstancedMesh ? 'i' : object.isBatchedMesh ? null : 'm'
        if (!kind || Object.keys(object.geometry?.morphAttributes ?? {}).length) return
        for (const material of [object.material].flat()) {
            if (!canShareEffect(material)) continue
            const key = kind + signature(material)
            if (families.has(key)) known.push([material, families.get(key)])
            else {
                if (!fresh.has(kind)) fresh.set(kind, new Map())
                const kinds = fresh.get(kind)
                if (!kinds.has(key)) kinds.set(key, new Set())
                kinds.get(key).add(material)
            }
        }
    })
    for (const [material, place] of known) if (!material.isRawShaderMaterial) wear(material, place)
    for (const kinds of fresh.values()) {
        // (Two that mean different things by one attribute cannot be together.)
        const groups = []
        for (const [key, materials] of kinds) {
            let own
            try {
                own = part([...materials][0], 0).attributes
            } catch { continue }
            const fits = ({ attributes }) => [...own].every(([name, text]) => !attributes.has(name) || attributes.get(name) === text)
                && places(new Map([...attributes, ...own])) <= (key[0] === 'i' ? 8 : 13)
            // (Nor too many: what is built in one go, nothing else is drawn beside.)
            const size = [...materials][0].fragmentShader.length
            let group = groups.find(each => each.size + size < MOST && fits(each))
            if (!group) groups.push(group = { attributes: new Map(), members: [], size: 0 })
            group.size += size
            own.forEach((text, name) => group.attributes.set(name, text))
            group.members.push([key, materials])
        }
        for (const { members } of groups) {
            // One by itself is as well off with its own.
            if (members.length < 2) continue
            const parts = members.map(([, [material]], index) => part(material, index + 1))
            const family = together(parts)
            for (const [index, [key, materials]] of members.entries()) {
                families.set(key, { family, part: parts[index] })
                for (const material of materials) if (!material.isRawShaderMaterial) wear(material, families.get(key))
            }
        }
    }
}
