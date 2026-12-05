// Development fixture catalogs (?museum-fixture=1 or =archive). Shared by the
// gallery page and tests/load/museum-room-load.mjs, which needs the same
// layouts to compute valid world fingerprints for its protocol bots.
export function developmentMuseumFixtureAlbums(variant) {
    const covers = [
        { image: '/images/heroes/photo-1920.jpg', thumbnail: '/images/heroes/photo-640.jpg' },
        { image: '/images/heroes/video-1920.jpg', thumbnail: '/images/heroes/video-640.jpg' },
        { image: '/images/heroes/photo-1920.webp', thumbnail: '/images/heroes/photo-640.webp' },
        { image: '/images/heroes/video-1920.webp', thumbnail: '/images/heroes/video-640.webp' },
    ]
    if (variant === 'archive') {
        // ?museum-fixture=archive: rooms of every width, an odd room count that
        // leaves one side of the last bay empty, and album wings from empty to
        // five salons. Collision and clipping sweeps walk all of them.
        return [1, 2, 3, 5, 6, 7, 12].flatMap((size, category) => Array.from({ length: size }, (_, index) => ({
            albumId: `museum-fixture-archive-${category + 1}-${index + 1}`,
            type: 'photo',
            title: `Archive ${category + 1}.${index + 1}`,
            category: `Archive ${category + 1}`,
            createdAt: `2026-08-${String(28 - index).padStart(2, '0')}T19:00:00.000Z`,
            visibility: 'public',
            developmentImageCount: [0, 1, 2, 3, 6, 7, 13, 25][(category + index) % 8],
            coverImageUrl: covers[index % covers.length].image,
            coverThumbnailUrl: covers[index % covers.length].thumbnail,
            galleryCategoryOrder: category,
        })))
    }
    // Mirror the current production maximum so visual/performance QA exercises
    // an archive-scale wall instead of stopping at the former 12-cover cap.
    return Array.from({ length: 32 }, (_, index) => {
        const cover = covers[index % covers.length]
        return {
            albumId: `museum-fixture-${index + 1}`,
            type: 'photo',
            title: `Gallery Study ${String(index + 1).padStart(2, '0')}`,
            description: 'Development-only visual QA fixture',
            category: index < 26 ? 'Hikes' : 'Portraits',
            createdAt: `2026-08-${String(31 - (index % 28)).padStart(2, '0')}T19:00:00.000Z`,
            visibility: 'public',
            imageCount: 12 + index,
            coverImageUrl: cover.image,
            coverThumbnailUrl: cover.thumbnail,
            galleryCategoryOrder: index < 26 ? 0 : 1,
        }
    })
}
