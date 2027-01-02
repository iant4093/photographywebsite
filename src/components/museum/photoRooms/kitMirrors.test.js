import * as THREE from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import { mirrored, mirrorFor, setKitRenderer } from './kit'

const picture = () => Object.assign(new THREE.Texture({ width: 1024, height: 512 }), { mapping: THREE.EquirectangularReflectionMapping })
const renderer = () => ({ getRenderTarget: () => null, setRenderTarget() {}, compileAsync: () => Promise.resolve() })
afterEach(() => vi.restoreAllMocks())

it('finds the room three needs for a reflection, by three’s own measure', () => {
    const { width, height, texture } = mirrorFor(new THREE.PMREMGenerator({}), picture())
    expect([width, height, texture.mapping]).toEqual([768, 1024, THREE.CubeUVReflectionMapping])
})

it('works one out once, and again into the same when another renderer takes over', () => {
    const made = vi.spyOn(THREE.PMREMGenerator.prototype, 'fromEquirectangular').mockImplementation((_, target) => target)
    const [night, neon] = [picture(), picture()]
    setKitRenderer(renderer())
    const first = mirrored(night)
    expect([mirrored(night) === first, mirrored(neon) === first, made.mock.calls.length]).toEqual([true, false, 2])
    setKitRenderer(renderer())
    expect([mirrored(night) === first, made.mock.calls.length]).toEqual([true, 3])
    expect(made.mock.calls[2]).toEqual([night, made.mock.calls[0][1]])
})
