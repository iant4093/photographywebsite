import { expect, it } from 'vitest'
import * as THREE from 'three'
import { MUSEUM_VAULT } from '../../utils/museumLayout'
import { createMuseumVaultPanelGeometry } from './museumVaultPainting'

it('bends a painted panel to the vault, just under its plaster and facing the hall', () => {
    const geometry = createMuseumVaultPanelGeometry(0.86, 0.012)
    const [position, normal] = [geometry.getAttribute('position'), geometry.getAttribute('normal')]
    const axis = new THREE.Vector3(0, -MUSEUM_VAULT.radius, 0)
    const point = new THREE.Vector3()
    const gaps = Array.from({ length: position.count }, (_, index) => {
        point.fromBufferAttribute(position, index).setZ(0)
        return MUSEUM_VAULT.radius - point.distanceTo(axis)
    })
    expect(Math.min(...gaps)).toBeCloseTo(0.012)
    expect(Math.max(...gaps)).toBeCloseTo(0.012)
    expect(normal.getY(4)).toBeLessThan(-0.9)
    geometry.computeBoundingBox()
    expect(geometry.boundingBox.max.z - geometry.boundingBox.min.z).toBeCloseTo(1)
})
