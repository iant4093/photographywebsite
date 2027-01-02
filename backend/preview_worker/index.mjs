import { withMediaLease } from './media-lease.mjs'
import { boundedClient, checkWorkerTime, hasWorkerTime, runWorkerJob, withWorkerBudget, workerClientConfig } from './runtime-budget.mjs'
import { createHash } from 'node:crypto'
import exifr from 'exifr'
import sharp from 'sharp'
import {
    CopyObjectCommand,
    DeleteObjectCommand,
    DeleteObjectsCommand,
    GetObjectCommand,
    GetObjectTaggingCommand,
    HeadObjectCommand,
    ListObjectsV2Command,
    PutObjectCommand,
    PutObjectTaggingCommand,
    S3Client,
} from '@aws-sdk/client-s3'
import { CloudFrontClient } from '@aws-sdk/client-cloudfront'
import { invalidateHeroPublication } from './hero-invalidation.mjs'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
    BatchWriteCommand,
    DynamoDBDocumentClient,
    GetCommand,
    PutCommand,
    UpdateCommand,
} from '@aws-sdk/lib-dynamodb'

import {
    PREVIEW_QUALITY,
    PREVIEW_VERSION,
    PREVIEW_WIDTHS,
    PREVIOUS_PREVIEW_VERSION,
    SUPPORTED_SOURCE_TYPES,
    isCompletePreview,
    mediaIdForKey,
    parseJob,
    parsePositiveLimit,
    previousPreviewKeysFor,
    previewJobId,
    resolveManifestImage,
    ObsoletePreviewJob,
} from './contract.mjs'
import {
    EXPLORE_VERSION,
    analyzePixels,
    capturedAtFromExif,
    exposureBuckets,
    isCompleteExploreMetadata,
    lensKey,
    normalizeLens,
    temporalBuckets,
} from './explore.mjs'
import { syncExploreIndex } from './explore-index.mjs'
import {
    atPreviewStage,
    classifyPreviewObjectFailure,
    previewStageFailure,
    safePreviewFailureTelemetry,
} from './telemetry.mjs'
import { isPreviousPreviewContract, readyPreviewDescriptor, validateReadyOrMarkPending } from './workflow.mjs'
import {
    WALLPAPER_EXIF_VERSION,
    WALLPAPER_VERSION,
    committedWallpaperKeys,
    generateWallpaperOutputs,
    isCompleteWallpaperState,
    trackedWallpaperWidths,
    wallpaperKeysFor,
    wallpaperState,
    wantsWallpapers,
} from './wallpaper.mjs'
import {
    HERO_CONTENT_TYPES,
    HERO_FORMATS,
    heroAliasSources,
    buildHeroManifest,
    heroCurrentFallbackKey,
    heroCurrentKey,
    heroDerivativeKey,
    generateHeroOutput,
    mapHeroTasks,
    prepareHeroSource,
    heroPaths,
    heroWidthsFor,
    parseHeroJob,
} from './hero.mjs'

const { parse: parseExif } = exifr

const s3 = boundedClient(new S3Client(workerClientConfig))
const cloudfront = boundedClient(new CloudFrontClient(workerClientConfig))
const documentClient = boundedClient(DynamoDBDocumentClient.from(new DynamoDBClient(workerClientConfig), {
    marshallOptions: { removeUndefinedValues: true },
}))
const MAX_SOURCE_BYTES = parsePositiveLimit(process.env.MAX_PREVIEW_SOURCE_BYTES, 100 * 1024 * 1024, 250 * 1024 * 1024)
const MAX_OUTPUT_BYTES = parsePositiveLimit(process.env.MAX_PREVIEW_OUTPUT_BYTES, 20 * 1024 * 1024, 50 * 1024 * 1024)
// Match the photo upload thumbnail limit. Hero processing has its own bounds.
const MAX_PHOTO_SOURCE_PIXELS = 250_000_000
// Wallpaper JPEGs are optional during a full preview job: with less time left
// the v3 previews still commit and the Photo API publisher re-enqueues the
// photo, which then takes the wallpaper-only path.
const WALLPAPER_MIN_TIME_MS = 60_000
const WALLPAPER_CACHE_CONTROL = 'public, max-age=86400'

function requiredEnvironment(name) {
    const value = process.env[name]?.trim()
    if (!value) throw new Error(`${name} is not configured`)
    return value
}

function errorCode(error) {
    return error?.name || error?.Code || error?.code || ''
}

function isPreconditionFailure(error) {
    return errorCode(error) === 'PreconditionFailed' || error?.$metadata?.httpStatusCode === 412
}

async function albumById(albumId) {
    const response = await documentClient.send(new GetCommand({
        TableName: requiredEnvironment('ALBUMS_TABLE'),
        Key: { albumId },
        ConsistentRead: true,
    }))
    if (!response.Item) throw new ObsoletePreviewJob()
    return response.Item
}

async function previewMetadata(albumId, mediaId) {
    const response = await documentClient.send(new GetCommand({
        TableName: requiredEnvironment('PREVIEW_METADATA_TABLE'),
        Key: { albumId, mediaId },
        ConsistentRead: true,
    }))
    return response.Item || null
}

async function readObjectBounded(key, maximumBytes) {
    const bucket = requiredEnvironment('IMAGES_BUCKET')
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
    const length = Number(head.ContentLength)
    if (!Number.isSafeInteger(length) || length < 1 || length > maximumBytes) {
        throw new Error('Media object size is outside the processing limit')
    }
    const getRequest = { Bucket: bucket, Key: key }
    if (head.VersionId && head.VersionId !== 'null') getRequest.VersionId = head.VersionId
    const response = await s3.send(new GetObjectCommand(getRequest))
    const bytes = Buffer.from(await response.Body.transformToByteArray())
    if (bytes.length !== length || bytes.length > maximumBytes || (head.ETag && response.ETag !== head.ETag)) {
        throw new Error('Media object changed while being read')
    }
    return { bytes, head }
}

