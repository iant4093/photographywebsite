import { PerspectiveCamera } from 'three'
import { describe, expect, it } from 'vitest'
import { createMuseumQuietMoments } from './museumQuietMoments'

describe('quiet moments', () => {
    it('come once the view has been still for a while, whatever the breathing, and one at a time', () => {
        const quiet = createMuseumQuietMoments({ still: 0.3, apart: 0.15 })
        const camera = new PerspectiveCamera()
        let now = 0
        const run = (seconds, move) => {
            let first = null
            for (const end = now + seconds; now < end; now += 1 / 60) {
                move?.(now)
                camera.position.y = 1.6 + 0.004 * Math.sin(now * 1.45)
                if (quiet.may(now, camera)) first ??= now
            }
            return first
        }
        expect(run(2, () => { camera.position.z -= 3.25 / 60 })).toBeNull()
        expect(run(1, () => { camera.rotation.y += 0.4 / 60 })).toBeNull()
        const stopped = now
        const first = run(1)
        expect(first - stopped).toBeGreaterThan(0.28)
        expect(first - stopped).toBeLessThan(0.36)
        quiet.drew(now)
        const next = run(1)
        expect(next - now + 1).toBeGreaterThan(0.14)
        expect(next - now + 1).toBeLessThan(0.2)
    })

    it('are not waited for by somebody who has waited long enough, but still kept apart', () => {
        const quiet = createMuseumQuietMoments({ still: 0.3, apart: 0.15 })
        const camera = new PerspectiveCamera()
        const walk = now => { camera.position.x = now * 3; return quiet.may(now, camera, true) }
        expect(walk(1)).toBe(true)
        quiet.drew(1)
        expect(walk(1.1)).toBe(false)
        expect(walk(1.16)).toBe(true)
    })
})
