import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { test } from 'node:test'
import sharp from 'sharp'
import exifr from 'exifr'
import { S3Client } from '@aws-sdk/client-s3'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'

import { PREVIEW_WIDTHS, mediaIdForKey } from './contract.mjs'
import {
    WALLPAPER_EXIF_VERSION,
    WALLPAPER_JPEG_OPTIONS,
    WALLPAPER_VERSION,
    WALLPAPER_WIDTHS,
    cameraExif,
    committedWallpaperKeys,
    generateWallpaperOutputs,
    isCompleteWallpaperState,
    orientedWidth,
    trackedWallpaperWidths,
    wallpaperKeysFor,
    wallpaperPipeline,
    wallpaperWidthsFor,
    wantsWallpapers,
} from './wallpaper.mjs'

const albumId = '22222222-2222-4222-8222-222222222222'
const rawKey = `albums/${albumId}/original/synthetic.jpg`
const SHA = 'a'.repeat(64)
const KEY_PATTERN = /^albums\/[0-9a-f-]{36}\/wallpaper\/v1\/[0-9a-f]{24}-w(2560|3840|5120)\.jpg$/

function solidJpeg(width, height, options = {}) {
    let image = sharp({ create: { width, height, channels: 3, background: '#507090' } })
    if (options.orientation) image = image.withMetadata({ orientation: options.orientation })
    if (options.exif) image = image.withExif(options.exif)
    if (options.icc) image = image.withIccProfile(options.icc)
    return image.jpeg().toBuffer()
}

test('wallpaper keys are canonical, deterministic and width-suffixed', () => {
    const mediaId = mediaIdForKey(rawKey)
    assert.deepEqual(WALLPAPER_WIDTHS, [2560, 3840, 5120])
    assert.equal(WALLPAPER_VERSION, 1)
    assert.deepEqual(wallpaperKeysFor(albumId.toUpperCase(), rawKey), {
        2560: `albums/${albumId}/wallpaper/v1/${mediaId}-w2560.jpg`,
        3840: `albums/${albumId}/wallpaper/v1/${mediaId}-w3840.jpg`,
        5120: `albums/${albumId}/wallpaper/v1/${mediaId}-w5120.jpg`,
    })
    // Legacy-prefix sources still publish under the canonical album prefix.
    const legacyKey = 'albums/legacy-trip/IMG_0001.jpg'
    for (const key of Object.values(wallpaperKeysFor(albumId, legacyKey))) {
        assert.match(key, KEY_PATTERN)
        assert.ok(key.startsWith(`albums/${albumId}/wallpaper/v1/${mediaIdForKey(legacyKey)}-w`))
    }
    assert.throws(() => wallpaperKeysFor('not-an-album', rawKey), /Invalid albumId/)
    assert.throws(() => wallpaperKeysFor(albumId, '../escape.jpg'), /Invalid media key/)
})

test('tiers are chosen by oriented width and never upscale', () => {
    assert.deepEqual(wallpaperWidthsFor(2559), [])
    assert.deepEqual(wallpaperWidthsFor(2560), [2560])
    assert.deepEqual(wallpaperWidthsFor(3839), [2560])
    assert.deepEqual(wallpaperWidthsFor(4032), [2560, 3840])
    assert.deepEqual(wallpaperWidthsFor(5120), [2560, 3840, 5120])
    assert.deepEqual(wallpaperWidthsFor(9504), [2560, 3840, 5120])
    for (const invalid of [undefined, null, 0, -1, 2560.5, 'wide']) assert.deepEqual(wallpaperWidthsFor(invalid), [])
    assert.equal(orientedWidth({ width: 6000, height: 4000, autoOrient: { width: 4000, height: 6000 } }), 4000)
    assert.equal(orientedWidth({ width: 6000, height: 4000, orientation: 6 }), 4000)
    assert.equal(orientedWidth({ width: 6000, height: 4000, orientation: 3 }), 6000)
    assert.equal(wantsWallpapers({ visibility: 'public' }), true)
    for (const visibility of ['private', 'unlisted', undefined]) assert.equal(wantsWallpapers({ visibility }), false)
})

