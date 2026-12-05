// NTP-style estimate of the room clock from ping/pong round trips.
//
// offset = roomTime - localTime. Each exchange gives
//   offset ≈ roomNow - (sentAt + receivedAt) / 2, with error ≤ rtt / 2.
// The estimate weights a sliding window by round trip (fast exchanges carry
// the least queueing asymmetry), then eases toward that target so displayed
// animations do not jump. A large disagreement (the local clock was
// changed) steps immediately.

const WINDOW = 16
// Each millisecond of round trip above the fastest exchange discounts a sample
// by e^(-1/RTT_SCALE_MS). In simulation (±60 ms one-way jitter) this cut the
// 95th-percentile offset error by about a fifth against averaging the fastest third.
const RTT_SCALE_MS = 20
const STEP_MS = 1000
const EASE = 0.35
// Animations that key off a converted start time only change it when the
// estimate moves by more than this. Keeps audio cues and loops steady.
const DISPLAY_HYSTERESIS_MS = 8
// Outgoing timestamps follow estimate changes at most this fast (ms per ms),
// so a sender's samples stay evenly spaced while the estimate settles.
const STAMP_SLEW = 0.05

export function createRoomClock({ now = () => Date.now() } = {}) {
    const samples = []
    let offset = 0
    let displayOffset = 0
    let synced = false
    let fresh = true
    let rtt = null
    let stampOffset = null
    let stampedAt = 0

    function update(sample) {
        // A sample that cannot be explained by its own round trip means the
        // local clock was changed: older exchanges no longer apply.
        if (!fresh && Math.abs(sample.offset - offset) > STEP_MS + sample.rtt / 2) samples.length = 0
        samples.push(sample)
        if (samples.length > WINDOW) samples.shift()
        // Low-RTT exchanges carry the least queueing asymmetry; weighting the
        // rest down smoothly still lets several good ones average out jitter.
        rtt = Math.min(...samples.map(entry => entry.rtt))
        let weight = 0
        let total = 0
        for (const entry of samples) {
            const share = Math.exp(-(entry.rtt - rtt) / RTT_SCALE_MS)
            weight += share
            total += share * entry.offset
        }
        const target = total / weight
        if (fresh || Math.abs(target - offset) > STEP_MS) offset = target
        else offset += (target - offset) * EASE
        if (fresh || Math.abs(offset - displayOffset) > DISPLAY_HYSTERESIS_MS) displayOffset = Math.round(offset)
        synced = true
        fresh = false
    }

    return {
        // One completed exchange in local ms (sentAt, receivedAt) and room ms.
        sample(sentAt, roomTime, receivedAt = now()) {
            const roundTrip = receivedAt - sentAt
            if (!Number.isFinite(roundTrip) || roundTrip < 0 || roundTrip > 30000 || !Number.isFinite(roomTime)) return false
            update({ offset: roomTime - (sentAt + receivedAt) / 2, rtt: roundTrip })
            return true
        },
        // A new connection may reach a different room host: forget old
        // exchanges and take the next one directly, but keep the estimate.
        reset() {
            samples.length = 0
            fresh = true
        },
        get synced() { return synced },
        get offset() { return offset },
        get displayOffset() { return displayOffset },
        get rtt() { return rtt },
        roomNow() {
            return Math.round(now() + offset)
        },
        // Room time for stamping outgoing samples: like roomNow(), but slews
        // toward a changed estimate instead of jumping (steps beyond STEP_MS).
        stampNow() {
            const local = now()
            if (stampOffset == null || Math.abs(offset - stampOffset) > STEP_MS) stampOffset = offset
            else {
                const step = Math.max(0, local - stampedAt) * STAMP_SLEW
                stampOffset += Math.max(-step, Math.min(step, offset - stampOffset))
            }
            stampedAt = local
            return Math.round(local + stampOffset)
        },
        toRoom(localTime) {
            return Math.round(localTime + displayOffset)
        },
        toLocal(roomTime) {
            return roomTime - displayOffset
        },
    }
}
