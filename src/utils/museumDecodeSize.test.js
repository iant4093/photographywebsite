import { describe, expect, it } from 'vitest'
import { museumDecodeSize } from './museumDecodeSize'

describe('museumDecodeSize', () => {
    it('fits a print inside the long edge, keeping its shape', () => {
        expect([museumDecodeSize(4000, 3000, 960, { fit: true }), museumDecodeSize(2000, 3000, 960, { fit: true })]).toEqual([
            { width: 960, height: 720, resized: true },
            { width: 640, height: 960, resized: true },
        ])
    })

    it('leaves a print that already fits alone', () => {
        expect(museumDecodeSize(800, 600, 960, { fit: true })).toEqual({ width: 800, height: 600, resized: false })
    })

    it('sizes a cover crop to its frame aspect as before', () => {
        expect(museumDecodeSize(1800, 1200, 960, { aspect: 1.6 })).toEqual({ width: 960, height: 600, resized: true })
    })
})