async function generateOutputs(sourceBytes) {
    const source = sharp(sourceBytes, { failOn: 'warning', limitInputPixels: MAX_PHOTO_SOURCE_PIXELS }).rotate()
    const metadata = await source.metadata()
    if (!SUPPORTED_SOURCE_TYPES.has(`image/${metadata.format}`)) throw new Error('Unsupported source image type')
    if (!metadata.width || metadata.width < Math.max(...PREVIEW_WIDTHS)) {
        throw new Error('Source is too small for the no-upscale preview contract')
    }

    const outputs = {}
    for (const width of PREVIEW_WIDTHS) {
        const bytes = await sharp(sourceBytes, { failOn: 'warning', limitInputPixels: MAX_PHOTO_SOURCE_PIXELS })
            .rotate()
            .toColourspace('srgb')
            .resize({ width, withoutEnlargement: true })
            .webp({ quality: PREVIEW_QUALITY })
            .toBuffer()
        if (bytes.length < 1 || bytes.length > MAX_OUTPUT_BYTES) throw new Error('Generated preview size is invalid')
        const outputMetadata = await sharp(bytes, { failOn: 'error' }).metadata()
        if (outputMetadata.format !== 'webp' || outputMetadata.width !== width || !outputMetadata.height) {
            throw new Error('Generated preview failed validation')
        }
        outputs[String(width)] = { bytes, width, height: outputMetadata.height }
    }
    return outputs
}

async function extractExploreMetadata(imageBytes, image) {
    const { data, info } = await sharp(imageBytes, { failOn: 'warning', limitInputPixels: MAX_PHOTO_SOURCE_PIXELS })
        .rotate()
        .toColourspace('srgb')
        .resize({ width: 64, height: 64, fit: 'inside', withoutEnlargement: true })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
    const colors = analyzePixels(data, info.channels)
    const lens = normalizeLens(image?.exif?.lens)
    let capturedAt = ''
    try {
        const exif = await parseExif(imageBytes, {
            pick: ['DateTimeOriginal', 'CreateDate'],
            translateValues: false,
            reviveValues: false,
            mergeOutput: true,
            silentErrors: true,
        })
        capturedAt = capturedAtFromExif(exif)
    } catch {
        // Temporal metadata is optional. A processed, undated photo remains
        // complete but is intentionally omitted from time and season facets.
    }
    return {
        exploreVersion: EXPLORE_VERSION,
        ...colors,
        lens,
        lensKey: lensKey(lens),
        exposureBuckets: exposureBuckets(image?.exif),
        ...temporalBuckets(capturedAt),
    }
}

function generateWallpapers(sourceBytes) {
    return generateWallpaperOutputs(sourceBytes, {
        limitInputPixels: MAX_PHOTO_SOURCE_PIXELS,
        maxOutputBytes: MAX_OUTPUT_BYTES,
        checkTime: checkWorkerTime,
        onSkippedTier: (width) => console.log(JSON.stringify({ event: 'wallpaper_tier_skipped', width, reason: 'output_too_large' })),
    })
}

async function processHeroJob(jobValue) {
    const job = parseHeroJob(jobValue)
    const { bytes: sourceBytes, head } = await readObjectBounded(job.sourceKey, MAX_SOURCE_BYTES)
    const sourceEtag = String(head.ETag || '').replaceAll('"', '').toLowerCase()
    if (sourceEtag !== job.version) return { status: 'superseded', manifest: null }
    const source = await prepareHeroSource(sourceBytes, head.ContentType)
    const sourceWidth = source.raw.width
    const sourceHeight = source.raw.height
    const tasks = heroWidthsFor(sourceWidth).flatMap((width) => HERO_FORMATS.map((format) => ({ width, format })))
    const outputs = await mapHeroTasks(tasks, async ({ width, format }) => {
        const output = await generateHeroOutput(source, width, format, MAX_OUTPUT_BYTES)
        const key = heroDerivativeKey(job.version, width, format, job.heroType)
        await s3.send(new PutObjectCommand({
            Bucket: requiredEnvironment('IMAGES_BUCKET'),
            Key: key,
            Body: output.bytes,
            ContentType: HERO_CONTENT_TYPES[format],
            CacheControl: 'public, max-age=31536000, immutable',
            ServerSideEncryption: 'AES256',
            Tagging: 'visibility=public',
            Metadata: {
                'hero-version': job.version,
                'hero-type': job.heroType,
                'hero-width': String(width),
                generator: 'responsive-hero-v1',
            },
        }))
        return { width: output.width, height: output.height, format, key }
    })
    const manifest = buildHeroManifest({
        version: job.version,
        sourceWidth,
        sourceHeight,
        outputs,
        heroType: job.heroType,
    })
    const latest = await s3.send(new HeadObjectCommand({
        Bucket: requiredEnvironment('IMAGES_BUCKET'),
        Key: job.sourceKey,
    }))
    if (String(latest.ETag || '').replaceAll('"', '').toLowerCase() !== job.version) {
        await deleteHeroVersion(job.version, job.heroType)
        return { status: 'superseded', manifest: null }
    }
    await publishHero(job, manifest, head.ContentType || 'application/octet-stream')
    return { status: 'completed', manifest }
}

async function currentHeroManifest(heroType) {
    const paths = heroPaths(heroType)
    try {
        const { bytes } = await readObjectBounded(paths.manifest, 64 * 1024)
        const parsed = JSON.parse(bytes.toString('utf8'))
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
    } catch (error) {
        if (['NoSuchKey', 'NotFound', 'NoSuchKeyException'].includes(errorCode(error)) || error?.$metadata?.httpStatusCode === 404) {
            return null
        }
        if (error instanceof SyntaxError) return null
        throw error
    }
}

