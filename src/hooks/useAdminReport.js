import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/auth'
import { onApiCacheClear } from '../utils/api'

// Loads an admin report and keeps the last good copy when a refresh fails, so
// pages can show "Refresh failed. Showing last data." instead of going blank.
//   const report = useAdminReport((token, { signal }) => fetchX(token, { signal }), range, { cacheKey: `x:${range}` })
//   report.data, report.error, report.loading, report.refreshing, report.stale, report.refresh()
//
// With a cacheKey the result is kept for the session and shared by every
// screen that uses the same key: a revisit shows the saved copy at once and
// reloads it quietly when it is over a minute old. refresh() always reloads.
// Keys starting with "albums:" go stale whenever album data changes.
const FRESH_MS = 60_000
const CACHE_LIMIT = 40
const cache = new Map()
let generation = 0

export function clearAdminReportCache({ sessionChanged = true } = {}) {
    if (sessionChanged) {
        generation += 1
        cache.clear()
        return
    }
    for (const [cacheKey, entry] of cache) {
        if (cacheKey.startsWith('albums:')) cache.set(cacheKey, { ...entry, at: 0 })
    }
}

onApiCacheClear(clearAdminReportCache)

function cached(cacheKey) {
    return cacheKey ? cache.get(cacheKey) || null : null
}

function isFresh(entry) {
    return Boolean(entry) && Date.now() - entry.at < FRESH_MS
}

function remember(cacheKey, data) {
    cache.delete(cacheKey)
    cache.set(cacheKey, { data, at: Date.now() })
    while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value)
}

export function useAdminReport(load, key = '', { cacheKey = '' } = {}) {
    const { getIdToken } = useAuth()
    const loader = useRef(load)
    const [version, setVersion] = useState(0)
    const request = `${cacheKey}\u0000${key}\u0000${version}`
    const [data, setData] = useState(() => cached(cacheKey)?.data ?? null)
    const [error, setError] = useState('')
    // The request whose result is in hand (or a fresh saved copy stood in).
    const [settled, setSettled] = useState(() => (isFresh(cached(cacheKey)) ? request : null))
    // A request that only refreshes a saved copy, so pages need not show it.
    const [quiet, setQuiet] = useState(() => (cached(cacheKey) ? request : null))
    const [seen, setSeen] = useState({ request, version })

    // New key: show its saved copy right away. refresh() skips the cache.
    if (seen.request !== request) {
        const forced = seen.version !== version
        setSeen({ request, version })
        const entry = forced ? null : cached(cacheKey)
        if (entry) {
            setData(entry.data)
            setError('')
            if (isFresh(entry)) setSettled(request)
            else setQuiet(request)
        }
    }

    useEffect(() => { loader.current = load })

    const skip = settled === request
    useEffect(() => {
        if (skip) return undefined
        const controller = new AbortController()
        const startedIn = generation
        getIdToken()
            .then(token => loader.current(token, { signal: controller.signal }))
            .then(result => {
                if (controller.signal.aborted) return
                if (cacheKey && startedIn === generation) remember(cacheKey, result)
                setData(result)
                setError('')
            })
            .catch(requestError => {
                if (controller.signal.aborted || requestError?.name === 'AbortError') return
                setError(requestError?.message || 'Couldn’t load this report.')
            })
            .finally(() => { if (!controller.signal.aborted) setSettled(request) })
        return () => controller.abort()
    }, [cacheKey, getIdToken, request, skip])

    const refresh = useCallback(() => setVersion(value => value + 1), [])
    const loading = !skip
    return {
        data,
        error,
        loading,
        // Reloading over data the person asked to replace (refresh, new range).
        refreshing: loading && data !== null && quiet !== request,
        refresh,
        stale: Boolean(error && data),
    }
}
