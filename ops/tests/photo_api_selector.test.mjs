import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import vm from 'node:vm'

const source = readFileSync(process.env.PHOTO_API_SELECTOR ?? new URL('../photo_api_selector.js', import.meta.url), 'utf8')
const snapshotMarker = /\bsnapshot\s*=\s*null\b/
const signingKey = 'test-key'
const albumKey = slug => crypto.createHash('sha256').update(slug).digest('hex').slice(0, 8)
const albumPools = pools => Object.entries(pools).map(([slug, pool]) => albumKey(slug) + pool).join(' ')
// Tier order: jpeg/3840 (base counts), jpeg/2560, jpeg/5120, webp/640, webp/960, webp/1440, webp/1920.
const albums = {
    dunes: 'dunes-version,1,0,,0,0,0,0,0',
    cliffs: 'cliffs-version,2,1,,0,,1,0,0',
    epic: 'epic-version,250,205,240:205,200:150,240:205,220:202,201:200,120:90',
}
const globalPool = 'global-version,253,206,243:206,200:150,243:206,221:202,201:200,120:90'

function run(code, uri, querystring, { random = 0, method = 'GET' } = {}) {
    const context = {
        require: () => crypto,
        Buffer,
        Date: { now: () => 1000 },
        Math: { random: () => random, floor: Math.floor, ceil: Math.ceil },
    }
    vm.runInNewContext(code, context)
    return context.handler({
        request: { uri, querystring, method, headers: { range: { value: 'bytes=1-2' } } },
    })
}

function withSnapshot(payload, selector = source) {
    return selector.replace(snapshotMarker, () => `snapshot=${JSON.stringify(payload)}`)
}

function select(uri, querystring = {}, { random = 0, expires = 2000, method = 'GET', global = globalPool, pools = albums } = {}) {
    const payload = { albums: albumPools(pools), signingKey, expires }
    if (global !== null) payload.global = global
    return run(withSnapshot(payload), uri, querystring, { random, method })
}

const route = '/v1/photos/random'
const listRoute = '/v1/photos'
const featured = { value: 'true' }
const preview = { value: 'webp' }
const width = value => ({ value })

test('picks by photo count, resolves featured pools and keeps the album fallback local', () => {
    const pools = { cliffs: 'cliffs-version,2,1', dunes: 'dunes-version,1,0' }
    const pick = (query, random = 0) => select(route, query, { random, pools })
    assert.equal(pick({}, 0.6).uri, '/catalog/cliffs-version/jpeg/3840/all/1.json')
    assert.equal(pick({}, 0.8).uri, '/catalog/dunes-version/jpeg/3840/all/0.json')
    assert.equal(pick({ featured }).uri, '/catalog/cliffs-version/jpeg/3840/featured/0.json')
    assert.equal(pick({ album: { value: 'dunes' } }).uri, '/catalog/dunes-version/jpeg/3840/all/0.json')
    assert.equal(pick({ album: { value: 'dunes' }, featured }).uri, '/catalog/dunes-version/jpeg/3840/fallback/0.json')
})

test('lists paginated photo pools for global, featured, album and album fallback queries', () => {
    assert.equal(select(listRoute).uri, '/catalog/global-version/jpeg/3840/all/page-0.json')
    assert.equal(select(listRoute, { cursor: { value: '1' } }).uri, '/catalog/global-version/jpeg/3840/all/page-1.json')
    assert.equal(select(listRoute, { featured }).uri, '/catalog/global-version/jpeg/3840/featured/page-0.json')
    assert.equal(select(listRoute, { featured, cursor: { value: '1' } }).uri, '/catalog/global-version/jpeg/3840/featured/page-1.json')
    assert.equal(select(listRoute, { album: { value: 'cliffs' } }).uri, '/catalog/cliffs-version/jpeg/3840/all/page-0.json')
    assert.equal(select(listRoute, { album: { value: 'cliffs' }, featured }).uri, '/catalog/cliffs-version/jpeg/3840/featured/page-0.json')
    assert.equal(select(listRoute, { album: { value: 'dunes' }, featured }).uri, '/catalog/dunes-version/jpeg/3840/fallback/page-0.json')
    assert.equal(select(listRoute, { album: { value: 'epic' }, cursor: { value: '1' } }).uri, '/catalog/epic-version/jpeg/3840/all/page-1.json')
})

