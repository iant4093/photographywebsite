import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ user: {}, isAdmin: true, adminMfaStatus: 'enabled', logout: vi.fn() }))
const loaders = vi.hoisted(() => ({ prefetchAdminRoute: vi.fn() }))
vi.mock('../../context/auth', () => ({ useAuth: () => auth }))
vi.mock('../../utils/adminRouteLoaders', () => loaders)

import AdminShell from './AdminShell'
import { resizableScreen } from '../../test/resizableScreen'
import { useLeaveGuard } from '../../hooks/useLeaveGuard'

function UploadingPage() {
  useLeaveGuard(true)
  return <h1 tabIndex={-1}>Upload page</h1>
}

function shell(path = '/admin/costs', props = {}) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AdminShell theme="light" onToggleTheme={props.onToggleTheme} />}>
          <Route path="/admin" element={<h1>Overview page</h1>} />
          <Route path="/admin/costs" element={<h1>Costs page</h1>} />
          <Route path="/admin/security" element={<h1>Security page</h1>} />
          <Route path="/admin/upload" element={<UploadingPage />} />
          <Route path="/admin/manage" element={<h1 tabIndex={-1}>Albums page</h1>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('admin shell', () => {
  beforeEach(() => {
    Object.assign(auth, { user: {}, isAdmin: true, adminMfaStatus: 'enabled' })
    auth.logout.mockClear()
    loaders.prefetchAdminRoute.mockClear()
  })
  afterEach(() => {
    delete window.requestIdleCallback
    delete window.cancelIdleCallback
  })

  it('shows grouped navigation and marks the current page', () => {
    shell()
    const nav = screen.getByRole('navigation', { name: 'Admin' })
    for (const group of ['Content', 'People', 'Insights', 'Ops']) expect(within(nav).getByText(group)).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: 'AWS spend' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current')
    expect(within(nav).getByRole('link', { name: 'Albums' })).toHaveAttribute('href', '/admin/manage')
    expect(within(nav).getByRole('link', { name: 'Clients' })).toHaveAttribute('href', '/admin/users')
    expect(screen.getByRole('heading', { name: 'Costs page' })).toBeInTheDocument()
  })

  it('navigates in place, keeps the sidebar, and offers theme and sign-out', () => {
    const onToggleTheme = vi.fn()
    shell('/admin/costs', { onToggleTheme })
    fireEvent.click(screen.getByRole('link', { name: 'Overview' }))
    expect(screen.getByRole('heading', { name: 'Overview page' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(screen.getByRole('button', { name: 'Dark mode' }))
    expect(onToggleTheme).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(auth.logout).toHaveBeenCalledOnce()
    expect(screen.getByRole('link', { name: 'View site ↗' })).toHaveAttribute('href', '/')
  })

  it('opens the phone menu and closes it after navigating or on Escape', () => {
    const { container } = shell()
    const toggle = screen.getByRole('button', { name: 'Menu' })
    fireEvent.click(toggle)
    expect(container.querySelector('.admin-shell')).toHaveAttribute('data-menu-open')
    expect(screen.getByRole('button', { name: 'Close' })).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(container.querySelector('.admin-shell')).not.toHaveAttribute('data-menu-open')
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    fireEvent.click(screen.getByRole('link', { name: 'Overview' }))
    expect(container.querySelector('.admin-shell')).not.toHaveAttribute('data-menu-open')
  })

  it('closes the phone menu and frees the page when it becomes wide', () => {
    const screenWidth = resizableScreen('(min-width: 900px)')
    const { container } = shell()
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    expect(document.body.style.overflow).toBe('hidden')
    act(() => screenWidth.setWide(true))
    expect(container.querySelector('.admin-shell')).not.toHaveAttribute('data-menu-open')
    expect(document.body.style.overflow).toBe('')
  })

  it('limits navigation to security until two-factor is set up', () => {
    auth.adminMfaStatus = 'required'
    shell('/admin/security')
    const nav = screen.getByRole('navigation', { name: 'Admin' })
    expect(within(nav).getAllByRole('link').map(link => link.textContent)).toEqual(['Security'])
  })

  it('renders only the page for visitors who are not admins', () => {
    auth.isAdmin = false
    shell()
    expect(screen.queryByRole('navigation', { name: 'Admin' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Costs page' })).toBeInTheDocument()
  })

  it('asks before leaving a page with work in progress: Stay keeps it, Leave goes', async () => {
    shell('/admin/upload')
    const nav = screen.getByRole('navigation', { name: 'Admin' })
    fireEvent.click(within(nav).getByRole('link', { name: 'Albums' }))
    const dialog = await screen.findByRole('dialog', { name: 'Leave this page?' })
    expect(dialog).toHaveTextContent('An upload is still running. Leaving cancels it.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stay' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('heading', { name: 'Upload page' })).toBeInTheDocument()

    fireEvent.click(within(nav).getByRole('link', { name: 'Albums' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Leave this page?' })).getByRole('button', { name: 'Leave' }))
    expect(await screen.findByRole('heading', { name: 'Albums page' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Upload page' })).toBeNull()
  })

  it('moves focus to the new page heading after navigating, not on first load', async () => {
    shell('/admin/manage')
    expect(screen.getByRole('heading', { name: 'Albums page' })).not.toHaveFocus()
    fireEvent.click(screen.getByRole('link', { name: 'Overview' }))
    fireEvent.click(screen.getByRole('link', { name: 'Albums' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Albums page' })).toHaveFocus())
  })

  it('keeps focus inside the phone menu, locks the page, and returns focus on close', () => {
    shell('/admin/manage')
    const toggle = screen.getByRole('button', { name: 'Menu' })
    toggle.focus()
    fireEvent.click(toggle)
    const nav = screen.getByRole('navigation', { name: 'Admin' })
    expect(within(nav).getByRole('link', { name: 'Overview' })).toHaveFocus()
    expect(document.body.style.overflow).toBe('hidden')

    const signOut = screen.getByRole('button', { name: 'Sign out' })
    signOut.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(signOut).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Menu' })).toHaveFocus()
    expect(document.body.style.overflow).toBe('')
  })

  it('starts loading a page when its link is hovered or focused, and warms common pages when idle', () => {
    window.requestIdleCallback = vi.fn((callback) => { callback(); return 1 })
    window.cancelIdleCallback = vi.fn()
    shell()
    expect(loaders.prefetchAdminRoute.mock.calls.map(([path]) => path)).toEqual(['/admin', '/admin/manage', '/admin/upload'])
    const nav = screen.getByRole('navigation', { name: 'Admin' })
    fireEvent.pointerEnter(within(nav).getByRole('link', { name: 'Visits' }))
    within(nav).getByRole('link', { name: 'Audit log' }).focus()
    expect(loaders.prefetchAdminRoute).toHaveBeenCalledWith('/admin/analytics')
    expect(loaders.prefetchAdminRoute).toHaveBeenCalledWith('/admin/audit-log')
  })
})
