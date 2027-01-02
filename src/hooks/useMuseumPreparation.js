import { startTransition, useEffect, useState } from 'react'
import { prioritizeMuseumPreloadRooms } from '../utils/museumLayout'

function initialState(rooms, initialIds) {
    const valid = new Set(rooms.map(room => room.id))
    const ids = [...new Set(initialIds || [])].filter(id => valid.has(id)).slice(0, 2)
    const initial = new Set(ids)
    return { rooms, constructed: initial, ready: initial, pending: null }
}

// Whoever comes back into a room finds it ready. All others are constructed and
// uploaded once the start screen is up, one per idle turn, the first bay first,
// retaining their opaque gates until preparation ends.
export default function useMuseumPreparation({ rooms, initialIds, nearbyIds, enabled, busy, prepare, onError }) {
    const [state, setState] = useState(() => initialState(rooms, initialIds))
    if (state.rooms !== rooms) setState(initialState(rooms, initialIds))

    useEffect(() => {
        if (!enabled || state.pending || state.constructed.size >= rooms.length) return
        const approaching = nearbyIds?.map(id => rooms.find(room => room.id === id))
            .find(room => room && !state.constructed.has(room.id))
        const room = approaching || prioritizeMuseumPreloadRooms(rooms, nearbyIds?.[0], 3)
            .find(item => !state.constructed.has(item.id))
        if (!room) return
        let timer
        const advance = () => {
            // A visitor holding movement against a gate must never starve that
            // room. Prepare approaching bays while moving; leave distant work idle.
            if (document.hidden || (busy() && !approaching) || navigator.scheduling?.isInputPending?.()) {
                timer = window.setTimeout(advance, 200)
                return
            }
            // (A slice of it at a time, and whatever the visitor does comes first: put up
            // in one go, a room held up the press of Begin for as long as it took. This
            // may be asked for once more before it has been: one room at a time all the same.)
            startTransition(() => setState(current => (current.pending || current.constructed.has(room.id) ? current : {
                ...current, constructed: new Set([...current.constructed, room.id]), pending: room,
            })))
        }
        // The first at once: it is behind the start screen's panel.
        timer = window.setTimeout(advance, state.constructed.size ? 250 : 0)
        return () => window.clearTimeout(timer)
    }, [enabled, rooms, nearbyIds, state, busy])

    useEffect(() => {
        if (!enabled || !state.pending) return
        const controller = new AbortController()
        const room = state.pending
        // Effects run after the new room's geometry and atlases have committed.
        Promise.resolve().then(() => prepare(room, controller.signal)).then(() => {
            if (!controller.signal.aborted) setState(current => ({
                ...current, ready: new Set([...current.ready, room.id]), pending: null,
            }))
        }).catch(cause => {
            if (!controller.signal.aborted) onError(cause)
        })
        return () => controller.abort()
    }, [enabled, state.pending, prepare, onError])

    return state
}
