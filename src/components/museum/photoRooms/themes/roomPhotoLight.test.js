import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { lightOfPhoto, photoLight } from './roomPhotoLight'

describe('the light of a photo', () => {
    it('follows how bright the picture is, in its hue, and never past the most', () => {
        const material = new THREE.MeshBasicMaterial()
        const levels = ['#060810', '#40352a', '#8a8078', '#ffffff'].map(colour => {
            lightOfPhoto(material, new THREE.Color(colour), 0.3)
            expect(Math.max(material.color.r, material.color.g, material.color.b)).toBeCloseTo(1, 1)
            return material.opacity
        })
        expect([...levels].sort((a, b) => a - b)).toEqual(levels)
        expect(levels.at(-1)).toBeLessThanOrEqual(0.3)
        expect(levels[0]).toBeLessThan(0.08)
        expect(photoLight(new THREE.Color('#000000'))).toBeGreaterThan(0)
    })
})
