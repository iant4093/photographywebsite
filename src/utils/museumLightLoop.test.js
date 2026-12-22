import { expect, it } from 'vitest'
import { ShaderChunk } from 'three'
import { FACING_CHUNKS, museumLightLoop } from './museumLightLoop'

it('lights surfaces in one loop, keeping three’s own code for lights it does not cover', () => {
    const chunk = ShaderChunk.lights_fragment_begin
    expect(chunk).toContain('MUSEUM_LIGHT_LOOP')
    expect(chunk).toContain('#pragma unroll_loop_start')
    // Balanced, applied once, and harmless to a chunk it does not recognise.
    expect(chunk.match(/#if/g).length).toBe(chunk.match(/#endif/g).length)
    expect(museumLightLoop(chunk)).toBe(chunk)
    expect(museumLightLoop('something else')).toBe('something else')
})

it('turns every surface to the viewer the same way, whichever sides it draws', () => {
    for (const name of FACING_CHUNKS) expect(ShaderChunk[name]).not.toContain('#ifdef DOUBLE_SIDED')
    expect(ShaderChunk.normal_fragment_begin).toContain('gl_FrontFacing')
})
