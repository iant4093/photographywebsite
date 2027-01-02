import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname } from 'node:path'
import test from 'node:test'
import { withWorkerBudget, hasWorkerTime, runWorkerJob } from './runtime-budget.mjs'
import { ObsoletePreviewJob } from './contract.mjs'
import { fileURLToPath } from 'node:url'


test('the packaged worker entrypoint initializes with its runtime dependencies', () => {
    const childEnv = { ...process.env, AWS_REGION: 'us-west-2' }
    delete childEnv.NODE_V8_COVERAGE
    const result = spawnSync(
        process.execPath,
        ['--input-type=module', '--eval', "await import('./index.mjs')"],
        {
            cwd: dirname(fileURLToPath(import.meta.url)),
            encoding: 'utf8',
            env: childEnv,
            timeout: 10_000,
        },
    )
    assert.equal(result.status, 0, result.stderr)
})

// Exercise the actual batch handler with pure processing substitutes; no AWS
// calls or image decoding are needed to prove message isolation.
test('a malformed queue body retries only that record and does not block valid jobs', async () => {
    const { readFileSync } = await import('node:fs')
    const vm = await import('node:vm')
    const source = readFileSync(new URL('./index.mjs', import.meta.url), 'utf8')
    const handlerSource = source.slice(source.indexOf('function eventJobs(event)')).replace('export async function handler', 'async function handler')
    const completed = []
    const context = vm.createContext({
        console: { log() {}, error() {} },
        processJob: async job => { completed.push(job.id); return { status: 'completed' } },
        processHeroJob: async job => { completed.push(job.id); return { status: 'completed' } },
        safePreviewFailureTelemetry: () => ({}),
        withWorkerBudget, hasWorkerTime, runWorkerJob, ObsoletePreviewJob,
    })
    vm.runInContext(handlerSource, context)
    const result = await context.handler({ Records: [
        { messageId: 'bad', body: '{' },
        { messageId: 'good', body: JSON.stringify({ id: 'photo' }) },
        { messageId: 'hero', body: JSON.stringify({ kind: 'hero', id: 'cover' }) },
    ] })
    assert.deepEqual(completed, ['photo', 'cover'])
    assert.deepEqual(JSON.parse(JSON.stringify(result)), { batchItemFailures: [{ itemIdentifier: 'bad' }] })
})

test('obsolete records are acknowledged, provider failures retry, and low remaining time defers work', async () => {
    const { readFileSync } = await import('node:fs')
    const vm = await import('node:vm')
    const source = readFileSync(new URL('./index.mjs', import.meta.url), 'utf8')
    const handlerSource = source.slice(source.indexOf('function eventJobs(event)')).replace('export async function handler', 'async function handler')
    const attempted = []
    const context = vm.createContext({
        console: { log() {}, error() {} }, withWorkerBudget, hasWorkerTime, runWorkerJob, ObsoletePreviewJob,
        processJob: async job => { attempted.push(job.id); if (job.id === 'gone') throw new ObsoletePreviewJob(); throw new Error('provider unavailable') },
        processHeroJob: async () => ({ status: 'completed' }), safePreviewFailureTelemetry: () => ({}),
    })
    vm.runInContext(handlerSource, context)
    const Records = ['gone', 'retry'].map(id => ({ messageId: id, body: JSON.stringify({ id }) }))
    const result = await context.handler({ Records })
    assert.deepEqual(JSON.parse(JSON.stringify(result)), { batchItemFailures: [{ itemIdentifier: 'retry' }] })
    assert.deepEqual(attempted, ['gone', 'retry'])
    attempted.length = 0
    const deferred = await context.handler({ Records }, { get_remaining_time_in_millis: () => 5000 })
    assert.deepEqual(attempted, [])
    assert.deepEqual(JSON.parse(JSON.stringify(deferred)), { batchItemFailures: Records.map(record => ({ itemIdentifier: record.messageId })) })
    assert.deepEqual(JSON.parse(JSON.stringify(await context.handler({ id: 'gone' }))), { status: 'obsolete' })
})

test('bounded clients forward a shared deadline and reject work after it expires', async () => {
    const { boundedClient, checkWorkerTime, workerClientConfig } = await import('./runtime-budget.mjs')
    assert.equal(workerClientConfig.maxAttempts, 2)
    assert.equal(workerClientConfig.requestHandler.throwOnRequestTimeout, true)
    let calls = 0
    const client = boundedClient({ send: async (_command, options) => { calls++; return { signal: options.abortSignal } } })
    await withWorkerBudget({ get_remaining_time_in_millis: () => 3010 }, async () => {
        const result = await client.send({})
        assert.ok(result.signal instanceof AbortSignal)
        await new Promise(resolve => setTimeout(resolve, 20))
        assert.equal(result.signal.aborted, true)
        assert.throws(checkWorkerTime, /deadline/)
        await assert.rejects(client.send({}), /deadline/)
    })
    assert.equal(calls, 1)
    assert.equal(hasWorkerTime(), true)
})

