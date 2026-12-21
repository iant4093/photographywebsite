import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { SURFACE_PRESETS } from '../kit'
import { ROOM_SURFACES, detailed, roomSurfaceOptions, surface } from './roomSurfaces'
import { metal } from './DriveInRooftopParts'

describe('room surfaces', () => {
    it('maps every kind to a kit preset', () => {
        expect(Object.entries(ROOM_SURFACES).filter(([, [preset]]) => !SURFACE_PRESETS[preset]).map(([kind]) => kind)).toEqual([])
    })

    it('turns a tile into a scale and a stain into the kind\'s rust or grime', () => {
        expect(roomSurfaceOptions('paint', { tile: 0.5, stain: ['#5a3420', 0.4] })[1]).toMatchObject({ scale: 12, rustColor: '#5a3420', rust: 0.4 })
        expect(roomSurfaceOptions('concrete', { stain: ['#24312e', 0.35] })[1]).toMatchObject({ grimeColor: '#24312e', grime: 0.35 })
        expect(roomSurfaceOptions('fur')[1].local).toBe(true)
        expect(roomSurfaceOptions('fur')[1]).not.toHaveProperty('stainAs')
        expect(() => roomSurfaceOptions('marble')).toThrow(/Unknown room surface/)
    })

    it('shares the kit\'s one program across kinds, physical materials and metal', () => {
        const keys = new Set([detailed('rust', { color: '#888888' }), detailed('fur', { vertexColors: true }),
            surface(new THREE.MeshPhysicalMaterial({ clearcoat: 1 }), 'paint'), metal('#8c9196', 0.35, 0.85, null)].map(material => material.customProgramCacheKey()))
        expect([...keys]).toEqual(['kit-surface'])
    })
})