async function deleteHeroVersion(version, heroType) {
    const paths = heroPaths(heroType)
    try {
        parseHeroJob({ kind: 'hero', heroType, sourceKey: paths.original, version })
    } catch {
        return
    }
    const bucket = requiredEnvironment('IMAGES_BUCKET')
    const prefix = `${paths.versions}/${version}/`
    let continuationToken
    do {
        const page = await s3.send(new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: prefix,
            MaxKeys: 1000,
            ContinuationToken: continuationToken,
        }))
        if (page.Contents?.length) {
            await s3.send(new DeleteObjectsCommand({
                Bucket: bucket,
                Delete: {
                    Objects: page.Contents.map(({ Key }) => ({ Key })),
                    Quiet: true,
                },
            }))
        }
        continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined
    } while (continuationToken)
}

async function publishHero(job, manifest, sourceContentType) {
    const bucket = requiredEnvironment('IMAGES_BUCKET')
    const paths = heroPaths(job.heroType)
    const oldManifest = await currentHeroManifest(job.heroType)
    manifest.previousVersion = typeof oldManifest?.version === 'string' ? oldManifest.version : null
    manifest.publishedAt = new Date().toISOString()

    const currentAliases = []
    for (const format of HERO_FORMATS) {
        for (const variant of heroAliasSources(manifest.variants[format])) {
            const aliasKey = heroCurrentKey(variant.width, format, job.heroType)
            await s3.send(new CopyObjectCommand({
                Bucket: bucket,
                Key: aliasKey,
                CopySource: `${bucket}/${variant.key}`,
                ContentType: HERO_CONTENT_TYPES[format],
                CacheControl: 'public, max-age=0, must-revalidate',
                MetadataDirective: 'REPLACE',
                Tagging: 'visibility=public',
                TaggingDirective: 'REPLACE',
                ServerSideEncryption: 'AES256',
            }))
            currentAliases.push(aliasKey)
        }
    }

    for (const format of HERO_FORMATS) {
        const candidates = manifest.variants[format]
        const preferred = candidates.find(({ width }) => width >= 1280) || candidates.at(-1)
        const aliasKey = heroCurrentFallbackKey(format, job.heroType)
        await s3.send(new CopyObjectCommand({
            Bucket: bucket,
            Key: aliasKey,
            CopySource: `${bucket}/${preferred.key}`,
            ContentType: HERO_CONTENT_TYPES[format],
            CacheControl: 'public, max-age=0, must-revalidate',
            MetadataDirective: 'REPLACE',
            Tagging: 'visibility=public',
            TaggingDirective: 'REPLACE',
            ServerSideEncryption: 'AES256',
        }))
        currentAliases.push(aliasKey)
    }

    const existingAliases = []
    let aliasContinuationToken
    do {
        const page = await s3.send(new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: `${paths.current}/`,
            MaxKeys: 1000,
            ContinuationToken: aliasContinuationToken,
        }))
        existingAliases.push(...(page.Contents || []).map(({ Key }) => Key).filter(Boolean))
        aliasContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined
    } while (aliasContinuationToken)
    const retainedAliases = new Set(currentAliases)
    const staleAliases = existingAliases.filter((key) => !retainedAliases.has(key))
    if (staleAliases.length) {
        await s3.send(new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: staleAliases.map((Key) => ({ Key })), Quiet: true },
        }))
    }

    await s3.send(new CopyObjectCommand({
        Bucket: bucket,
        Key: paths.original,
        CopySource: `${bucket}/${job.sourceKey}`,
        CopySourceIfMatch: `"${job.version}"`,
        ContentType: sourceContentType,
        CacheControl: 'private, no-store',
        MetadataDirective: 'REPLACE',
        Tagging: 'visibility=private',
        TaggingDirective: 'REPLACE',
        ServerSideEncryption: 'AES256',
    }))
    await s3.send(new CopyObjectCommand({
        Bucket: bucket,
        Key: paths.home,
        CopySource: `${bucket}/${manifest.fallbackKey}`,
        ContentType: 'image/jpeg',
        CacheControl: 'public, max-age=0, must-revalidate',
        MetadataDirective: 'REPLACE',
        Tagging: 'visibility=public',
        TaggingDirective: 'REPLACE',
        ServerSideEncryption: 'AES256',
    }))
    await s3.send(new PutObjectCommand({
        Bucket: bucket,
        Key: paths.manifest,
        Body: JSON.stringify(manifest),
        ContentType: 'application/json',
        CacheControl: 'public, max-age=0, must-revalidate',
        Tagging: 'visibility=public',
        ServerSideEncryption: 'AES256',
    }))
    await invalidateHeroPublication(cloudfront, {
        // Hero media is served by the site distribution under /media.
        distributionId: requiredEnvironment('PUBLIC_MEDIA_DISTRIBUTION_ID'),
        pathPrefix: '/media',
        job, currentAliases, existingAliases,
    })
    // Going back to the previous cover publishes that version again; keep its files.
    if (oldManifest?.previousVersion !== job.version) await deleteHeroVersion(oldManifest?.previousVersion, job.heroType)
    if (job.sourceKey === paths.pending) {
        try {
            await s3.send(new DeleteObjectCommand({
                Bucket: bucket,
                Key: job.sourceKey,
                IfMatch: job.version,
            }))
        } catch (error) {
            if (!isPreconditionFailure(error)) throw error
        }
    }
}

async function validateStoredPreview(key, expected, sourceDigest) {
    const { bytes, head } = await readObjectBounded(key, MAX_OUTPUT_BYTES)
    if (head.ContentType !== 'image/webp') throw new Error('Existing preview content type conflicts')
    if (head.Metadata?.['preview-version'] !== String(PREVIEW_VERSION)
        || head.Metadata?.['preview-width'] !== String(expected.width)
        || head.Metadata?.['source-sha256'] !== sourceDigest) {
        throw new Error('Existing preview metadata conflicts')
    }
    const metadata = await sharp(bytes, { failOn: 'error' }).metadata()
    if (metadata.format !== 'webp' || metadata.width !== expected.width || metadata.height !== expected.height) {
        throw new Error('Existing preview bytes conflict')
    }
}

