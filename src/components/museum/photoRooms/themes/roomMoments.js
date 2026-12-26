/* eslint-disable react-hooks/immutability -- The moment under way is kept in place, read by the room every frame. */
import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { museumNow } from '../../../../utils/museumHappenings'
import { museumVisitorSpace } from '../../../../utils/museumVisitorMotion'

// Small things that happen by themselves, one every twenty seconds or so
// between a room's rarer, bigger happenings: whoever looks in for half a
// minute sees at least one. All by the shared clock, so everyone in the room
// sees the same; each round of them is dealt afresh, and never opens with the
// one the last round closed on.

export const MOMENT_EVERY = 21
export const MOMENT_SECONDS = 9

// Development only: ?museum-moment=<name> makes that one come round, again and again.
const forced = import.meta.env?.DEV && typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('museum-moment') : null

function hash(text) {
    let value = 2166136261
    for (let index = 0; index < text.length; index += 1) value = Math.imul(value ^ text.charCodeAt(index), 16777619)
    value = Math.imul(value ^ (value >>> 15), 2246822507)
    return ((value ^ (value >>> 13)) >>> 0) / 4294967296
}

function deal(key, round, count) {
    const order = Array.from({ length: count }, (_, index) => index)
    for (let index = count - 1; index > 0; index -= 1) {
        const other = Math.floor(hash(`${key}|${round}|${index}`) * (index + 1))
        ;[order[index], order[other]] = [order[other], order[index]]
    }
    return order
}
// (What a round closes on is settled by its own deal; what it opens with, by the one before too.)
function dealt(key, round, count) {
    const order = deal(key, round, count)
    if (count > 2 && order[0] === deal(key, round - 1, count)[count - 1]) [order[0], order[1]] = [order[1], order[0]]
    return order
}

// Which of `count` is under way at `seconds`, or null in the pause between.
export function momentAt(key, count, seconds, out = {}) {
    const slot = Math.floor(seconds / MOMENT_EVERY)
    const round = Math.floor(slot / count)
    const start = slot * MOMENT_EVERY + 2 + 4 * hash(`${key}|${slot}|at`)
    const elapsed = seconds - start
    if (elapsed < 0 || elapsed > MOMENT_SECONDS) return null
    out.kind = dealt(key, round, count)[slot - round * count]
    out.start = start
    out.elapsed = elapsed
    out.progress = elapsed / MOMENT_SECONDS
    out.roll = hash(`${key}|${slot}|roll`)
    out.seconds = MOMENT_SECONDS
    return out
}

// `moment.is(kind)` is the occurrence under way ({ start, elapsed, progress,
// roll }, reused) if it is of that kind (a name from `kinds`), else null.
export function useMoments(world, kinds, active) {
    const key = useMemo(() => museumVisitorSpace(world), [world])
    const moment = useMemo(() => ({ now: null, asked: 0, slot: {}, is(kind) { return this.now && kinds[this.now.kind] === kind ? this.now : null } }), [kinds])
    useFrame(() => {
        if (!active) { moment.now = null; return }
        const seconds = museumNow()
        // The clock is asked four times a second; between, the one under way runs on.
        if (seconds - moment.asked > 0.25 || seconds < moment.asked) {
            moment.asked = seconds
            moment.now = momentAt(key, kinds.length, seconds, moment.slot)
            if (forced && kinds.includes(forced)) {
                const start = Math.floor(seconds / 12) * 12 + 1
                const elapsed = seconds - start
                moment.now = elapsed > 0 && elapsed < MOMENT_SECONDS ? Object.assign(moment.slot, { kind: kinds.indexOf(forced), start, elapsed, progress: elapsed / MOMENT_SECONDS, roll: ((start - 1) * 0.6180339887) % 1, seconds: MOMENT_SECONDS }) : null
            }
        } else if (moment.now) {
            moment.now.elapsed = seconds - moment.now.start
            moment.now.progress = moment.now.elapsed / MOMENT_SECONDS
            if (moment.now.progress > 1) moment.now = null
        }
    })
    return moment
}
