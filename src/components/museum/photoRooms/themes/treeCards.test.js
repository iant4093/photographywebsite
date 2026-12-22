import { expect, it } from 'vitest'
import { firGeometry, leafyGeometry } from './treeCards'

it('builds unit trees that stand on the ground, stay in their texture and thin out with distance', () => {
    const trees = [true, false].flatMap(near => [firGeometry(5, { near }), leafyGeometry(7, { near })])
    const measured = trees.map(tree => {
        tree.computeBoundingBox()
        const uv = Array.from(tree.getAttribute('uv').array).filter((_, index) => index % 2)
        return { foot: tree.boundingBox.min.y, top: tree.boundingBox.max.y, low: Math.min(...uv), high: Math.max(...uv),
            triangles: tree.getAttribute('position').count / 3 }
    })
    expect(Math.min(...measured.map(tree => tree.foot))).toBeGreaterThan(-0.2)
    expect(Math.min(...measured.map(tree => tree.top))).toBeGreaterThan(0.95)
    expect(Math.max(...measured.map(tree => tree.top))).toBeLessThan(1.65)
    expect(Math.min(...measured.map(tree => tree.low))).toBeGreaterThanOrEqual(0)
    expect(Math.max(...measured.map(tree => tree.high))).toBeLessThanOrEqual(1)
    expect(Math.max(...measured.map(tree => tree.triangles))).toBeLessThan(2_600)
    expect(measured[2].triangles).toBeLessThan(measured[0].triangles / 3)
    expect(measured[3].triangles).toBeLessThan(measured[1].triangles / 1.5)
})