async function ensurePreviewObject(key, output, sourceDigest) {
    const bucket = requiredEnvironment('IMAGES_BUCKET')
    try {
        await s3.send(new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: output.bytes,
            ContentType: 'image/webp',
            CacheControl: 'public, max-age=31536000, immutable',
            ServerSideEncryption: 'AES256',
            IfNoneMatch: '*',
            Tagging: 'visibility=pending',
            Metadata: {
                'preview-version': String(PREVIEW_VERSION),
                'preview-width': String(output.width),
                'source-sha256': sourceDigest,
                generator: 'responsive-preview-v3',
            },
        }))
    } catch (error) {
        if (!isPreconditionFailure(error)) {
            throw previewStageFailure(
                'preview_object_write_failed',
                classifyPreviewObjectFailure(error, 'put'),
            )
        }
    }
    try {
        await validateStoredPreview(key, output, sourceDigest)
    } catch (error) {
        throw previewStageFailure(
            'preview_object_write_failed',
            classifyPreviewObjectFailure(error, 'validate'),
        )
    }
}

async function setVisibilityTag(key, visibility) {
    const bucket = requiredEnvironment('IMAGES_BUCKET')
    const existing = await s3.send(new GetObjectTaggingCommand({ Bucket: bucket, Key: key }))
    const tags = new Map((existing.TagSet || []).map((tag) => [tag.Key, tag.Value]))
    tags.set('visibility', visibility)
    await s3.send(new PutObjectTaggingCommand({
        Bucket: bucket,
        Key: key,
        Tagging: { TagSet: [...tags.entries()].sort().map(([Key, Value]) => ({ Key, Value })) },
    }))
    const verified = await s3.send(new GetObjectTaggingCommand({ Bucket: bucket, Key: key }))
    if (!(verified.TagSet || []).some((tag) => tag.Key === 'visibility' && tag.Value === visibility)) {
        throw new Error('Preview visibility tag verification failed')
    }
}

// Wallpapers are deterministic and may replace an object cut from an earlier
// source at the same key, so they are overwritten rather than conditionally
// created. Every write happens under the media lease, after the key was
// registered in wallpaperPendingKeys, so lifecycle code can always find it.
async function writeWallpaperObjects(candidates, outputs, sourceDigest, previouslyTracked) {
    const bucket = requiredEnvironment('IMAGES_BUCKET')
    const written = []
    for (const [width, output] of Object.entries(outputs)) {
        checkWorkerTime()
        try {
            await s3.send(new PutObjectCommand({
                Bucket: bucket,
                Key: candidates[width],
                Body: output.bytes,
                ContentType: 'image/jpeg',
                CacheControl: WALLPAPER_CACHE_CONTROL,
                ServerSideEncryption: 'AES256',
                Tagging: 'visibility=pending',
                Metadata: {
                    'wallpaper-version': String(WALLPAPER_VERSION),
                    'wallpaper-exif': String(WALLPAPER_EXIF_VERSION),
                    'wallpaper-width': String(output.width),
                    'source-sha256': sourceDigest,
                    generator: 'wallpaper-jpeg-v1',
                },
            }))
        } catch (error) {
            throw previewStageFailure('preview_object_write_failed', classifyPreviewObjectFailure(error, 'put'))
        }
        written.push(candidates[width])
    }
    // A tracked tier the current source no longer fills belongs to an older
    // source. Remove it so tracked state and stored objects stay identical.
    for (const width of previouslyTracked) {
        if (outputs[width]) continue
        checkWorkerTime()
        await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: candidates[width] }))
    }
    return written
}

async function recordPendingMetadata(resolved, jobId, wallpaperPendingKeys = null) {
    const now = new Date().toISOString()
    const mediaId = mediaIdForKey(resolved.job.rawKey)
    await documentClient.send(new PutCommand({
        TableName: requiredEnvironment('PREVIEW_METADATA_TABLE'),
        Item: {
            albumId: resolved.job.albumId,
            mediaId,
            previewVersion: PREVIEW_VERSION,
            previewKeys: resolved.previewKeys,
            status: 'pending',
            jobId,
            updatedAt: now,
            ...(wallpaperPendingKeys ? { wallpaperPendingKeys } : {}),
        },
        ConditionExpression: 'attribute_not_exists(albumId) OR (#status = :pending AND #jobId = :jobId AND #previewVersion = :version AND #previewKeys = :keys)',
        ExpressionAttributeNames: {
            '#status': 'status',
            '#jobId': 'jobId',
            '#previewVersion': 'previewVersion',
            '#previewKeys': 'previewKeys',
        },
        ExpressionAttributeValues: {
            ':pending': 'pending',
            ':jobId': jobId,
            ':version': PREVIEW_VERSION,
            ':keys': resolved.previewKeys,
        },
    }))
    return mediaId
}

async function markReadyMetadataPending(resolved, mediaId, jobId) {
    await documentClient.send(new UpdateCommand({
        TableName: requiredEnvironment('PREVIEW_METADATA_TABLE'),
        Key: { albumId: resolved.job.albumId, mediaId },
        UpdateExpression: 'SET #status = :pending, #jobId = :jobId, updatedAt = :updatedAt REMOVE sourceSha256, dimensions, completedAt',
        ConditionExpression: '#status = :ready AND #previewVersion = :version AND #previewKeys = :keys',
        ExpressionAttributeNames: {
            '#status': 'status',
            '#jobId': 'jobId',
            '#previewVersion': 'previewVersion',
            '#previewKeys': 'previewKeys',
        },
        ExpressionAttributeValues: {
            ':ready': 'ready',
            ':pending': 'pending',
            ':jobId': jobId,
            ':updatedAt': new Date().toISOString(),
            ':version': PREVIEW_VERSION,
            ':keys': resolved.previewKeys,
        },
    }))
}

