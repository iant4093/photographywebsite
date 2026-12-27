import { describe, expect, it, vi } from 'vitest'
import { solidMuseumCanvas } from './museumSolidCanvas'

describe('solidMuseumCanvas', () => {
    it('writes a full alpha and nothing else, and leaves the mask as three believes it is', () => {
        const calls = []
        const context = {
            COLOR: 0x1800,
            colorMask: vi.fn((...mask) => calls.push(mask.map(Number).join(''))),
            clearBufferfv: vi.fn((buffer, index, value) => calls.push([buffer, index, ...value].join())),
        }
        const setMask = vi.fn(() => calls.push('three'))
        solidMuseumCanvas({ getContext: () => context, state: { buffers: { color: { setMask } } } })
        expect(calls).toEqual(['three', '0001', `${0x1800},0,0,0,0,1`, '1111'])
        expect(setMask).toHaveBeenCalledWith(true)
    })
})
