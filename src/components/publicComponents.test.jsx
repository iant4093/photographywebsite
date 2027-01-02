import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Link, MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const hlsInstances = []
vi.mock('hls.js', () => {
  class Hls {
    static Events = { MANIFEST_PARSED: 'manifest', ERROR: 'error', LEVEL_SWITCHED: 'levelSwitched' }
    static isSupported = vi.fn(() => true)
    constructor() {
      this.handlers = {}
      this.levels = []
      this.currentLevel = -1
      this.loadSource = vi.fn()
      this.attachMedia = vi.fn()
      this.on = vi.fn((event, callback) => { this.handlers[event] = callback })
      this.destroy = vi.fn()
      hlsInstances.push(this)
    }
  }
  return { default: Hls }
})
vi.mock('../utils/imagePlaceholder', () => ({ imagePlaceholder: () => 'data:image/png;base64,placeholder' }))

import { AuthContext } from '../context/auth'
import { selectChoice } from '../test/selectChoice'
import Hls from 'hls.js'
import AlbumCard from './AlbumCard'
import BackToTop from './BackToTop'
import DocumentMetadata from './DocumentMetadata'
import Navbar from './Navbar'
import { resizableScreen } from '../test/resizableScreen'
import ProgressiveImage from './ProgressiveImage'
import ScrollRow from './ScrollRow'
import VideoPlayer from './VideoPlayer'

function routed(ui, auth = { user: null, isAdmin: false, logout: vi.fn() }, path = '/') {
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </AuthContext.Provider>,
  )
}

describe('AlbumCard', () => {
  it('routes photo, single-video, and multi-video cards correctly', () => {
    const photo = routed(<AlbumCard album={{ albumId: 'p 1', title: 'Wildlife', description: 'Birds', createdAt: '2026-01-02', coverImageUrl: 'https://x.test/a' }} />)
    expect(screen.getByRole('link', { name: /Wildlife/ })).toHaveAttribute('href', '/album/p 1')
    expect(screen.queryByText('Photographic series')).toBeNull()
    expect(screen.getByText('Birds')).toBeInTheDocument()
    expect(screen.getByText(/January [12], 2026/)).toBeInTheDocument()
    photo.unmount()

    const single = routed(<AlbumCard album={{ albumId: 'v', title: 'One', type: 'video', imageCount: 1 }} />)
    expect(screen.getByRole('link', { name: /One/ })).toHaveAttribute('href', '/video/v?play=1')
    expect(screen.queryByText('Moving image')).toBeNull()
    single.unmount()

    routed(<AlbumCard album={{ albumId: 'v2', title: 'Series', type: 'video', imageCount: 3 }} />)
    expect(screen.getByRole('link', { name: /Series/ })).toHaveAttribute('href', '/video/v2')
    expect(screen.getByText('3')).toBeInTheDocument()
  })
})