async function upgradePreviousReadyMetadataPending(resolved, mediaId, jobId, previousKeys) {
    await documentClient.send(new UpdateCommand({
        TableName: requiredEnvironment('PREVIEW_METADATA_TABLE'),
        Key: { albumId: resolved.job.albumId, mediaId },
        UpdateExpression: 'SET #status = :pending, #jobId = :jobId, #previewVersion = :version, #previewKeys = :newKeys, updatedAt = :updatedAt REMOVE sourceSha256, dimensions, completedAt',
        ConditionExpression: '#status = :ready AND #previewVersion = :previousVersion AND #previewKeys = :previousKeys',
        ExpressionAttributeNames: {
            '#status': 'status',
            '#jobId': 'jobId',
            '#previewVersion': 'previewVersion',
            '#previewKeys': 'previewKeys',
        },
        ExpressionAttributeValues: {
            ':ready': 'ready',
            ':pending': 'pending',
            ':jobId': jobId,
            ':updatedAt': new Date().toISOString(),
            ':version': PREVIEW_VERSION,
            ':previousVersion': PREVIOUS_PREVIEW_VERSION,
            ':newKeys': resolved.previewKeys,
            ':previousKeys': previousKeys,
        },
    }))
}

function wallpaperValues(sourceDigest, wallpaper) {
    return {
        ':wallpaperVersion': WALLPAPER_VERSION,
        ':wallpaperExifVersion': WALLPAPER_EXIF_VERSION,
        ':wallpaperKeys': wallpaper.keys,
        ':wallpaperDimensions': wallpaper.dimensions,
        ':wallpaperSourceSha256': sourceDigest,
    }
}

const WALLPAPER_SET = 'wallpaperVersion = :wallpaperVersion, wallpaperExifVersion = :wallpaperExifVersion, wallpaperKeys = :wallpaperKeys, wallpaperDimensions = :wallpaperDimensions, wallpaperSourceSha256 = :wallpaperSourceSha256'

async function commitPreviewMetadata(resolved, mediaId, jobId, sourceDigest, outputs, exploreMetadata, wallpaper = null) {
    const wallpaperSet = wallpaper ? `, ${WALLPAPER_SET}` : ''
    const wallpaperRemove = wallpaper ? ', wallpaperPendingKeys' : ''
    await documentClient.send(new UpdateCommand({
        TableName: requiredEnvironment('PREVIEW_METADATA_TABLE'),
        Key: { albumId: resolved.job.albumId, mediaId },
        UpdateExpression: `SET #status = :ready, sourceSha256 = :sourceSha256, dimensions = :dimensions, completedAt = :completedAt, exploreVersion = :exploreVersion, palette = :palette, colorFamilies = :colorFamilies, lens = :lens, lensKey = :lensKey, exposureBuckets = :exposureBuckets, temporalVersion = :temporalVersion, timeOfDayBucket = :timeOfDayBucket, seasonBucket = :seasonBucket${wallpaperSet} REMOVE #jobId${wallpaperRemove}`,
        ConditionExpression: '#status = :pending AND #jobId = :jobId AND #previewVersion = :version AND #previewKeys = :keys',
        ExpressionAttributeNames: {
            '#status': 'status',
            '#previewVersion': 'previewVersion',
            '#previewKeys': 'previewKeys',
            '#jobId': 'jobId',
        },
        ExpressionAttributeValues: {
            ':ready': 'ready',
            ':pending': 'pending',
            ':version': PREVIEW_VERSION,
            ':keys': resolved.previewKeys,
            ':jobId': jobId,
            ':sourceSha256': sourceDigest,
            ':dimensions': Object.fromEntries(PREVIEW_WIDTHS.map((width) => [
                String(width),
                { width, height: outputs[String(width)].height },
            ])),
            ':completedAt': new Date().toISOString(),
            ':exploreVersion': exploreMetadata.exploreVersion,
            ':palette': exploreMetadata.palette,
            ':colorFamilies': exploreMetadata.colorFamilies,
            ':lens': exploreMetadata.lens,
            ':lensKey': exploreMetadata.lensKey,
            ':exposureBuckets': exploreMetadata.exposureBuckets,
            ':temporalVersion': exploreMetadata.temporalVersion,
            ':timeOfDayBucket': exploreMetadata.timeOfDayBucket,
            ':seasonBucket': exploreMetadata.seasonBucket,
            ...(wallpaper ? wallpaperValues(sourceDigest, wallpaper) : {}),
        },
    }))
}

// The wallpaper-only path never changes the v3 preview. Both of its writes are
// conditional on the same ready preview and source digest, so a concurrent
// regeneration or deletion makes them fail instead of attaching stale output.
const READY_SOURCE_CONDITION = '#status = :ready AND #previewVersion = :version AND #previewKeys = :keys AND sourceSha256 = :sourceSha256'

async function registerWallpaperPending(resolved, mediaId, sourceDigest, candidates) {
    await documentClient.send(new UpdateCommand({
        TableName: requiredEnvironment('PREVIEW_METADATA_TABLE'),
        Key: { albumId: resolved.job.albumId, mediaId },
        UpdateExpression: 'SET wallpaperPendingKeys = :pendingKeys, updatedAt = :updatedAt',
        ConditionExpression: READY_SOURCE_CONDITION,
        ExpressionAttributeNames: { '#status': 'status', '#previewVersion': 'previewVersion', '#previewKeys': 'previewKeys' },
        ExpressionAttributeValues: {
            ':ready': 'ready',
            ':version': PREVIEW_VERSION,
            ':keys': resolved.previewKeys,
            ':sourceSha256': sourceDigest,
            ':pendingKeys': candidates,
            ':updatedAt': new Date().toISOString(),
        },
    }))
}

