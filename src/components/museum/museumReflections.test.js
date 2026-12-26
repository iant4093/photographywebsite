import { existsSync } from 'node:fs'
import { REVISION } from 'three'
import { expect, it } from 'vitest'
import { MUSEUM_REFLECTIONS_URL } from './museumReflections'

// The picture is laid out as this version of three lays out its own reflections
// (PMREMGenerator). After an update of three: run scripts/bake-museum-reflections.mjs,
// look at the brass, and put the new number here.
it('has reflections baked for the three in use', () => {
    expect(existsSync(`public${MUSEUM_REFLECTIONS_URL}`)).toBe(true)
    expect(REVISION).toBe('186')
})
