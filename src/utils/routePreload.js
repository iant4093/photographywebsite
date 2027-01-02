export const loadAlbumGalleryRoute = () => import('../pages/AlbumGallery')
export const loadVideoGalleryRoute = () => import('../pages/VideoGallery')

// The 3D gallery's page. Once it is here it is shown as it is: a component React
// first has to wait for is held back until 300 ms after the last placeholder.
export const GALLERY_PATH = '/explore/immersive-gallery'
let galleryPage = null
export const loadedGalleryPage = () => galleryPage
export const loadGalleryRoute = () => import('../pages/ImmersiveGallery').then(module => {
    galleryPage = module.default
    return module
})

// Opened straight from a link: everything it is made of at once, instead of each
// part asking for the next. Resolves when there is something of it to show, or
// when that takes too long to wait for with an empty page.
const EMPTY_PAGE_MS = 700
export function warmDirectGallery(pathname) {
    if (pathname.replace(/\/$/, '') !== GALLERY_PATH) return null
    const page = loadGalleryRoute()
    void import('./museumAhead').then(({ openMuseumAtOnce }) => openMuseumAtOnce()).catch(() => {})
    if (window.WebGL2RenderingContext) void loadGalleryCode()
    return Promise.race([page.catch(() => {}), new Promise(resolve => { window.setTimeout(resolve, EMPTY_PAGE_MS) })])
}

// (What one of these cannot get, whoever needs it asks for again.)
export const loadGalleryCode = () => {
    // Its shaders are what takes longest: they are asked for as soon as what
    // writes them is here, beside the reading of all the rest.
    const kindling = import('../components/museum/museumKindling')
    void kindling.then(({ kindleMuseumAhead }) => kindleMuseumAhead()).catch(() => {})
    const code = Promise.allSettled([
        import('../pages/ImmersiveGalleryDesktop'),
        import('../components/museum/MuseumAlbumWing'),
        import('../components/museum/MuseumDressing.jsx'),
    ])
    // (It waits for the gallery's own lights, also where its code never came.)
    void Promise.all([kindling, code]).then(([{ kindleMuseumEffects }]) => kindleMuseumEffects()).catch(() => {})
    return code
}

export function preloadAlbumRoute(album) {
    return album?.type === 'video' ? loadVideoGalleryRoute() : loadAlbumGalleryRoute()
}
