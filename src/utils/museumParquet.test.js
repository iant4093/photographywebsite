import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
    applyMuseumParquetFloor,
    createMuseumParquetUniforms,
    MUSEUM_OAK_SCAN_BOARD_JOINTS,
    MUSEUM_PARQUET,
    MUSEUM_PARQUET_KEYS,
    museumHerringboneCell,
    setMuseumParquetUniforms,
} from './museumParquet'
import {
    applyMuseumPlasterFinish,
    applyMuseumWallcoveringFinish,
    MUSEUM_SURFACE_FINISH_KEYS,
} from './museumSurfaceFinish'

const rectangle = cell => (cell.vertical
    ? [cell.origin[0], cell.origin[1], 1, MUSEUM_PARQUET.plankRatio]
    : [cell.origin[0], cell.origin[1], MUSEUM_PARQUET.plankRatio, 1])
const inside = ([x0, y0, w, h], x, y) => x >= x0 - 1e-9 && x < x0 + w - 1e-9 && y >= y0 - 1e-9 && y < y0 + h - 1e-9
const key = cell => `${cell.vertical ? 'v' : 'h'}:${cell.origin.join(',')}`

describe('museum herringbone parquet', () => {
    it('tiles the plane with whole ratio x 1 planks and no overlaps or gaps', () => {
        const ratio = MUSEUM_PARQUET.plankRatio
        const bricks = new Map()
        let seed = 7
        const random = () => {
            seed = (seed * 16807) % 2147483647
            return seed / 2147483647
        }
        const points = Array.from({ length: 1500 }, () => [(random() - 0.5) * 24, (random() - 0.5) * 24])
        points.forEach(([x, y]) => {
            const cell = museumHerringboneCell(x, y, ratio)
            expect(cell.along).toBeGreaterThanOrEqual(0)
            expect(cell.along).toBeLessThan(ratio)
            expect(cell.across).toBeGreaterThanOrEqual(0)
            expect(cell.across).toBeLessThan(1)
            const rect = rectangle(cell)
            expect(inside(rect, x, y)).toBe(true)
            // Local coordinates agree with the plank's own rectangle.
            expect(cell.vertical ? y - rect[1] : x - rect[0]).toBeCloseTo(cell.along, 9)
            expect(cell.vertical ? x - rect[0] : y - rect[1]).toBeCloseTo(cell.across, 9)
            bricks.set(key(cell), rect)
        })
        // Every point belongs to exactly one known plank.
        const overlaps = points.filter(([x, y]) => {
            const own = key(museumHerringboneCell(x, y, ratio))
            return [...bricks].some(([id, rect]) => id !== own && inside(rect, x, y))
        })
        expect(overlaps).toEqual([])
        // Both orientations appear in equal measure.
        const vertical = [...bricks.keys()].filter(id => id.startsWith('v')).length
        expect(vertical / bricks.size).toBeGreaterThan(0.4)
        expect(vertical / bricks.size).toBeLessThan(0.6)
    })

    it('samples each herringbone plank between the oak scan butt joints', () => {
        expect(MUSEUM_OAK_SCAN_BOARD_JOINTS).toHaveLength(9)
        const span = (MUSEUM_PARQUET.plankWidth * MUSEUM_PARQUET.plankRatio) / 1.7
        // The shader keeps a 2% margin each side of the joint.
        expect(span).toBeLessThan(0.96)
        expect(MUSEUM_PARQUET.borderBoardLength / 1.7).toBeLessThan(0.96)
    })

    it('keeps one stable uniform object and turns the zigzag down the longer side', () => {
        const uniforms = createMuseumParquetUniforms()
        const frame = uniforms.museumParquetFrame.value
        setMuseumParquetUniforms(uniforms, { width: 9.6, depth: 60, inset: 0.17 })
        expect(uniforms.museumParquetFrame.value).toBe(frame)
        expect(frame).toEqual([9.6, 60, 0.17, MUSEUM_PARQUET.fieldStart])
        expect(uniforms.museumParquetZone.value[3]).toBe(0)
        setMuseumParquetUniforms(uniforms, { width: 20, depth: 12.5, fieldStart: 0, stone: [1.25, 54] })
        expect(frame[3]).toBe(0)
        expect(uniforms.museumParquetZone.value).toEqual([1, 1.25, 54, 1])
    })
})

describe('museum surface shader patches', () => {
    const patch = (source, apply, ...args) => {
        const shader = { uniforms: {}, vertexShader: source.vertexShader, fragmentShader: source.fragmentShader }
        apply(shader, ...args)
        return shader
    }

    it('replaces every physical-floor chunk it depends on', () => {
        const uniforms = createMuseumParquetUniforms()
        for (const detail of [true, false]) {
            const shader = patch(THREE.ShaderLib.physical, applyMuseumParquetFloor, uniforms, { detail })
            expect(shader.uniforms.museumParquetFrame).toBe(uniforms.museumParquetFrame)
            for (const chunk of ['map_fragment', 'roughnessmap_fragment', 'normal_fragment_maps']) {
                expect(shader.fragmentShader).not.toContain(`#include <${chunk}>`)
            }
            expect(shader.fragmentShader).toContain('textureGrad(map, pqUv')
            expect(shader.fragmentShader).toContain('material.clearcoat *=')
            expect(shader.fragmentShader.includes('#define MUSEUM_SURFACE_DETAIL')).toBe(detail)
        }
        expect(MUSEUM_PARQUET_KEYS.detail()).not.toBe(MUSEUM_PARQUET_KEYS.base())
    })

    it('carries wall-covering and plaster finishes into the baked emissive term', () => {
        const wall = patch(THREE.ShaderLib.physical, applyMuseumWallcoveringFinish, { detail: true })
        expect(wall.fragmentShader).toContain('msFinish = batch')
        expect(wall.fragmentShader).toContain('totalEmissiveRadiance *= msFinish')
        const plaster = patch(THREE.ShaderLib.standard, applyMuseumPlasterFinish, { detail: false })
        expect(plaster.fragmentShader).toContain('float msFinish = 1.0')
        expect(plaster.fragmentShader).toContain('totalEmissiveRadiance *= msFinish')
        expect(plaster.fragmentShader).not.toContain('#define MUSEUM_SURFACE_DETAIL')
        expect(MUSEUM_SURFACE_FINISH_KEYS.wallcovering.detail()).not.toBe(MUSEUM_SURFACE_FINISH_KEYS.plaster.detail())
    })

    it('compiles as GLSL structure: balanced braces and preprocessor blocks', () => {
        const shader = patch(THREE.ShaderLib.physical, applyMuseumParquetFloor, createMuseumParquetUniforms(), { detail: true })
        const source = shader.fragmentShader
        expect(source.split('{').length).toBe(source.split('}').length)
        const opens = (source.match(/^\s*#if/gm) || []).length
        const closes = (source.match(/^\s*#endif/gm) || []).length
        expect(opens).toBe(closes)
    })
})
