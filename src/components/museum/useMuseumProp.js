import { useEffect, useLayoutEffect, useRef } from 'react'
import { registerMuseumProp } from '../../utils/museumProps'

// Registers a usable prop while `active` (its room is the one being walked).
// `onUse` and `label` may change every render; the registration does not.
export function useMuseumProp({ id, scope, position, radius = 0.3, label, onUse, active = true }) {
    const latest = useRef({ label, onUse })
    useLayoutEffect(() => { latest.current = { label, onUse } })
    const [x, y, z] = position
    useEffect(() => {
        if (!active || !scope) return undefined
        return registerMuseumProp({
            id: `prop:${id}`,
            scope,
            position: [x, y, z],
            radius,
            get label() { return latest.current.label },
            use: () => latest.current.onUse?.(),
        })
    }, [active, scope, id, x, y, z, radius])
}