test('encoding auto-orients, embeds only sRGB ICC and camera settings, strips other metadata and uses q92 progressive mozjpeg', async () => {
    // Stored 4200x3000 with orientation 6 is a 3000-wide portrait: only 2560 fits.
    const source = await solidJpeg(4200, 3000, {
        orientation: 6,
        icc: 'p3',
        exif: {
            IFD0: { Make: 'SyntheticCam', Model: 'Model X', Copyright: 'someone', Artist: 'Owner Name', Software: 'Editor 9' },
            IFD2: {
                BodySerialNumber: 'SERIAL-123456', ExposureTime: '1/125', FNumber: '63/10', ISOSpeedRatings: '100',
                FocalLength: '12/1', LensModel: 'RF-S 10-18mm', DateTimeOriginal: '2026:01:02 03:04:05',
            },
        },
    })
    const input = await sharp(source).metadata()
    assert.ok(input.exif && input.icc)
    const skipped = []
    const outputs = await generateWallpaperOutputs(source, { maxOutputBytes: 20 * 1024 * 1024, onSkippedTier: width => skipped.push(width) })
    assert.deepEqual(Object.keys(outputs), ['2560'])
    assert.deepEqual(skipped, [])
    const output = outputs['2560']
    const metadata = await sharp(output.bytes).metadata()
    assert.equal(metadata.format, 'jpeg')
    assert.equal(metadata.width, 2560)
    assert.equal(output.height, Math.round(2560 * 4200 / 3000))
    assert.equal(metadata.height, output.height)
    assert.equal(metadata.space, 'srgb')
    assert.equal(metadata.isProgressive, true)
    assert.ok(metadata.exif, 'camera settings EXIF is embedded')
    const tags = await exifr.parse(output.bytes, { tiff: true, exif: true, gps: true, xmp: true, iptc: true, translateValues: false })
    assert.equal(tags.Make, 'SyntheticCam')
    assert.equal(tags.Model, 'Model X')
    assert.equal(tags.LensModel, 'RF-S 10-18mm')
    assert.equal(tags.ExposureTime, 0.008)
    assert.equal(tags.FNumber, 6.3)
    assert.equal(tags.ISO, 100)
    assert.equal(tags.FocalLength, 12)
    for (const absent of ['Copyright', 'Artist', 'Software', 'BodySerialNumber', 'DateTimeOriginal', 'latitude', 'GPSLatitude']) {
        assert.equal(tags[absent], undefined, absent)
    }
    assert.equal(metadata.xmp, undefined)
    assert.equal(metadata.iptc, undefined)
    // Pixels are already rotated, so any written orientation is the identity.
    assert.ok([undefined, 1].includes(metadata.orientation))
    assert.ok(metadata.icc, 'sRGB ICC profile is embedded')
    // The ICC description is a UTF-16 "sRGB" and the profile is sharp's own sRGB.
    assert.ok(metadata.icc.includes(Buffer.from('\u0000s\u0000R\u0000G\u0000B', 'latin1')))
    const srgb = (await sharp(await sharp({ create: { width: 1, height: 1, channels: 3, background: '#000' } })
        .withIccProfile('srgb').jpeg().toBuffer()).metadata()).icc
    assert.ok(metadata.icc.equals(srgb))
    assert.ok(!metadata.icc.equals(input.icc))
    assert.equal(output.bytes.includes(Buffer.from('SERIAL-123456')), false)
    for (const secret of ['someone', 'Owner Name', 'Editor 9', '2026:01:02']) assert.equal(output.bytes.includes(Buffer.from(secret)), false, secret)
    // The encoder settings are exactly the contract: q92, mozjpeg, progressive.
    assert.deepEqual({ ...WALLPAPER_JPEG_OPTIONS }, { quality: 92, mozjpeg: true, progressive: true })
    const reference = await sharp(source).rotate().toColourspace('srgb').resize({ width: 2560, kernel: 'lanczos3' })
        .withIccProfile('srgb').withExif(await cameraExif(source)).jpeg({ quality: 92, mozjpeg: true, progressive: true }).toBuffer()
    assert.ok(reference.equals(output.bytes))
    assert.ok(!(await wallpaperPipeline(source, 2560).toBuffer()).equals(
        await sharp(source).rotate().resize({ width: 2560 }).jpeg({ quality: 80 }).toBuffer(),
    ))
})

