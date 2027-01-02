import { rememberVideoLink } from '../utils/lightboxNavigation'
import SiteSelect from '../components/SiteSelect'
import { memo, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import AlbumCard from '../components/AlbumCard'
import SkeletonGrid from '../components/SkeletonGrid'
import { fetchAlbumsPage } from '../utils/api'
import './Search.css'
import {
    CatalogPaginationError,
    deleteCatalogSnapshot,
    getCatalogSnapshot,
    loadCompleteCatalog,
    reconcilePublicCatalogItems,
    setCatalogSnapshot,
} from '../utils/catalogState'

const PAGE_SIZE = 100
const CATALOGS = [
    { key: 'public-photos', type: 'photo' },
    { key: 'public-videos', type: 'video' },
]
const TYPE_OPTIONS = new Set(['all', 'photo', 'video'])
const SORT_OPTIONS = new Set(['newest', 'oldest', 'title'])
const SEARCH_CARD_SIZES = '(max-width: 720px) calc(100vw - 3rem), (max-width: 1080px) 50vw, (min-width: 2200px) calc((90vw - 3rem) / 4), (min-width: 1850px) calc((90vw - 3rem) / 3), (min-width: 1440px) 520px, 400px'

const SearchResults = memo(function SearchResults({ albums }) {
    return <div className="archive-search-results">
        {albums.map(album => <AlbumCard key={album.albumId} album={album} onNavigate={rememberVideoLink} imageSizes={SEARCH_CARD_SIZES} />)}
    </div>
})

function initialCatalogs() {
    return Object.fromEntries(CATALOGS.map(({ key, type }) => {
        const snapshot = getCatalogSnapshot(key)
        return [type, snapshot?.items || []]
    }))
}

function normalizeSearchValue(value) {
    return String(value || '').trim().toLocaleLowerCase()
}

function albumTimestamp(album) {
    const timestamp = Date.parse(album?.createdAt || '')
    return Number.isFinite(timestamp) ? timestamp : 0
}

function albumYear(album) {
    const timestamp = albumTimestamp(album)
    return timestamp ? String(new Date(timestamp).getFullYear()) : ''
}

function mergeCatalogs(catalogs) {
    const unique = new Map()
    for (const album of [...(catalogs.photo || []), ...(catalogs.video || [])]) {
        if (album?.albumId) unique.set(album.albumId, album)
    }
    return [...unique.values()]
}

const titleCollator = new Intl.Collator(undefined, { sensitivity: 'base' })
const defaultCollator = new Intl.Collator()

export default function Search() {
    const [searchParams, setSearchParams] = useSearchParams()
    const location = useLocation()
    const urlQuery = searchParams.get('q') || ''
    const [draft, setDraft] = useState(() => ({ key: location.key, query: urlQuery }))
    // External navigation wins immediately, including Back while a URL update
    // is pending. The input itself never waits for a timer or result rendering.
    if (draft.key !== location.key) setDraft({ key: location.key, query: urlQuery })
    const query = draft.key === location.key ? draft.query : urlQuery
    const resultQuery = useDeferredValue(query)

    useEffect(() => {
        if (query === urlQuery) return undefined
        const timer = window.setTimeout(() => {
            const next = new URLSearchParams(searchParams)
            if (query) next.set('q', query)
            else next.delete('q')
            setSearchParams(next, { replace: true })
        }, 150)
        return () => window.clearTimeout(timer)
    }, [query, urlQuery, searchParams, setSearchParams, location.key])
    const [albumsByType, setAlbumsByType] = useState(initialCatalogs)
    const [loading, setLoading] = useState(() => CATALOGS.some(({ key }) => {
        const snapshot = getCatalogSnapshot(key)
        return !snapshot || snapshot.stale || Boolean(snapshot.nextCursor)
    }))
    const [error, setError] = useState(null)
    const [loadAttempt, setLoadAttempt] = useState(0)

    useEffect(() => {
        const controller = new AbortController()

        const loadCatalog = async ({ key, type }) => {
            const snapshot = getCatalogSnapshot(key)
            const hasFreshSnapshot = Boolean(snapshot && !snapshot.stale)
            let lastSaved
            const save = ({ items, nextCursor }) => {
                const reconciled = reconcilePublicCatalogItems(items, type)
                setCatalogSnapshot(key, { items: reconciled, nextCursor })
                setAlbumsByType((current) => ({ ...current, [type]: reconciled }))
                lastSaved = items
            }

            try {
                const result = await loadCompleteCatalog({
                    fetchPage: (cursor) => fetchAlbumsPage({
                        visibility: 'public',
                        type,
                        limit: PAGE_SIZE,
                        cursor,
                    }, { signal: controller.signal }),
                    initialItems: hasFreshSnapshot ? snapshot.items : [],
                    initialCursor: hasFreshSnapshot ? snapshot.nextCursor : null,
                    hasInitialPage: hasFreshSnapshot,
                    signal: controller.signal,
                    publishIntervalMs: 100,
                    onPage: save,
                })
                if (!controller.signal.aborted && result.items !== lastSaved) save(result)
            } catch (requestError) {
                if (
                    requestError instanceof CatalogPaginationError
                    || ['BAD_CURSOR', 'REPEATED_CURSOR'].includes(requestError?.code)
                ) {
                    deleteCatalogSnapshot(key)
                }
                throw requestError
            }
        }

        Promise.allSettled(CATALOGS.map(loadCatalog))
            .then((results) => {
                if (controller.signal.aborted) return
                const failure = results.find(({ status, reason }) => (
                    status === 'rejected' && reason?.name !== 'AbortError'
                ))
                if (failure) {
                    setError(failure.reason?.message || 'Part of the archive could not be loaded.')
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false)
            })

        return () => controller.abort()
    }, [loadAttempt])

    const albums = useMemo(() => mergeCatalogs(albumsByType), [albumsByType])
    const searchIndex = useMemo(() => albums.map(album => ({
        album,
        timestamp: albumTimestamp(album),
        year: albumYear(album),
        text: [album.title, album.description, album.category].map(normalizeSearchValue).join('\n'),
    })), [albums])
    const categories = useMemo(() => [...new Set(
        albums.map((album) => album.category || 'Uncategorized'),
    )].sort((left, right) => {
        if (left === 'Uncategorized') return 1
        if (right === 'Uncategorized') return -1
        return left.localeCompare(right)
    }), [albums])
    const years = useMemo(() => [...new Set(searchIndex.map(item => item.year).filter(Boolean))]
        .sort((left, right) => Number(right) - Number(left)), [searchIndex])

    const requestedType = searchParams.get('type') || 'all'
    const type = TYPE_OPTIONS.has(requestedType) ? requestedType : 'all'
    const requestedSort = searchParams.get('sort') || 'newest'
    const sort = SORT_OPTIONS.has(requestedSort) ? requestedSort : 'newest'
    const category = categories.includes(searchParams.get('category')) ? searchParams.get('category') : 'all'
    const year = years.includes(searchParams.get('year')) ? searchParams.get('year') : 'all'

    const orderedIndex = useMemo(() => [...searchIndex].sort((left, right) => {
        if (sort === 'title') {
            return titleCollator.compare(String(left.album.title || ''), String(right.album.title || ''))
                || defaultCollator.compare(String(left.album.albumId), String(right.album.albumId))
        }
        const direction = sort === 'oldest' ? 1 : -1
        return (left.timestamp - right.timestamp) * direction
            || defaultCollator.compare(String(left.album.title || ''), String(right.album.title || ''))
    }), [searchIndex, sort])

    const results = useMemo(() => {
        // Every word must appear, in any order and in any of the three texts.
        const words = normalizeSearchValue(resultQuery).split(/\s+/).filter(Boolean)
        return orderedIndex
            .filter(({ album, year: indexedYear, text }) => {
                if (type === 'video' && album.type !== 'video') return false
                if (type === 'photo' && album.type === 'video') return false
                if (category !== 'all' && (album.category || 'Uncategorized') !== category) return false
                if (year !== 'all' && indexedYear !== year) return false
                return words.every((word) => text.includes(word))
            })
            .map(item => item.album)
    }, [orderedIndex, category, resultQuery, type, year])

    const updateParam = (name, value, defaultValue = 'all') => {
        const next = new URLSearchParams(searchParams)
        if (query) next.set('q', query)
        else next.delete('q')
        if (!value || value === defaultValue) next.delete(name)
        else next.set(name, value)
        setSearchParams(next, { replace: true })
    }

    const clearFilters = () => setSearchParams({}, { replace: true })
    const hasFilters = Boolean(query.trim())
        || type !== 'all'
        || category !== 'all'
        || year !== 'all'
        || sort !== 'newest'

    return (
        <div className="archive-search-page animate-fade-in pt-[74px]">
            <header className="archive-search-header max-w-7xl mx-auto px-6 pt-14 pb-8 md:pt-20 md:pb-12">
                <div className="linen-section-heading">
                    <span>Archive search</span>
                    <h1 className="font-serif text-4xl md:text-6xl font-normal text-charcoal">Find a photograph or film</h1>
                    <p>Search every public photo and video album by title, description, category, or date.</p>
                </div>
            </header>

            <section className="max-w-7xl mx-auto px-6 pb-20 md:pb-28" aria-labelledby="archive-search-controls">
                <h2 id="archive-search-controls" className="sr-only">Search and filter the archive</h2>
                <div className="archive-search-controls">
                    <div className="archive-search-query">
                        <label htmlFor="archive-search-input">Search the archive</label>
                        <span className="archive-search-input-wrap">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="m21 21-4.35-4.35m2.35-5.65a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z" />
                            </svg>
                            <input
                                id="archive-search-input"
                                type="search"
                                value={query}
                                onChange={(event) => setDraft({ key: location.key, query: event.target.value })}
                                placeholder="Try wildlife, Spain, portraits…"
                                autoComplete="off"
                            />
                            {query && (
                                <button type="button" onClick={() => updateParam('q', '', '')} aria-label="Clear search">
                                    Clear
                                </button>
                            )}
                        </span>
                    </div>

                    <div className="archive-search-filter-grid">
                        <label>
                            <span>Format</span>
                            <SiteSelect value={type} onChange={(value) => updateParam('type', value)} aria-label="Format" options={[{ value: 'all', label: 'Photos & videos' }, { value: 'photo', label: 'Photos' }, { value: 'video', label: 'Videos' }]} />
                        </label>
                        <label>
                            <span>Category</span>
                            <SiteSelect value={category} onChange={(value) => updateParam('category', value)} aria-label="Category" options={[{ value: 'all', label: 'All categories' }, ...categories.map(value => ({ value, label: value }))]} />
                        </label>
                        <label>
                            <span>Year</span>
                            <SiteSelect value={year} onChange={(value) => updateParam('year', value)} aria-label="Year" options={[{ value: 'all', label: 'All years' }, ...years.map(value => ({ value, label: value }))]} />
                        </label>
                        <label>
                            <span>Order</span>
                            <SiteSelect value={sort} onChange={(value) => updateParam('sort', value, 'newest')} aria-label="Order" options={[{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }, { value: 'title', label: 'Title A–Z' }]} />
                        </label>
                    </div>
                </div>

                <div className="archive-search-summary" aria-live="polite" aria-busy={query !== resultQuery}>
                    <p>
                        <strong>{results.length}</strong> {results.length === 1 ? 'album' : 'albums'}
                        {resultQuery.trim() ? <> matching “{resultQuery.trim()}”</> : ' in the public archive'}
                    </p>
                    {hasFilters && <button type="button" onClick={clearFilters}>Reset search</button>}
                </div>

                {loading && albums.length === 0 && <SkeletonGrid count={6} />}
                {loading && albums.length > 0 && (
                    <p className="archive-search-loading" role="status" aria-busy="true">Refreshing the complete archive…</p>
                )}
                {error && (
                    <div className="archive-search-error" role="alert">
                        <p>{error}</p>
                        <button
                            type="button"
                            onClick={() => {
                                setError(null)
                                setLoading(true)
                                setLoadAttempt((attempt) => attempt + 1)
                            }}
                        >
                            Try again
                        </button>
                    </div>
                )}

                {results.length > 0 && (
                    <SearchResults albums={results} />
                )}

                {!loading && !error && results.length === 0 && (
                    <div className="archive-search-empty">
                        <span aria-hidden="true">No. 00</span>
                        <h2>No albums found</h2>
                        <p>Try a broader phrase or reset the filters to browse the full archive.</p>
                        {hasFilters && <button type="button" onClick={clearFilters}>Show the full archive</button>}
                    </div>
                )}
            </section>
        </div>
    )
}
