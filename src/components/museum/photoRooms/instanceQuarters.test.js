import { expect, it } from 'vitest'
import * as THREE from 'three'
import { instanceQuarters } from './kit'

const ring = count => Array.from({ length: count }, (_, index) => ({ position: [Math.cos(index) * 10 + 3, 0, Math.sin(index) * 10 - 12] }))

it('draws a heavy ring of shapes by quarters, so those behind the visitor can be skipped', () => {
    const heavy = new THREE.SphereGeometry(1, 40, 30)
    const items = ring(40)
    const quarters = instanceQuarters(heavy, items)
    expect(quarters).toHaveLength(4)
    expect(quarters.flat()).toHaveLength(40)
    expect(new Set(quarters.flat()).size).toBe(40)
    // Each keeps to its own side.
    for (const quarter of quarters) expect(new Set(quarter.map(({ position: [x, , z] }) => `${x > 3.2}${z > -12.2}`)).size).toBeLessThanOrEqual(2)
})

it('leaves light or few shapes as one', () => {
    const items = ring(40)
    expect(instanceQuarters(new THREE.BoxGeometry(), items)).toEqual([items])
    expect(instanceQuarters(new THREE.SphereGeometry(1, 100, 80), items.slice(0, 5))).toEqual([items.slice(0, 5)])
})
