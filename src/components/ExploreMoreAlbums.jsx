import { useEffect, useId, useRef, useState } from 'react'
import AlbumCard from './AlbumCard'
import VideoAlbumCard from './VideoAlbumCard'
import { fetchAlbumsPage } from '../utils/api'
import {
    getCatalogSnapshot,
    loadCompleteCatalog,
    reconcilePublicCatalogItems,
    setCatalogSnapshot,
} from '../utils/catalogState'
import { waitForCatalogBrowse } from '../utils/catalogBrowse'
import { selectExploreMoreAlbums } from '../utils/exploreMoreAlbums'

export default function ExploreMoreAlbums({ album, mediaType = album.type === 'video' ? 'video' : 'photo' }) {
    const headingId = useId()
    const albumId = album.albumId
    const category = album.category || 'Uncategorized'
    const scope = JSON.stringify([albumId, category, mediaType])
    const [result, setResult] = useState(null)
    const placeRef = useRef(null)

    useEffect(() => {
        const controller = new AbortController()
        const catalogKey = mediaType === 'video' ? 'public-videos' : 'public-photos'
        const snapshot = getCatalogSnapshot(catalogKey)
        const hasFreshSnapshot = Boolean(snapshot && !snapshot.stale)

        const load = () => loadCompleteCatalog({
            fetchPage: (cursor) => fetchAlbumsPage({
                visibility: 'public',
                type: mediaType,
                limit: 100,
                cursor,
            }, { signal: controller.signal }),
            initialItems: hasFreshSnapshot ? snapshot.items : [],
            initialCursor: hasFreshSnapshot ? snapshot.nextCursor : null,
            hasInitialPage: hasFreshSnapshot,
            signal: controller.signal,
        })
        // A list already in memory shows at once. A request waits until the
        // visitor is near the end of the album.
        const ready = hasFreshSnapshot && !snapshot.nextCursor
            ? load()
            : waitForCatalogBrowse(placeRef.current, controller.signal).then(load)
        ready.then(({ items }) => {
            if (controller.signal.aborted) return
            const catalog = reconcilePublicCatalogItems(items, mediaType)
            if (!hasFreshSnapshot || snapshot.nextCursor) {
                setCatalogSnapshot(catalogKey, { items: catalog, nextCursor: null })
            }
            setResult({
                scope,
                albums: selectExploreMoreAlbums(catalog, { albumId, category, type: mediaType }),
            })
        }).catch(() => {
            // Recommendations are optional; a catalog failure must not interrupt the gallery.
        })

        return () => controller.abort()
    }, [albumId, category, mediaType, scope])

    if (result?.scope !== scope || !result.albums.length) return <div ref={placeRef} />

    return (
        <section aria-labelledby={headingId} className="mt-16 border-t border-warm-border pt-10">
            <div className="mb-8 text-center">
                <h2 id={headingId} className="font-serif text-3xl font-normal text-charcoal">Explore More</h2>
            </div>
            <div className="flex flex-wrap justify-center gap-6 pt-6 pb-10">
                {result.albums.map((relatedAlbum) => (
                    <div key={relatedAlbum.albumId} className="w-full min-w-0 sm:w-[320px] lg:w-[360px]">
                        {mediaType === 'video' ? (
                            <VideoAlbumCard album={relatedAlbum} />
                        ) : (
                            <AlbumCard album={relatedAlbum} showNewFlag preview />
                        )}
                    </div>
                ))}
            </div>
        </section>
    )
}