async function commitWallpaperMetadata(resolved, mediaId, sourceDigest, wallpaper) {
    await documentClient.send(new UpdateCommand({
        TableName: requiredEnvironment('PREVIEW_METADATA_TABLE'),
        Key: { albumId: resolved.job.albumId, mediaId },
        UpdateExpression: `SET ${WALLPAPER_SET}, updatedAt = :updatedAt REMOVE wallpaperPendingKeys`,
        ConditionExpression: READY_SOURCE_CONDITION,
        ExpressionAttributeNames: { '#status': 'status', '#previewVersion': 'previewVersion', '#previewKeys': 'previewKeys' },
        ExpressionAttributeValues: {
            ':ready': 'ready',
            ':version': PREVIEW_VERSION,
            ':keys': resolved.previewKeys,
            ':sourceSha256': sourceDigest,
            ':updatedAt': new Date().toISOString(),
            ...wallpaperValues(sourceDigest, wallpaper),
        },
    }))
}

async function ensureExploreMetadata(resolved, metadata) {
    if (isCompleteExploreMetadata(metadata)) return metadata
    // Responsive previews intentionally strip EXIF. Re-read the bounded
    // original so historical photos can receive trustworthy capture buckets.
    const { bytes } = await readObjectBounded(resolved.job.rawKey, MAX_SOURCE_BYTES)
    const exploreMetadata = await extractExploreMetadata(bytes, resolved.image)
    await documentClient.send(new UpdateCommand({
        TableName: requiredEnvironment('PREVIEW_METADATA_TABLE'),
        Key: { albumId: resolved.job.albumId, mediaId: mediaIdForKey(resolved.job.rawKey) },
        UpdateExpression: 'SET exploreVersion = :exploreVersion, palette = :palette, colorFamilies = :colorFamilies, lens = :lens, lensKey = :lensKey, exposureBuckets = :exposureBuckets, temporalVersion = :temporalVersion, timeOfDayBucket = :timeOfDayBucket, seasonBucket = :seasonBucket, updatedAt = :updatedAt',
        ConditionExpression: '#status = :ready AND #previewVersion = :version AND #previewKeys = :keys',
        ExpressionAttributeNames: {
            '#status': 'status',
            '#previewVersion': 'previewVersion',
            '#previewKeys': 'previewKeys',
        },
        ExpressionAttributeValues: {
            ':ready': 'ready',
            ':version': PREVIEW_VERSION,
            ':keys': resolved.previewKeys,
            ':exploreVersion': exploreMetadata.exploreVersion,
            ':palette': exploreMetadata.palette,
            ':colorFamilies': exploreMetadata.colorFamilies,
            ':lens': exploreMetadata.lens,
            ':lensKey': exploreMetadata.lensKey,
            ':exposureBuckets': exploreMetadata.exposureBuckets,
            ':temporalVersion': exploreMetadata.temporalVersion,
            ':timeOfDayBucket': exploreMetadata.timeOfDayBucket,
            ':seasonBucket': exploreMetadata.seasonBucket,
            ':updatedAt': new Date().toISOString(),
        },
    }))
    return { ...metadata, ...exploreMetadata }
}

function previewKeyList(previewKeys) {
    return PREVIEW_WIDTHS.map((width) => previewKeys[String(width)])
}

async function tagUntilVisibilityStable(job, keys) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const resolved = resolveManifestImage(await albumById(job.albumId), job)
        for (const key of keys) {
            await setVisibilityTag(key, resolved.visibility)
        }
        const verified = resolveManifestImage(await albumById(job.albumId), job)
        if (verified.visibility === resolved.visibility) return verified
    }
    throw new Error('Album visibility did not stabilize')
}

// Wallpaper-only path for a photo whose v3 preview is already ready. The
// wallpapers must be cut from exactly the source the ready preview records.
async function completeWallpapers(job, mediaId) {
    const candidates = wallpaperKeysFor(job.albumId, job.rawKey)
    let resolved
    let current
    let previouslyTracked = new Set()
    const registered = await withMediaLease(documentClient, requiredEnvironment('ALBUMS_TABLE'), job.albumId, async () => {
        resolved = resolveManifestImage(await albumById(job.albumId), job)
        current = await atPreviewStage('metadata_read_failed', async () => previewMetadata(job.albumId, mediaId))
        if (!wantsWallpapers(resolved) || isCompleteWallpaperState(current, candidates)) return false
        if (!readyPreviewDescriptor(current, resolved.previewKeys)) throw previewStageFailure('existing_preview_invalid')
        previouslyTracked = trackedWallpaperWidths(current, candidates)
        await atPreviewStage(
            'metadata_pending_failed',
            async () => registerWallpaperPending(resolved, mediaId, current.sourceSha256, candidates),
        )
        return true
    })
    if (!registered) return { status: 'already-complete' }

    const { bytes: sourceBytes, head } = await atPreviewStage(
        'source_read_failed',
        async () => readObjectBounded(job.rawKey, MAX_SOURCE_BYTES),
    )
    if (head.ContentType && !SUPPORTED_SOURCE_TYPES.has(head.ContentType.toLowerCase())) {
        throw previewStageFailure('source_type_invalid')
    }
    const sourceDigest = createHash('sha256').update(sourceBytes).digest('hex')
    // A source replaced in place also conflicts with the immutable v3 preview
    // objects, so it is surfaced (retry, then dead-letter) rather than hidden.
    if (sourceDigest !== current.sourceSha256) throw previewStageFailure('existing_preview_invalid')
    checkWorkerTime()
    const outputs = await atPreviewStage('source_transform_failed', async () => generateWallpapers(sourceBytes))
    return withMediaLease(documentClient, requiredEnvironment('ALBUMS_TABLE'), job.albumId, async () => {
        resolved = resolveManifestImage(await albumById(job.albumId), job)
        const currentHead = await s3.send(new HeadObjectCommand({ Bucket: requiredEnvironment('IMAGES_BUCKET'), Key: job.rawKey }))
        if (currentHead.ETag !== head.ETag || currentHead.VersionId !== head.VersionId) {
            throw previewStageFailure('source_read_failed')
        }
        // The album stopped being public while encoding. Nothing is written;
        // the registered keys stay tracked, so lifecycle code still covers any
        // object an earlier attempt left behind.
        if (!wantsWallpapers(resolved)) return { status: 'already-complete' }
        const written = await atPreviewStage(
            'preview_object_write_failed',
            async () => writeWallpaperObjects(candidates, outputs, sourceDigest, previouslyTracked),
        )
        resolved = await atPreviewStage('visibility_tag_failed', async () => tagUntilVisibilityStable(job, written))
        await atPreviewStage(
            'metadata_commit_failed',
            async () => commitWallpaperMetadata(resolved, mediaId, sourceDigest, wallpaperState(outputs, candidates)),
        )
        await atPreviewStage('visibility_tag_failed', async () => tagUntilVisibilityStable(job, written))
        return { status: 'wallpapers-completed' }
    })
}

