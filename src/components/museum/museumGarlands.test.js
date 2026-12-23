import { expect, it } from 'vitest'
import { compose, hangGarlands, hangSwags } from './museumGarlands'

it('hangs every season\'s greenery without a gap or a stray vertex', () => {
    const places = { swag: [], knot: [], arch: [compose([0, 0, 0])], wreath: [compose([0, 5, 0])] }
    hangSwags(places, [4, 5.8, 2], [4, 0, -9], -Math.PI / 2)
    expect(places.knot).toHaveLength(places.swag.length + 1)
    for (const look of ['festive', 'winter', 'autumn', 'spring', 'summer']) {
        const { green, trim, glow } = hangGarlands(look, places)
        for (const { geometry, show } of [green, trim]) {
            const plain = geometry.drawRange.count
            show({ x: 4, z: 0 })
            expect(geometry.drawRange.count).toBeGreaterThan(plain)
            show({ x: 4, z: 60 })
            expect(geometry.drawRange.count).toBe(plain)
            expect(geometry.getAttribute('position').count).toBeGreaterThan(100)
            expect(geometry.getAttribute('position').array.every(Number.isFinite)).toBe(true)
        }
        expect(glow.getAttribute('position').count > 0).toBe(look === 'festive')
    }
})
