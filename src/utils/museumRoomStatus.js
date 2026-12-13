// What a visitor sees for each state of the shared room. Every state other
// than a live room keeps the walk-through going alone; none of them block.
export const MUSEUM_ROOM_STATUSES = Object.freeze(['connecting', 'open', 'reconnecting', 'full', 'incompatible', 'offline', 'resting', 'limited', 'closed'])

function visitorsHere(count) {
    return count <= 1 ? 'Just you here' : `${count} visitors here`
}

function clockTime(time) {
    try {
        return new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    } catch {
        return null
    }
}

const visitorCount = value => Math.max(0, Math.floor(Number(value) || 0))
const otherVisitors = count => `${count} ${count === 1 ? 'other visitor is' : 'other visitors are'}`

// status: the room's latest status (null before the first one).
// others: other visitors exploring now, anywhere in the gallery.
// nearby: how many of them are in this same world (room, album or photo
// room); all of them when not given. Only those count as "here".
// room/rooms: the hosted room this visitor is in, of how many; shown only
// past the first room, so friends can tell why they missed each other.
// restingUntil: local time the resting room reopens.
// Returns null when there is nothing to show (exploring alone by choice).
export function museumRoomStatusView({ mode, status, others = 0, nearby = others, room = 1, rooms = 1, restingUntil = null }) {
    if (mode !== 'together') return null
    const total = visitorCount(others)
    const here = Math.min(total, visitorCount(nearby))
    const elsewhere = total - here
    switch (MUSEUM_ROOM_STATUSES.includes(status) ? status : 'connecting') {
    case 'open': {
        const where = rooms > 1 && room > 1 ? ` · Room ${room}` : ''
        const away = elsewhere ? ` · ${elsewhere} elsewhere` : ''
        let hint = 'Connected. Other visitors appear as they arrive.'
        if (total && !elsewhere) hint = `${otherVisitors(total)} exploring now.`
        else if (total && !here) hint = `${otherVisitors(total)} exploring another part of the gallery.`
        else if (total) hint = `${otherVisitors(total)} exploring now, ${here} of them here.`
        return { tone: 'live', solo: false, label: `${visitorsHere(here + 1)}${away}${where}`, invite: true, hint }
    }
    case 'reconnecting':
        return { tone: 'pending', solo: false, label: 'Reconnecting…', hint: 'Reconnecting to the other visitors…' }
    case 'full':
        return { tone: 'solo', solo: true, label: 'Gallery is full — exploring alone',
            hint: 'Every shared room is full right now, so you will explore alone.' }
    case 'incompatible':
        return { tone: 'update', solo: true, label: 'Update available — refresh to join others', refresh: true,
            hint: 'A newer version of the gallery is available. Refresh to join other visitors.' }
    case 'offline':
        return { tone: 'solo', solo: true, label: 'Shared gallery unavailable — exploring alone',
            hint: 'Other visitors are unreachable right now, so you will explore alone. It keeps trying in the background.' }
    case 'limited': {
        const time = restingUntil ? clockTime(restingUntil) : null
        return { tone: 'solo', solo: true, label: 'Shared visits paused for your network — exploring alone',
            hint: `Your network has used its share of today's shared gallery, so shared visits from it pause${time ? ` until ${time}` : ' until tomorrow'}. `
                + 'You can keep exploring alone.' }
    }
    case 'resting': {
        const time = restingUntil ? clockTime(restingUntil) : null
        return { tone: 'solo', solo: true, label: 'Shared gallery is resting — exploring alone',
            hint: `The shared gallery is resting${time ? ` until ${time}` : ' until tomorrow'} to stay within its free daily allowance. `
                + 'You can keep exploring alone; it reopens by itself.' }
    }
    case 'closed':
        return { tone: 'solo', solo: true, label: 'Disconnected — exploring alone',
            hint: 'The shared visit ended, so you will explore alone.' }
    default:
        return { tone: 'pending', solo: false, label: 'Connecting…', hint: 'Checking who is here…' }
    }
}

// Join links: `?join=<room>-<invite code>`. Nothing personal: a room index
// and a random code the room gave only to the visitor sharing the link.
const JOIN = /^([1-9]\d?)-([0-9a-z]{12})$/

export function museumJoinLink(href, { room = 1, invite }) {
    if (!invite) return null
    const url = new URL(href)
    url.searchParams.set('join', `${room}-${invite}`)
    url.hash = ''
    return url.href
}

export function parseMuseumJoin(search) {
    const params = typeof search === 'string' ? new URLSearchParams(search) : search
    const match = JOIN.exec(params?.get('join') ?? '')
    return match ? { room: Number(match[1]), invite: match[2] } : null
}

// The album a world's space names (`album:<albumId>:<count>`, or a photo room
// inside it, `photo:<albumId>:<print>:<theme>`), if any. A friend in a photo
// room is joined in its album.
export function museumAlbumIdOfSpace(space) {
    const match = /^album:(.+):\d+$/.exec(space ?? '') ?? /^photo:(.+):\d+:[a-z-]+$/.exec(space ?? '')
    return match ? match[1] : null
}

// A short line for how following a join link went.
export function museumFollowMessage(result) {
    if (!result) return ''
    if (result.status === 'resting') return 'The shared gallery is resting, so you are exploring alone for now.'
    if (result.status === 'limited') return 'Shared visits are paused for your network today, so you are exploring alone.'
    if (result.status && result.status !== 'open') return 'Could not reach your friend’s gallery, so you are exploring alone.'
    if (!result.found && result.requestedRoom && result.room !== result.requestedRoom) {
        return 'Your friend’s room is full, so you joined another room.'
    }
    if (!result.found) return 'Your friend has left the gallery (or is between rooms), so you start at the entrance.'
    if (result.placed === false) return 'Could not find a clear spot beside your friend, so you start at the entrance.'
    if (result.missingAlbum) return 'Your friend is in an album this gallery cannot open, so you start at the entrance.'
    return result.placed ? 'You joined your friend.' : ''
}