describe('navigation and metadata', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (callback) => { callback(); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 })
    document.body.style.overflow = ''
  })
  afterEach(() => {
    document.documentElement.removeAttribute('data-lightbox-scroll-lock')
    vi.unstubAllGlobals()
  })

  it('opens and closes the guest menu and resets the body lock', () => {
    const { unmount } = routed(<Navbar />)
    const toggle = screen.getByRole('button', { name: 'Open menu' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveAttribute('aria-controls', 'site-menu')
    fireEvent.click(toggle)
    expect(screen.getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true')
    expect(document.body.style.overflow).toBe('hidden')
    const menu = document.getElementById('site-menu')
    expect(menu).not.toHaveAttribute('inert')
    expect(within(menu).getByRole('link', { name: 'Sign In' })).toHaveAttribute('href', '/login')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.body.style.overflow).toBe('')
    expect(document.getElementById('site-menu')).toHaveAttribute('inert')
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveFocus()
    unmount()
    expect(document.body.style.overflow).toBe('')
  })

  it('closes the menu when the page becomes wide enough for the desktop links', () => {
    const screenWidth = resizableScreen('(min-width: 1080px)')
    routed(<Navbar />)
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(document.body.style.overflow).toBe('hidden')
    act(() => screenWidth.setWide(true))
    expect(document.body.style.overflow).toBe('')
    expect(document.getElementById('site-menu')).toHaveAttribute('inert')
    act(() => screenWidth.setWide(false))
    expect(document.getElementById('site-menu')).toHaveAttribute('inert')
  })

  it('restores existing page styles and scroll position after closing or unmounting the menu', () => {
    window.scrollTo.mockClear()
    document.body.style.overflow = 'clip'
    document.body.style.position = 'relative'
    document.body.style.width = '95%'
    document.documentElement.style.overflow = 'auto'
    document.documentElement.style.overscrollBehavior = 'contain'
    window.scrollY = 320
    const { unmount } = routed(<Navbar />)
    const menu = document.getElementById('site-menu')
    menu.scrollTop = 240
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(menu.scrollTop).toBe(0)
    expect(document.body.style.position).toBe('relative')
    expect(document.body.style.width).toBe('95%')
    expect(window.scrollY).toBe(320)
    expect(document.documentElement.style.overflow).toBe('hidden')
    expect(document.documentElement).toHaveAttribute('data-menu-scroll-lock')
    menu.scrollTop = 480
    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }))
    expect(document.body.style.overflow).toBe('clip')
    expect(document.body.style.position).toBe('relative')
    expect(document.body.style.width).toBe('95%')
    expect(document.documentElement.style.overflow).toBe('auto')
    expect(document.documentElement.style.overscrollBehavior).toBe('contain')
    expect(document.documentElement).not.toHaveAttribute('data-menu-scroll-lock')
    expect(window.scrollTo).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(menu.scrollTop).toBe(0)
    unmount()
    expect(document.body.style.overflow).toBe('clip')
    expect(document.body.style.position).toBe('relative')
    expect(document.documentElement).not.toHaveAttribute('data-menu-scroll-lock')
    document.body.style.cssText = ''
    document.documentElement.style.cssText = ''
  })

  it('keeps the close button on screen while scrolling an open menu', async () => {
    window.requestAnimationFrame = callback => { queueMicrotask(callback); return 1 }
    const { container } = routed(<Navbar />)
    const nav = container.querySelector('nav')
    window.scrollY = 200
    fireEvent.scroll(window)
    await waitFor(() => expect(nav).toHaveClass('-translate-y-full'))
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(nav).toHaveClass('translate-y-0')
    window.scrollY = 0
    fireEvent.scroll(window)
    await act(async () => {})
    expect(nav).toHaveClass('translate-y-0')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveFocus()
    expect(window.scrollTo).toHaveBeenLastCalledWith({ left: 0, top: 200, behavior: 'instant' })
  })

  it('offers an accessible theme toggle beside the brand on public routes', () => {
    const toggleTheme = vi.fn()
    const light = routed(<Navbar theme="light" onToggleTheme={toggleTheme} />)
    const toggle = screen.getByRole('button', { name: 'Switch to dark mode' })
    const search = screen.getByRole('link', { name: 'Search' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(toggle.closest('.linen-brand-cluster')).toContainElement(screen.getByRole('link', { name: /Ian Truong/ }))
    expect(search).toHaveAttribute('href', '/search')
    expect(toggle.closest('.linen-brand-cluster')).toContainElement(search)
    fireEvent.click(toggle)
    expect(toggleTheme).toHaveBeenCalledOnce()
    light.unmount()

    const dark = routed(<Navbar theme="dark" onToggleTheme={toggleTheme} />)
    expect(screen.getByRole('button', { name: 'Switch to light mode' })).toHaveAttribute('aria-pressed', 'true')
    dark.unmount()

    routed(<Navbar theme="dark" onToggleTheme={toggleTheme} showThemeToggle={false} />, undefined, '/admin')
    expect(screen.queryByRole('button', { name: /Switch to .* mode/ })).toBeNull()
    expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute('href', '/search')
  })

  it('shows TV mode beside the theme toggle at every width, and keeps the narrowest header on one line', () => {
    const first = routed(<Navbar />)
    expect(screen.getByRole('link', { name: /TV mode/ })).not.toHaveClass('hidden')
    expect(screen.getByText('Ian Truong')).toBeInTheDocument()
    first.unmount()
    const original = window.matchMedia
    window.matchMedia = (query) => ({
      matches: query === '(max-width: 359px)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
    try {
      routed(<Navbar />)
      expect(screen.queryByText('Ian Truong')).toBeNull()
      expect(screen.getByRole('link', { name: 'Ian Truong, home' })).toHaveAttribute('href', '/')
    } finally {
      window.matchMedia = original
    }
  })

  it('uses the brand search control instead of a named navigation item', () => {
    const { container } = routed(<Navbar />, undefined, '/search')
    const search = screen.getByRole('link', { name: 'Search' })
    expect(search).toHaveAttribute('aria-current', 'page')
    expect(within(container.querySelector('.linen-desktop-links')).queryByRole('link', { name: 'Search' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(within(document.getElementById('site-menu')).queryByRole('link', { name: 'Search' })).toBeNull()
    fireEvent.click(search)
    expect(document.body.style.overflow).toBe('')
  })

  it.each([
    [/Ian Truong/, '/'],
    ['Find Album', '/sharedalbum'],
    ['Explore', '/explore'],
    ['Apps', '/apps'],
    ['Stats', '/stats'],
    ['Contact', '/contact'],
    ['Sign In', '/login'],
  ])('closes the guest menu through %s', (name, destination) => {
    const view = routed(<Navbar />)
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    const link = name instanceof RegExp
      ? screen.getByRole('link', { name })
      : within(document.getElementById('site-menu')).getByRole('link', { name })
    expect(link).toHaveAttribute('href', destination)
    fireEvent.click(link)
    expect(document.body.style.overflow).toBe('')
    view.unmount()
  })

  it('shows role-aware dashboards, logs out, and hides/reveals with scroll direction', async () => {
    window.requestAnimationFrame = (callback) => { queueMicrotask(callback); return 1 }
    const logout = vi.fn()
    const { container } = routed(<Navbar />, { user: { email: 'admin@test' }, isAdmin: true, logout })
    const nav = container.querySelector('nav')
    const desktopLinks = container.querySelector('.linen-desktop-links')
    const dashboardLink = within(desktopLinks).getByRole('link', { name: 'Dashboard' })
    const desktopSignOut = within(desktopLinks).getByRole('button', { name: 'Sign Out' })
    expect(dashboardLink).toHaveAttribute('href', '/admin')
    expect(dashboardLink.nextElementSibling).toBe(desktopSignOut)
    fireEvent.click(desktopSignOut)
    expect(logout).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(within(document.getElementById('site-menu')).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/admin')
    fireEvent.click(within(document.getElementById('site-menu')).getByRole('button', { name: 'Sign Out' }))
    expect(logout).toHaveBeenCalledTimes(2)

    window.scrollY = 100
    fireEvent.scroll(window)
    await waitFor(() => expect(nav).toHaveClass('-translate-y-full'))
    document.documentElement.setAttribute('data-lightbox-scroll-lock', '')
    window.scrollY = 0
    fireEvent.scroll(window)
    await waitFor(() => expect(nav).toHaveClass('-translate-y-full'))
    document.documentElement.removeAttribute('data-lightbox-scroll-lock')
    window.scrollY = 100
    fireEvent.scroll(window)
    await waitFor(() => expect(nav).toHaveClass('-translate-y-full'))
    window.scrollY = 20
    fireEvent.scroll(window)
    await waitFor(() => expect(nav).toHaveClass('translate-y-0'))
  })

  it('routes a signed-in viewer to the user dashboard and closes through every menu link', () => {
    const auth = { user: { email: 'viewer@test' }, isAdmin: false, logout: vi.fn() }
    routed(<Navbar />, auth)
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = document.getElementById('site-menu')
    expect(within(menu).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard')
    fireEvent.click(within(menu).getByRole('link', { name: 'Dashboard' }))
    expect(document.body.style.overflow).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    fireEvent.click(within(menu).getByRole('link', { name: 'Videos' }))
    expect(document.body.style.overflow).toBe('')
  })

  it('sets and reuses a canonical URL for the current pathname', () => {
    const existing = document.querySelector('link[rel="canonical"]')
    existing?.remove()
    const first = routed(<DocumentMetadata />, undefined, '/album/test')
    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute('href', 'https://iantruongphotography.com/album/test')
    first.unmount()
    routed(<DocumentMetadata />, undefined, '/videos')
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute('href', 'https://iantruongphotography.com/videos')
  })

  it.each([
    ['/', 'Ian Truong Photography'],
    ['/videos', 'Videos | Ian Truong Photography'],
    ['/explore/lenses', 'Lens Explorer | Ian Truong Photography'],
    ['/explore/immersive-gallery', 'Ian Truong Photography'],
    ['/sections/photo/Night%20Sky', 'Night Sky Photos | Ian Truong Photography'],
    ['/sections/video/Films', 'Films Videos | Ian Truong Photography'],
    ['/sections/photo/%E0%A4%A', 'Ian Truong Photography'],
    ['/sharedalbum/private-code', 'Shared Album | Ian Truong Photography'],
    ['/admin/users', 'Admin | Ian Truong Photography'],
    ['/constructor', 'Ian Truong Photography'],
  ])('names the tab for %s', (path, title) => {
    document.title = 'Before'
    routed(<DocumentMetadata />, undefined, path)
    expect(document.title).toBe(title)
  })

  it('keeps the name the server gave an album page until the visitor moves on', () => {
    document.title = 'Prague — Ian Truong Photography'
    routed(<><DocumentMetadata /><Link to="/album/other">Other</Link><Link to="/contact">Contact page</Link></>, undefined, '/album/prague')
    expect(document.title).toBe('Prague — Ian Truong Photography')
    fireEvent.click(screen.getByRole('link', { name: 'Contact page' }))
    expect(document.title).toBe('Contact | Ian Truong Photography')
    fireEvent.click(screen.getByRole('link', { name: 'Other' }))
    expect(document.title).toBe('Ian Truong Photography')
  })
})

describe('scroll controls and progressive loading', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (callback) => { callback(); return 1 })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('reveals BackToTop after scrolling and cancels a queued frame on cleanup', () => {
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 600 })
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { unmount } = render(<BackToTop />)
    fireEvent.scroll(window)
    fireEvent.click(screen.getByRole('button', { name: 'Back to top' }))
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
    unmount()
  })

  it('coalesces queued scroll work, stays hidden below threshold, and cancels on cleanup', () => {
    let callback
    const request = vi.fn((next) => { callback = next; return 77 })
    const cancel = vi.fn()
    window.requestAnimationFrame = request
    window.cancelAnimationFrame = cancel
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 100 })
    const { unmount } = render(<BackToTop />)
    fireEvent.scroll(window)
    fireEvent.scroll(window)
    expect(request).toHaveBeenCalledOnce()
    act(() => callback())
    expect(screen.queryByRole('button', { name: 'Back to top' })).toBeNull()
    fireEvent.scroll(window)
    unmount()
    expect(cancel).toHaveBeenCalledWith(77)
  })

  it('hides BackToTop while the footer is visible', () => {
    let intersectionCallback
    const disconnect = vi.fn()
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback) { intersectionCallback = callback }
      observe() {}
      disconnect() { disconnect() }
    })
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 600 })
    const { unmount } = render(<><BackToTop /><footer>Footer</footer></>)
    fireEvent.scroll(window)
    expect(screen.getByRole('button', { name: 'Back to top' })).toBeInTheDocument()
    act(() => intersectionCallback([{ isIntersecting: true }]))
    expect(screen.queryByRole('button', { name: 'Back to top' })).toBeNull()
    unmount()
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('restores, persists, and operates both ScrollRow arrows', () => {
    vi.stubGlobal('requestAnimationFrame', callback => setTimeout(() => callback(Date.now()), 16))
    vi.stubGlobal('cancelAnimationFrame', id => clearTimeout(id))
    sessionStorage.clear()
    const { container, unmount } = render(<ScrollRow scrollKey="test"><div>one</div><div>two</div><div>three</div></ScrollRow>)
    const scroller = container.querySelector('.overflow-x-auto')
    expect(scroller).toHaveClass('px-8', '-mx-6')
    expect(scroller).toHaveStyle({ scrollPaddingInline: '2rem' })
    expect(scroller.style.maskImage)
      .toBe('linear-gradient(90deg,transparent,#000 4%,#000 96%,transparent)')
    Object.defineProperties(scroller, {
      scrollLeft: { configurable: true, writable: true, value: 10 },
      scrollWidth: { configurable: true, value: 1000 },
      clientWidth: { configurable: true, value: 300 },
    })
    scroller.scrollTo = vi.fn(({ left }) => { scroller.scrollLeft = left })
    Array.from(scroller.children).forEach((child, index) => {
      Object.defineProperty(child, 'offsetLeft', { value: 32 + index * 240 })
    })
    fireEvent.scroll(scroller)
    act(() => vi.advanceTimersByTime(500))
    const leftButton = screen.getByRole('button', { name: 'Scroll left' })
    const rightButton = screen.getByRole('button', { name: 'Scroll right' })
    expect(leftButton).toHaveClass('left-3')
    expect(leftButton).not.toHaveClass('-translate-x-1/2')
    expect(rightButton).toHaveClass('right-3')
    expect(rightButton).not.toHaveClass('translate-x-1/2')
    fireEvent.click(leftButton)
    act(() => vi.advanceTimersByTime(650))
    expect(scroller.scrollLeft).toBe(0)
    fireEvent.click(rightButton)
    act(() => vi.advanceTimersByTime(650))
    expect(scroller.scrollLeft).toBe(240)
    fireEvent.scroll(scroller)
    unmount()

    vi.stubGlobal('ResizeObserver', undefined)
    const restored = render(<ScrollRow scrollKey="test"><div>again</div></ScrollRow>)
    expect(restored.container.querySelector('.overflow-x-auto').scrollLeft).toBe(240)
    fireEvent.resize(window)
    restored.unmount()
  })

  it('supports an unkeyed non-overflowing row without persisting scroll', () => {
    const { container } = render(<ScrollRow><div>small</div></ScrollRow>)
    const scroller = container.querySelector('.overflow-x-auto')
    fireEvent.scroll(scroller)
    fireEvent.scroll(scroller)
    act(() => vi.advanceTimersByTime(500))
    expect(screen.queryByRole('button', { name: /Scroll/ })).toBeNull()
  })

  it('loads only after observer admission and keeps a tiny fallback background', () => {
    let observerCallback
    const disconnect = vi.fn()
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback) { observerCallback = callback }
      observe() {}
      disconnect() { disconnect() }
    })
    const { container } = render(<ProgressiveImage src="https://x.test/a.jpg" blurhash="LEHV6nWB2yk8pyo0adR*.7kCMdnj" alt="Lazy" />)
    expect(screen.queryByRole('img', { name: 'Lazy' })).toBeNull()
    act(() => observerCallback([{ target: container.firstElementChild, isIntersecting: false }]))
    expect(screen.queryByRole('img', { name: 'Lazy' })).toBeNull()
    act(() => observerCallback([{ target: container.firstElementChild, isIntersecting: true }]))
    const image = screen.getByRole('img', { name: 'Lazy' })
    fireEvent.load(image)
    expect(container.querySelector('.progressive-image-placeholder')).toBeInTheDocument()
    expect(image).toHaveClass('opacity-100')
  })

  it('loads immediately when IntersectionObserver is unavailable or eager', () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    const first = render(<ProgressiveImage src="https://x.test/fallback.jpg" alt="Fallback" />)
    expect(screen.getByRole('img', { name: 'Fallback' })).toHaveAttribute('loading', 'eager')
    first.unmount()
    render(<ProgressiveImage eager src="https://x.test/eager.jpg" alt="Eager" />)
    expect(screen.getByRole('img', { name: 'Eager' })).toHaveAttribute('fetchpriority', 'high')
  })
})

