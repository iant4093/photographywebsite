// The gallery's own speed test (?speed-test): what it walks past, and what it makes
// of the frames it saw there. Nothing here knows an album, a room or how many there
// are; the walking itself is in MuseumSpeedTest.jsx.

// Longer than this and a picture that moves is seen to catch; longer than that, to stop.
const HITCH_MS = 34
const FREEZE_MS = 100
// (A frame in which nothing went more than half a centimetre or a third of a degree.)
const STILL_M = 0.005
const STILL_RAD = 0.006

export const museumSpeedTestWanted = (search = window.location.search) => new URLSearchParams(search).has('speed-test')
// How many kinds of photo room to step into: three, or ?speed-test=8 (npm run check:gallery).
export const speedTestRooms = (search = window.location.search) => Number(new URLSearchParams(search).get('speed-test')) || 3

const albumSize = painting => Number(painting.album?.imageCount) || 0
// The nearest album worth walking through, seen from the entrance, and its room; with
// none of that size, the largest there is.
export function speedTestAlbum(layout, atLeast = 12) {
    const all = layout.rooms.flatMap(room => room.paintings.filter(painting => painting.album).map(painting => ({ room, painting })))
    const far = ({ room, painting }) => Math.abs(layout.spawn[2] - room.centerZ) + Math.abs(painting.position[0])
    const large = all.filter(({ painting }) => albumSize(painting) >= atLeast).sort((a, z) => far(a) - far(z))
    return large[0] ?? all.sort((a, z) => albumSize(z.painting) - albumSize(a.painting))[0] ?? null
}

// Where to stand before a picture, and which way that is to look.
export const speedTestStand = ({ position, normal }, distance = 2.1) => ({
    x: position[0] + normal[0] * distance,
    z: position[2] + normal[2] * distance,
    yaw: Math.atan2(normal[0], normal[2]),
})

// The way there: round the desk, down the hall, in through the middle of the doorway.
export function speedTestWay(layout, { room, painting }) {
    const aside = (layout.desk.size[0] / 2 + 1) * room.side
    const stand = speedTestStand(painting)
    return {
        hall: [
            { x: aside, z: layout.desk.position[2] + 1.6 },
            { x: aside, z: layout.desk.position[2] - 1.6 },
            { x: 0, z: room.centerZ },
        ],
        door: { x: room.innerX - room.side * 1.1, z: room.centerZ },
        // (Along the pictures: what is on show stands in the middle.)
        inside: [{ x: room.innerX + room.side * 1.6, z: room.centerZ }, { x: room.innerX + room.side * 3.2, z: stand.z }, stand],
    }
}

// Photographs to step into: of as many kinds of room as there are, the nearest of each.
export function speedTestPrints(wing, themeOf, count) {
    const kinds = new Map()
    for (const print of wing.bays.flatMap(bay => bay.prints)) {
        const kind = themeOf(print)
        if (!kinds.has(kind)) kinds.set(kind, print)
    }
    return [...kinds.values()].slice(0, count)
}

const sorted = list => [...list].sort((a, z) => a - z)
const middle = list => (list.length ? sorted(list)[list.length >> 1] : 0)
const at = (list, share) => (list.length ? sorted(list)[Math.min(list.length - 1, Math.floor(list.length * share))] : 0)

// One part of the walk: `frames` of { ms, went (metres), turned (radians) }.
export function summariseFrames(frames) {
    const moving = frames.filter(frame => frame.went > STILL_M || frame.turned > STILL_RAD)
    const still = frames.filter(frame => !moving.includes(frame))
    const over = (list, ms) => list.filter(frame => frame.ms > ms)
    const time = frames.reduce((sum, frame) => sum + frame.ms, 0)
    return {
        seconds: time / 1000,
        fps: time ? 1000 * frames.length / time : 0,
        typical: middle(frames.map(frame => frame.ms)),
        slow: at(frames.map(frame => frame.ms), 0.95),
        freezes: over(moving, FREEZE_MS).length,
        hitches: over(moving, HITCH_MS).length - over(moving, FREEZE_MS).length,
        worst: Math.max(0, ...moving.map(frame => frame.ms)),
        resting: over(still, HITCH_MS).reduce((sum, frame) => sum + frame.ms, 0),
    }
}