test('maps every supported query to exactly one JPEG or WebP tier', () => {
    const expectations = [
        [{}, 'jpeg/3840'],
        [{ width: width('2560') }, 'jpeg/2560'],
        [{ width: width('3840') }, 'jpeg/3840'],
        [{ width: width('5120') }, 'jpeg/5120'],
        [{ preview }, 'webp/960'],
        [{ preview, width: width('640') }, 'webp/640'],
        [{ preview, width: width('960') }, 'webp/960'],
        [{ preview, width: width('1440') }, 'webp/1440'],
        [{ preview, width: width('1920') }, 'webp/1920'],
    ]
    for (const [query, tier] of expectations) {
        assert.equal(select(listRoute, { ...query, album: { value: 'epic' } }).uri, `/catalog/epic-version/${tier}/all/page-0.json`)
        assert.equal(select(route, { ...query, album: { value: 'epic' } }).uri, `/catalog/epic-version/${tier}/all/0.json`)
    }
})

test('rejects width and preview combinations outside the contract', () => {
    const invalid = [
        { width: width('640') },
        { width: width('1920') },
        { width: width('1280') },
        { width: width('03840') },
        { width: width('') },
        { preview, width: width('3840') },
        { preview, width: width('2560') },
        { preview, width: width('0640') },
        { preview: { value: 'jpeg' } },
        { preview: { value: 'jpeg' }, width: width('3840') },
        { preview: { value: '' } },
        { preview, width: { ...width('640'), multiValue: [width('640'), width('1440')] } },
        { width: { ...width('2560'), multiValue: [width('2560'), width('5120')] } },
        { preview: { value: 'webp', multiValue: [preview, preview] } },
    ]
    for (const query of invalid) {
        assert.equal(select(route, query).statusCode, 400, JSON.stringify(query))
        assert.equal(select(listRoute, query).statusCode, 400, JSON.stringify(query))
    }
})

test('uses the counts of the requested tier and never falls back to another tier', () => {
    const cliffs = { value: 'cliffs' }
    const cursor = { value: '1' }
    // Random picks skip albums that have nothing at the requested width.
    assert.equal(select(route, { width: width('5120') }).uri, '/catalog/epic-version/jpeg/5120/all/0.json')
    assert.equal(select(route, { width: width('2560') }, { random: 0.999 }).uri, '/catalog/epic-version/jpeg/2560/all/239.json')
    assert.equal(select(route, { featured, preview }).uri, '/catalog/epic-version/webp/960/featured/0.json')
    assert.equal(select(route, { album: cliffs, featured, preview }).uri, '/catalog/cliffs-version/webp/960/fallback/0.json')
    assert.equal(select(route, { album: cliffs, featured, preview, width: width('640') }).uri, '/catalog/cliffs-version/webp/640/featured/0.json')
    assert.equal(select(route, { album: { value: 'dunes' }, width: width('2560') }).uri, '/catalog/dunes-version/jpeg/2560/all/0.json')
    assert.equal(select(route, { album: { value: 'dunes' }, width: width('5120') }).statusCode, 404)
    assert.equal(select(route, { album: { value: 'dunes' }, preview }).statusCode, 404)
    assert.equal(select(listRoute, { album: cliffs, preview, width: width('1920') }).statusCode, 404)
    assert.equal(select(listRoute, { album: cliffs, featured, preview }).uri, '/catalog/cliffs-version/webp/960/fallback/page-0.json')
    assert.equal(select(listRoute, { album: cliffs, preview, cursor }).statusCode, 400)
    assert.equal(select(listRoute, { preview, cursor, width: width('1440') }).uri, '/catalog/global-version/webp/1440/all/page-1.json')
    assert.equal(select(listRoute, { featured, preview, cursor, width: width('1440') }).statusCode, 400)
    assert.equal(select(listRoute, { featured, width: width('2560'), cursor }).uri, '/catalog/global-version/jpeg/2560/featured/page-1.json')
    assert.equal(select(listRoute, { width: width('2560') }, { global: 'g,5,1,0' }).statusCode, 404)
    assert.equal(select(listRoute, { featured, preview }, { global: 'g,5,1,,,,1' }).statusCode, 404)
    assert.equal(select(route, { width: width('5120') }, { pools: { dunes: 'dunes-version,1,0,,0' } }).statusCode, 404)
    const list = select(listRoute, { featured, preview, cursor }, { method: 'HEAD' })
    assert.equal(list.uri, '/catalog/global-version/webp/960/featured/page-1.json')
    assert.deepEqual(Object.keys(list.querystring), [])
})

