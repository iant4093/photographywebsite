import { describe, expect, it } from 'vitest'
import { MUSEUM_AVATARS, museumAvatarForRosterVisitor, museumAvatarForVisitor } from './museumAvatars'
import {
    MUSEUM_AVATAR_KEY, MUSEUM_JOIN_MODE_KEY, museumMultiplayerUrl, readMuseumAvatarId, readMuseumJoinMode, writeMuseumAvatarId,
    writeMuseumJoinMode,
} from './museumMultiplayerJoin'

function memoryStorage(initial = {}) {
    const values = new Map(Object.entries(initial))
    return {
        values,
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, String(value)),
    }
}

const blockedStorage = {
    getItem() { throw new Error('denied') },
    setItem() { throw new Error('denied') },
}

describe('museum multiplayer endpoint', () => {
    it('accepts only WebSocket URLs', () => {
        expect(museumMultiplayerUrl('wss://rooms.example.invalid/museum')).toBe('wss://rooms.example.invalid/museum')
        expect(museumMultiplayerUrl(' ws://127.0.0.1:8787 ')).toBe('ws://127.0.0.1:8787/')
        expect(museumMultiplayerUrl('https://rooms.example.invalid')).toBeNull()
        expect(museumMultiplayerUrl('not a url')).toBeNull()
        expect(museumMultiplayerUrl('')).toBeNull()
        expect(museumMultiplayerUrl(undefined)).toBeNull()
    })
})

describe('museum join preferences', () => {
    it('defaults to visiting together and remembers the choice', () => {
        const storage = memoryStorage()
        expect(readMuseumJoinMode(storage)).toBe('together')
        expect(writeMuseumJoinMode(storage, 'alone')).toBe(true)
        expect(storage.values.get(MUSEUM_JOIN_MODE_KEY)).toBe('alone')
        expect(readMuseumJoinMode(storage)).toBe('alone')
    })

    it('ignores unknown modes', () => {
        const storage = memoryStorage({ [MUSEUM_JOIN_MODE_KEY]: 'spectate' })
        expect(readMuseumJoinMode(storage)).toBe('together')
        expect(writeMuseumJoinMode(storage, 'spectate')).toBe(false)
        expect(storage.values.get(MUSEUM_JOIN_MODE_KEY)).toBe('spectate')
    })

    it('picks a random avatar for a first visit and keeps a remembered one', () => {
        const storage = memoryStorage()
        expect(readMuseumAvatarId(storage, () => 0)).toBe(MUSEUM_AVATARS[0].id)
        expect(readMuseumAvatarId(storage, () => 0.999999)).toBe(MUSEUM_AVATARS.at(-1).id)
        expect(writeMuseumAvatarId(storage, 'mei')).toBe(true)
        expect(storage.values.get(MUSEUM_AVATAR_KEY)).toBe('mei')
        expect(readMuseumAvatarId(storage, () => 0)).toBe('mei')
    })

    it('rejects avatars that do not exist', () => {
        const storage = memoryStorage({ [MUSEUM_AVATAR_KEY]: 'nobody' })
        expect(readMuseumAvatarId(storage, () => 0.5)).toBe(MUSEUM_AVATARS[5].id)
        expect(writeMuseumAvatarId(storage, 'nobody')).toBe(false)
    })

    it('still works when browser storage is blocked', () => {
        expect(readMuseumJoinMode(blockedStorage)).toBe('together')
        expect(writeMuseumJoinMode(blockedStorage, 'alone')).toBe(false)
        expect(readMuseumAvatarId(blockedStorage, () => 0.1)).toBe(MUSEUM_AVATARS[1].id)
        expect(writeMuseumAvatarId(blockedStorage, 'mei')).toBe(false)
        expect(readMuseumJoinMode(null)).toBe('together')
    })
})

describe('roster avatars', () => {
    it('uses the chosen avatar id, the avatar itself, or a stable fallback', () => {
        const mei = MUSEUM_AVATARS.find(avatar => avatar.id === 'mei')
        expect(museumAvatarForRosterVisitor({ id: 'a', avatar: 'mei' })).toBe(mei)
        expect(museumAvatarForRosterVisitor({ id: 'a', avatarId: 'mei' })).toBe(mei)
        expect(museumAvatarForRosterVisitor({ id: 'a', avatar: mei })).toBe(mei)
        expect(museumAvatarForRosterVisitor({ id: 'visitor-7', avatar: 'unknown' })).toBe(museumAvatarForVisitor('visitor-7'))
        expect(museumAvatarForRosterVisitor({ id: 'visitor-7' })).toBe(museumAvatarForVisitor('visitor-7'))
    })
})
