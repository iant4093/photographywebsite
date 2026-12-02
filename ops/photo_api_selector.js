/* global require, Buffer */
const crypto = require('crypto');
const snapshot = null; // Replaced by the catalog publisher.
const PAGE_SIZE = 200;
// Tier 0 is the default and supplies each pool's base counts.
const TIERS = ['jpeg/3840', 'jpeg/2560', 'jpeg/5120', 'webp/640', 'webp/960', 'webp/1440', 'webp/1920'];
// Only versioned public derivatives can be served. Signed original-file URLs from earlier catalogs stop here.
const IMAGE_KEY = /^albums\/[a-z0-9](?:[a-z0-9._-]{0,198}[a-z0-9])?\/(?:preview\/v3\/[a-f0-9]{24}-w(?:640|960|1440|1920)\.webp|wallpaper\/v1\/[a-f0-9]{24}-w(?:2560|3840|5120)\.jpg)$/;

function error(statusCode, code, retryAfter) {
    const headers = {
        'content-type': { value: 'application/json' },
        'cache-control': { value: 'no-store' },
        'access-control-allow-origin': { value: '*' },
    };
    if (retryAfter) headers['retry-after'] = { value: retryAfter };
    return { statusCode, headers, body: JSON.stringify({ error: code }) };
}

function parseFilter(query, allowCursor) {
    const allowed = ['album', 'featured', 'preview', 'width'];
    if (allowCursor) allowed.push('cursor');
    if (Object.keys(query).some(name => !allowed.includes(name) || query[name].multiValue)) {
        return error(400, 'invalid_parameters');
    }
    const slug = query.album && query.album.value;
    const featured = query.featured ? query.featured.value : 'false';
    const preview = query.preview && query.preview.value;
    const width = query.width ? query.width.value : query.preview ? '960' : '3840';
    const tier = TIERS.indexOf((query.preview ? 'webp/' : 'jpeg/') + width);
    const rawCursor = allowCursor && query.cursor ? query.cursor.value : '0';
    if ((query.album && (slug.length > 60 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))) ||
        !['true', 'false'].includes(featured) || (query.preview && preview !== 'webp') || tier < 0 ||
        !/^(?:0|[1-9][0-9]*)$/.test(rawCursor)) {
        return error(400, 'invalid_parameters');
    }
    return { slug: query.album ? slug : null, featured: featured === 'true', tier, page: Number(rawCursor) };
}

function catalogPath(version, pool, tier, file) {
    return '/catalog/' + version + '/' + TIERS[tier] + '/' + pool + '/' + file + '.json';
}

// A pool is "version,all,featured[,tier1..tier6]". An empty tier token reuses the base counts.
function poolCount(entry, tier, index) {
    if (!entry) return 0;
    const counts = tier && entry[2 + tier] ? entry[2 + tier].split(':') : [entry[1], entry[2]];
    return Number(counts[index] || 0);
}

function photoPath(query, isList) {
    const filter = parseFilter(query, isList);
    if (filter.statusCode) return filter;

    const tier = filter.tier;
    const index = filter.featured ? 1 : 0;
    const pool = filter.featured ? 'featured' : 'all';
    // Albums are space-separated "<first 8 hex of sha256(slug)><pool>" entries.
    const entries = snapshot.albums ? snapshot.albums.split(' ') : [];
    const albums = entries.map(entry => entry.slice(8).split(','));
    if (filter.slug !== null) {
        const key = crypto.createHash('sha256').update(filter.slug).digest('hex').slice(0, 8);
        const album = albums[entries.findIndex(entry => entry.slice(0, 8) === key)];
        const all = poolCount(album, tier, 0);
        if (!all) return error(404, 'no_photos');
        const count = filter.featured ? poolCount(album, tier, index) : all;
        return poolPath(album[0], count || all, count ? pool : 'fallback', filter, isList);
    }
    if (isList) {
        const globalPool = snapshot.global && snapshot.global.split(',');
        const count = poolCount(globalPool, tier, index);
        if (!count) return error(404, 'no_photos');
        return poolPath(globalPool[0], count, pool, filter, isList);
    }

    const count = albums.reduce((total, album) => total + poolCount(album, tier, index), 0);
    if (!count) return error(404, 'no_photos');
    let position = Math.floor(Math.random() * count);
    for (let albumIndex = 0; albumIndex < albums.length; albumIndex++) {
        const album = albums[albumIndex];
        const length = poolCount(album, tier, index);
        if (position < length) {
            return catalogPath(album[0], pool, tier, position);
        }
        position -= length;
    }
    return error(503, 'catalog_unavailable', '60');
}

function poolPath(version, count, pool, filter, isList) {
    if (!isList) return catalogPath(version, pool, filter.tier, Math.floor(Math.random() * count));
    if (filter.page >= Math.ceil(count / PAGE_SIZE)) return error(400, 'invalid_parameters');
    return catalogPath(version, pool, filter.tier, 'page-' + filter.page);
}

function imagePath(request) {
    const match = /^\/v1\/images\/([a-f0-9]{64})\/([A-Za-z0-9_-]{1,1366})$/.exec(request.uri);
    if (!match || Object.keys(request.querystring).length) return error(404, 'image_not_found');
    const signature = crypto.createHmac('sha256', snapshot.signingKey).update(match[2]).digest('hex');
    let difference = 0;
    for (let index = 0; index < signature.length; index++) {
        difference |= signature.charCodeAt(index) ^ match[1].charCodeAt(index);
    }
    if (difference) return error(404, 'image_not_found');

    const key = Buffer.from(match[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    // The pattern admits only URL-safe characters, so the key is already a canonical S3 path.
    return IMAGE_KEY.test(key) ? '/' + key : error(404, 'image_not_found');
}

// eslint-disable-next-line no-unused-vars -- CloudFront invokes the named entry point.
function handler(event) {
    const request = event.request;
    if (!['GET', 'HEAD'].includes(request.method)) return error(405, 'method_not_allowed');
    const isPick = request.uri === '/v1/photos/random';
    const isList = request.uri === '/v1/photos';
    if (!isPick && !isList && !request.uri.startsWith('/v1/images/')) return error(404, 'not_found');
    if (!snapshot || Date.now() >= snapshot.expires) return error(503, 'catalog_unavailable', '60');

    const path = isPick || isList ? photoPath(request.querystring, isList) : imagePath(request);
    if (typeof path !== 'string') return path;
    request.uri = path;
    request.querystring = {};
    delete request.headers.range;
    delete request.headers['if-none-match'];
    delete request.headers['if-modified-since'];
    return request;
}
