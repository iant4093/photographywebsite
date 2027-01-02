import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { letGoOfPixels } from './museumPixels'

describe('letGoOfPixels', () => {
    it('closes a decoded picture and empties a canvas, without having them sent again', () => {
        const bitmap = { width: 960, height: 640, close: vi.fn() }
        const canvas = Object.assign(document.createElement('canvas'), { width: 960, height: 640 })
        for (const image of [bitmap, canvas]) {
            const texture = new THREE.Texture(image)
            texture.needsUpdate = true
            const { version } = texture
            expect(letGoOfPixels(texture)).toBe(true)
            expect(texture.userData.pixelsGone).toBe(true)
            expect(texture.version).toBe(version)
        }
        expect(bitmap.close).toHaveBeenCalledOnce()
        expect(canvas.width * canvas.height).toBe(0)
    })

    it('leaves an ordinary image element alone: the browser looks after that', () => {
        const texture = new THREE.Texture(new Image(8, 8))
        expect(letGoOfPixels(texture)).toBe(false)
        expect(texture.userData.pixelsGone).toBeUndefined()
    })
})
