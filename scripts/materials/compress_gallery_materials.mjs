// Makes the material pictures the gallery delivers from the masters that
// prepare_gallery_materials.py writes: node compress_gallery_materials.mjs <masters>
// Needs ffmpeg and cwebp. Why these qualities: README.md beside this.
import { execFileSync as run } from 'node:child_process'
import { copyFileSync, mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const masters = process.argv[2]
const delivered = 'public/assets/museum/textures'
const plain = join(mkdtempSync(join(tmpdir(), 'materials-')), 'plain.png')
const gloss = quality => ({ grey: true, options: ['-q', String(quality)] })
const relief = { options: ['-q', '88', '-sharp_yuv'] }

for (const [from, to, how] of [
    ['wood_floor_diff_1024.webp', 'wood_floor_diff_1024.webp', null],
    ['wood_floor_nor_gl_1024.jpg', 'wood_floor_nor_gl_1024.webp', relief],
    ['wood_floor_rough_1024.webp', 'wood_floor_gloss_1024.webp', gloss(75)],
    ['joinery_wood_albedo_512.webp', 'joinery_wood_albedo_512.webp', null],
    ['joinery_wood_normal_512.jpg', 'joinery_wood_normal_512.webp', relief],
    ['joinery_wood_roughness_512.jpg', 'joinery_wood_roughness_512.webp', gloss(78)],
    ['fine_plaster_normal_512.jpg', 'fine_plaster_normal_512.webp', relief],
    ['fine_plaster_roughness_512.png', 'fine_plaster_roughness_512.webp', gloss(78)],
    ['fabric_weave_normal_256.png', 'fabric_weave_normal_256.webp', { options: ['-near_lossless', '40'] }],
    ['fabric_weave_roughness_256.png', 'fabric_weave_roughness_256.webp', gloss(85)],
    ['ceramic_roughness_256.png', 'ceramic_roughness_256.webp', gloss(85)],
    ['brushed_brass_roughness_256.png', 'brushed_brass_roughness_256.webp', gloss(85)],
]) {
    const [master, file] = [join(masters, from), join(delivered, to)]
    if (how) {
        run('ffmpeg', ['-y', '-loglevel', 'error', '-i', master, ...(how.grey ? ['-vf', 'format=gray,format=rgb24'] : []), plain])
        run('cwebp', ['-quiet', ...how.options, '-m', '6', plain, '-o', file])
    } else copyFileSync(master, file)
    console.log(`${file} ${statSync(file).size}`)
}
