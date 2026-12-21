import * as THREE from 'three'
import { surfaceDetail } from '../kit'

// The surfaces of Firefly Glade, the Moon Garden, the Starlight Drive-In and
// the Neon Rooftop, as kit surfaceDetail presets (one shared program, no
// textures): each kind is a preset and the numbers that make it read as
// that material. Call sites may add `tile` (metres a pattern repeats, for
// small or large things), `stain` ([colour, amount]: the kind's rust,
// verdigris or dirt) and any kit option.
//
// Patterns run in world space; animals, birds, cars and swinging things pass
// { local: true } (fur always does), so the detail moves with them.
export const ROOM_SURFACES = {
    // Painted steel and enamel: grime, a few chips to bare metal, rust runs.
    paint: ['paintedMetal', { stainAs: 'rust' }],
    // Hot-dip galvanised ducts, flashing and vents: spangle mottling, pale white rust.
    galvanised: ['bareMetal', { mottle: 0.4, grime: 0.35, grimeColor: '#d4d2c8', chips: 0, rust: 0.05, pits: 0.2, stainAs: 'grime' }],
    // Stainless and worn bare steel: fine brushing, fingerprints in the gloss.
    steel: ['brushedMetal', { stainAs: 'grime' }],
    // Chrome: almost clean, faint smudges in its shine.
    chrome: ['anodised', { mottle: 0.05, grime: 0.08, chips: 0, grain: 0.05, bump: 0.05, roughness: [0.9, 1.3], stainAs: 'grime' }],
    // Rusted steel: flaking to orange-brown, pitted, streaked.
    rust: ['paintedMetal', { rust: 0.9, chips: 0.7, chipColor: '#7a3a1a', chipMetal: 0.1, grime: 0.5, pits: 0.4, bump: 0.8, stainAs: 'rust' }],
    // Cast and forged iron: pitted, a bloom of rust.
    iron: ['bareMetal', { pits: 0.5, rust: 0.3, grime: 0.4, chips: 0, rustColor: '#5a3420', stainAs: 'rust' }],
    // Bronze and copper: worn bright on the high spots, verdigris running down.
    bronze: ['seaworn', { chipColor: '#d8b070', chipMetal: 1, rustColor: '#4f8a72', stainAs: 'rust' }],
    // Cast concrete and fibre cement: pores, mottling, damp and grime low down.
    concrete: ['stone', { stainAs: 'grime' }],
    // Rough stone: grain and pits, pale lichen.
    stone: ['stone', { grimeColor: '#5a6038', stainAs: 'grime' }],
    // Rubber and black plastic: dust and fine pores.
    rubber: ['rubber', { stainAs: 'grime' }],
    // Moulded plastic and glazed tile: soft tone, faint scuffs.
    plastic: ['plastic', { stainAs: 'grime' }],
    // Vinyl upholstery: a pebbled grain.
    vinyl: ['plastic', { scale: 20, pits: 0.3, mottle: 0.15, bump: 0.3, stainAs: 'grime' }],
    // Cloth, canvas, rope and paper: weave, fade and dirt.
    cloth: ['canvas', { stainAs: 'grime' }],
    // Soil and potting mix: crumbs and damp patches.
    soil: ['stone', { scale: 12, pits: 0.8, mottle: 0.4, grimeColor: '#0e0a07', stainAs: 'grime' }],
    // Leaves, stems and petals: veins along the blade, a waxy sheen that varies.
    leaf: ['wood', { scale: 12, grain: 0.4, mottle: 0.25, grime: 0.2, grimeColor: '#6a6a2a', pits: 0, stainAs: 'grime' }],
    // Painted timber and boards with no grain texture of their own.
    timber: ['wood', { stainAs: 'grime' }],
    // Fur and feathers.
    fur: ['wool', { local: true, stainAs: 'grime' }],
    // Mushroom caps and stems: soft, flecked, bruised.
    fungus: ['stone', { scale: 20, pits: 0.3, mottle: 0.2, grime: 0.25, grimeColor: '#8a6a46', stainAs: 'grime' }],
}

// Kit options for a kind with a call site's overrides.
export function roomSurfaceOptions(kind, { tile, stain, ...overrides } = {}) {
    if (!ROOM_SURFACES[kind]) throw new Error(`Unknown room surface: ${kind}`)
    const [preset, { stainAs, ...base }] = ROOM_SURFACES[kind]
    const options = { ...base, ...overrides }
    // Patterns are kit cells a metre: a tile of t metres is about 6 / t of them.
    if (tile) options.scale = 6 / tile
    if (stain) {
        const [colour, amount] = stain
        if (stainAs === 'rust') Object.assign(options, { rustColor: colour, rust: amount })
        else Object.assign(options, { grimeColor: colour, grime: amount })
    }
    return [preset, options]
}

// Gives a standard or physical material the surface of `kind`. Returns it.
export const surface = (material, kind, overrides) => surfaceDetail(material, ...roomSurfaceOptions(kind, overrides))

// A new MeshStandardMaterial with the surface of `kind`.
export const detailed = (kind, parameters, overrides) => surface(new THREE.MeshStandardMaterial(parameters), kind, overrides)
