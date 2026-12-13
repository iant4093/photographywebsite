import { describe, expect, it } from 'vitest'
import {
    MUSEUM_ROOM_STATUSES, museumAlbumIdOfSpace, museumFollowMessage, museumJoinLink, museumRoomStatusView, parseMuseumJoin,
} from './museumRoomStatus'

describe('museum room status', () => {
    it('shows nothing while exploring alone by choice', () => {
        expect(museumRoomStatusView({ mode: 'alone', status: 'open', others: 3 })).toBeNull()
    })

    it('counts this visitor with the others in a live room', () => {
        expect(museumRoomStatusView({ mode: 'together', status: 'open', others: 2 })).toMatchObject({
            tone: 'live', solo: false, label: '3 visitors here', hint: '2 other visitors are exploring now.',
        })
        expect(museumRoomStatusView({ mode: 'together', status: 'open', others: 1 }).hint).toBe('1 other visitor is exploring now.')
        expect(museumRoomStatusView({ mode: 'together', status: 'open', others: 0 }).label).toBe('Just you here')
    })

    it('counts as here only the visitors in this same world', () => {
        expect(museumRoomStatusView({ mode: 'together', status: 'open', others: 1, nearby: 0 })).toMatchObject({
            label: 'Just you here · 1 elsewhere', hint: '1 other visitor is exploring another part of the gallery.',
        })
        expect(museumRoomStatusView({ mode: 'together', status: 'open', others: 3, nearby: 1, room: 2, rooms: 4 })).toMatchObject({
            label: '2 visitors here · 2 elsewhere · Room 2', hint: '3 other visitors are exploring now, 1 of them here.',
        })
        // Never more here than in the whole gallery.
        expect(museumRoomStatusView({ mode: 'together', status: 'open', others: 0, nearby: 2 }).label).toBe('Just you here')
    })

    it('treats an unknown or missing status as still connecting', () => {
        expect(museumRoomStatusView({ mode: 'together', status: null }).label).toBe('Connecting…')
        expect(museumRoomStatusView({ mode: 'together', status: 'mystery' }).tone).toBe('pending')
    })

    it.each([
        ['connecting', 'Connecting…', false],
        ['reconnecting', 'Reconnecting…', false],
        ['full', 'Gallery is full — exploring alone', true],
        ['offline', 'Shared gallery unavailable — exploring alone', true],
        ['resting', 'Shared gallery is resting — exploring alone', true],
        ['limited', 'Shared visits paused for your network — exploring alone', true],
        ['incompatible', 'Update available — refresh to join others', true],
        ['closed', 'Disconnected — exploring alone', true],
    ])('maps %s', (status, label, solo) => {
        const view = museumRoomStatusView({ mode: 'together', status, others: 4 })
        expect(view.label).toBe(label)
        expect(view.solo).toBe(solo)
        expect(view.hint).toBeTruthy()
        expect(Boolean(view.refresh)).toBe(status === 'incompatible')
    })

    it('covers every status in the room contract', () => {
        for (const status of MUSEUM_ROOM_STATUSES) {
            expect(museumRoomStatusView({ mode: 'together', status }).label).not.toBe('')
        }
    })

    it('names the room past the first and says until when the shared gallery rests', () => {
        expect(museumRoomStatusView({ mode: 'together', status: 'open', others: 1, room: 2, rooms: 4 }).label).toBe('2 visitors here · Room 2')
        expect(museumRoomStatusView({ mode: 'together', status: 'open', room: 1, rooms: 4 })).toMatchObject({ label: 'Just you here', invite: true })
        const until = new Date(2026, 11, 4, 16, 0).getTime()
        expect(museumRoomStatusView({ mode: 'together', status: 'resting', restingUntil: until }).hint).toMatch(/resting until .*4.*00/)
        expect(museumRoomStatusView({ mode: 'together', status: 'resting' }).hint).toContain('until tomorrow')
    })

    it('builds and reads join links with nothing but a room and an invite code', () => {
        const link = museumJoinLink('https://site.test/explore/immersive-gallery?museum-fixture=archive&join=1-oldcode00000#x', { room: 2, invite: 'abcdefgh1234' })
        expect(link).toBe('https://site.test/explore/immersive-gallery?museum-fixture=archive&join=2-abcdefgh1234')
        expect(museumJoinLink('https://site.test/', { room: 1, invite: null })).toBeNull()
        expect(parseMuseumJoin(new URL(link).search)).toEqual({ room: 2, invite: 'abcdefgh1234' })
        // A visitor id (which every pose carries) is not an invite.
        for (const bad of ['?join=0-abcdefgh1234', '?join=2-vabcdefgh1', '?join=2', '?join=2-abcdefgh1234-x', '']) expect(parseMuseumJoin(bad)).toBeNull()
        expect(museumAlbumIdOfSpace('album:museum-fixture-archive-1-1:7')).toBe('museum-fixture-archive-1-1')
        expect(museumAlbumIdOfSpace('museum:abc')).toBeNull()
        expect(museumAlbumIdOfSpace(undefined)).toBeNull()
    })

    it('explains how following a join link went', () => {
        expect(museumFollowMessage(null)).toBe('')
        expect(museumFollowMessage({ status: 'resting' })).toContain('resting')
        expect(museumFollowMessage({ status: 'limited' })).toContain('your network')
        expect(museumFollowMessage({ status: 'full' })).toContain('Could not reach')
        expect(museumFollowMessage({ status: 'open', found: false, room: 2, requestedRoom: 1 })).toContain('room is full')
        expect(museumFollowMessage({ status: 'open', found: false, room: 1, requestedRoom: 1 })).toContain('has left')
        expect(museumFollowMessage({ status: 'open', found: true, placed: false })).toContain('clear spot')
        expect(museumFollowMessage({ status: 'open', found: true, missingAlbum: true })).toContain('cannot open')
        expect(museumFollowMessage({ status: 'open', found: true, placed: true })).toBe('You joined your friend.')
        expect(museumFollowMessage({ status: 'open', found: true })).toBe('')
    })
})