test('a noncooperative transform returns at the job deadline', async () => {
    await withWorkerBudget({ get_remaining_time_in_millis: () => 3010 }, async () => {
        await assert.rejects(runWorkerJob(() => new Promise(() => {})), /deadline/)
    })
})

test('publication holds an owner-specific lease beyond the actual Lambda deadline', async () => {
    const { withMediaLease } = await import('./media-lease.mjs')
    const writes = []
    const client = { send: async command => { writes.push(command.input) } }
    await withWorkerBudget({ getRemainingTimeInMillis: () => 120000 }, async () => {
        await withMediaLease(client, 'albums', 'album', async () => {
            assert.equal(writes.length, 1)
            const until = writes[0].ExpressionAttributeValues[':until']
            assert.ok(until >= Math.floor(Date.now() / 1000) + 179)
            assert.match(writes[0].ConditionExpression, /attribute_exists\(albumId\)/)
            assert.match(writes[0].ConditionExpression, /mediaLeaseUntil < :now/)
        })
    })
    assert.equal(writes.length, 2)
    assert.equal(writes[0].ExpressionAttributeValues[':owner'], writes[1].ExpressionAttributeValues[':owner'])
})

test('a busy publication never starts work and failed work releases only its own lease', async () => {
    const { withMediaLease } = await import('./media-lease.mjs')
    let ran = false
    await assert.rejects(withMediaLease({ send: async () => { throw new Error('busy') } }, 'albums', 'album', async () => { ran = true }), /busy/)
    assert.equal(ran, false)
    let calls = 0
    await assert.rejects(withMediaLease({ send: async () => { calls++; if (calls === 2) throw new Error('release unavailable') } }, 'albums', 'album', async () => { throw new Error('operation failed') }), /operation failed/)
    assert.equal(calls, 2)
})

test('a busy album is waited out once, and the lease runs from the moment it was taken', async () => {
    const { withMediaLease } = await import('./media-lease.mjs')
    const busy = () => Object.assign(new Error('busy'), { name: 'ConditionalCheckFailedException' })
    const later = Math.floor(Date.now() / 1000) + 600
    const reads = [{ status: 'active', mediaLeaseUntil: later }, { status: 'active', mediaLeaseUntil: later }, { status: 'active' }]
    const writes = [], pauses = []
    const client = { send: async command => {
        if (command.constructor.name === 'GetCommand') return { Item: reads.shift() }
        writes.push(command.input)
        if (writes.length === 1) throw busy()
        return {}
    } }
    let runs = 0
    await withMediaLease(client, 'albums', 'album', async () => { runs++ }, async ms => { pauses.push(ms) })
    assert.equal(runs, 1)
    assert.equal(reads.length, 0)
    assert.equal(pauses.length, 3)
    assert.ok(pauses.every(ms => ms >= 500 && ms <= 1500))
    // One refused write, one accepted, one release.
    assert.equal(writes.length, 3)
    assert.ok(writes[1].ExpressionAttributeValues[':until'] >= writes[0].ExpressionAttributeValues[':until'])
})

test('waiting for an album ends at the limit, and never starts for a missing or closing album', async () => {
    const { withMediaLease } = await import('./media-lease.mjs')
    const busy = Object.assign(new Error('busy'), { name: 'ConditionalCheckFailedException' })
    for (const [album, remaining] of [[undefined, 120000], [{ status: 'deleting' }, 120000], [{ status: 'active', mediaLeaseUntil: 9999999999 }, 20000]]) {
        let reads = 0, ran = false
        const client = { send: async command => {
            if (command.constructor.name !== 'GetCommand') throw busy
            reads++
            return { Item: album }
        } }
        await withWorkerBudget({ getRemainingTimeInMillis: () => remaining }, () => assert.rejects(
            withMediaLease(client, 'albums', 'album', async () => { ran = true }, async () => assert.fail('waited')),
            error => error === busy,
        ))
        assert.equal(reads, 1)
        assert.equal(ran, false)
    }
})

