import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { leaveOutUnseen } from './useMuseumHallInSight'

describe('leaveOutUnseen', () => {
    const groups = new Set([new THREE.Group(), new THREE.Group()])
    const shown = () => [...groups].map(group => group.visible)

    it('leaves the hall out of one picture only, and never out of what is being got ready', () => {
        const scene = new THREE.Scene()
        const camera = new THREE.PerspectiveCamera()
        const sees = vi.fn(() => false)
        const stop = leaveOutUnseen(scene, groups, sees)
        scene.onBeforeRender(null, scene, camera)
        expect(shown()).toEqual([false, false])
        scene.onAfterRender()
        expect(shown()).toEqual([true, true])
        sees.mockReturnValue(true)
        scene.onBeforeRender(null, scene, camera)
        expect(shown()).toEqual([true, true])
        sees.mockReturnValue(false)
        camera.layers.set(1)
        scene.onBeforeRender(null, scene, camera)
        expect(shown()).toEqual([true, true])
        camera.layers.set(0)
        scene.onBeforeRender(null, scene, camera)
        stop()
        expect(shown()).toEqual([true, true])
        expect(scene.onBeforeRender).toBe(THREE.Object3D.prototype.onBeforeRender)
    })
})
