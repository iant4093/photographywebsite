import { useCallback, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import AdminToasts from '../components/AdminToasts'
import { AdminPage } from '../components/admin/AdminKit'
import AllFavorites from '../components/admin/favorites/AllFavorites'
import SwipeFavorites from '../components/admin/favorites/SwipeFavorites'
import { useFavoriteWriter } from '../components/admin/favorites/favoritesData'
import { useAuth } from '../context/auth'
import { useAdminToasts } from '../hooks/useAdminToasts'
import './FavoriteSwipe.css'

export { SWIPE_THRESHOLD } from '../components/admin/favorites/SwipeFavorites'

const TABS = [
    { id: 'all', label: 'All favorites', description: 'Every favorited photo, by album.' },
    { id: 'swipe', label: 'Swipe', description: 'Swipe right to favorite, left to skip.' },
]
const NONE = new Set()

// Admin: every favorite at a glance (All favorites), or pick new ones one
// photo at a time (Swipe). The tab lives in ?tab=all|swipe. A tab stays
// mounted once shown, so a swipe session survives a look at All favorites;
// each tab reloads the albums the other one changed when it shows again.
export default function FavoriteSwipe() {
    const { getIdToken } = useAuth()
    const { toasts, notify, dismiss } = useAdminToasts()
    const { write, saving } = useFavoriteWriter(getIdToken)
    const [searchParams, setSearchParams] = useSearchParams()
    const tab = searchParams.get('tab') === 'swipe' ? 'swipe' : 'all'
    const [shown, setShown] = useState(() => new Set([tab]))
    const [staleForAll, setStaleForAll] = useState(NONE)
    const [staleForSwipe, setStaleForSwipe] = useState(NONE)
    if (!shown.has(tab)) {
        // A tab shown for the first time loads fresh data anyway.
        setShown(new Set([...shown, tab]))
        if (tab === 'swipe') setStaleForSwipe(NONE)
        else setStaleForAll(NONE)
    }
    const tabRefs = useRef({})

    const markStale = (setter) => (albumId) => setter((current) => (current.has(albumId) ? current : new Set([...current, albumId])))
    const swipeChanged = useCallback((albumId) => markStale(setStaleForAll)(albumId), [])
    const allChanged = useCallback((albumId) => markStale(setStaleForSwipe)(albumId), [])
    const allSeen = useCallback(() => setStaleForAll(NONE), [])
    const swipeSeen = useCallback(() => setStaleForSwipe(NONE), [])

    const selectTab = useCallback((id, focus = false) => {
        setSearchParams((current) => {
            const next = new URLSearchParams(current)
            next.set('tab', id)
            return next
        }, { replace: true })
        if (focus) tabRefs.current[id]?.focus()
    }, [setSearchParams])

    const onTabKeyDown = (event) => {
        const index = TABS.findIndex((item) => item.id === tab)
        const target = {
            ArrowRight: TABS[(index + 1) % TABS.length],
            ArrowLeft: TABS[(index - 1 + TABS.length) % TABS.length],
            Home: TABS[0],
            End: TABS.at(-1),
        }[event.key]
        if (!target) return
        event.preventDefault()
        selectTab(target.id, true)
    }

    const active = TABS.find((item) => item.id === tab)
    const shared = { getIdToken, notify, writeFavorite: write }

    return (
        <AdminPage
            title="Pick favorites"
            description={active.description}
            actions={(
                <div className="admin-segmented favorites-tabs" role="tablist" aria-label="Favorites view" onKeyDown={onTabKeyDown}>
                    {TABS.map((item) => (
                        <button
                            key={item.id}
                            ref={(element) => { tabRefs.current[item.id] = element }}
                            id={`favorites-tab-${item.id}`}
                            type="button"
                            role="tab"
                            aria-selected={tab === item.id}
                            aria-controls={`favorites-panel-${item.id}`}
                            tabIndex={tab === item.id ? 0 : -1}
                            onClick={() => selectTab(item.id)}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
            )}
        >
            <AdminToasts toasts={toasts} dismiss={dismiss} />

            <div id="favorites-panel-all" role="tabpanel" aria-labelledby="favorites-tab-all" hidden={tab !== 'all'}>
                {shown.has('all') && (
                    <AllFavorites
                        {...shared}
                        active={tab === 'all'}
                        staleAlbums={staleForAll}
                        onStaleSeen={allSeen}
                        onChanged={allChanged}
                        onStartSwiping={() => selectTab('swipe', true)}
                    />
                )}
            </div>
            <div id="favorites-panel-swipe" role="tabpanel" aria-labelledby="favorites-tab-swipe" hidden={tab !== 'swipe'}>
                {shown.has('swipe') && (
                    <SwipeFavorites
                        {...shared}
                        active={tab === 'swipe'}
                        saving={saving}
                        staleAlbums={staleForSwipe}
                        onStaleSeen={swipeSeen}
                        onChanged={swipeChanged}
                    />
                )}
            </div>
        </AdminPage>
    )
}
