import { existsSync } from 'node:fs'
import * as THREE from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import { createMuseumReflections, MUSEUM_REFLECTIONS_URL } from './museumReflections'

afterEach(() => vi.restoreAllMocks())

// The picture is laid out as this version of three lays out its own reflections
// (PMREMGenerator). After an update of three: run scripts/bake-museum-reflections.mjs,
// look at the brass, and put the new number here.
it('has reflections baked for the three in use', () => {
    expect(existsSync(`public${MUSEUM_REFLECTIONS_URL}`)).toBe(true)
    expect(THREE.REVISION).toBe('186')
})

const graphics = () => ({ initRenderTarget: vi.fn(), getRenderTarget: () => null, setRenderTarget: vi.fn(), compileAsync: () => Promise.resolve(), render: vi.fn() })

it('has a place for the reflections before the picture is there, and stops waiting when told', async () => {
    // A request that is never answered.
    vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockReturnValue(new Promise(() => {}))
    const gl = graphics()
    const { texture, ready, giveUp, dispose } = createMuseumReflections(gl)
    expect(texture.mapping).toBe(THREE.CubeUVReflectionMapping)
    expect(gl.initRenderTarget).toHaveBeenCalledOnce()
    giveUp()
    await expect(ready).rejects.toThrow('too long')
    expect(gl.render).not.toHaveBeenCalled()
    dispose()
})
