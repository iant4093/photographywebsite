import { lazy, Suspense, useState, useEffect, useLayoutEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router'
import { useAuth } from '../context/auth'
import useMediaQuery from '../hooks/useMediaQuery'
import { scrollToTop } from '../utils/navigation'

const NavDropdowns = lazy(() => import('./NavDropdowns'))

// Navigation bar with role-based links
function Navbar({ theme = 'light', onToggleTheme = () => {}, showThemeToggle = true }) {
    const { user, isAdmin, logout } = useAuth()
    const { pathname } = useLocation()

    const [isMenuOpen, setIsMenuOpen] = useState(false)
    const [isVisible, setIsVisible] = useState(true)
    const lastScrollY = useRef(0)
    const visibleRef = useRef(true)
    const navRef = useRef(null)
    const menuToggleRef = useRef(null)
    const menuRef = useRef(null)
    const scrollHomeAfterMenu = useRef(false)
    // Hover dropdowns only load where the desktop links are shown to a pointer.
    const hoverDropdowns = useMediaQuery('(hover: hover) and (min-width: 1080px)')
    // Turning a tablet sideways shows the desktop links and hides the Close button.
    if (useMediaQuery('(min-width: 1080px)') && isMenuOpen) setIsMenuOpen(false)
    // On the narrowest phones the logo stands alone so the header icons fit on one line.
    const compactBrand = useMediaQuery('(max-width: 359px)')
    const photoActive = pathname === '/' || pathname.startsWith('/album/') || pathname.startsWith('/sections/photo/')
    const videoActive = pathname === '/videos' || pathname.startsWith('/video/') || pathname.startsWith('/sections/video/')
    const searchActive = pathname === '/search'
    const exploreActive = pathname === '/explore' || pathname.startsWith('/explore/')
    const appsActive = pathname === '/editor' || pathname === '/apps' || pathname.startsWith('/apps/')
    const statsActive = pathname === '/stats'
    const sharedActive = pathname.startsWith('/sharedalbum')
    const contactActive = pathname === '/contact'
    const accountActive = pathname === '/login' || pathname === '/dashboard' || pathname.startsWith('/admin')
    const activeAttributes = (active) => ({
        className: active ? 'is-active' : undefined,
        'aria-current': active ? 'page' : undefined,
    })
    const menuLinkClass = (active) => `font-serif text-4xl md:text-5xl lg:text-6xl text-charcoal hover:text-amber transition-colors duration-300${active ? ' is-active' : ''}`
    const closeMenu = () => setIsMenuOpen(false)
    const handleBrandClick = (event) => {
        if (pathname === '/' && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            event.preventDefault()
            if (isMenuOpen) scrollHomeAfterMenu.current = true
            else scrollToTop()
        }
        closeMenu()
    }
    const primaryLinks = (
        <>
            <Link to="/" {...activeAttributes(photoActive)}>Photographs</Link>
            <Link to="/videos" {...activeAttributes(videoActive)}>Videos</Link>
            <Link to="/explore" {...activeAttributes(exploreActive)}>Explore</Link>
            <Link to="/apps" {...activeAttributes(appsActive)}>Apps</Link>
        </>
    )

    // Smart Navbar scroll logic
    useEffect(() => {
        let frame = null
        const nav = navRef.current
        const touchViewport = window.matchMedia('(pointer: coarse)').matches
        const scrollRoot = document.documentElement
        const scrollLocked = () => scrollRoot.matches('[data-lightbox-scroll-lock], [data-menu-scroll-lock]')
        let directionStart = lastScrollY.current
        let visibilityTimer
        const cancelVisibility = () => {
            clearTimeout(visibilityTimer)
            visibilityTimer = undefined
            directionStart = lastScrollY.current
        }
        const setVisibility = (nextVisible) => {
            if (nextVisible === visibleRef.current) return
            visibleRef.current = nextVisible
            setIsVisible(nextVisible)
        }
        const restoreVisibility = () => {
            const restored = nav?.dataset.routeCardNavbar
            if (!restored) return false
            lastScrollY.current = window.scrollY
            cancelVisibility()
            setVisibility(restored === 'shown')
            return true
        }
        const update = () => {
            frame = null
            if (restoreVisibility()) return
            if (scrollLocked()) {
                cancelVisibility()
                return
            }
            const currentScrollY = Math.max(0, window.scrollY)
            const restoreTop = scrollRoot.dataset.routeScrollRestoring
            if (restoreTop !== undefined) {
                lastScrollY.current = currentScrollY
                cancelVisibility()
                if (Number(restoreTop) < 10) setVisibility(true)
                return
            }
            const delta = currentScrollY - lastScrollY.current
            if (!delta) return
            lastScrollY.current = currentScrollY
            const nextVisible = currentScrollY < 10 || delta < 0
                ? true
                : currentScrollY <= 50
            if (!touchViewport || currentScrollY < 10 || nextVisible === visibleRef.current) {
                cancelVisibility()
                setVisibility(nextVisible)
            } else if (visibilityTimer === undefined && Math.abs(currentScrollY - directionStart) >= 24) {
                // A quick reversal can outlast one scroll frame. Let the new
                // direction settle briefly before moving the masthead.
                visibilityTimer = window.setTimeout(() => {
                    cancelVisibility()
                    if (!scrollLocked() && scrollRoot.dataset.routeScrollRestoring === undefined) setVisibility(nextVisible)
                }, 80)
            }
        }
        const handleScroll = () => {
            if (frame === null) frame = window.requestAnimationFrame(update)
        }
        nav?.addEventListener('route-card-navbar-restore', restoreVisibility)
        window.addEventListener('scroll', handleScroll, { passive: true })
        return () => {
            nav?.removeEventListener('route-card-navbar-restore', restoreVisibility)
            window.removeEventListener('scroll', handleScroll)
            cancelVisibility()
            if (frame !== null) window.cancelAnimationFrame(frame)
        }
    }, [])

    // Keep touch scrolling inside the menu while preserving the page underneath.
    useLayoutEffect(() => {
        if (!isMenuOpen) return undefined
        const body = document.body
        const root = document.documentElement
        const scrollPosition = { left: window.scrollX, top: window.scrollY }
        const bodyStyles = { overflow: body.style.overflow, overscrollBehavior: body.style.overscrollBehavior }
        const rootStyles = { overflow: root.style.overflow, overscrollBehavior: root.style.overscrollBehavior }
        const previousLock = root.getAttribute('data-menu-scroll-lock')
        root.setAttribute('data-menu-scroll-lock', '')
        // Keep the document itself at its current offset so card and title
        // timelines use the same scroll position while the menu is open.
        const lock = { overflow: 'hidden', overscrollBehavior: 'none' }
        Object.assign(root.style, lock)
        Object.assign(body.style, lock)
        if (menuRef.current) menuRef.current.scrollTop = 0
        return () => {
            Object.assign(body.style, bodyStyles)
            Object.assign(root.style, rootStyles)
            if (window.scrollX !== scrollPosition.left || window.scrollY !== scrollPosition.top) {
                window.scrollTo({ ...scrollPosition, behavior: 'instant' })
            }
            if (previousLock === null) root.removeAttribute('data-menu-scroll-lock')
            else root.setAttribute('data-menu-scroll-lock', previousLock)
            if (scrollHomeAfterMenu.current) {
                scrollHomeAfterMenu.current = false
                scrollToTop()
            }
        }
    }, [isMenuOpen])

    useEffect(() => {
        if (!isMenuOpen) return undefined
        const closeOnEscape = (event) => {
            if (event.key !== 'Escape') return
            setIsMenuOpen(false)
            menuToggleRef.current?.focus({ preventScroll: true })
        }
        const closeOnHistory = () => setIsMenuOpen(false)
        window.addEventListener('keydown', closeOnEscape)
        window.addEventListener('popstate', closeOnHistory)
        return () => {
            window.removeEventListener('keydown', closeOnEscape)
            window.removeEventListener('popstate', closeOnHistory)
        }
    }, [isMenuOpen])

    return (
        <>
            {/* Top Navigation Bar */}
            <nav ref={navRef} data-navbar-visible={isMenuOpen || isVisible ? '' : undefined}
                className={`linen-nav fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${isMenuOpen || isVisible ? 'translate-y-0' : '-translate-y-full'} ${isMenuOpen ? 'menu-is-open bg-transparent border-transparent' : 'bg-cream/80 backdrop-blur-md border-b border-warm-border'}`}>
                <div className="linen-nav-inner max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
                    {/* Brand */}
                    <div className="linen-brand-cluster flex items-center gap-3 z-50 relative">
                        <Link to="/" onClick={handleBrandClick} className="linen-brand flex items-center gap-3 group relative" aria-label={compactBrand ? 'Ian Truong, home' : undefined}>
                            <div className="linen-logo-tile w-10 h-10 rounded-xl bg-gradient-to-br from-amber to-amber-dark flex items-center justify-center shadow-warm-sm group-hover:shadow-warm transition-shadow duration-300">
                                <span className="text-cream font-serif font-bold text-sm tracking-tight">IT</span>
                            </div>
                            {!compactBrand && (
                                <span className="font-serif text-xl font-semibold text-charcoal tracking-tight">
                                    Ian Truong
                                </span>
                            )}
                        </Link>
                        {showThemeToggle && (
                            <button
                                type="button"
                                className="linen-theme-toggle"
                                onClick={onToggleTheme}
                                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                                aria-pressed={theme === 'dark'}
                                title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
                            >
                                {theme === 'dark' ? (
                                    <svg className="linen-theme-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
                                        <circle cx="12" cy="12" r="3.5" />
                                        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                                    </svg>
                                ) : (
                                    <svg className="linen-theme-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
                                        <path d="M20.4 15.5A8.5 8.5 0 0 1 8.5 3.6 8.5 8.5 0 1 0 20.4 15.5Z" />
                                    </svg>
                                )}
                            </button>
                        )}
                        <Link
                            to="/tv"
                            onClick={closeMenu}
                            className="linen-theme-toggle block"
                            aria-label="TV mode: slideshow of favorite photos"
                            title="TV mode"
                        >
                            <svg className="linen-theme-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
                                <rect x="3" y="5" width="18" height="12" rx="1.5" />
                                <path d="M8 21h8M12 17v4" />
                            </svg>
                        </Link>
                        <Link
                            to="/search"
                            onClick={closeMenu}
                            className="linen-theme-toggle block"
                            aria-label="Search"
                            aria-current={searchActive ? 'page' : undefined}
                        >
                            <svg className="linen-theme-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
                                <path d="m20 20-5-5m3-4a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z" />
                            </svg>
                        </Link>
                    </div>

                    {/* Navigation Container */}
                    <div className="flex items-center gap-6 relative z-50">
                        <div className="linen-desktop-links hidden" aria-label="Primary navigation">
                            {hoverDropdowns ? (
                                <Suspense fallback={primaryLinks}>
                                    <NavDropdowns pathname={pathname} photoActive={photoActive} videoActive={videoActive} exploreActive={exploreActive} appsActive={appsActive} />
                                </Suspense>
                            ) : primaryLinks}
                            <Link to="/stats" {...activeAttributes(statsActive)}>Stats</Link>
                            <Link to="/sharedalbum" {...activeAttributes(sharedActive)}>Find Album</Link>
                            <Link to="/contact" {...activeAttributes(contactActive)}>Contact</Link>
                            {user ? (
                                <>
                                    <Link to={isAdmin ? '/admin' : '/dashboard'} {...activeAttributes(accountActive)}>Dashboard</Link>
                                    <button
                                        type="button"
                                        className="linen-desktop-signout"
                                        onClick={logout}
                                    >
                                        Sign Out
                                    </button>
                                </>
                            ) : (
                                <Link to="/login" {...activeAttributes(accountActive)}>Sign In</Link>
                            )}
                        </div>

                        {/* Hamburger Toggle */}
                        <button
                            ref={menuToggleRef}
                            onClick={() => setIsMenuOpen(!isMenuOpen)}
                            className="linen-menu-toggle w-10 h-10 rounded-xl bg-cream/50 hover:bg-cream border border-warm-border flex flex-col justify-center items-center gap-1.5 transition-colors duration-300 cursor-pointer"
                            aria-label={isMenuOpen ? 'Close menu' : 'Open menu'}
                            aria-expanded={isMenuOpen}
                            aria-controls="site-menu"
                        >
                            <span className={`w-5 h-0.5 bg-charcoal rounded-full transition-all duration-300 ${isMenuOpen ? 'rotate-45 translate-y-2' : ''}`} />
                            <span className={`w-5 h-0.5 bg-charcoal rounded-full transition-all duration-300 ${isMenuOpen ? 'opacity-0' : ''}`} />
                            <span className={`w-5 h-0.5 bg-charcoal rounded-full transition-all duration-300 ${isMenuOpen ? '-rotate-45 -translate-y-2' : ''}`} />
                        </button>
                    </div>
                </div>
            </nav>

            {/* Fullscreen Overlay Menu */}
            <div
                ref={menuRef}
                id="site-menu"
                aria-hidden={!isMenuOpen}
                inert={isMenuOpen ? undefined : true}
                className={`linen-menu fixed inset-0 z-40 bg-cream/95 backdrop-blur-xl transition-all duration-500 ease-in-out flex flex-col items-center justify-center ${isMenuOpen ? 'opacity-100 visible' : 'opacity-0 invisible pointer-events-none'}`}
            >
                <div className={`linen-menu-list flex flex-col items-center gap-8 md:gap-12 transition-all duration-500 delay-100 ${isMenuOpen ? 'translate-y-0 opacity-100' : 'translate-y-8 opacity-0'}`}>

                    <Link to="/" onClick={closeMenu} className={menuLinkClass(photoActive)} aria-current={photoActive ? 'page' : undefined}>
                        Photographs
                    </Link>

                    <Link to="/videos" onClick={closeMenu} className={menuLinkClass(videoActive)} aria-current={videoActive ? 'page' : undefined}>
                        Videos
                    </Link>

                    <Link to="/explore" onClick={closeMenu} className={menuLinkClass(exploreActive)} aria-current={exploreActive ? 'page' : undefined}>
                        Explore
                    </Link>

                    <Link to="/apps" onClick={closeMenu} className={menuLinkClass(appsActive)} aria-current={appsActive ? 'page' : undefined}>
                        Apps
                    </Link>

                    <Link to="/stats" onClick={closeMenu} className={menuLinkClass(statsActive)} aria-current={statsActive ? 'page' : undefined}>
                        Stats
                    </Link>

                    <Link to="/tv" onClick={closeMenu} className={menuLinkClass(false)}>
                        TV Mode
                    </Link>

                    <Link to="/sharedalbum" onClick={closeMenu} className={menuLinkClass(sharedActive)} aria-current={sharedActive ? 'page' : undefined}>
                        Find Album
                    </Link>

                    <Link to="/contact" onClick={closeMenu} className={menuLinkClass(contactActive)} aria-current={contactActive ? 'page' : undefined}>
                        Contact
                    </Link>

                    {user ? (
                        <>
                            <Link
                                to={isAdmin ? '/admin' : '/dashboard'}
                                onClick={closeMenu}
                                className={menuLinkClass(accountActive)}
                                aria-current={accountActive ? 'page' : undefined}
                            >
                                Dashboard
                            </Link>
                            <button
                                onClick={() => { logout(); setIsMenuOpen(false); }}
                                className="linen-menu-action mt-8 font-sans text-lg font-medium px-8 py-3 rounded-xl bg-charcoal text-cream hover:bg-charcoal-light transition-colors duration-300 cursor-pointer"
                            >
                                Sign Out
                            </button>
                        </>
                    ) : (
                        <Link
                            to="/login"
                            onClick={closeMenu}
                            className={`linen-menu-action mt-8 font-sans text-lg font-medium px-8 py-3 rounded-xl bg-amber text-cream hover:bg-amber-dark transition-colors duration-300 shadow-warm-sm hover:shadow-warm${accountActive ? ' is-active' : ''}`}
                            aria-current={accountActive ? 'page' : undefined}
                        >
                            Sign In
                        </Link>
                    )}
                </div>
            </div>
        </>
    )
}

export default Navbar