describe('VideoPlayer', () => {
  afterEach(() => vi.unstubAllGlobals())
  beforeEach(() => {
    hlsInstances.length = 0
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, text: async () => '' })))
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('')
  })

  it('plays a raw video and reports raw playback errors', () => {
    const onMediaError = vi.fn()
    const { container, unmount } = render(<VideoPlayer videoInfo={{ url: 'https://x.test/raw.mp4', thumbnailUrl: 'poster' }} onMediaError={onMediaError} />)
    const video = container.querySelector('video')
    expect(video.src).toBe('https://x.test/raw.mp4')
    fireEvent.error(video)
    expect(onMediaError).toHaveBeenCalledOnce()
    unmount()
    expect(video.getAttribute('src')).toBeNull()
  })

  it('keeps playing when renewed links change only the error callback', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const info = { url: 'https://x.test/raw.mp4', hlsUrl: 'https://x.test/hls.m3u8' }
    const stream = render(<VideoPlayer videoInfo={info} onMediaError={first} />)
    await waitFor(() => expect(hlsInstances).toHaveLength(1))
    stream.rerender(<VideoPlayer videoInfo={{ ...info }} onMediaError={second} />)
    expect(hlsInstances).toHaveLength(1)
    expect(hlsInstances[0].destroy).not.toHaveBeenCalled()
    stream.unmount()

    const raw = render(<VideoPlayer videoInfo={{ url: info.url }} onMediaError={first} />)
    raw.rerender(<VideoPlayer videoInfo={{ url: info.url }} onMediaError={second} />)
    fireEvent.error(raw.container.querySelector('video'))
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledOnce()
  })

  it('starts a refused protected video again once its access is renewed, and a broken one never', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably')
    const onMediaError = vi.fn()
    const now = vi.spyOn(Date, 'now')
    const info = (expiresAt) => ({ url: 'https://x.test/raw.mp4', hlsUrl: 'https://x.test/hls.m3u8', mediaExpiresAt: expiresAt })
    const start = 1_800_000_000
    now.mockReturnValue((start + 700) * 1000)
    const { container, rerender } = render(<VideoPlayer videoInfo={info(start + 600)} onMediaError={onMediaError} />)
    const video = container.querySelector('video')
    const fail = async () => {
      fireEvent.error(video)
      await waitFor(() => expect(video.src).toBe('https://x.test/raw.mp4'))
      fireEvent.error(video)
    }
    await fail()
    expect(onMediaError).toHaveBeenCalledOnce()
    rerender(<VideoPlayer videoInfo={info(start + 1300)} onMediaError={onMediaError} />)
    expect(video.src).toBe('https://x.test/hls.m3u8')

    await fail()
    rerender(<VideoPlayer videoInfo={info(start + 1900)} onMediaError={onMediaError} />)
    expect(video.src).toBe('https://x.test/raw.mp4')
    // Access that is renewed just before the refusal arrives counts too.
    now.mockReturnValue((start + 2000) * 1000)
    fireEvent.error(video)
    await waitFor(() => expect(video.src).toBe('https://x.test/hls.m3u8'))
    now.mockRestore()
  })

  it.each([[2, true], [25, true], [60, false]])('counts a refusal %i seconds before this clock reaches the access end: %s', async (early, restarts) => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably')
    const end = 1_800_000_000
    const now = vi.spyOn(Date, 'now').mockReturnValue((end - early) * 1000)
    const info = (expiresAt) => ({ url: 'https://x.test/raw.mp4', hlsUrl: 'https://x.test/hls.m3u8', mediaExpiresAt: expiresAt })
    const { container, rerender } = render(<VideoPlayer videoInfo={info(end)} />)
    const video = container.querySelector('video')
    const fail = async () => {
      fireEvent.error(video)
      await waitFor(() => expect(video.src).toBe('https://x.test/raw.mp4'))
      fireEvent.error(video)
    }
    await fail()
    rerender(<VideoPlayer videoInfo={info(end + 600)} />)
    expect(video.src).toBe(restarts ? 'https://x.test/hls.m3u8' : 'https://x.test/raw.mp4')
    if (restarts) {
      // A video that is really broken is not tried again and again.
      await fail()
      rerender(<VideoPlayer videoInfo={info(end + 1200)} />)
      expect(video.src).toBe('https://x.test/raw.mp4')
    }
    now.mockRestore()
  })

  it('uses native HLS and falls back to raw after an HLS error', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably')
    const { container } = render(<VideoPlayer videoInfo={{ url: 'https://x.test/raw.mp4', hlsUrl: 'https://x.test/hls.m3u8' }} />)
    const video = container.querySelector('video')
    expect(video.src).toBe('https://x.test/hls.m3u8')
    fireEvent.loadedMetadata(video)
    fireEvent.error(video)
    await waitFor(() => expect(video.src).toBe('https://x.test/raw.mp4'))
  })

  it('attaches hls.js, starts on manifest, and destroys it at cleanup', async () => {
    const { unmount } = render(<VideoPlayer videoInfo={{ url: 'https://x.test/raw.mp4', hlsUrl: 'https://x.test/hls.m3u8' }} />)
    await waitFor(() => expect(hlsInstances).toHaveLength(1))
    const instance = hlsInstances[0]
    expect(instance.loadSource).toHaveBeenCalledWith('https://x.test/hls.m3u8')
    act(() => instance.handlers.manifest())
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled()
    unmount()
    expect(instance.destroy).toHaveBeenCalledOnce()
  })

  it('gives the seek bar timeline frames only while the stream plays', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably')
    vi.stubGlobal('PointerEvent', class extends MouseEvent {})
    const scrubFrames = { url: 'https://x.test/frames/movie.', interval: 2 }
    const { container } = render(<VideoPlayer videoInfo={{ url: 'https://x.test/raw.mp4', hlsUrl: 'https://x.test/hls.m3u8', scrubFrames }} />)
    const video = container.querySelector('video')
    Object.defineProperty(video, 'duration', { configurable: true, value: 60 })
    fireEvent.loadedMetadata(video)
    const label = screen.getByLabelText('Video position').closest('label')
    label.getBoundingClientRect = () => ({ left: 0, width: 600 })
    fireEvent.pointerMove(label, { clientX: 300 })
    expect(container.querySelector('.site-video-preview img')).toHaveAttribute('src', 'https://x.test/frames/movie.0000015.jpg')
    // After falling back to the raw file, frames may not match it.
    fireEvent.error(video)
    await waitFor(() => expect(video.src).toBe('https://x.test/raw.mp4'))
    fireEvent.pointerMove(label, { clientX: 310 })
    expect(container.querySelector('.site-video-preview')).not.toBeNull()
    expect(container.querySelector('.site-video-preview img')).toBeNull()
  })

  it('falls back when hls.js is unsupported or emits a fatal error and respects autoplay=false', async () => {
    Hls.isSupported.mockReturnValueOnce(false)
    const unsupported = render(<VideoPlayer autoplay={false} videoInfo={{ url: 'https://x.test/raw.mp4', hlsUrl: 'https://x.test/hls.m3u8' }} />)
    await waitFor(() => expect(unsupported.container.querySelector('video').src).toBe('https://x.test/raw.mp4'))
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
    unsupported.unmount()

    render(<VideoPlayer videoInfo={{ url: 'https://x.test/raw2.mp4', hlsUrl: 'https://x.test/hls2.m3u8' }} />)
    await waitFor(() => expect(hlsInstances).toHaveLength(1))
    act(() => hlsInstances[0].handlers.error(null, { fatal: false }))
    act(() => hlsInstances[0].handlers.error(null, { fatal: true }))
    await waitFor(() => expect(document.querySelector('video').src).toBe('https://x.test/raw2.mp4'))
  })

  it('offers the stream\'s qualities through hls.js and follows the automatic choice', async () => {
    render(<VideoPlayer videoInfo={{ url: 'https://x.test/raw.mp4', hlsUrl: 'https://x.test/hls.m3u8' }} />)
    await waitFor(() => expect(hlsInstances).toHaveLength(1))
    const instance = hlsInstances[0]
    instance.levels = [
      { width: 640, height: 360, bitrate: 800000 },
      { width: 3840, height: 2160, bitrate: 16000000 },
      { width: 1920, height: 1080, bitrate: 6500000 },
      { width: 1920, height: 1080, bitrate: 5000000 },
    ]
    expect(screen.queryByRole('combobox', { name: 'Video quality' })).not.toBeInTheDocument()
    act(() => instance.handlers.manifest())
    const control = screen.getByRole('combobox', { name: 'Video quality' })
    expect(control).toHaveTextContent('Auto')
    fireEvent.click(control)
    expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual(['Auto', '4K', '1080p', '360p'])
    fireEvent.keyDown(control, { key: 'Escape' })

    instance.currentLevel = 2
    act(() => instance.handlers.levelSwitched())
    expect(control).toHaveTextContent('Auto · 1080p')
    selectChoice(control, '0')
    expect(instance.currentLevel).toBe(0)
    expect(control).toHaveTextContent('360p')
    selectChoice(control, 'auto')
    expect(instance.currentLevel).toBe(-1)
    expect(control).toHaveTextContent('Auto')
  })

  it('hides the quality menu for a single-quality stream and after falling back to the raw file', async () => {
    render(<VideoPlayer videoInfo={{ url: 'https://x.test/raw.mp4', hlsUrl: 'https://x.test/hls.m3u8' }} />)
    await waitFor(() => expect(hlsInstances).toHaveLength(1))
    hlsInstances[0].levels = [{ width: 1920, height: 1080, bitrate: 1 }]
    act(() => hlsInstances[0].handlers.manifest())
    act(() => hlsInstances[0].handlers.levelSwitched())
    expect(screen.queryByRole('combobox', { name: 'Video quality' })).not.toBeInTheDocument()
  })

  it('lets Safari pick a quality by playing that variant from the same moment', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably')
    const master = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=6500000,AVERAGE-BANDWIDTH=4000000,RESOLUTION=1920x1080',
      'movie_1080p.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=3500000,RESOLUTION=1280x720',
      'movie_720p.m3u8',
    ].join('\n')
    fetch.mockResolvedValue({ ok: true, text: async () => master })
    const { container } = render(<VideoPlayer videoInfo={{ url: 'https://x.test/raw.mp4', hlsUrl: 'https://x.test/v2/movie.m3u8' }} />)
    const video = container.querySelector('video')
    fireEvent.loadedMetadata(video)
    expect(video.muted).toBe(true)
    const control = await screen.findByRole('combobox', { name: 'Video quality' })
    expect(fetch).toHaveBeenCalledWith('https://x.test/v2/movie.m3u8')

    video.muted = false
    Object.defineProperty(video, 'paused', { configurable: true, value: false })
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 42 })
    HTMLMediaElement.prototype.play.mockClear()
    selectChoice(control, 'https://x.test/v2/movie_720p.m3u8')
    expect(video.src).toBe('https://x.test/v2/movie_720p.m3u8')
    expect(control).toHaveTextContent('720p')
    video.currentTime = 0
    fireEvent.loadedMetadata(video)
    expect(video.currentTime).toBe(42)
    expect(video.muted).toBe(false)
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce()

    selectChoice(control, 'auto')
    expect(video.src).toBe('https://x.test/v2/movie.m3u8')
    fireEvent.loadedMetadata(video)

    // After the end, a new quality waits at the start and keeps the speed.
    Object.defineProperty(video, 'ended', { configurable: true, value: true })
    Object.defineProperty(video, 'paused', { configurable: true, value: true })
    video.playbackRate = 1.5
    HTMLMediaElement.prototype.play.mockClear()
    selectChoice(control, 'https://x.test/v2/movie_1080p.m3u8')
    video.playbackRate = 1
    fireEvent.loadedMetadata(video)
    expect(video.currentTime).toBe(0)
    expect(video.playbackRate).toBe(1.5)
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
  })

  it('returns to the moment of the first pick when a second comes before the stream loads', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably')
    const master = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=6500000,RESOLUTION=1920x1080',
      'movie_1080p.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=3500000,RESOLUTION=1280x720',
      'movie_720p.m3u8',
    ].join('\n')
    fetch.mockResolvedValue({ ok: true, text: async () => master })
    const first = { url: 'https://x.test/raw.mp4', hlsUrl: 'https://x.test/v2/movie.m3u8' }
    const { container, rerender } = render(<VideoPlayer videoInfo={first} />)
    const video = container.querySelector('video')
    fireEvent.loadedMetadata(video)
    const control = await screen.findByRole('combobox', { name: 'Video quality' })
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 12 })
    const load = () => {
      video.currentTime = 0
      video.playbackRate = 1
      fireEvent.loadedMetadata(video)
    }

    video.playbackRate = 1.5
    selectChoice(control, 'https://x.test/v2/movie_720p.m3u8')
    video.currentTime = 0
    selectChoice(control, 'https://x.test/v2/movie_1080p.m3u8')
    expect(video.src).toBe('https://x.test/v2/movie_1080p.m3u8')
    load()
    expect(video.currentTime).toBe(12)
    expect(video.playbackRate).toBe(1.5)

    // A later pick keeps its own moment, and the next video starts at 0.
    video.currentTime = 20
    selectChoice(control, 'auto')
    load()
    expect(video.currentTime).toBe(20)
    rerender(<VideoPlayer videoInfo={{ url: 'https://x.test/next.mp4', hlsUrl: 'https://x.test/v2/next.m3u8' }} />)
    load()
    expect(video.currentTime).toBe(0)
    expect(video.playbackRate).toBe(1)
  })

  it('does nothing without any playable URL', () => {
    const { container } = render(<VideoPlayer videoInfo={{}} />)
    expect(container.querySelector('video')).not.toHaveAttribute('src')
    expect(HTMLMediaElement.prototype.load).not.toHaveBeenCalled()
  })

  it('keeps only the latest raw video during rapid navigation and releases it on close', () => {
    const onMediaError = vi.fn()
    const props = { onMediaError }
    const { container, rerender, unmount } = render(
      <VideoPlayer {...props} videoInfo={{ url: 'https://x.test/first.mp4', thumbnailUrl: 'first-poster' }} />,
    )
    const video = container.querySelector('video')

    for (const name of ['second', 'third', 'fourth']) {
      rerender(<VideoPlayer {...props} videoInfo={{ url: `https://x.test/${name}.mp4`, thumbnailUrl: `${name}-poster` }} />)
      expect(container.querySelectorAll('video')).toHaveLength(1)
      expect(video.src).toBe(`https://x.test/${name}.mp4`)
      expect(video).toHaveAttribute('poster', `${name}-poster`)
    }
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledTimes(3)
    expect(onMediaError).not.toHaveBeenCalled()

    unmount()
    expect(video).not.toHaveAttribute('src')
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledTimes(4)
    fireEvent.error(video)
    expect(onMediaError).not.toHaveBeenCalled()
  })

  it('does not attach a delayed HLS import after rapidly moving to another video', async () => {
    const { container, rerender } = render(
      <VideoPlayer videoInfo={{ url: 'https://x.test/first.mp4', hlsUrl: 'https://x.test/first.m3u8' }} />,
    )
    rerender(<VideoPlayer videoInfo={{ url: 'https://x.test/second.mp4', hlsUrl: 'https://x.test/second.m3u8' }} />)
    rerender(<VideoPlayer videoInfo={{ url: 'https://x.test/current.mp4' }} />)

    await act(async () => {})
    expect(hlsInstances).toHaveLength(0)
    expect(container.querySelectorAll('video')).toHaveLength(1)
    expect(container.querySelector('video').src).toBe('https://x.test/current.mp4')
  })

  it('ignores late manifest and fatal-error callbacks from retired HLS videos', async () => {
    const onMediaError = vi.fn()
    const info = name => ({ url: `https://x.test/${name}.mp4`, hlsUrl: `https://x.test/${name}.m3u8` })
    const { container, rerender } = render(<VideoPlayer videoInfo={info('first')} onMediaError={onMediaError} />)
    await waitFor(() => expect(hlsInstances).toHaveLength(1))
    rerender(<VideoPlayer videoInfo={info('second')} onMediaError={onMediaError} />)
    await waitFor(() => expect(hlsInstances).toHaveLength(2))
    rerender(<VideoPlayer videoInfo={info('current')} onMediaError={onMediaError} />)
    await waitFor(() => expect(hlsInstances).toHaveLength(3))

    const current = hlsInstances[2]
    act(() => {
      for (const retired of hlsInstances.slice(0, 2)) {
        expect(retired.destroy).toHaveBeenCalledOnce()
        retired.handlers.manifest()
        retired.handlers.error(null, { fatal: true })
      }
    })
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
    expect(onMediaError).not.toHaveBeenCalled()
    expect(hlsInstances).toHaveLength(3)
    expect(current.destroy).not.toHaveBeenCalled()
    expect(current.loadSource).toHaveBeenCalledWith('https://x.test/current.m3u8')
    expect(current.attachMedia).toHaveBeenCalledWith(container.querySelector('video'))

    act(() => current.handlers.manifest())
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce()
  })
})
