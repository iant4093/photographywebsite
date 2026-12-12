import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ getIdToken: vi.fn() }))
const adminApi = vi.hoisted(() => ({
  fetchSiteHealth: vi.fn(), fetchCostReport: vi.fn(), fetchAnalyticsReport: vi.fn(), fetchAuditLog: vi.fn(),
  fetchDriveBackupStatus: vi.fn(), retryDriveBackup: vi.fn(),
}))
const api = vi.hoisted(() => ({ fetchAlbumsFiltered: vi.fn(), fetchAlbumsFilteredPage: vi.fn(), onApiCacheClear: vi.fn() }))
vi.mock('../context/auth', () => ({ useAuth: () => auth }))
vi.mock('../utils/adminApi', () => adminApi)
vi.mock('../utils/api', () => api)

import AdminDashboard from './AdminDashboard'
import { clearAdminReportCache } from '../hooks/useAdminReport'

const NOW = Date.parse('2026-12-05T18:00:00Z')
const day = 86_400_000

function trashed() {
  return Promise.resolve([{ albumId: 't1', title: 'Old trip', trashedAt: new Date(NOW - 28 * day).toISOString() }])
}

function page(params) {
  if (params.visibility === 'unlisted') {
    return Promise.resolve({ items: [{ albumId: 'u1', title: 'Winter birds', type: 'photo', visibility: 'unlisted', publishAt: new Date(NOW + 3 * day).toISOString(), createdAt: '2026-12-01T00:00:00Z' }], nextCursor: null })
  }
  if (params.visibility === 'private') {
    return Promise.resolve({ items: [{ albumId: 'c1', title: 'Smith wedding', type: 'photo', visibility: 'private', ownerEmail: 'sam@example.com', createdAt: '2026-10-01T00:00:00Z', uploadedAt: '2026-12-04T12:00:00Z' }], nextCursor: null })
  }
  return Promise.resolve({ items: [
    { albumId: 'v1', title: 'Film reel', type: 'video', visibility: 'public', createdAt: '2026-12-03T00:00:00Z' },
    { albumId: 'p1', title: 'Coast', type: 'photo', visibility: 'public', createdAt: '2026-11-20T00:00:00Z' },
  ], nextCursor: null })
}

const renderPage = () => render(<MemoryRouter><AdminDashboard /></MemoryRouter>)

