import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router'
import { getSavedScroll } from '../utils/scroll'
import { watchScrollPosition } from '../utils/routeScroll'

// Read before the router marks this entry. Reload, Back and a tab the phone
// brings back keep the mark; a fresh link has none and opens at the top.
const openedFresh = typeof window !== 'undefined' && window.history.state == null
    && !['reload', 'back_forward'].includes(window.performance?.getEntriesByType?.('navigation')[0]?.type)

// One owner outside Suspense covers every public and protected route. Each
// history entry owns its position, including separate visits to the same URL.
export default function RouteScrollRestoration() {
    const location = useLocation()
    const navigationType = useNavigationType()
    const previous = useRef(null)

    useLayoutEffect(() => {
        const prior = previous.current
        const route = location.pathname + location.search
        const restorePath = location.state?.restoreScroll
        const returning = restorePath
        const opening = openedFresh && (!prior || prior === location)
        const fallback = restorePath ? getSavedScroll(restorePath) : undefined
        const samePage = prior?.pathname === location.pathname && !location.hash
        const isBrowserEntry = (window.history.state?.key || 'default') === location.key
            && window.location.pathname + window.location.search + window.location.hash === route + location.hash
        if (isBrowserEntry) window.history.scrollRestoration = 'manual'
        const stop = watchScrollPosition({
            key: `${location.key}:${route}${location.hash}`,
            historyKey: isBrowserEntry ? location.key : undefined,
            historyTraversal: isBrowserEntry && navigationType === 'POP',
            route,
            restore: (navigationType === 'POP' && !opening) || returning,
            restoreRoute: returning,
            fallback,
            hash: location.hash,
            // Updating filters or removing a shared-photo query must not jump
            // the viewport. POP still restores that particular history entry.
            preserve: samePage && navigationType !== 'POP',
        })
        previous.current = location
        return stop
    }, [location, navigationType])

    return null
}
