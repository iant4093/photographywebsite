import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { shareTextureImage } from './museumTextureShare'

describe('shareTextureImage', () => {
    it('clones the sampler without invalidating the shared uploaded image', () => {
        const image = { width: 4, height: 4 }
        const texture = new THREE.Texture(image)
        texture.needsUpdate = true
        const imageVersion = texture.source.version

        const view = shareTextureImage(texture)
        view.repeat.set(3, 2)

        expect(view.source).toBe(texture.source)
        expect(texture.source.version).toBe(imageVersion)
        // The clone itself is still marked for its first renderer setup.
        expect(view.version).toBeGreaterThan(0)
        expect(texture.repeat.x).toBe(1)
    })

    it('still lets a real pixel change invalidate every view', () => {
        const texture = new THREE.Texture({ width: 4, height: 4 })
        const view = shareTextureImage(texture)
        const before = view.source.version
        texture.needsUpdate = true
        expect(view.source.version).toBe(before + 1)
    })
})