test('rejects unknown or duplicate parameters, invalid cursors, unknown albums and direct origin paths', () => {
    assert.equal(select(route, { featured: { value: '1' } }).statusCode, 400)
    assert.equal(select(route, { limit: { value: '10' } }).statusCode, 400)
    assert.equal(select(route, { cursor: { value: '0' } }).statusCode, 400)
    assert.equal(select(route, { album: { value: 'dunes', multiValue: [{ value: 'dunes' }, { value: 'cliffs' }] } }).statusCode, 400)
    assert.equal(select(route, { album: { value: 'constructor' } }).statusCode, 404)
    assert.equal(select(route, { album: { value: 'Dunes' } }).statusCode, 400)
    assert.equal(select(listRoute, { cursor: { value: '01' } }).statusCode, 400)
    assert.equal(select(listRoute, { cursor: { value: '-1' } }).statusCode, 400)
    assert.equal(select(listRoute, { cursor: { value: '2' } }).statusCode, 400)
    assert.equal(select(listRoute, { album: { value: 'cliffs' }, cursor: { value: '1' } }).statusCode, 400)
    assert.equal(select(listRoute, { album: { value: 'missing' } }).statusCode, 404)
    assert.equal(select(listRoute, {}, { global: null }).statusCode, 404)
    assert.equal(select(listRoute, { featured }, { global: 'g,5,0' }).statusCode, 404)
    assert.equal(select(route, {}, { pools: {} }).statusCode, 404)
    assert.equal(select('/catalog/cliffs-version/jpeg/3840/all/0.json').statusCode, 404)
    assert.equal(select(route, {}, { method: 'POST' }).statusCode, 405)
    assert.equal(select(route, {}, { expires: 1000 }).statusCode, 503)
})

function imageRoute(key) {
    const token = Buffer.from(key).toString('base64url')
    const signature = crypto.createHmac('sha256', signingKey).update(token).digest('hex')
    return `/v1/images/${signature}/${token}`
}

