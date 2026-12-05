import { MUSEUM_AVATARS } from './museumAvatars'

export const MUSEUM_JOIN_MODE_KEY = 'ian-photography-museum-join-v1'
export const MUSEUM_AVATAR_KEY = 'ian-photography-museum-avatar-v1'
export const MUSEUM_JOIN_MODES = Object.freeze(['together', 'alone'])

// Production builds enable shared visits only with a WebSocket endpoint.
export function museumMultiplayerUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null
    try {
        const url = new URL(value.trim())
        return url.protocol === 'wss:' || url.protocol === 'ws:' ? url.href : null
    } catch {
        return null
    }
}

function read(storage, key) {
    try {
        return storage?.getItem(key) ?? null
    } catch {
        return null
    }
}

function write(storage, key, value) {
    try {
        storage?.setItem(key, value)
        return true
    } catch {
        // Private browsing can refuse storage; the choice still applies now.
        return false
    }
}

export function readMuseumJoinMode(storage) {
    const stored = read(storage, MUSEUM_JOIN_MODE_KEY)
    return MUSEUM_JOIN_MODES.includes(stored) ? stored : 'together'
}

export function writeMuseumJoinMode(storage, mode) {
    return MUSEUM_JOIN_MODES.includes(mode) && write(storage, MUSEUM_JOIN_MODE_KEY, mode)
}

export function museumAvatarById(id) {
    return MUSEUM_AVATARS.find(avatar => avatar.id === id) ?? null
}

// A remembered avatar, or a random one for a first visit.
export function readMuseumAvatarId(storage, random = Math.random) {
    const stored = read(storage, MUSEUM_AVATAR_KEY)
    if (museumAvatarById(stored)) return stored
    const index = Math.min(MUSEUM_AVATARS.length - 1, Math.floor(Math.max(0, random()) * MUSEUM_AVATARS.length))
    return MUSEUM_AVATARS[index].id
}

export function writeMuseumAvatarId(storage, id) {
    return Boolean(museumAvatarById(id)) && write(storage, MUSEUM_AVATAR_KEY, id)
}
