import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ getIdToken: vi.fn() }))
const api = vi.hoisted(() => ({ fetchSiteHealth: vi.fn(), fetchAuditLog: vi.fn(), onApiCacheClear: vi.fn() }))
vi.mock('../context/auth', () => ({ useAuth: () => auth }))
vi.mock('../utils/api', () => api)
vi.mock('../utils/adminApi', () => api)

import AuditLog from './AuditLog'
import SiteHealth from './SiteHealth'
import { clearAdminReportCache } from '../hooks/useAdminReport'
import { selectChoice } from '../test/selectChoice'


const HEALTH = {
  generatedAt: '2026-08-27T12:00:00Z', overall: 'healthy',
  summary: { checksPassing: 3, checksTotal: 3, activeAlarms: 0, unknownAlarms: 0, monitoredAlarms: 17 },
  checks: [{ id: 'website', label: 'Public website', status: 'healthy', detail: 'HTTP 200', latencyMs: 42 }],
  alarms: [{ name: 'API Server Error', description: 'Website API failures', state: 'OK', updatedAt: '2026-08-27T11:00:00Z' }],
}
const AUDIT = {
  windowDays: 7, limited: false,
  summary: { returned: 2, outcomes: { success: 1, denied: 1, failure: 0 }, actors: {}, resources: {}, bytesScanned: 1024 },
  events: [
    { timestamp: '2026-08-27T12:00:00Z', event_name: 'album.create', action: 'album.create.execute', outcome: 'success', actor_type: 'admin', resource_type: 'album', reason_code: 'album_created' },
    { timestamp: '2026-08-27T11:00:00Z', event_name: 'auth.login', action: 'auth.login.attempt', outcome: 'denied', actor_type: 'anonymous', resource_type: 'authentication', reason_code: 'invalid_credentials' },
  ],
}