test('verifies the signed image path and serves only versioned derivatives', () => {
    const albumId = 'bf4c8aae-c8d1-43ad-8b3d-a163fc06b4c8'
    const mediaId = 'a'.repeat(24)
    const webp = `albums/${albumId}/preview/v3/${mediaId}-w960.webp`
    const request = select(imageRoute(webp), {}, { method: 'HEAD' })
    assert.equal(request.uri, `/${webp}`)
    assert.equal(request.headers.range, undefined)
    assert.equal(select(imageRoute(webp) + 'a').statusCode, 404)
    assert.equal(select(imageRoute(webp), { cache: { value: 'bust' } }).statusCode, 404)
    for (const derivative of [
        `albums/${albumId}/wallpaper/v1/${mediaId}-w2560.jpg`,
        `albums/${albumId}/wallpaper/v1/${mediaId}-w3840.jpg`,
        `albums/${albumId}/wallpaper/v1/${mediaId}-w5120.jpg`,
        `albums/legacy.trip_2024/preview/v3/${mediaId}-w640.webp`,
        `albums/${albumId}/preview/v3/${mediaId}-w1920.webp`,
    ]) {
        assert.equal(select(imageRoute(derivative)).uri, `/${derivative}`)
    }
    for (const rejected of [
        // Signed original-file URLs from earlier catalogs.
        'albums/dunes/original/Blue sky.jpg',
        `albums/${albumId}/IMG_0001.jpg`,
        `albums/${albumId}/original/photo.png`,
        // Near misses on the derivative contract.
        `albums/${albumId}/preview/v3/${mediaId}-w1280.webp`,
        `albums/${albumId}/preview/v2/${mediaId}-w960.webp`,
        `albums/${albumId}/preview/v3/${mediaId}-w960.jpg`,
        `albums/${albumId}/wallpaper/v1/${mediaId}-w1920.jpg`,
        `albums/${albumId}/wallpaper/v2/${mediaId}-w3840.jpg`,
        `albums/${albumId}/wallpaper/v1/${mediaId}-w3840.jpeg`,
        `albums/${albumId}/wallpaper/v1/${'A'.repeat(24)}-w3840.jpg`,
        `albums/${albumId}/wallpaper/v1/${mediaId.slice(1)}-w3840.jpg`,
        `albums/${albumId}/wallpaper/v1/${mediaId}-w3840.jpg/`,
        `albums/${albumId}/extra/wallpaper/v1/${mediaId}-w3840.jpg`,
        `albums/../wallpaper/v1/${mediaId}-w3840.jpg`,
        `albums//preview/v3/${mediaId}-w960.webp`,
        `protected/${albumId}/preview/v3/${mediaId}-w960.webp`,
        `/albums/${albumId}/preview/v3/${mediaId}-w960.webp`,
        `albums/${albumId}/preview/v3/${mediaId}-w960.webp\n`,
    ]) {
        assert.equal(select(imageRoute(rejected)).statusCode, 404, rejected)
    }
})

test('the minified selector fits twice the current public albums with headroom', async (t) => {
    let esbuild
    try {
        esbuild = createRequire(import.meta.url)('esbuild')
    } catch {
        t.skip('esbuild is not installed')
        return
    }
    // Mirrors build_photo_api_publisher.sh.
    const minified = esbuild.transformSync(source.replace('const snapshot = null;', 'const snapshot = __PHOTO_API_SNAPSHOT__;'),
        { minify: true, target: 'es2015', legalComments: 'none' }).code.replace('__PHOTO_API_SNAPSHOT__', 'null')
    const pools = {}
    for (let index = 0; index < 176; index++) {
        // Realistic counts with a partial 5120 tier on a third of the albums.
        const all = 10 + (index * 37) % 230
        const featuredCount = index % 4 ? (index * 7) % 40 : 0
        const partial = index % 3 ? '' : `,,${all - 3}:${Math.max(0, featuredCount - 1)}`
        pools[`album-slug-number-${index}-${'x'.repeat(index % 20)}`] =
            `${'v'.repeat(9)}${index % 10},${all},${featuredCount}${partial}`
    }
    const payload = {
        albums: albumPools(pools),
        expires: 1800000000000,
        global: 'globalvers,7376,864,7300:860,6900:800',
        signingKey: 'a'.repeat(64),
    }
    const code = withSnapshot(payload, minified)
    assert.ok(Buffer.byteLength(code) <= 10 * 1024 - 1024, `selector is ${Buffer.byteLength(code)} bytes`)
    assert.equal(run(code, route, { album: { value: 'album-slug-number-3-xxx' }, width: width('5120') }).uri,
        '/catalog/vvvvvvvvv3/jpeg/5120/all/0.json')
    assert.equal(run(code, listRoute, { preview }).uri, '/catalog/globalvers/webp/960/all/page-0.json')
})
