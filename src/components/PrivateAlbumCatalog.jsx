import { rememberVideoNavigation } from '../utils/lightboxNavigation'
import { albumPath } from '../utils/albumRoutes'
import useNavigationState from '../hooks/useNavigationState'
import { useId, useMemo } from 'react'
import AlbumCard from './AlbumCard'
import ScrollRow from './ScrollRow'
import SiteSelect from './SiteSelect'
import SectionStats from './SectionStats'
import useAlbumYearFilters from '../hooks/useAlbumYearFilters'
import { sortGalleryAlbums, sortGalleryCategories } from '../utils/galleryOrder'
import { HOME_SECTION_SORT_OPTIONS, sortHomePhotoSections } from '../utils/homeSectionSort'
import { markAsRevealed } from '../utils/scroll'
import { rememberLightboxTrigger } from '../utils/lightboxOrigin'

// Everything here is derived from the authenticated owner's catalog. Public
// section stats and discovery endpoints must not be used for private galleries.
// The layout mirrors the home page's Photo Albums catalog: a ruled title band
// with the section sort, then numbered sections of album cards.
export default function PrivateAlbumCatalog({ albums, mediaType, title, headingLevel = 1, onOpen, onMediaError }) {
    const id = useId()
    const Title = `h${headingLevel}`
    const SectionTitle = `h${headingLevel + 1}`
    const [sort, setSort] = useNavigationState(`private-${mediaType}-sort`, 0)
    const grouped = useMemo(() => {
        const result = Object.create(null)
        for (const album of albums) (result[album.category || 'Uncategorized'] ||= []).push(album)
        for (const category of Object.keys(result)) result[category] = sortGalleryAlbums(result[category])
        return result
    }, [albums])
    const categories = useMemo(() => sortHomePhotoSections(
        sortGalleryCategories(Object.keys(grouped), grouped), grouped, sort,
    ), [grouped, sort])
    const { sections, setCategoryYear } = useAlbumYearFilters(grouped, `private-${mediaType}`)
    const mediaLabel = mediaType === 'video' ? 'videos' : 'photos'
    const shuffleSection = (category, trigger) => {
        const candidates = grouped[category].filter(album => album.imageCount !== 0)
        const total = candidates.reduce((sum, album) => sum + Math.max(1, Number(album.imageCount) || 1), 0)
        let position = Math.random() * total
        const selected = candidates.find(album => {
            position -= Math.max(1, Number(album.imageCount) || 1)
            return position < 0
        })
        if (selected) onOpen(selected, { randomPhoto: true, origin: rememberLightboxTrigger(trigger, 'button') })
    }
    return <section aria-labelledby={`${id}-title`}>
        <div className="linen-section-heading linen-section-heading-no-index mb-14" data-private-catalog-heading="">
            <Title id={`${id}-title`} className="col-start-2 max-[720px]:col-start-1 font-serif text-4xl md:text-5xl font-normal text-charcoal inline-block">
                {title}
            </Title>
            {categories.length > 1 && <label className="w-full" htmlFor={`${id}-sort`}>
                <span className="linen-category-number block mb-1">Sort sections</span>
                <span className="relative block">
                    <SiteSelect id={`${id}-sort`} aria-label={`Sort ${mediaLabel} sections`} value={sort}
                        onChange={value => setSort(Number(value))}
                        className="w-full py-2 px-4 border-0 border-b border-charcoal rounded-none text-charcoal bg-transparent text-xs font-medium tracking-wider uppercase cursor-pointer focus:outline-none"
                        options={HOME_SECTION_SORT_OPTIONS.map((label, value) => ({ value, label: label.replace('photo albums', `${mediaType} albums`) }))} />
                </span>
            </label>}
        </div>
        {categories.map((category, categoryIndex) => {
            const { albums: visibleAlbums, year, options } = sections[category]
            const itemCount = grouped[category].reduce((count, album) => count + (Number(album.imageCount) || 0), 0)
            return <section key={category} id={`${id}-${category}`} className="mb-16 scroll-mt-28 catalog-section" aria-label={`${category} ${mediaLabel}`}>
                <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap sm:gap-4 mb-8">
                    <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:gap-4">
                        <span className="linen-category-number shrink-0">{String(categoryIndex + 1).padStart(2, '0')}</span>
                        <SectionTitle className="font-serif text-2xl font-normal text-charcoal min-w-0 [overflow-wrap:anywhere]">{category}</SectionTitle>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 sm:gap-4">
                        {mediaType === 'photo' && <button type="button" className="linen-theme-toggle"
                            aria-label={`Shuffle ${category} photos`} title={`Shuffle ${category} photos`}
                            disabled={!grouped[category].some(album => album.imageCount !== 0)}
                            onClick={event => shuffleSection(category, event.currentTarget)}>
                            <svg className="linen-theme-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
                                <path d="M3 7h3c4 0 8 10 12 10h3M17 13l4 4-4 4M3 17h3c1.5 0 3-1.5 4.5-3.5M13.5 10.5C15 8.5 16.5 7 18 7h3M17 3l4 4-4 4" />
                            </svg>
                        </button>}
                        <SectionStats category={category} localCounts={{ albumCount: grouped[category].length, mediaCount: itemCount, mediaLabel }} />
                    </div>
                    <div className="hidden sm:block h-px bg-warm-border flex-1" />
                    {/* A filter with a single year has nothing to choose. */}
                    {options.length > 2 && <SiteSelect aria-label={`Filter ${category} ${mediaLabel} albums by year`} value={year}
                        onChange={value => setCategoryYear(category, value)} options={options}
                        className="ml-auto w-28 sm:w-32 shrink-0 text-sm" />}
                </div>
                <ScrollRow key={year} scrollKey={`user-${mediaType}-${category}${year === 'all' ? '' : `-year-${year}`}`}>
                    {visibleAlbums.map(album => <div key={album.albumId} className="shrink-0 w-[280px] sm:w-[320px] lg:w-[360px] snap-start stagger-child">
                        <AlbumCard album={album} onOpen={event => {
                            if (mediaType === 'video') rememberVideoNavigation(albumPath(album), event, event.currentTarget.querySelector('.album-card-image'))
                            onOpen(album)
                        }} onImageError={onMediaError}
                            onMouseEnter={() => markAsRevealed(`user-album-${album.albumId}`)} />
                    </div>)}
                </ScrollRow>
            </section>
        })}
    </section>
}