// In a sentence: whoever runs it wants to know that before any number.
export function speedTestVerdict(parts) {
    const freezes = parts.reduce((sum, part) => sum + part.freezes, 0)
    const hitches = parts.reduce((sum, part) => sum + part.hitches, 0)
    const time = parts.reduce((sum, part) => sum + part.seconds, 0)
    const fps = time ? parts.reduce((sum, part) => sum + part.fps * part.seconds, 0) / time : 0
    const pace = fps >= 50 ? '' : fps >= 28 ? 'The picture is a little slow throughout. ' : 'The picture is slow throughout. '
    if (freezes) return `${pace}It froze ${['', 'once', 'twice'][freezes] ?? `${freezes} times`} while moving.`
    if (hitches > 6) return `${pace}No freezes, but ${hitches} small hitches while moving.`
    if (pace) return `${pace.trim()} It never froze.`
    return hitches ? 'Smooth, with hardly a hitch.' : 'Smooth from start to finish.'
}

const round = (value, digits = 0) => Number(value).toFixed(digits)
// As text, to be sent to somebody.
export function speedTestReport({ device, loading, parts, entries, version }) {
    const total = { f: parts.reduce((s, p) => s + p.freezes, 0), h: parts.reduce((s, p) => s + p.hitches, 0) }
    return [
        'Gallery speed test',
        speedTestVerdict(parts),
        '',
        `Device: ${device.graphics}`,
        `Browser: ${device.browser}`,
        `Screen: ${device.screen}; picture ${device.picture}; ${device.cores} cores${device.memory ? `, ${device.memory} GB or more` : ''}`,
        `Ready to enter after: ${round(loading / 1000, 1)} s`,
        `Freezes while moving: ${total.f}; small hitches: ${total.h}`,
        '',
        ...parts.map(part => `${part.name}: ${round(part.fps)} fps, slowest 5% ${round(part.slow)} ms, freezes ${part.freezes}, hitches ${part.hitches}, worst ${round(part.worst)} ms, pauses at rest ${round(part.resting)} ms, shaders ${part.shaders}`),
        '',
        ...entries.map(entry => `${entry.name}: in after ${round(entry.ms / 1000, 1)} s`),
        ...(version ? ['', `Build: ${version}`] : []),
    ].join('\n')
}

// How long stepping in took, in a sentence.
export function speedTestEntries(entries) {
    const seconds = entry => (entry.ms / 1000).toFixed(1)
    const rooms = entries.filter(entry => entry.name.startsWith('Photo room')).map(seconds)
    const [album, curtain] = ['The album', 'Waiting at the curtain'].map(name => entries.find(entry => entry.name === name))
    return [
        curtain && `The curtain opened after ${seconds(curtain)} s.`,
        album && `Stepping into the album took ${seconds(album)} s${rooms.length ? `, into the photo rooms ${rooms.join(', ')} s` : ''}.`,
    ].filter(Boolean).join(' ')
}

// "ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)": the chip alone.
export function chipName(renderer) {
    const inside = renderer.match(/^ANGLE \([^,]*, (.*)\)$/)?.[1]
    if (!inside) return renderer
    return inside.replace(/^ANGLE [\w ]*Renderer: /, '').replace(/,[^,]*$/, '').replace(/ \(0x[\da-f]+\)| Direct3D.*$| \(TM\)|\(R\)/gi, '').trim() || renderer
}

// "Chrome 159 on Windows": enough to know it by, and no more than that.
export function browserName(agent) {
    const [, name, version] = agent.match(/(Edg|OPR|SamsungBrowser|Firefox|FxiOS|CriOS)\/(\d+)/)
        ?? agent.match(/(Chrome)\/(\d+)/) ?? agent.match(/(Version)\/(\d+).*Safari/) ?? [null, 'Unknown browser', '']
    const called = { Edg: 'Edge', OPR: 'Opera', SamsungBrowser: 'Samsung Internet', FxiOS: 'Firefox', CriOS: 'Chrome', Version: 'Safari' }[name] ?? name
    const system = /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows'
        : /CrOS/.test(agent) ? 'ChromeOS' : /Mac OS X/.test(agent) ? 'Mac' : /Linux/.test(agent) ? 'Linux' : ''
    return `${called}${version ? ` ${version}` : ''}${system ? ` on ${system}` : ''}`
}