async function processJob(jobValue) {
    const job = await atPreviewStage('job_contract_invalid', async () => parseJob(jobValue))
    let resolved = await atPreviewStage(
        'job_contract_invalid',
        async () => resolveManifestImage(await albumById(job.albumId), job),
    )
    const mediaId = mediaIdForKey(job.rawKey)
    const wallpaperCandidates = wallpaperKeysFor(job.albumId, job.rawKey)
    const existingMetadata = await atPreviewStage(
        'metadata_read_failed',
        async () => previewMetadata(job.albumId, mediaId),
    )
    const jobId = previewJobId(job)
    let upgradedPreviousContract = false
    if (existingMetadata?.status === 'ready') {
        if (!isCompletePreview(existingMetadata, resolved.previewKeys)) {
            const previousKeys = previousPreviewKeysFor(job.albumId, job.rawKey)
            if (!isPreviousPreviewContract(existingMetadata, previousKeys)) {
                throw previewStageFailure('existing_preview_invalid')
            }
            await withMediaLease(documentClient, requiredEnvironment('ALBUMS_TABLE'), job.albumId, async () => {
                resolved = resolveManifestImage(await albumById(job.albumId), job)
                await atPreviewStage(
                    'metadata_pending_failed',
                    async () => upgradePreviousReadyMetadataPending(resolved, mediaId, jobId, previousKeys),
                )
            })
            upgradedPreviousContract = true
        }
    }
    if (existingMetadata?.status === 'ready' && !upgradedPreviousContract) {
        const ready = await withMediaLease(documentClient, requiredEnvironment('ALBUMS_TABLE'), job.albumId, async () => {
            resolved = resolveManifestImage(await albumById(job.albumId), job)
            const accepted = await atPreviewStage('existing_preview_invalid', async () => {
                return validateReadyOrMarkPending({
                    metadata: existingMetadata,
                    expectedKeys: resolved.previewKeys,
                    validateObject: validateStoredPreview,
                    tagObject: setVisibilityTag,
                    visibility: resolved.visibility,
                    markPending: () => markReadyMetadataPending(resolved, mediaId, jobId),
                })
            })
            if (accepted) {
                const completedMetadata = await atPreviewStage(
                    'metadata_commit_failed',
                    async () => ensureExploreMetadata(resolved, existingMetadata),
                )
                resolved = await atPreviewStage(
                    'visibility_tag_failed',
                    async () => tagUntilVisibilityStable(job, [
                        ...previewKeyList(resolved.previewKeys),
                        ...committedWallpaperKeys(existingMetadata, wallpaperCandidates),
                    ]),
                )
                await atPreviewStage(
                    'metadata_commit_failed',
                    async () => syncExploreIndex(
                        documentClient,
                        requiredEnvironment('PREVIEW_METADATA_TABLE'),
                        existingMetadata,
                        completedMetadata,
                        resolved.visibility,
                        input => new BatchWriteCommand(input),
                    ),
                )
                return { status: 'already-complete' }
            }
        })
        if (ready) {
            if (!wantsWallpapers(resolved) || isCompleteWallpaperState(existingMetadata, wallpaperCandidates)) return ready
            return completeWallpapers(job, mediaId)
        }
    }

    let previouslyTrackedWallpapers = new Set()
    let previouslyCommittedWallpapers = []
    await withMediaLease(documentClient, requiredEnvironment('ALBUMS_TABLE'), job.albumId, async () => {
        resolved = resolveManifestImage(await albumById(job.albumId), job)
        // The pending row replaces any earlier one. Register the deterministic
        // wallpaper keys first whenever this job may write them, or an earlier
        // row tracked them, so retag/delete paths never lose an object.
        const current = await atPreviewStage('metadata_read_failed', async () => previewMetadata(job.albumId, mediaId))
        previouslyTrackedWallpapers = trackedWallpaperWidths(current, wallpaperCandidates)
        previouslyCommittedWallpapers = committedWallpaperKeys(current, wallpaperCandidates)
        const pendingWallpapers = wantsWallpapers(resolved) || previouslyTrackedWallpapers.size ? wallpaperCandidates : null
        await atPreviewStage('metadata_pending_failed', async () => recordPendingMetadata(resolved, jobId, pendingWallpapers))
    })
    const { bytes: sourceBytes, head } = await atPreviewStage(
        'source_read_failed',
        async () => readObjectBounded(job.rawKey, MAX_SOURCE_BYTES),
    )
    if (head.ContentType && !SUPPORTED_SOURCE_TYPES.has(head.ContentType.toLowerCase())) {
        throw previewStageFailure('source_type_invalid')
    }
    const sourceDigest = createHash('sha256').update(sourceBytes).digest('hex')
    checkWorkerTime()
    const outputs = await atPreviewStage('source_transform_failed', async () => generateOutputs(sourceBytes))
    const exploreMetadata = await atPreviewStage(
        'source_transform_failed',
        async () => extractExploreMetadata(sourceBytes, resolved.image),
    )
    const wallpaperOutputs = wantsWallpapers(resolved) && hasWorkerTime(WALLPAPER_MIN_TIME_MS)
        ? await atPreviewStage('source_transform_failed', async () => generateWallpapers(sourceBytes))
        : null
    return withMediaLease(documentClient, requiredEnvironment('ALBUMS_TABLE'), job.albumId, async () => {
        resolved = resolveManifestImage(await albumById(job.albumId), job)
        // Decoding is expensive and does not need the lease. Every persistent
        // write does: deletion must either precede all writes or sweep them.
        const currentHead = await s3.send(new HeadObjectCommand({ Bucket: requiredEnvironment('IMAGES_BUCKET'), Key: job.rawKey }))
        if (currentHead.ETag !== head.ETag || currentHead.VersionId !== head.VersionId) {
            throw previewStageFailure('source_read_failed')
        }
        for (const width of PREVIEW_WIDTHS) {
            checkWorkerTime()
            await atPreviewStage('preview_object_write_failed', async () => ensurePreviewObject(
                resolved.previewKeys[String(width)], outputs[String(width)], sourceDigest,
            ))
        }
        // Without new wallpapers, earlier committed ones still exist and follow
        // the album's visibility like the previews do.
        let wallpaperKeysWritten = previouslyCommittedWallpapers
        let wallpaper = null
        if (wallpaperOutputs && wantsWallpapers(resolved)) {
            wallpaperKeysWritten = await atPreviewStage(
                'preview_object_write_failed',
                async () => writeWallpaperObjects(wallpaperCandidates, wallpaperOutputs, sourceDigest, previouslyTrackedWallpapers),
            )
            wallpaper = wallpaperState(wallpaperOutputs, wallpaperCandidates)
        }
        const taggedKeys = [...previewKeyList(resolved.previewKeys), ...wallpaperKeysWritten]
        // Preview metadata is registered as pending before object creation, so a
        // visibility mutation can discover these deterministic keys. Re-read after
        // each tag pass until album visibility is stable; update_album performs a
        // second preview-only tag pass after its album write for convergence.
        resolved = await atPreviewStage(
            'visibility_tag_failed',
            async () => tagUntilVisibilityStable(job, taggedKeys),
        )
        await atPreviewStage(
            'metadata_commit_failed',
            async () => commitPreviewMetadata(
                resolved,
                mediaId,
                jobId,
                sourceDigest,
                outputs,
                exploreMetadata,
                wallpaper,
            ),
        )
        resolved = await atPreviewStage(
            'visibility_tag_failed',
            async () => tagUntilVisibilityStable(job, taggedKeys),
        )
        await atPreviewStage(
            'metadata_commit_failed',
            async () => syncExploreIndex(
                documentClient,
                requiredEnvironment('PREVIEW_METADATA_TABLE'),
                existingMetadata,
                {
                    albumId: resolved.job.albumId,
                    mediaId,
                    status: 'ready',
                    ...exploreMetadata,
                },
                resolved.visibility,
                input => new BatchWriteCommand(input),
            ),
        )
        return { status: 'completed' }
    })
}