describe('admin observability modules', () => {
  beforeEach(() => {
    clearAdminReportCache()
    vi.clearAllMocks()
    auth.getIdToken.mockResolvedValue('admin-token')
    api.fetchSiteHealth.mockResolvedValue(HEALTH)
    api.fetchAuditLog.mockResolvedValue(AUDIT)
  })

  it('shows no date for an alarm that has none', async () => {
    api.fetchSiteHealth.mockResolvedValue({ ...HEALTH, alarms: [{ name: 'New alarm', state: 'INSUFFICIENT_DATA', updatedAt: null }] })
    render(<MemoryRouter><SiteHealth /></MemoryRouter>)
    const row = (await screen.findByText('New alarm')).closest('li')
    expect(row.querySelector('time')).toBeNull()
  })

  it('renders live health checks and website-only alarms and refreshes', async () => {
    render(<MemoryRouter><SiteHealth /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Site health' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Checking website health')
    expect(await screen.findByText('All good')).toBeInTheDocument()
    expect(screen.getByText(/^Healthy · Checked/)).toBeInTheDocument()
    expect(screen.getByText('3 / 3')).toBeInTheDocument()
    expect(screen.getByText('17')).toBeInTheDocument()
    const tiles = screen.getByRole('region', { name: 'Site health summary' })
    expect(tiles.children).toHaveLength(4)
    expect(tiles).not.toHaveTextContent('can’t be read')
    expect(screen.getByText('Public website')).toBeInTheDocument()
    expect(screen.getByText('API Server Error')).toBeInTheDocument()
    expect(screen.getByText('42 ms')).toBeInTheDocument()
    expect(screen.getByText('OK')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Back to Dashboard/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(api.fetchSiteHealth).toHaveBeenCalledTimes(2))
  })

  it('keeps the last health report when a refresh fails and shows alarm errors', async () => {
    api.fetchSiteHealth.mockResolvedValueOnce({ ...HEALTH, summary: { ...HEALTH.summary, unknownAlarms: 2 }, alarms: [], alarmError: 'Alarm states unavailable.' })
    render(<MemoryRouter><SiteHealth /></MemoryRouter>)
    expect(await screen.findByText('Alarm states unavailable.')).toBeInTheDocument()
    expect(screen.queryByText('No alarms.')).toBeNull()
    expect(screen.getByText('2 can’t be read right now')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled())
    api.fetchSiteHealth.mockRejectedValueOnce(new Error('Health service unavailable'))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('Refresh failed. Showing last data.')).toBeInTheDocument()
    expect(screen.getByText('All good')).toBeInTheDocument()
  })

  it('recovers when the initial site-health request fails', async () => {
    api.fetchSiteHealth
      .mockRejectedValueOnce(new Error('Health service unavailable'))
      .mockResolvedValueOnce({
        generatedAt: 'not-a-date',
        overall: 'incident',
        summary: {},
        checks: [{ id: 'api', label: 'Public API', status: 'incident', detail: 'HTTP 503', latencyMs: null }],
        alarms: [],
      })

    render(<MemoryRouter><SiteHealth /></MemoryRouter>)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Couldn’t check site health.')
    expect(alert).toHaveTextContent('Health service unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Needs a look')).toBeInTheDocument()
    expect(screen.getByText(/Checked Unknown/)).toBeInTheDocument()
    expect(screen.getByText('No alarms.')).toBeInTheDocument()
  })

  it('filters searchable privacy-safe audit events and changes range', async () => {
    render(<MemoryRouter><AuditLog /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'Audit log' })).toBeInTheDocument()
    expect(await screen.findByText('Album Create')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Privacy-safe audit events' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '2 visible events' })).toBeInTheDocument()
    expect(screen.getByText('Auth Login')).toBeInTheDocument()
    selectChoice(screen.getByLabelText('Outcome'), 'denied')
    expect(screen.queryByText('Album Create')).toBeNull()
    expect(screen.getByText('Auth Login')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '1 visible events' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'album' } })
    expect(screen.getByText('No events match these filters.')).toBeInTheDocument()
    const range = within(screen.getByRole('group', { name: 'Time range' }))
    fireEvent.click(range.getByRole('button', { name: '30 days' }))
    expect(range.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(api.fetchAuditLog).toHaveBeenLastCalledWith('admin-token', 30, { signal: expect.any(AbortSignal) }))
  })

  it('marks old events as refreshing while a new range loads, and reuses saved ranges', async () => {
    const page = render(<MemoryRouter><AuditLog /></MemoryRouter>)
    expect(await screen.findByText('Album Create')).toBeInTheDocument()
    let finish
    api.fetchAuditLog.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const range = within(screen.getByRole('group', { name: 'Time range' }))
    fireEvent.click(range.getByRole('button', { name: '30 days' }))
    const body = screen.getByRole('table', { name: 'Privacy-safe audit events' }).closest('.report-body')
    await waitFor(() => expect(body).toHaveAttribute('aria-busy', 'true'))
    expect(screen.getByRole('button', { name: 'Refreshing…' })).toBeDisabled()
    finish({ ...AUDIT, events: [AUDIT.events[1]], summary: { ...AUDIT.summary, returned: 1 } })
    await waitFor(() => expect(screen.queryByText('Album Create')).toBeNull())
    expect(body).not.toHaveAttribute('aria-busy')
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()

    // Back to 7 days: the saved copy shows at once with no new request.
    fireEvent.click(range.getByRole('button', { name: '7 days' }))
    expect(screen.getByText('Album Create')).toBeInTheDocument()
    expect(api.fetchAuditLog).toHaveBeenCalledTimes(2)
    page.unmount()
  })

  it('recovers from an audit query failure and supports resource filtering', async () => {
    api.fetchAuditLog
      .mockRejectedValueOnce(new Error('Audit query unavailable'))
      .mockResolvedValueOnce({
        windowDays: 7,
        limited: true,
        summary: {},
        events: [{ timestamp: 'not-a-date', event_name: '', action: '', outcome: 'failure', actor_type: '', resource_type: 'provider', reason_code: '' }],
      })

    render(<MemoryRouter><AuditLog /></MemoryRouter>)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Couldn’t load audit events.')
    expect(alert).toHaveTextContent('Audit query unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/Showing newest 200/)).toBeInTheDocument()
    expect(screen.getAllByText('Unknown')).toHaveLength(4)
    selectChoice(screen.getByLabelText('Resource'), 'provider')
    expect(screen.getByLabelText('Resource')).toHaveAttribute('value', 'provider')
    selectChoice(screen.getByLabelText('Resource'), 'all')
    api.fetchAuditLog.mockRejectedValueOnce(new Error('Audit query unavailable'))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(api.fetchAuditLog).toHaveBeenCalledTimes(3))
    expect(await screen.findByText('Refresh failed. Showing last data.')).toBeInTheDocument()
    expect(screen.getByText(/Showing newest 200/)).toBeInTheDocument()
  })
})
