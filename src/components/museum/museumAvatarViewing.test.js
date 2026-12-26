import { expect, it } from 'vitest'
import { createMuseumViewing, MUSEUM_VIEWING, museumViewingMoment } from './museumAvatarViewing'

const START = 1766400000000

it('has each visitor do something about a picture now and then, whole, and the same on every page', () => {
    const seen = new Set()
    for (const seed of [7, 991, 123456789]) {
        let times = 0
        let last = null
        for (let wall = START; wall < START + 40 * MUSEUM_VIEWING.every; wall += 100) {
            const { act, seconds } = museumViewingMoment(seed, wall)
            expect(museumViewingMoment(seed, wall)).toMatchObject({ act, seconds })
            if (act && !last) {
                times += 1
                seen.add(act)
            }
            // It begins at the beginning and runs to the end.
            if (act) expect(seconds - (last?.seconds ?? 0)).toBeLessThan(0.11)
            else if (last) expect(last.seconds).toBeGreaterThan(MUSEUM_VIEWING.acts[last.act][1] - 0.11)
            last = act && { act, seconds }
        }
        expect(times).toBeGreaterThan(18)
        expect(times).toBeLessThan(40)
    }
    expect([...seen].sort()).toEqual(Object.keys(MUSEUM_VIEWING.acts).sort())
})

it('never comes in halfway through, goes through with it, and only points things out to somebody', () => {
    const { acts, every } = MUSEUM_VIEWING
    let wall = START
    while (museumViewingMoment(7, wall).act !== 'point' || museumViewingMoment(7, wall).seconds > 0.2) wall += 100
    const viewing = createMuseumViewing()
    expect(viewing.update(7, wall + 2000, 4, true).act).toBe(null)
    expect(viewing.update(7, wall + 2000, 60, true).act).toBe('point')
    // The friend walks off: the arm comes down when it would have.
    expect(viewing.update(7, wall + 3000, 61, false).act).toBe('point')
    expect(viewing.update(7, wall + 1000 * acts.point[1] + 200, 65, true).act).toBe(null)
    expect(createMuseumViewing().update(7, wall + 100, Infinity, false).act).toBe('tilt')
    expect(acts.tilt[1]).toBe(acts.point[1])
    expect(every).toBeGreaterThan(1000 * Math.max(...Object.values(acts).map(([, seconds]) => seconds)))
})