test('camera EXIF keeps only shooting settings as reduced rationals', async () => {
    assert.equal(WALLPAPER_EXIF_VERSION, 1)
    assert.equal(await cameraExif(await solidJpeg(64, 64)), null)
    assert.equal(await cameraExif(Buffer.from('not an image')), null)
    const settings = await cameraExif(await solidJpeg(64, 64, { exif: {
        IFD0: { Make: '  Canon ', Model: 'Canon EOS R7', Artist: 'Owner Name' },
        IFD2: { ExposureTime: '1/250', FNumber: '28/10', ISOSpeedRatings: '6400', FocalLength: '50/1', BodySerialNumber: 'SERIAL-1' },
    } }))
    assert.deepEqual(settings, {
        IFD0: { Make: 'Canon', Model: 'Canon EOS R7' },
        IFD2: { ExposureTime: '1/250', FNumber: '14/5', ISOSpeedRatings: '6400', FocalLength: '50/1' },
    })
    // Long exposures are kept; blank or oversized text and nonsense values are dropped.
    const odd = await cameraExif(await solidJpeg(64, 64, { exif: {
        IFD0: { Make: '   ', Model: 'X'.repeat(80) },
        IFD2: { ExposureTime: '30/1', FNumber: '0/1', ISOSpeedRatings: '0' },
    } }))
    assert.deepEqual(odd, { IFD2: { ExposureTime: '30/1' } })
})

test('camera EXIF keeps the exact shutter speed, aperture and focal length', async () => {
    // A fixed 1/10000 grid turned 1/320 into 31/10000, shown as 1/323.
    const cases = [
        ['1/320', '1/320'], ['1/640', '1/640'], ['1/8000', '1/8000'], ['1/4000', '1/4000'],
        ['1/3', '1/3'], ['1/121', '1/121'], ['1/3448', '1/3448'], ['10/3200', '1/320'],
        ['13/10', '13/10'], ['30/1', '30/1'], ['1/60', '1/60'],
    ]
    for (const [stored, expected] of cases) {
        const settings = await cameraExif(await solidJpeg(64, 64, { exif: {
            IFD2: { ExposureTime: stored, FNumber: '71/10', FocalLength: '686/100' },
        } }))
        assert.deepEqual(settings.IFD2, { ExposureTime: expected, FNumber: '71/10', FocalLength: '343/50' }, stored)
    }
})

test('small sources produce no tiers; oversize tiers are skipped; bad sources fail', async () => {
    assert.deepEqual(await generateWallpaperOutputs(await solidJpeg(2400, 1600), { maxOutputBytes: 1 << 24 }), {})
    const skipped = []
    const checks = []
    assert.deepEqual(await generateWallpaperOutputs(await solidJpeg(3900, 2000), {
        maxOutputBytes: 10,
        checkTime: () => checks.push(1),
        onSkippedTier: width => skipped.push(width),
    }), {})
    assert.deepEqual(skipped, [2560, 3840])
    assert.equal(checks.length, 2)
    const gif = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#000' } }).gif().toBuffer()
    await assert.rejects(generateWallpaperOutputs(gif, { maxOutputBytes: 1 << 24 }), /Unsupported source/)
})

