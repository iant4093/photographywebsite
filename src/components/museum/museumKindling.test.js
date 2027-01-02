import { ShaderChunk } from 'three'
import { expect, it, vi } from 'vitest'

vi.mock('./museumMoreScraps', () => ({ putMoreScraps: () => {} }))
import { kindleMuseumAhead } from './museumKindling'

it('has three write the words the gallery will, without the gallery being there', () => {
    expect(ShaderChunk.lights_fragment_begin).toContain('MUSEUM_LIGHT_LOOP')
    expect(ShaderChunk.normal_fragment_begin).not.toContain('#ifdef DOUBLE_SIDED')
})

it('leaves it be where nothing can be drawn', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    expect(kindleMuseumAhead()).toBeNull()
})