function eventJobs(event) {
    if (Array.isArray(event?.Records)) {
        return event.Records.map((record) => ({
            id: record.messageId,
            body: record.body,
            sentTimestamp: record.attributes?.SentTimestamp,
        }))
    }
    return [{ id: null, job: event }]
}

function queueTimings(entry, startedAt) {
    const completedAt = Date.now()
    const timings = { processingMs: Math.max(0, completedAt - startedAt) }
    const raw = entry.sentTimestamp
    if (typeof raw !== 'string' || !/^\d{13}$/.test(raw)) return timings
    const sentAt = Number(raw)
    if (sentAt > startedAt || startedAt - sentAt > 14 * 86400000) return timings
    return { ...timings, queueWaitMs: startedAt - sentAt, queuedToCompleteMs: completedAt - sentAt }
}

export async function handler(event, context) {
    return withWorkerBudget(context, () => processEvent(event))
}

async function processEvent(event) {
    if (event?.kind === 'hero') {
        const result = await runWorkerJob(() => processHeroJob(event))
        console.log(JSON.stringify({ event: 'hero_derivatives_completed', status: result.status }))
        return result
    }
    const jobs = eventJobs(event)
    if (jobs.length === 1 && !jobs[0].id) {
        let result
        try { result = await runWorkerJob(() => processJob(jobs[0].job)) }
        catch (error) { if (!(error instanceof ObsoletePreviewJob)) throw error; result = { status: 'obsolete' } }
        console.log(JSON.stringify({ event: 'preview_job_completed', status: result.status, requestId: 'direct' }))
        return result
    }

    const failures = []
    for (const entry of jobs) {
        if (!hasWorkerTime(10000)) {
            failures.push({ itemIdentifier: entry.id })
            continue
        }
        let job
        const startedAt = Date.now()
        try {
            job = JSON.parse(entry.body)
            const isHero = job?.kind === 'hero'
            const result = await runWorkerJob(() => isHero ? processHeroJob(job) : processJob(job))
            console.log(JSON.stringify({
                event: isHero ? 'hero_derivatives_completed' : 'preview_job_completed',
                status: result.status,
                requestId: entry.id,
                ...queueTimings(entry, startedAt),
            }))
        } catch (error) {
            if (error instanceof ObsoletePreviewJob) {
                console.log(JSON.stringify({ event: 'preview_job_completed', status: 'obsolete', requestId: entry.id }))
                continue
            }
            const telemetry = safePreviewFailureTelemetry(error)
            console.error(JSON.stringify({
                event: job?.kind === 'hero' ? 'hero_derivatives_failed' : 'preview_job_failed',
                errorType: 'PreviewStageError',
                ...telemetry,
            }))
            failures.push({ itemIdentifier: entry.id })
        }
    }
    return { batchItemFailures: failures }
}
