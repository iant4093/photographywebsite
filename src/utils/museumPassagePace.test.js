import { describe, expect, it } from 'vitest'
import { museumPassagePace, museumPassageRest, museumPassageRests } from './museumPassagePace'

// A passage of 1.08 s, as the page plays it, until it may begin on the room.
function fly(rest, frame = 1 / 60) {
    let t = 0
    let seconds = 0
    const steps = []
    while (!museumPassageRests(museumPassagePace(t, rest)) && seconds < 5) {
        const pace = museumPassagePace(t, rest)
        steps.push(pace)
        t += frame / 1.083 * pace
        seconds += frame
    }
    return { t, seconds, steps }
}

describe('the way into a photograph whose room is not ready', () => {
    it('plunges as ever, and is at rest inside the photograph in well under a second', () => {
        const { t, seconds, steps } = fly(museumPassageRest(false))
        expect(seconds).toBeLessThan(0.9)
        expect(t).toBeGreaterThan(0.6)
        expect(t).toBeLessThanOrEqual(museumPassageRest(false) + 0.01)
        expect(steps[0]).toBe(1)
        // Braked, never faster again.
        steps.forEach((pace, index) => expect(pace).toBeLessThanOrEqual(steps[index - 1] ?? 1))
    })

    it('all but stands still from then on, however long the room takes', () => {
        const rest = museumPassageRest(false)
        let { t } = fly(rest)
        const from = t
        for (let frame = 0; frame < 300; frame += 1) t += 1 / 60 / 1.083 * museumPassagePace(t, rest)
        expect(t).toBeGreaterThan(from)
        // Five seconds: not even a tenth of the way.
        expect(t - from).toBeLessThan(0.1)
    })

    it('lets a figure seen from behind walk in first', () => {
        expect(museumPassageRest(true)).toBeGreaterThan(0.9)
        expect(fly(museumPassageRest(true)).seconds).toBeLessThan(1.3)
    })
})
