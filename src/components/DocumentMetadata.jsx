import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import { EXPLORE_MODULES } from '../utils/exploreModules'

const SITE_ORIGIN = 'https://iantruongphotography.com'
const SITE_NAME = 'Ian Truong Photography'
const PAGE_TITLES = {
    '/videos': 'Videos',
    '/search': 'Search',
    '/explore': 'Explore',
    '/stats': 'Photography Stats',
    '/contact': 'Contact',
    '/sharedalbum': 'Shared Album',
    '/login': 'Sign In',
    '/dashboard': 'Dashboard',
    '/tv': 'TV Mode',
    // The immersive gallery keeps the site's own name.
    ...Object.fromEntries(EXPLORE_MODULES.filter(({ id }) => id !== 'immersive').map(({ path, title }) => [path, title])),
    '/editor': 'Photo Editor',
    '/apps': 'Apps',
    '/privacy': 'Privacy Notice',
    '/terms': 'Terms & Photo Use',
    '/print-policy': 'Print Orders & Returns',
    '/accessibility': 'Accessibility & Help',
    '/licenses': 'Software Licenses',
}
const APP_PAGE_TITLES = {
    __proto__: null,
    truongroom: 'TruongRoom — Coming Soon',
    truongcam: 'TruongCam — RAW Camera for iPhone',
    truongnoiser: 'TruongNoiser — Photo Denoising for iPhone',
    truongscaler: 'TruongScaler — 2× Photo Upscaling for iPhone',
    truongflix: 'TruongFlix — Personal Media Server and Player',
    truongphoto: 'TruongPhoto — Photo Library',
    truongcleaner: 'TruongCleaner — Storage Cleaner for Mac',
    truongpaper: 'TruongPaper — Live Wallpapers',
    truongsync: 'TruongSync — Photo Import and Backup',
    truongstream: 'TruongStream — Camera Webcam Studio',
    truongclips: 'TruongClips — Instant Replay Recorder',
    truongcode: 'TruongCode — AI Coding Workbench',
    truongchat: 'TruongChat — Private Group Chat',
    truongfiles: 'TruongFiles — File Manager',
    truonglauncher: 'TruongLauncher — App Installer and Updater',
    truongradar: 'TruongRadar — Sound Cues for Games',
    'photo-api': 'Photo API',
}

function pageTitleFor(pathname) {
    if (pathname.startsWith('/apps/')) return APP_PAGE_TITLES[pathname.slice(6)]
    if (pathname.startsWith('/sharedalbum/')) return PAGE_TITLES['/sharedalbum']
    if (pathname === '/admin' || pathname.startsWith('/admin/')) return 'Admin'
    const section = /^\/sections\/(photo|video)\/([^/]+)\/?$/.exec(pathname)
    if (section) {
        try {
            return `${decodeURIComponent(section[2])} ${section[1] === 'video' ? 'Videos' : 'Photos'}`
        } catch {
            return undefined
        }
    }
    return Object.hasOwn(PAGE_TITLES, pathname) ? PAGE_TITLES[pathname] : undefined
}

export default function DocumentMetadata() {
    const { pathname } = useLocation()
    const firstPath = useRef(pathname)

    useEffect(() => {
        const canonical = document.querySelector('link[rel="canonical"]') || document.createElement('link')
        canonical.rel = 'canonical'
        canonical.href = new URL(pathname, SITE_ORIGIN).href
        if (!canonical.parentNode) document.head.appendChild(canonical)
        // The server already named an album or video page opened by its address.
        // The page itself names one opened from inside the site.
        const named = firstPath.current === pathname && /^\/(album|video)\//.test(pathname)
        firstPath.current = named ? pathname : null
        if (named) return
        const pageTitle = pageTitleFor(pathname)
        document.title = pageTitle ? `${pageTitle} | ${SITE_NAME}` : SITE_NAME
    }, [pathname])

    return null
}
