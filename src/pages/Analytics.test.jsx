import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ getIdToken: vi.fn() }))
const api = vi.hoisted(() => ({ fetchAnalyticsReport: vi.fn() }))
vi.mock('../context/auth', () => ({ useAuth: () => auth }))
vi.mock('../utils/adminApi', () => ({ fetchAnalyticsReport: api.fetchAnalyticsReport }))

import Analytics from './Analytics'
import { clearAdminReportCache } from '../hooks/useAdminReport'

const REPORT = {
    generatedAt: '2026-08-13T19:00:00Z',
    range: { days: 30, start: '2026-07-15', end: '2026-08-13' },
    visits: { today: 3, last7Days: 17, currentMonth: 21, selectedRange: 35 },
    totals: { pageViews: 88, albumViews: 41, photoDownloads: 6, zipRequests: 2, contactSubmissions: 1, explorePhotosClicks: 9, exploreVideosClicks: 4, frontendErrors: 1 },
    trends: {
        daily: [{ date: '2026-08-12', visits: 2, pageViews: 4, albumViews: 1 }, { date: '2026-08-13', visits: 3, pageViews: 6, albumViews: 2 }],
        weekly: [{ period: '2026-W33', visits: 5, pageViews: 10, albumViews: 3 }],
        monthly: [{ period: '2026-08', visits: 21, pageViews: 44, albumViews: 18 }],
    },
    albums: { photo: [{ albumId: 'a', title: 'Mountain Day', category: 'Hikes', views: 12 }], video: [{ albumId: 'v', title: 'Trail Film', category: 'Hikes', views: 5 }] },
    categories: [{ category: 'Hikes', views: 17 }],
    sources: [{ name: 'search', count: 14 }],
    devices: [{ name: 'mobile', count: 20 }],
    countries: [{ countryCode: 'US', count: 22 }],
    webVitals: [{ metric: 'LCP', average: 1900, samples: 10, ratings: { good: 8, 'needs-improvement': 2, poor: 0 } }],
    frontendErrors: [{ kind: 'resource', count: 1 }],
}

describe('Website Analytics admin page', () => {
    beforeEach(() => {
        clearAdminReportCache()
        auth.getIdToken.mockReset().mockResolvedValue('admin-token')
        api.fetchAnalyticsReport.mockReset().mockResolvedValue(REPORT)
    })

    it('renders all requested traffic, engagement, audience, and health sections', async () => {
        render(<MemoryRouter><Analytics /></MemoryRouter>)
        expect(screen.getByRole('heading', { name: 'Visits' })).toBeInTheDocument()
        expect(screen.getByRole('status')).toHaveTextContent('Loading website analytics')
        expect(await screen.findByText('Mountain Day')).toBeInTheDocument()
        expect(screen.queryByText('Anonymous aggregate telemetry')).not.toBeInTheDocument()
        expect(screen.getByText('Trail Film')).toBeInTheDocument()
        expect(screen.getByText('Photo downloads')).toBeInTheDocument()
        expect(screen.getByText('Search')).toBeInTheDocument()
        expect(screen.getByText('Mobile')).toBeInTheDocument()
        expect(screen.getByText('United States')).toBeInTheDocument()
        expect(screen.getByText('1,900 ms')).toBeInTheDocument()
        expect(screen.getByText('Resource')).toBeInTheDocument()
        expect(screen.getByText('80% good · 10 samples')).toBeInTheDocument()
        expect(screen.getByText('Last 30 days')).toBeInTheDocument()
        expect(screen.getByText('35 in selected range')).toBeInTheDocument()
        expect(screen.getByText(/Anonymous, cookie-free/)).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Album views' }))
        expect(screen.getByRole('button', { name: 'Album views' })).toHaveAttribute('aria-pressed', 'true')
        expect(screen.getByRole('img', { name: 'Daily album views chart' })).toBeInTheDocument()
        expect(screen.getByText('41 in selected range')).toBeInTheDocument()
        expect(api.fetchAnalyticsReport).toHaveBeenCalledWith('admin-token', 30, { signal: expect.any(AbortSignal) })
    })

    it('changes range and interval, then safely retries an error', async () => {
        const page = render(<MemoryRouter><Analytics /></MemoryRouter>)
        await screen.findByText('Mountain Day')
        const range = within(screen.getByRole('group', { name: 'Report range' }))
        fireEvent.click(range.getByRole('button', { name: '90 days' }))
        await waitFor(() => expect(api.fetchAnalyticsReport).toHaveBeenLastCalledWith('admin-token', 90, { signal: expect.any(AbortSignal) }))
        expect(range.getByRole('button', { name: '90 days' })).toHaveAttribute('aria-pressed', 'true')
        expect(screen.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true')
        expect(screen.getByRole('img', { name: 'Weekly website visits chart' })).toBeInTheDocument()
        await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled())

        // A failed refresh keeps the last report on screen.
        api.fetchAnalyticsReport.mockRejectedValueOnce(new Error('Analytics unavailable'))
        fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
        expect(await screen.findByText('Refresh failed. Showing last data.')).toBeInTheDocument()
        expect(screen.getByText('Mountain Day')).toBeInTheDocument()
        page.unmount()

        // A later visit shows the saved copy at once, without a request.
        const calls = api.fetchAnalyticsReport.mock.calls.length
        const revisit = render(<MemoryRouter><Analytics /></MemoryRouter>)
        expect(screen.getByText('Mountain Day')).toBeInTheDocument()
        expect(api.fetchAnalyticsReport).toHaveBeenCalledTimes(calls)
        revisit.unmount()

        clearAdminReportCache()
        api.fetchAnalyticsReport.mockRejectedValueOnce(new Error('Analytics unavailable')).mockResolvedValueOnce(REPORT)
        render(<MemoryRouter><Analytics /></MemoryRouter>)
        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('Couldn’t load visits.')
        expect(alert).toHaveTextContent('Analytics unavailable')
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
        expect(await screen.findByText('Mountain Day')).toBeInTheDocument()
    })
})