describe('admin overview', () => {
  beforeEach(() => {
    window.localStorage.removeItem('ian-photography-admin-dismissed')
    clearAdminReportCache()
    vi.clearAllMocks()
    vi.spyOn(Date, 'now').mockReturnValue(NOW)
    auth.getIdToken.mockResolvedValue('token')
    adminApi.fetchSiteHealth.mockResolvedValue({
      overall: 'incident',
      summary: { checksPassing: 2, checksTotal: 3, activeAlarms: 1 },
      checks: [{ id: 'api', label: 'Public API', status: 'incident' }, { id: 'web', label: 'Website', status: 'healthy' }],
      alarms: [{ name: 'API errors', state: 'ALARM' }, { name: 'Queue age', state: 'OK' }],
    })
    adminApi.fetchCostReport.mockResolvedValue({ currency: 'USD', currentMonth: '2026-12', forecastTotal: 41.5, months: [{ month: '2026-11', total: 30 }, { month: '2026-12', total: 12.34 }] })
    adminApi.fetchAnalyticsReport.mockResolvedValue({ visits: { today: 48, last7Days: 1200 } })
    adminApi.fetchAuditLog.mockResolvedValue({ events: [{ timestamp: '2026-12-05T17:00:00Z', event_name: 'album.create', actor_type: 'admin', outcome: 'success' }] })
    api.fetchAlbumsFiltered.mockImplementation(trashed)
    api.fetchAlbumsFilteredPage.mockImplementation(page)
    adminApi.fetchDriveBackupStatus.mockImplementation((token, ids) => Promise.resolve({ items: ids.map((albumId) => ({ albumId, status: 'synced' })) }))
  })

  it('summarises site, spend, visits and deletions with links to each module', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument()
    const glance = screen.getByRole('region', { name: 'At a glance' })
    await waitFor(() => expect(within(glance).getByRole('link', { name: /Spend this month \$12\.34 Forecast \$41\.50/ })).toHaveAttribute('href', '/admin/costs'))
    expect(within(glance).getByRole('link', { name: /Site Needs a look 2\/3 checks · 1 alarm/ })).toHaveAttribute('href', '/admin/site-health')
    expect(within(glance).getByRole('link', { name: /Visits today 48 1,200 in 7 days/ })).toHaveAttribute('href', '/admin/analytics')
    expect(within(glance).getByRole('link', { name: /Recently deleted 1 album Next purge in 2 days/ })).toHaveAttribute('href', '/admin/recently-deleted')
    expect(adminApi.fetchAnalyticsReport).toHaveBeenCalledWith('token', 7, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(screen.getByRole('link', { name: 'New album' })).toHaveAttribute('href', '/admin/upload')
  })

  it('lists what needs attention, recent activity and recently added albums', async () => {
    renderPage()
    const attention = (await screen.findByRole('heading', { name: 'Needs attention' })).closest('section')
    await waitFor(() => expect(within(attention).getByText('API errors')).toBeInTheDocument())
    expect(within(attention).getByText('Public API')).toBeInTheDocument()
    expect(within(attention).queryByText('Queue age')).toBeNull()
    expect(within(attention).queryByText('Website')).toBeNull()
    expect(within(attention).getByText(/^Publishes /)).toBeInTheDocument()
    expect(within(attention).getByText('Deletes for good in 2 days')).toBeInTheDocument()

    const activity = screen.getByRole('heading', { name: 'Recent activity' }).closest('section')
    await waitFor(() => expect(within(activity).getByText('Album Create')).toBeInTheDocument())

    const recent = screen.getByRole('heading', { name: 'Recently added' }).closest('section')
    await waitFor(() => expect(within(recent).getAllByRole('listitem').map(item => item.textContent)).toEqual([
      expect.stringContaining('Smith wedding'), expect.stringContaining('Film reel'), expect.stringContaining('Winter birds'), expect.stringContaining('Coast'),
    ]))
    expect(within(recent).getAllByRole('listitem')[0]).toHaveTextContent('Photo · Client · sam@example.com · Fri, Dec 4')
  })

  it('loads only the newest albums of each kind and links each to its row', async () => {
    renderPage()
    const recent = screen.getByRole('heading', { name: 'Recently added' }).closest('section')
    await waitFor(() => expect(within(recent).getAllByRole('link', { name: 'Manage' })).toHaveLength(4))
    expect(api.fetchAlbumsFilteredPage).toHaveBeenCalledWith({ visibility: 'public', limit: 5 }, 'token', expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(api.fetchAlbumsFilteredPage).toHaveBeenCalledWith({ visibility: 'private', limit: 5 }, 'token', expect.anything())
    expect(api.fetchAlbumsFilteredPage).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'unlisted', limit: 50 }), 'token', expect.anything())
    expect(api.fetchAlbumsFiltered).toHaveBeenCalledOnce()
    expect(api.fetchAlbumsFiltered).toHaveBeenCalledWith({ visibility: 'unlisted', trashed: '1', limit: 100 }, 'token', { signal: expect.any(AbortSignal) })
    expect(within(recent).getAllByRole('link', { name: 'Manage' }).map((link) => link.getAttribute('href'))).toEqual([
      '/admin/manage?type=photo&scope=sam%40example.com&album=c1',
      '/admin/manage?type=video&scope=public&album=v1',
      '/admin/manage?type=photo&scope=unlisted&album=u1',
      '/admin/manage?type=photo&scope=public&album=p1',
    ])
    const attention = screen.getByRole('heading', { name: 'Needs attention' }).closest('section')
    const publish = (await within(attention).findByText(/^Publishes /)).closest('li')
    expect(within(publish).getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/admin/manage?type=photo&scope=unlisted&album=u1')
  })

  it('follows the link-only cursor so later scheduled publishes still show', async () => {
    api.fetchAlbumsFilteredPage.mockImplementation((params) => {
      if (params.visibility !== 'unlisted') return Promise.resolve({ items: [], nextCursor: null })
      if (!params.cursor) return Promise.resolve({ items: [], nextCursor: 'next-page' })
      return Promise.resolve({ items: [{ albumId: 'u9', title: 'Late show', type: 'video', visibility: 'unlisted', publishAt: new Date(NOW + day).toISOString() }], nextCursor: null })
    })
    renderPage()
    const attention = (await screen.findByRole('heading', { name: 'Needs attention' })).closest('section')
    expect(await within(attention).findByText('Late show · link only until then')).toBeInTheDocument()
    expect(api.fetchAlbumsFilteredPage).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'unlisted', cursor: 'next-page' }), 'token', expect.anything())
  })

  it('lists failed Drive backups with a retry that shows progress and a toast', async () => {
    adminApi.fetchDriveBackupStatus.mockImplementation((token, ids) => Promise.resolve({
      items: ids.map((albumId) => ({ albumId, status: albumId === 'p1' ? 'failed' : 'synced' })),
    }))
    let finish
    adminApi.retryDriveBackup.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    renderPage()
    const attention = (await screen.findByRole('heading', { name: 'Needs attention' })).closest('section')
    const item = (await within(attention).findByText('Drive backup failed')).closest('li')
    expect(item).toHaveTextContent('Coast')
    expect(within(item).getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/admin/manage?type=photo&scope=public&album=p1')
    expect(adminApi.fetchDriveBackupStatus).toHaveBeenCalledWith('token', ['c1', 'p1', 'u1', 'v1'], expect.anything())

    fireEvent.click(within(item).getByRole('button', { name: 'Retry Drive backup for Coast' }))
    await waitFor(() => expect(within(item).getByRole('button', { name: 'Retry Drive backup for Coast' })).toBeDisabled())
    expect(within(item).getByRole('button', { name: 'Retry Drive backup for Coast' })).toHaveTextContent('Retrying…')
    expect(adminApi.retryDriveBackup).toHaveBeenCalledWith('token', 'p1')
    adminApi.fetchDriveBackupStatus.mockImplementation((token, ids) => Promise.resolve({ items: ids.map((albumId) => ({ albumId, status: albumId === 'p1' ? 'queued' : 'synced' })) }))
    await act(async () => finish({ queued: true }))
    expect(await screen.findByText('Drive backup queued.')).toBeInTheDocument()
    await waitFor(() => expect(within(attention).queryByText('Drive backup failed')).toBeNull())
  })

  it('opens instantly from saved reports on a later visit', async () => {
    const first = renderPage()
    await screen.findByText('Album Create')
    first.unmount()
    vi.clearAllMocks()
    renderPage()
    expect(screen.getByText('Album Create')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Visits today 48/ })).toBeInTheDocument()
    expect(adminApi.fetchAuditLog).not.toHaveBeenCalled()
    expect(adminApi.fetchSiteHealth).not.toHaveBeenCalled()
  })

  it('dismisses attention items, acknowledges the site, and brings items back when asked or when they change', async () => {
    const view = render(<MemoryRouter><AdminDashboard /></MemoryRouter>)
    const attention = (await screen.findByRole('heading', { name: 'Needs attention' })).closest('section')
    await waitFor(() => expect(within(attention).getByText('API errors')).toBeInTheDocument())
    fireEvent.click(within(attention).getByRole('button', { name: 'Dismiss API errors' }))
    fireEvent.click(within(attention).getByRole('button', { name: 'Dismiss Public API' }))
    expect(within(attention).queryByText('API errors')).toBeNull()
    const glance = screen.getByRole('region', { name: 'At a glance' })
    expect(within(glance).getByRole('link', { name: /Site Acknowledged 2\/3 checks · 1 alarm dismissed/ })).toBeInTheDocument()
    expect(glance.querySelector('a[href="/admin/site-health"] .admin-dot')).toBeNull()

    // Dismissals are remembered on the next visit.
    view.unmount()
    const again = render(<MemoryRouter><AdminDashboard /></MemoryRouter>)
    const reopened = (await screen.findByRole('heading', { name: 'Needs attention' })).closest('section')
    await waitFor(() => expect(within(reopened).getByRole('button', { name: 'Show 2 dismissed' })).toBeInTheDocument())
    expect(within(reopened).queryByText('API errors')).toBeNull()
    fireEvent.click(within(reopened).getByRole('button', { name: 'Show 2 dismissed' }))
    expect(within(reopened).getByText('API errors')).toBeInTheDocument()
    again.unmount()

    // A new state change of the same alarm shows up again even after dismissing.
    adminApi.fetchSiteHealth.mockResolvedValue({
      overall: 'incident', summary: { checksPassing: 3, checksTotal: 3, activeAlarms: 1 }, checks: [],
      alarms: [{ name: 'API errors', state: 'ALARM', updatedAt: '2026-12-05T10:00:00Z' }],
    })
    window.localStorage.setItem('ian-photography-admin-dismissed', JSON.stringify({ 'alarm-API errors@2026-12-04T10:00:00Z': Date.now() }))
    clearAdminReportCache()
    render(<MemoryRouter><AdminDashboard /></MemoryRouter>)
    await waitFor(() => expect(screen.getByText('API errors')).toBeInTheDocument())
  })

  it('keeps the page usable when reports fail', async () => {
    adminApi.fetchSiteHealth.mockRejectedValue(new Error('down'))
    adminApi.fetchCostReport.mockRejectedValue(new Error('down'))
    adminApi.fetchAuditLog.mockRejectedValue(new Error('down'))
    renderPage()
    await waitFor(() => expect(screen.getByRole('link', { name: /Site — Couldn’t check/ })).toBeInTheDocument())
    expect(screen.getByRole('link', { name: /Spend this month — Couldn’t load/ })).toBeInTheDocument()
    expect(await screen.findByText('Couldn’t load activity.')).toBeInTheDocument()
    expect(await screen.findByText('Visits today')).toBeInTheDocument()
  })
})