test('complete, tracked and committed wallpaper state is validated against the exact keys', () => {
    const candidates = wallpaperKeysFor(albumId, rawKey)
    const complete = {
        sourceSha256: SHA,
        wallpaperVersion: 1,
        wallpaperExifVersion: 1,
        wallpaperSourceSha256: SHA,
        wallpaperKeys: { 2560: candidates['2560'] },
        wallpaperDimensions: { 2560: { width: 2560, height: 1707 } },
    }
    assert.equal(isCompleteWallpaperState(complete, candidates), true)
    assert.equal(isCompleteWallpaperState({ ...complete, wallpaperKeys: {}, wallpaperDimensions: {} }, candidates), true)
    for (const change of [
        { wallpaperVersion: 2 },
        { wallpaperVersion: undefined },
        { wallpaperExifVersion: undefined },
        { wallpaperExifVersion: 0 },
        { wallpaperSourceSha256: 'b'.repeat(64) },
        { sourceSha256: undefined, wallpaperSourceSha256: undefined },
        { wallpaperKeys: undefined },
        { wallpaperKeys: [] },
        { wallpaperDimensions: undefined },
        { wallpaperKeys: { 2560: `albums/${albumId}/wallpaper/v1/other-w2560.jpg` } },
        { wallpaperKeys: { 1920: candidates['2560'] }, wallpaperDimensions: { 1920: { width: 1920, height: 1 } } },
        { wallpaperDimensions: { 2560: { width: 2559, height: 1707 } } },
        { wallpaperDimensions: { 2560: { width: 2560, height: 0 } } },
        { wallpaperDimensions: {} },
    ]) assert.equal(isCompleteWallpaperState({ ...complete, ...change }, candidates), false, JSON.stringify(change))
    assert.equal(isCompleteWallpaperState(null, candidates), false)

    const tracked = trackedWallpaperWidths({
        wallpaperKeys: { 2560: candidates['2560'], 3840: 'albums/other/wallpaper/v1/x-w3840.jpg' },
        wallpaperPendingKeys: { 5120: candidates['5120'], 9999: 'nope' },
    }, candidates)
    assert.deepEqual([...tracked].sort(), ['2560', '5120'])
    assert.equal(trackedWallpaperWidths({ wallpaperKeys: [candidates['2560']] }, candidates).size, 0)
    assert.equal(trackedWallpaperWidths(null, candidates).size, 0)
    assert.deepEqual(committedWallpaperKeys({ wallpaperKeys: { 2560: candidates['2560'], 3840: 'x' } }, candidates), [candidates['2560']])
    assert.deepEqual(committedWallpaperKeys({ wallpaperKeys: 'x' }, candidates), [])
})

// ---------------------------------------------------------------------------
// The real handler against in-memory S3 and DynamoDB that evaluate the exact
// condition and update expressions the worker sends.

function conditionalFailure() {
    return Object.assign(new Error('The conditional request failed'), { name: 'ConditionalCheckFailedException' })
}

function evaluateCondition(item, expression, names = {}, values = {}) {
    if (!expression) return true
    const name = token => names[token] || token
    return expression.split(' OR ').some(alternative => alternative.trim().replace(/^\((.*)\)$/, '$1').split(' AND ').every(clause => {
        const missing = clause.trim().match(/^attribute_not_exists\((.+)\)$/)
        if (missing) return !item || !(name(missing[1]) in item)
        const equal = clause.trim().match(/^(\S+) = (:\S+)$/)
        if (equal) return Boolean(item) && isDeepStrictEqual(item[name(equal[1])], values[equal[2]])
        throw new Error(`Unsupported synthetic condition ${clause}`)
    }))
}

function applyUpdate(item, expression, names = {}, values = {}) {
    const name = token => names[token] || token
    const [setPart, removePart] = expression.split(' REMOVE ')
    for (const assignment of setPart.replace(/^SET /, '').split(', ')) {
        const [target, source] = assignment.split(' = ')
        item[name(target)] = structuredClone(values[source])
    }
    for (const target of removePart ? removePart.split(', ') : []) delete item[name(target)]
}

