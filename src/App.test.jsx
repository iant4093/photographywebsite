import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./components/Navbar', async () => {
  const { Link } = await import('react-router')
  return {
    default: ({ theme, onToggleTheme, showThemeToggle }) => (
      <nav data-testid="mock-navbar" data-theme={theme}>
        <Link to="/videos">Videos nav</Link>
        {showThemeToggle && <button type="button" onClick={onToggleTheme}>Theme</button>}
      </nav>
    ),
  }
})
vi.mock('./components/Footer', () => ({ default: () => <footer>Footer</footer> }))
vi.mock('./components/BackToTop', () => ({ default: () => <button>Top</button> }))
vi.mock('./components/DocumentMetadata', () => ({ default: () => null }))
vi.mock('./components/AnalyticsTracker', () => ({ default: () => null }))
vi.mock('./components/ProtectedRoute', () => ({ default: ({ children }) => <>{children}</> }))
vi.mock('./pages/Home', () => ({ default: () => <h1>Home route</h1> }))

vi.mock('./pages/AlbumGallery', () => ({ default: () => <h1>Album route</h1> }))
vi.mock('./pages/Search', () => ({ default: () => <h1>Search route</h1> }))
vi.mock('./pages/Explore', () => ({ default: () => <h1>Explore route</h1> }))
vi.mock('./pages/ImmersiveGallery', () => ({ default: () => <h1>Gallery route</h1> }))
vi.mock('./pages/Editor', () => ({ default: () => <h1>Editor route</h1> }))
vi.mock('./pages/TruongCam', () => ({ default: () => <h1>TruongCam launch route</h1> }))
vi.mock('./pages/PhotoApp', () => ({ default: ({ moduleId }) => <h1>{moduleId} launch route</h1> }))
vi.mock('./pages/Apps', () => ({
  default: () => <h1>Apps route</h1>,
  AppComingSoon: ({ moduleId }) => <h1>{moduleId} coming soon route</h1>,
}))
vi.mock('./pages/Stats', () => ({ default: () => <h1>Stats route</h1> }))
vi.mock('./pages/SharedAlbum', () => ({ default: () => <h1>Shared route</h1> }))
vi.mock('./pages/Contact', () => ({ default: () => <h1>Contact route</h1> }))
vi.mock('./pages/Privacy', () => ({ default: () => <h1>Privacy route</h1> }))
vi.mock('./pages/Login', () => ({ default: () => <h1>Login route</h1> }))
vi.mock('./pages/AdminDashboard', () => ({ default: () => <h1>Admin route</h1> }))
vi.mock('./pages/AwsCosts', () => ({ default: () => <h1>AWS costs route</h1> }))
vi.mock('./pages/Analytics', () => ({ default: () => <h1>Website analytics route</h1> }))
vi.mock('./pages/GoogleDriveUsage', () => ({ default: () => <h1>Google Drive usage route</h1> }))
vi.mock('./pages/RawPhotoViewer', () => ({ default: () => <h1>Raw photo viewer route</h1> }))
vi.mock('./pages/GitHubAnalytics', () => ({ default: () => <h1>GitHub analytics route</h1> }))
vi.mock('./pages/SiteHealth', () => ({ default: () => <h1>Site health route</h1> }))
vi.mock('./context/auth', () => ({ useAuth: () => ({ user: {}, isAdmin: true, adminMfaStatus: 'enabled', logout: () => {} }) }))
vi.mock('./pages/AuditLog', () => ({ default: () => <h1>Audit log route</h1> }))
vi.mock('./pages/AdminSecurity', () => ({ default: () => <h1>Admin security route</h1> }))
vi.mock('./pages/Admin', () => ({ default: () => <h1>Upload route</h1> }))
vi.mock('./pages/ManageHero', () => ({ default: () => <h1>Hero route</h1> }))
vi.mock('./pages/FavoriteSwipe', () => ({ default: () => <h1>Swipe favorites route</h1> }))
vi.mock('./pages/RecentlyDeleted', () => ({ default: () => <h1>Recently deleted route</h1> }))
vi.mock('./pages/TvMode', () => ({ default: () => <h1>TV mode route</h1> }))
vi.mock('./pages/ManageAlbums', () => ({ default: () => <h1>Manage route</h1> }))
vi.mock('./pages/ManageUsers', () => ({ default: () => <h1>Users route</h1> }))
vi.mock('./pages/UserDashboard', () => ({ default: () => <h1>Dashboard route</h1> }))
vi.mock('./pages/NotFound', () => ({ default: () => <h1>Not found route</h1> }))
vi.mock('./pages/VideoGallery', () => ({ default: () => <h1>Video route</h1> }))
vi.mock('./pages/SectionAlbums', () => ({ default: () => <h1>Section albums route</h1> }))
vi.mock('./components/CameraCursor', () => ({ default: () => <i data-testid="cursor" /> }))
vi.mock('./pages/Videos', () => ({ default: () => <h1>Videos route</h1> }))