test('actual preview decoding cannot recreate files or metadata after deletion', async t => {
    const { default: sharp } = await import('sharp')
    const { S3Client } = await import('@aws-sdk/client-s3')
    const { DynamoDBDocumentClient } = await import('@aws-sdk/lib-dynamodb')
    const source = await sharp({ create: { width: 1920, height: 1280, channels: 3, background: '#335566' } }).jpeg().toBuffer()
    const albumId = '11111111-1111-4111-8111-111111111111'
    const rawKey = `albums/${albumId}/original/photo.jpg`
    const env = { ...process.env }
    Object.assign(process.env, { AWS_REGION: 'us-west-2', ALBUMS_TABLE: 'test-albums', PREVIEW_METADATA_TABLE: 'test-previews', IMAGES_BUCKET: 'test-images', MEDIA_MUTATION_PROTOCOL: '1' })
    t.after(() => { for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key]; Object.assign(process.env, env) })
    const { handler } = await import('./index.mjs')
    for (const race of ['before-metadata', 'source-buffered', 'source-replaced']) {
        await t.test(race, async child => {
            let deleted = false, leased = false, metadata = null, writes = 0, heads = 0
            const album = { albumId, status: 'active', type: 'photo', visibility: 'public', images: [{ rawKey }] }
            child.mock.method(S3Client.prototype, 'send', async command => {
                if (command.constructor.name === 'HeadObjectCommand') return {
                    ContentLength: source.length, ContentType: 'image/jpeg', ETag: ++heads > 1 && race === 'source-replaced' ? 'new' : 'original',
                }
                if (command.constructor.name === 'GetObjectCommand') return { ETag: 'original', Body: { transformToByteArray: async () => {
                    if (race === 'source-buffered') { deleted = true; metadata = null }
                    return source
                } } }
                if (command.constructor.name === 'PutObjectCommand') { writes++; assert.ok(leased) }
                throw new Error(`Unexpected object operation ${command.constructor.name}`)
            })
            child.mock.method(DynamoDBDocumentClient.prototype, 'send', async command => {
                const input = command.input
                if (command.constructor.name === 'GetCommand') {
                    if (input.TableName !== 'test-albums') return { Item: metadata }
                    const item = deleted ? undefined : album
                    if (race === 'before-metadata') deleted = true
                    return { Item: item }
                }
                if (command.constructor.name === 'PutCommand') { assert.ok(leased); assert.ok(!deleted); metadata = input.Item; return {} }
                if (command.constructor.name === 'UpdateCommand') {
                    if (deleted) throw Object.assign(new Error('Deleted'), { name: 'ConditionalCheckFailedException' })
                    leased = input.UpdateExpression.startsWith('SET mediaLeaseOwner')
                    return {}
                }
                throw new Error('Unexpected database operation')
            })
            const event = { Records: [{ messageId: 'preview', body: JSON.stringify({ albumId, rawKey, previewVersion: 3 }) }] }
            assert.deepEqual((await handler(event)).batchItemFailures, [{ itemIdentifier: 'preview' }])
            assert.equal(writes, 0)
            if (deleted) {
                assert.equal(metadata, null)
                assert.deepEqual((await handler(event)).batchItemFailures, [])
            }
        })
    }
})

test('queue readiness timing is bounded and never logs message contents or malformed timestamps', async () => {
    const { readFileSync } = await import('node:fs')
    const vm = await import('node:vm')
    const source = readFileSync(new URL('./index.mjs', import.meta.url), 'utf8')
    const handlerSource = source.slice(source.indexOf('function eventJobs(event)')).replace('export async function handler', 'async function handler')
    const now = 1791316800000, logs = []
    let current = now
    const context = vm.createContext({
        Date: class extends Date { static now() { return current } },
        console: { log: message => logs.push(JSON.parse(message)), error() {} },
        processJob: async () => { current += 25; return { status: 'completed' } },
        processHeroJob: async () => ({ status: 'completed' }),
        safePreviewFailureTelemetry: () => ({}),
        withWorkerBudget, hasWorkerTime, runWorkerJob, ObsoletePreviewJob,
    })
    vm.runInContext(handlerSource, context)
    const timestamps = [String(now - 1000), undefined, 'private-token', 1791316799000, String(now + 1000), String(now - 15 * 86400000)]
    const result = await context.handler({ Records: timestamps.map((SentTimestamp, index) => ({
        messageId: String(index), attributes: { SentTimestamp }, body: JSON.stringify({ token: 'private-body' }),
    })) })
    assert.deepEqual(JSON.parse(JSON.stringify(result)), { batchItemFailures: [] })
    assert.equal(logs[0].processingMs, 25)
    assert.equal(logs[0].queueWaitMs, 1000)
    assert.equal(logs[0].queuedToCompleteMs, 1025)
    for (const record of logs.slice(1)) {
        assert.equal(record.processingMs, 25)
        assert.equal(record.queueWaitMs, undefined)
        assert.equal(record.queuedToCompleteMs, undefined)
    }
    assert.ok(!JSON.stringify(logs).includes('private'))
})
