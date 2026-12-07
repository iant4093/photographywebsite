import { useEffect, useLayoutEffect, useRef } from 'react'
import { registerMuseumProp, relayMuseumProp, rememberedMuseumPropState } from '../../utils/museumProps'

// Registers a usable prop while `active` (its room is the one being walked).
// `onUse` and `label` may change every render; the registration does not.
//
// onUse(event) runs for this visitor's own use ({ remote: false }) and for
// other visitors' ({ remote: true, state?, restore? }, see museumProps.js).
// For this visitor's use it returns false when nothing happened (a cooldown),
// so nobody else is told; props that stay changed return their new state
// (a small integer) and set themselves to `event.state` when told one.
export function useMuseumProp({ id, scope, position, radius = 0.3, label, onUse, active = true }) {
    const latest = useRef({ label, onUse })
    useLayoutEffect(() => { latest.current = { label, onUse } })
    const [x, y, z] = position
    useEffect(() => {
        if (!active || !scope) return undefined
        const key = `prop:${id}`
        const unregister = registerMuseumProp({
            id: key,
            scope,
            position: [x, y, z],
            radius,
            get label() { return latest.current.label },
            use: () => {
                const result = latest.current.onUse?.({ remote: false })
                if (result !== false) relayMuseumProp(scope, key, result)
            },
            receive: event => latest.current.onUse?.(event),
        })
        // Left changed earlier (by anyone): start that way.
        const state = rememberedMuseumPropState(scope, key)
        if (state !== undefined) latest.current.onUse?.({ remote: true, state, restore: true })
        return unregister
    }, [active, scope, id, x, y, z, radius])
}
