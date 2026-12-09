// The reception desk telephone: where it stands on the counter, and when it
// rings (a shared happening, the same for every visitor in the gallery).

export const MUSEUM_DESK_PHONE = Object.freeze({
    // From the desk's centre, [x, z]: the counter's left end, clear of the books.
    offset: [-1.94, 0.3],
    // A touch larger than life, like the rest of the desk things, so it reads from the door.
    scale: 1.2,
    // Turned a little towards the front and the middle of the desk.
    yaw: 0.45,
    happening: Object.freeze({ id: 'gallery-phone', every: 420, seconds: 9.5, chance: 0.8 }),
    // Each ring is a double ring ("brr-brring"): two bursts of the bell.
    rings: Object.freeze([0.4, 3.4, 6.4]),
    burst: 0.42,
    gap: 0.2,
})

// 0..1: how hard the bell is going `elapsed` seconds into a ringing (the
// handset shivers with it).
export function museumPhoneRinging(elapsed) {
    const { rings, burst, gap } = MUSEUM_DESK_PHONE
    for (const at of rings) {
        for (const start of [at, at + burst + gap]) {
            const t = elapsed - start
            if (t >= 0 && t <= burst) return Math.min(1, t / 0.04, (burst - t) / 0.06)
        }
    }
    return 0
}