async function fixture(t, { visibility = 'public', width = 2600, height = 1800 } = {}) {
    const env = { ...process.env }
    Object.assign(process.env, { AWS_REGION: 'us-west-2', IMAGES_BUCKET: 'synthetic-bucket', ALBUMS_TABLE: 'synthetic-albums', PREVIEW_METADATA_TABLE: 'synthetic-previews', MEDIA_MUTATION_PROTOCOL: '1' })
    t.after(() => { for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key]; Object.assign(process.env, env) })
    const objects = new Map()
    const putSource = async (w, h) => {
        objects.set(rawKey, { bytes: await solidJpeg(w, h), ContentType: 'image/jpeg', Metadata: {}, tags: [{ Key: 'visibility', Value: visibility }], ETag: `source-${w}x${h}` })
    }
    await putSource(width, height)
    const album = { albumId, status: 'active', visibility, type: 'photo', images: [{ rawKey }] }
    const rows = new Map()
    const calls = []
    const hooks = { afterPut: null }
    t.mock.method(S3Client.prototype, 'send', async command => {
        const input = command.input, type = command.constructor.name
        calls.push({ type, key: input.Key })
        if (type === 'PutObjectCommand') {
            const tags = (input.Tagging || '').split('&').filter(Boolean).map(pair => { const [Key, Value] = pair.split('='); return { Key, Value } })
            objects.set(input.Key, { bytes: Buffer.from(input.Body), ContentType: input.ContentType, Metadata: input.Metadata, CacheControl: input.CacheControl, tags, ETag: 'derived' })
            hooks.afterPut?.(input)
            return {}
        }
        if (type === 'DeleteObjectCommand') { objects.delete(input.Key); return {} }
        const object = objects.get(input.Key)
        if (!object) throw Object.assign(new Error('Missing synthetic object'), { name: 'AccessDenied' })
        if (type === 'HeadObjectCommand') return { ContentLength: object.bytes.length, ContentType: object.ContentType, Metadata: object.Metadata, ETag: object.ETag }
        if (type === 'GetObjectCommand') return { ETag: object.ETag, Body: { transformToByteArray: async () => object.bytes } }
        if (type === 'GetObjectTaggingCommand') return { TagSet: object.tags }
        if (type === 'PutObjectTaggingCommand') { object.tags = input.Tagging.TagSet; return {} }
        throw new Error(`Unexpected provider operation ${type}`)
    })
    t.mock.method(DynamoDBDocumentClient.prototype, 'send', async command => {
        const type = command.constructor.name, input = command.input
        if (input.TableName === 'synthetic-albums') {
            if (type === 'GetCommand') return { Item: structuredClone(album) }
            if (type === 'UpdateCommand') return {}
        }
        if (input.TableName === 'synthetic-previews') {
            const rowKey = `${input.Key?.albumId || input.Item?.albumId}#${input.Key?.mediaId || input.Item?.mediaId}`
            const current = rows.get(rowKey)
            if (type === 'GetCommand') return { Item: structuredClone(current) }
            if (!evaluateCondition(current, input.ConditionExpression, input.ExpressionAttributeNames, input.ExpressionAttributeValues)) throw conditionalFailure()
            if (type === 'PutCommand') { rows.set(rowKey, structuredClone(input.Item)); return {} }
            if (type === 'UpdateCommand') {
                const next = structuredClone(current || input.Key)
                applyUpdate(next, input.UpdateExpression, input.ExpressionAttributeNames, input.ExpressionAttributeValues)
                rows.set(rowKey, next)
                return {}
            }
        }
        if (type === 'BatchWriteCommand') return { UnprocessedItems: {} }
        throw new Error(`Unexpected metadata operation ${type}`)
    })
    const { handler } = await import('./index.mjs')
    const run = () => handler({ Records: [{ messageId: 'synthetic-job', body: JSON.stringify({ albumId, rawKey, previewVersion: 3 }) }] })
    const row = () => rows.get(`${albumId}#${mediaIdForKey(rawKey)}`)
    const count = (type, predicate = () => true) => calls.filter(call => call.type === type && predicate(call.key)).length
    return { run, album, objects, calls, rows, row, count, hooks, putSource, candidates: wallpaperKeysFor(albumId, rawKey) }
}

const isWallpaper = key => KEY_PATTERN.test(key || '')
const isPreview = key => /\/preview\/v3\//.test(key || '')

function tag(object) {
    return object.tags.find(item => item.Key === 'visibility')?.Value
}