import App from './App'
import { clearRouteScrollPositions } from './utils/routeScroll'
import { loadGalleryRoute } from './utils/routePreload'

describe('App routing shell', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    clearRouteScrollPositions()
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  })

  it('renders the home route and persistent shell after startup', async () => {
    const { container } = render(<MemoryRouter><App /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Home route' })).toBeInTheDocument()
    expect(await screen.findByText('Footer')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute('href', '#main-content')
    expect(container.querySelector('main')).toHaveAttribute('id', 'main-content')
    expect(window.history.scrollRestoration).toBe('manual')
  })

  it('loads the camera cursor only where there is a mouse or trackpad', async () => {
    const phone = render(<MemoryRouter><App /></MemoryRouter>)
    expect(await screen.findByText('Footer')).toBeInTheDocument()
    expect(screen.queryByTestId('cursor')).toBeNull()
    phone.unmount()
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      matches: query === '(any-pointer: fine)', addEventListener: () => {}, removeEventListener: () => {},
    }))
    render(<MemoryRouter><App /></MemoryRouter>)
    expect(await screen.findByTestId('cursor')).toBeInTheDocument()
  })

  it('removes the standard site chrome from the immersive gallery route', async () => {
    render(<MemoryRouter initialEntries={['/explore/immersive-gallery']}><App /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Gallery route' })).toBeInTheDocument()
    expect(screen.queryByTestId('mock-navbar')).toBeNull()
    expect(screen.queryByText('Footer')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Top' })).toBeNull()
    expect(document.querySelector('.camera-cursor')).toBeNull()
  })

  it('shows a gallery whose code is there at once, without a placeholder first', async () => {
    await loadGalleryRoute()
    render(<MemoryRouter initialEntries={['/explore/immersive-gallery/']}><App /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Gallery route' })).toBeInTheDocument()
    expect(screen.queryByTestId('mock-navbar')).toBeNull()
  })

  it('scrolls a canonical fallback hash target into view', async () => {
    const scrollIntoView = vi.fn()
    const { container } = render(<MemoryRouter initialEntries={['/#main-content']}><App /></MemoryRouter>)
    container.querySelector('main').scrollIntoView = scrollIntoView
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' }))
  })

  it('can be evaluated safely during server-side tooling without window', async () => {
    vi.stubGlobal('window', undefined)
    vi.resetModules()
    await expect(import('./App')).resolves.toHaveProperty('default')
    vi.unstubAllGlobals()
  })

  it('loads a lazy route and scrolls to top after PUSH navigation', async () => {
    render(<MemoryRouter><App /></MemoryRouter>)
    fireEvent.click(screen.getByRole('link', { name: 'Videos nav' }))
    expect(await screen.findByRole('heading', { name: 'Videos route' })).toBeInTheDocument()
    await waitFor(() => {
      expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' })
    })
  })

  it('gives admin pages the sidebar instead of the public navbar and footer', async () => {
    render(<MemoryRouter initialEntries={['/admin/site-health']}><App /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Site health route' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Admin' })).toBeInTheDocument()
    expect(screen.queryByTestId('mock-navbar')).toBeNull()
    expect(screen.queryByText('Footer')).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: 'Overview' }))
    expect(await screen.findByRole('heading', { name: 'Admin route' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
  })

  it('uses the stored theme and exposes its toggle on protected admin routes', async () => {
    localStorage.setItem('ian-photography-theme', 'dark')
    const { container } = render(<MemoryRouter initialEntries={['/admin']}><App /></MemoryRouter>)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Admin route' })).toBeInTheDocument())
    expect(container.firstElementChild).toHaveClass('linen-site', 'linen-admin')
    expect(container.firstElementChild).toHaveAttribute('data-theme', 'dark')
    fireEvent.click(screen.getByRole('button', { name: 'Light mode' }))
    expect(container.firstElementChild).toHaveAttribute('data-theme', 'light')
  })

  it('keeps Camera backups inside the admin portal', async () => {
    const { container } = render(<MemoryRouter initialEntries={['/admin/raw-photos']}><App /></MemoryRouter>)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Raw photo viewer route' })).toBeInTheDocument())
    expect(container.firstElementChild).toHaveClass('linen-site', 'linen-admin')
    expect(screen.getByRole('link', { name: 'Camera backups' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByTestId('mock-navbar')).toBeNull()
  })

  it('defaults to light mode and persists an explicit public dark preference', () => {
    const first = render(<MemoryRouter><App /></MemoryRouter>)
    expect(first.container.firstElementChild).toHaveAttribute('data-theme', 'light')
    fireEvent.click(screen.getByRole('button', { name: 'Theme' }))
    expect(first.container.firstElementChild).toHaveAttribute('data-theme', 'dark')
    expect(localStorage.getItem('ian-photography-theme')).toBe('dark')
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    first.unmount()

    const restored = render(<MemoryRouter><App /></MemoryRouter>)
    expect(restored.container.firstElementChild).toHaveAttribute('data-theme', 'dark')
  })

  it.each([
    ['/sections/photo/Hikes', 'Section albums route'], ['/sections/video/Films', 'Section albums route'], ['/album/id', 'Album route'], ['/video/id', 'Video route'], ['/sharedalbum/code', 'Shared route'],
    ['/contact', 'Contact route'], ['/privacy', 'Privacy route'], ['/login', 'Login route'],
    ['/search', 'Search route'], ['/explore', 'Explore route'], ['/editor', 'Editor route'], ['/stats', 'Stats route'],
    ['/apps', 'Apps route'], ['/apps/truongroom', 'truongroom coming soon route'], ['/apps/truongcam', 'TruongCam launch route'], ['/apps/truongnoiser', 'truongnoiser launch route'], ['/apps/truongscaler', 'truongscaler launch route'],
    ['/apps/truongflix', 'TruongFlix'], ['/apps/truongcleaner', 'TruongCleaner'],
    ['/apps/truongpaper', 'TruongPaper'], ['/apps/truongstream', 'TruongStream'],
    ['/apps/truongphoto', 'TruongPhoto'], ['/apps/truongsync', 'TruongSync'],
    ['/apps/truongclips', 'TruongClips'], ['/apps/truongcode', 'TruongCode'],
    ['/apps/truongchat', 'TruongChat'], ['/apps/truongfiles', 'TruongFiles'],
    ['/apps/truonglauncher', 'TruongLauncher'], ['/apps/truongradar', 'TruongRadar'],
    ['/admin', 'Admin route'], ['/admin/security', 'Admin security route'], ['/admin/costs', 'AWS costs route'], ['/admin/analytics', 'Website analytics route'], ['/admin/drive-usage', 'Google Drive usage route'], ['/admin/raw-photos', 'Raw photo viewer route'], ['/admin/github-analytics', 'GitHub analytics route'], ['/admin/site-health', 'Site health route'], ['/admin/audit-log', 'Audit log route'],
    ['/admin/upload', 'Upload route'], ['/admin/upload-video', 'Upload route'],
    ['/admin/hero', 'Hero route'], ['/admin/favorites', 'Swipe favorites route'], ['/admin/recently-deleted', 'Recently deleted route'], ['/tv', 'TV mode route'],
    ['/admin/manage', 'Manage route'], ['/admin/users', 'Users route'], ['/admin/users/add', 'Users route'],
    ['/admin/users/delete', 'Users route'], ['/admin/users/edit', 'Users route'],
    ['/dashboard', 'Dashboard route'], ['/missing', 'Not found route'],
  ])('routes %s to its page', async (path, label) => {
    render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)
    await waitFor(() => expect(screen.getByRole('heading', { name: label })).toBeInTheDocument())
    expect(document.querySelector('.camera-cursor')).toBeNull()
  })
})
