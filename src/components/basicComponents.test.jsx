import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { AuthContext, useAuth } from '../context/auth'
import ManageUsers from '../pages/ManageUsers'
import NotFound from '../pages/NotFound'
import Privacy from '../pages/Privacy'
import Footer from './Footer'
import ProtectedRoute from './ProtectedRoute'
import SkeletonGrid from './SkeletonGrid'
import RouteScrollRestoration from './RouteScrollRestoration'
import { clearRouteScrollPositions } from '../utils/routeScroll'
import { saveVerticalScroll } from '../utils/scroll'


function routed(ui, initialPath = '/') {
  return render(<MemoryRouter initialEntries={[initialPath]}>{ui}</MemoryRouter>)
}

function Location() {
  return <div>destination</div>
}

function AuthConsumer() {
  const { user } = useAuth()
  return <div>{user.name}</div>
}

describe('small presentational and routing components', () => {
  it('renders the skeleton count and video affordance', () => {
    const { container } = render(<SkeletonGrid count={3} type="video" />)
    expect(screen.getByRole('status', { name: 'Loading gallery' })).toBeInTheDocument()
    expect(screen.getByText('Loading albums')).toBeInTheDocument()
    expect(container.querySelectorAll('.aspect-video')).toHaveLength(3)
    expect(container.querySelectorAll('svg')).toHaveLength(3)
  })

  it('renders footer links with safe external-link attributes', () => {
    const { container } = routed(<Footer />)
    expect(container.querySelector('.linen-footer-identity')).toBeInTheDocument()
    expect(container.querySelector('.linen-footer-links')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Stats' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy')
    expect(screen.getByRole('link', { name: 'Contact me' })).toHaveAttribute('href', '/contact')
    for (const name of ['Instagram', 'Source Code']) {
      const link = screen.getByRole('link', { name })
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    }
    expect(screen.getByText(new RegExp(String(new Date().getFullYear())))).toBeInTheDocument()
  })

  it.each([false, true])('returns to the top with reduced motion set to %s', (reducedMotion) => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: reducedMotion })
    routed(<Footer />)
    fireEvent.click(screen.getByRole('button', { name: 'Back to top' }))
    expect(window.matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)')
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: reducedMotion ? 'instant' : 'smooth' })
  })

  it('keeps the non-editorial footer content compact for admin routes', () => {
    const { container } = routed(<Footer editorial={false} />)
    expect(screen.getByText(`© ${new Date().getFullYear()} Ian Truong`)).toBeInTheDocument()
    expect(container.querySelector('.linen-footer-identity')).not.toBeInTheDocument()
    expect(container.querySelector('.linen-footer-mark')).not.toBeInTheDocument()
  })

  it('renders static navigation pages and the clients page', () => {
    const { unmount } = routed(<NotFound />)
    expect(screen.getByRole('heading', { name: '404' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Return Home' })).toHaveAttribute('href', '/')
    unmount()

    const privacy = routed(<Privacy />)
    expect(screen.getByRole('heading', { name: 'Privacy Notice' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Retention, backups, and deletion' })).toBeInTheDocument()
    privacy.unmount()

    const users = routed(<AuthContext.Provider value={{ getIdToken: async () => 'token' }}><ManageUsers /></AuthContext.Provider>)
    expect(screen.getByRole('heading', { level: 1, name: 'Clients' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Invite client' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search' })).toBeInTheDocument()
    users.unmount()

  })

  it('restores the saved Apps position when returning from an app', () => {
    clearRouteScrollPositions()
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 515 })
    saveVerticalScroll('/apps')
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
    window.scrollTo.mockClear()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callback()
      return 1
    })

    render(
      <MemoryRouter initialEntries={[{ pathname: '/apps', state: { restoreScroll: '/apps' } }]}>
        <RouteScrollRestoration />
      </MemoryRouter>,
    )

    expect(window.scrollTo).toHaveBeenCalledWith({ top: 515, left: 0, behavior: 'instant' })
  })

  it('requires an auth provider and exposes the provided value', () => {
    expect(() => render(<AuthConsumer />)).toThrow(/within an AuthProvider/)
    render(
      <AuthContext.Provider value={{ user: { name: 'Synthetic User' } }}>
        <AuthConsumer />
      </AuthContext.Provider>,
    )
    expect(screen.getByText('Synthetic User')).toBeInTheDocument()
  })

  it.each([
    [{ user: null, loading: true, isAdmin: false }, 'loading'],
    [{ user: null, loading: false, isAdmin: false }, 'login'],
    [{ user: { name: 'Viewer' }, loading: false, isAdmin: false }, 'dashboard'],
    [{ user: { name: 'Admin' }, loading: false, isAdmin: true, adminMfaStatus: 'required' }, 'security'],
    [{ user: { name: 'Admin' }, loading: false, isAdmin: true, adminMfaStatus: 'enabled' }, 'content'],
  ])('enforces the protected-route state %#', (auth, expected) => {
    const adminOnly = ['dashboard', 'security', 'content'].includes(expected)
    const { container } = routed(
      <AuthContext.Provider value={auth}>
        <Routes>
          <Route path="/login" element={<Location />} />
          <Route path="/dashboard" element={<Location />} />
          <Route path="/admin/security" element={<Location />} />
          <Route
            path="/private"
            element={<ProtectedRoute adminOnly={adminOnly}><div>protected content</div></ProtectedRoute>}
          />
        </Routes>
      </AuthContext.Provider>,
      '/private',
    )
    if (expected === 'loading') {
      expect(container.querySelector('.animate-spin')).toBeInTheDocument()
    } else if (expected === 'content') {
      expect(screen.getByText('protected content')).toBeInTheDocument()
    } else {
      expect(screen.getByText('destination')).toBeInTheDocument()
    }
  })
})