test('a new public preview job writes v3 previews and wallpapers in one source read', async t => {
    const f = await fixture(t, { width: 4000, height: 2500 })
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    const row = f.row()
    assert.equal(row.status, 'ready')
    assert.equal(row.wallpaperVersion, 1)
    assert.equal(row.wallpaperSourceSha256, row.sourceSha256)
    assert.deepEqual(row.wallpaperKeys, { 2560: f.candidates['2560'], 3840: f.candidates['3840'] })
    assert.deepEqual(row.wallpaperDimensions, { 2560: { width: 2560, height: 1600 }, 3840: { width: 3840, height: 2400 } })
    assert.equal('wallpaperPendingKeys' in row, false)
    assert.equal(f.count('GetObjectCommand', key => key === rawKey), 1)
    assert.equal(f.count('PutObjectCommand', isPreview), PREVIEW_WIDTHS.length)
    assert.equal(f.count('PutObjectCommand', isWallpaper), 2)
    assert.equal(f.count('DeleteObjectCommand'), 0)
    for (const width of ['2560', '3840']) {
        const object = f.objects.get(f.candidates[width])
        assert.equal(object.ContentType, 'image/jpeg')
        assert.deepEqual({ version: object.Metadata['wallpaper-version'], sha: object.Metadata['source-sha256'] }, { version: '1', sha: row.sourceSha256 })
        assert.equal(tag(object), 'public')
        assert.equal((await sharp(object.bytes).metadata()).width, Number(width))
    }
    assert.equal(f.objects.has(f.candidates['5120']), false)

    // Duplicate delivery is a no-op: no source read and no writes.
    const before = f.calls.length
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    const after = f.calls.slice(before)
    assert.equal(after.filter(call => call.type === 'PutObjectCommand').length, 0)
    assert.equal(after.filter(call => call.type === 'GetObjectCommand' && call.key === rawKey).length, 0)
    // The ready path keeps committed wallpapers tagged like the previews.
    assert.ok(after.some(call => call.type === 'PutObjectTaggingCommand' && call.key === f.candidates['3840']))
})

test('a public source narrower than 2560 records an empty, finished wallpaper state', async t => {
    const f = await fixture(t, { width: 2400, height: 1600 })
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    const row = f.row()
    assert.deepEqual(row.wallpaperKeys, {})
    assert.deepEqual(row.wallpaperDimensions, {})
    assert.equal(row.wallpaperVersion, 1)
    assert.equal(f.count('PutObjectCommand', isWallpaper), 0)
    const reads = f.count('GetObjectCommand', key => key === rawKey)
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    assert.equal(f.count('GetObjectCommand', key => key === rawKey), reads)
})

for (const visibility of ['private', 'unlisted']) test(`${visibility} albums never generate or track wallpapers`, async t => {
    const f = await fixture(t, { visibility, width: 5200, height: 3000 })
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    const row = f.row()
    assert.equal(row.status, 'ready')
    for (const field of ['wallpaperVersion', 'wallpaperKeys', 'wallpaperDimensions', 'wallpaperSourceSha256', 'wallpaperPendingKeys']) {
        assert.equal(field in row, false, field)
    }
    assert.equal(f.count('PutObjectCommand', isWallpaper), 0)
})

test('a ready preview made public gets wallpapers only, with registration before writes', async t => {
    const f = await fixture(t, { visibility: 'private', width: 5200, height: 3000 })
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    const preview = structuredClone(f.row())
    f.album.visibility = 'public'
    let registeredBeforeWrite = true
    f.hooks.afterPut = input => {
        if (isWallpaper(input.Key)) registeredBeforeWrite &&= f.row().wallpaperPendingKeys?.['2560'] === f.candidates['2560']
    }
    const before = f.calls.length
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    const after = f.calls.slice(before)
    assert.equal(registeredBeforeWrite, true)
    assert.equal(after.filter(call => call.type === 'PutObjectCommand' && isPreview(call.key)).length, 0)
    assert.equal(after.filter(call => call.type === 'PutObjectCommand' && isWallpaper(call.key)).length, 3)
    assert.equal(after.filter(call => call.type === 'GetObjectCommand' && call.key === rawKey).length, 1)
    const row = f.row()
    for (const field of ['status', 'sourceSha256', 'dimensions', 'completedAt', 'previewKeys']) assert.deepEqual(row[field], preview[field], field)
    assert.deepEqual(row.wallpaperKeys, f.candidates)
    assert.equal(row.wallpaperDimensions['5120'].height, Math.round(5120 * 3000 / 5200))
    assert.equal(row.wallpaperSourceSha256, row.sourceSha256)
    assert.equal('wallpaperPendingKeys' in row, false)
    for (const key of Object.values(f.candidates)) assert.equal(tag(f.objects.get(key)), 'public')

    const settled = f.calls.length
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    assert.equal(f.calls.slice(settled).filter(call => call.type === 'PutObjectCommand').length, 0)
})

