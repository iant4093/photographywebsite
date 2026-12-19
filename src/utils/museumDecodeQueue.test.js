import { describe, expect, it } from 'vitest'
import { createMuseumDecodeQueue } from './museumDecodeQueue'

describe('createMuseumDecodeQueue', () => {
    it('runs one decode at a time, the highest priority next, and drops aborted ones', async () => {
        const frames = []
        const queue = createMuseumDecodeQueue({ nextFrame: callback => frames.push(callback) })
        const order = []
        const job = name => () => { order.push(name); return name }
        const first = queue(job('first'))
        const aborted = new AbortController()
        const low = queue(job('low'), { priority: 0 })
        const dropped = queue(job('dropped'), { priority: 5, signal: aborted.signal })
        const high = queue(job('high'), { priority: 2 })
        aborted.abort(new Error('gone'))
        await expect(dropped).rejects.toThrow('gone')
        await first
        // The next decode waits for a frame.
        expect(order).toEqual(['first'])
        const flush = async () => { while (frames.length) { frames.shift()(); await Promise.resolve(); await Promise.resolve() } }
        await flush()
        await high
        await flush()
        await low
        await flush()
        expect(order).toEqual(['first', 'high', 'low'])
    })
})
