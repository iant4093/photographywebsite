import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { workerTimeRemaining } from './runtime-budget.mjs'

const MAX_WAIT_MS = 30_000
// Time a finished wait must leave for the work itself.
const WORK_RESERVE_MS = 20_000

// Other writers hold an album for a few seconds. Waiting that out is cheaper
// than failing: a retry reads and encodes the whole photo again.
async function acquire(client, table, albumId, owner, pause) {
    const giveUpAt = performance.now() + Math.min(MAX_WAIT_MS, workerTimeRemaining() - WORK_RESERVE_MS)
    for (;;) {
        const now = Math.floor(Date.now() / 1000)
        try {
            await client.send(new UpdateCommand({
                TableName: table, Key: { albumId },
                UpdateExpression: 'SET mediaLeaseOwner = :owner, mediaLeaseUntil = :until',
                ConditionExpression: 'attribute_exists(albumId) AND (attribute_not_exists(#status) OR #status = :active) AND (attribute_not_exists(mediaLeaseUntil) OR mediaLeaseUntil < :now)',
                ExpressionAttributeNames: { '#status': 'status' },
                ExpressionAttributeValues: { ':owner': owner, ':until': now + Math.ceil(workerTimeRemaining() / 1000) + 60, ':now': now, ':active': 'active' },
            }))
            return
        } catch (error) {
            if (error?.name !== 'ConditionalCheckFailedException') throw error
            // Read until the album looks free; a refused write costs more than a read.
            for (;;) {
                const { Item: album } = await client.send(new GetCommand({
                    TableName: table, Key: { albumId }, ConsistentRead: true,
                    ProjectionExpression: '#status, mediaLeaseUntil', ExpressionAttributeNames: { '#status': 'status' },
                }))
                // A deleted or closing album never becomes free.
                if (!album || (album.status && album.status !== 'active') || performance.now() >= giveUpAt) throw error
                // The random part keeps two waiting workers from colliding again.
                await pause(500 + Math.random() * 1000)
                if (!(album.mediaLeaseUntil >= Math.floor(Date.now() / 1000))) break
            }
        }
    }
}

export async function withMediaLease(client, table, albumId, operation, pause = delay) {
    if (process.env.MEDIA_MUTATION_PROTOCOL === '0') return operation()
    const owner = randomUUID()
    await acquire(client, table, albumId, owner, pause)
    try { return await operation() }
    finally {
        try {
            await client.send(new UpdateCommand({
                TableName: table, Key: { albumId }, UpdateExpression: 'REMOVE mediaLeaseOwner, mediaLeaseUntil',
                ConditionExpression: 'attribute_exists(albumId) AND mediaLeaseOwner = :owner',
                ExpressionAttributeValues: { ':owner': owner },
            }))
        } catch { /* The lease safely expires after this invocation's deadline. */ }
    }
}