test('stale wallpapers from an earlier source are overwritten and unfilled tiers deleted', async t => {
    const f = await fixture(t, { width: 2600, height: 1800 })
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    // Simulate wallpapers recorded for an older, wider source at the same key.
    const stale = { bytes: Buffer.from('old'), ContentType: 'image/jpeg', Metadata: { 'wallpaper-version': '1', 'source-sha256': SHA }, tags: [{ Key: 'visibility', Value: 'public' }], ETag: 'old' }
    f.objects.set(f.candidates['2560'], structuredClone(stale))
    f.objects.set(f.candidates['3840'], structuredClone(stale))
    Object.assign(f.row(), {
        wallpaperSourceSha256: SHA,
        wallpaperKeys: { 2560: f.candidates['2560'], 3840: f.candidates['3840'] },
        wallpaperDimensions: { 2560: { width: 2560, height: 1 }, 3840: { width: 3840, height: 1 } },
    })
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    const row = f.row()
    assert.deepEqual(row.wallpaperKeys, { 2560: f.candidates['2560'] })
    assert.equal(row.wallpaperSourceSha256, row.sourceSha256)
    const rewritten = f.objects.get(f.candidates['2560'])
    assert.equal(rewritten.Metadata['source-sha256'], row.sourceSha256)
    assert.equal((await sharp(rewritten.bytes).metadata()).width, 2560)
    assert.equal(f.objects.has(f.candidates['3840']), false)
    assert.equal(f.count('DeleteObjectCommand', key => key === f.candidates['3840']), 1)
})

test('wallpaper metadata commits only while the ready preview still matches the source', async t => {
    const f = await fixture(t, { visibility: 'private', width: 2600, height: 1800 })
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    f.album.visibility = 'public'
    // A concurrent regeneration replaces the ready row after the objects are written.
    f.hooks.afterPut = input => { if (isWallpaper(input.Key)) f.row().sourceSha256 = 'c'.repeat(64) }
    assert.deepEqual(await f.run(), { batchItemFailures: [{ itemIdentifier: 'synthetic-job' }] })
    const row = f.row()
    assert.equal('wallpaperVersion' in row, false)
    // The written object stays tracked for retag and delete.
    assert.equal(row.wallpaperPendingKeys['2560'], f.candidates['2560'])
})

test('a source changed under a ready preview is surfaced and nothing is written', async t => {
    const f = await fixture(t, { visibility: 'private', width: 2600, height: 1800 })
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    f.album.visibility = 'public'
    await f.putSource(2700, 1800)
    const before = f.calls.length
    assert.deepEqual(await f.run(), { batchItemFailures: [{ itemIdentifier: 'synthetic-job' }] })
    assert.equal(f.calls.slice(before).filter(call => call.type === 'PutObjectCommand').length, 0)
    assert.equal(f.row().status, 'ready')
    assert.equal('wallpaperVersion' in f.row(), false)
})

test('an album made private while encoding writes no wallpapers', async t => {
    const f = await fixture(t, { visibility: 'private', width: 2600, height: 1800 })
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    f.album.visibility = 'public'
    const originalGet = f.objects.get(rawKey)
    let flipped = false
    f.objects.set(rawKey, new Proxy(originalGet, {
        get(target, property) {
            if (property === 'bytes' && !flipped) { flipped = true; f.album.visibility = 'private' }
            return target[property]
        },
    }))
    const before = f.calls.length
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    assert.equal(f.calls.slice(before).filter(call => call.type === 'PutObjectCommand').length, 0)
    assert.equal('wallpaperVersion' in f.row(), false)
})

test('a preview regenerated for a now-private album keeps earlier wallpapers tracked', async t => {
    const f = await fixture(t, { width: 2600, height: 1800 })
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    f.album.visibility = 'private'
    // Force a full regeneration by corrupting the ready row's preview evidence.
    delete f.row().dimensions
    assert.deepEqual(await f.run(), { batchItemFailures: [] })
    const row = f.row()
    assert.equal(row.status, 'ready')
    assert.deepEqual(row.wallpaperPendingKeys, f.candidates)
    assert.equal('wallpaperVersion' in row, false)
    assert.equal(tag(f.objects.get(f.candidates['2560'])), 'private')
})
