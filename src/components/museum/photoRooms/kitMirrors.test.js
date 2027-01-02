import * as THREE from 'three'
import { expect, it } from 'vitest'
import { mirrorFor } from './kit'

it('finds the room three needs for a reflection, by three’s own measure', () => {
    const { width, height, texture } = mirrorFor(new THREE.PMREMGenerator({}), { image: { width: 1024, height: 512 } })
    expect([width, height, texture.mapping]).toEqual([768, 1024, THREE.CubeUVReflectionMapping])
})
