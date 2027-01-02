import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { AdminPage, EmptyState, Panel, PanelLoading, StatCard, StatusDot } from '../components/admin/AdminKit'
import LiveStatusPanel from '../components/admin/reports/LiveStatusPanel'
import AdminToasts from '../components/AdminToasts'
import { useAuth } from '../context/auth'
import { useAdminReport } from '../hooks/useAdminReport'
import { useAdminToasts } from '../hooks/useAdminToasts'
import { useDismissedAttention } from '../hooks/useDismissedAttention'
import useDriveBackupStatus from '../hooks/useDriveBackupStatus'
import { fetchAnalyticsReport, fetchAuditLog, fetchCostReport, fetchSiteHealth } from '../utils/adminApi'
import { fetchAlbumsFiltered, fetchAlbumsFilteredPage } from '../utils/api'

const DAY_MS = 86_400_000
const RETENTION_DAYS = 30
const number = new Intl.NumberFormat('en-US')
const titleCase = (value) => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())

function shortDate(value) {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? '' : new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(parsed)
}

function shortTime(value) {
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) return ''
    const sameDay = new Date().toDateString() === parsed.toDateString()
    return new Intl.DateTimeFormat('en-US', sameDay ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' }).format(parsed)
}

function currency(value, code = 'USD') {
    try {
        return new Intl.NumberFormat('en-US', { style: 'currency', currency: code || 'USD' }).format(Number(value) || 0)
    } catch {
        return `$${(Number(value) || 0).toFixed(2)}`
    }
}

const daysUntilPurge = (album, now) => Math.ceil((Date.parse(album.trashedAt) + RETENTION_DAYS * DAY_MS - now) / DAY_MS)

// Overview ↔ report pages share these cache keys, so either one opens warm.
const albumsPage = (visibility, limit) => (token, options) =>
    fetchAlbumsFilteredPage({ visibility, limit }, token, options).then((page) => page.items)

// Scheduled publishes can sit anywhere in the link-only list, so follow its
// cursor; one page of 50 usually covers it.
async function allUnlisted(token, options) {
    const items = []
    const seen = new Set()
    let cursor = null
    do {
        const page = await fetchAlbumsFilteredPage({ visibility: 'unlisted', limit: 50, cursor }, token, options)
        items.push(...page.items)
        cursor = page.nextCursor && !seen.has(page.nextCursor) ? page.nextCursor : null
        if (cursor) seen.add(cursor)
    } while (cursor)
    return items
}

// Each tile loads on its own: one slow or failing report never blanks the page.
function useOverview() {
    const health = useAdminReport((token, options) => fetchSiteHealth(token, options), '', { cacheKey: 'health' })
    const costs = useAdminReport((token, options) => fetchCostReport(token, options), '', { cacheKey: 'costs' })
    // Same shape as the Visits page so the two share one cached copy.
    const visits = useAdminReport((token, options) => fetchAnalyticsReport(token, 7, options).then((data) => ({ range: 7, data })), '', { cacheKey: 'analytics:7' })
    const audit = useAdminReport((token, options) => fetchAuditLog(token, 7, options), '', { cacheKey: 'audit:7' })
    const deleted = useAdminReport((token, options) => fetchAlbumsFiltered({ visibility: 'unlisted', trashed: '1', limit: 100 }, token, options), '', { cacheKey: 'albums:trashed' })
    const unlisted = useAdminReport(allUnlisted, '', { cacheKey: 'albums:unlisted' })
    const published = useAdminReport(albumsPage('public', 5), '', { cacheKey: 'albums:public:5' })
    const clients = useAdminReport(albumsPage('private', 5), '', { cacheKey: 'albums:private:5' })
    return { health, costs, visits, audit, deleted, unlisted, published, clients }
}

// Opens the album's row on the Albums page. Client albums are listed under
// their client's email.
function albumLink(album) {
    const type = album.type === 'video' ? 'video' : 'photo'
    const scope = album.visibility === 'private' ? album.ownerEmail : album.visibility
    if (!scope || !album.albumId) return `/admin/manage?type=${type}`
    return `/admin/manage?${new URLSearchParams({ type, scope, album: album.albumId })}`
}

const addedAt = (album) => album.uploadedAt || album.createdAt || ''

// `acknowledged`: every current site problem has been dismissed on this page.
function SiteTile({ report, acknowledged }) {
    const data = report.data
    if (!data) return <StatCard label="Site" value={report.loading ? '…' : '—'} detail={report.error ? 'Couldn’t check' : ' '} to="/admin/site-health" />
    const alarms = data.summary?.activeAlarms || 0
    const good = data.overall === 'healthy' && !alarms
    const checks = `${data.summary?.checksPassing ?? 0}/${data.summary?.checksTotal ?? 0} checks`
    const alarmText = alarms ? `${alarms} alarm${alarms === 1 ? '' : 's'}` : 'no alarms'
    if (!good && acknowledged) {
        return <StatCard label="Site" to="/admin/site-health" value="Acknowledged" detail={`${checks} · ${alarmText} dismissed`} />
    }
    return (
        <StatCard label="Site" to="/admin/site-health" tone={good ? 'ok' : data.overall === 'incident' || alarms ? 'bad' : 'warn'}
            value={good ? 'All good' : data.overall === 'incident' ? 'Needs a look' : 'Unclear'}
            detail={`${checks} · ${alarmText}`} />
    )
}

function SpendTile({ report }) {
    const data = report.data
    const months = Array.isArray(data?.months) ? data.months : []
    const current = months.find((month) => month.month === data?.currentMonth) || months.at(-1)
    const hasForecast = data?.forecastTotal !== null && data?.forecastTotal !== undefined
    return (
        <StatCard label="Spend this month" to="/admin/costs"
            value={current ? currency(current.total, data.currency) : report.loading ? '…' : '—'}
            detail={current ? (hasForecast ? `Forecast ${currency(data.forecastTotal, data.currency)}` : 'No forecast yet') : report.error ? 'Couldn’t load' : ' '} />
    )
}

function VisitsTile({ report }) {
    const data = report.data?.data
    return (
        <StatCard label="Visits today" to="/admin/analytics"
            value={data ? number.format(data.visits?.today || 0) : report.loading ? '…' : '—'}
            detail={data ? `${number.format(data.visits?.last7Days || 0)} in 7 days` : report.error ? 'Couldn’t load' : ' '} />
    )
}

function DeletedTile({ report, now }) {
    const items = Array.isArray(report.data) ? report.data : null
    const soonest = items?.length ? Math.max(0, Math.min(...items.map((album) => daysUntilPurge(album, now)).filter(Number.isFinite))) : null
    return (
        <StatCard label="Recently deleted" to="/admin/recently-deleted"
            value={items ? `${items.length} album${items.length === 1 ? '' : 's'}` : report.loading ? '…' : '—'}
            detail={items ? (Number.isFinite(soonest) ? `Next purge in ${soonest} day${soonest === 1 ? '' : 's'}` : 'Nothing waiting') : report.error ? 'Couldn’t load' : ' '} />
    )
}

function attentionItems({ health, deleted, unlisted }, backups, now) {
    const items = []
    for (const alarm of health.data?.alarms || []) {
        if (String(alarm.state).toUpperCase() === 'ALARM') {
            items.push({ key: `alarm-${alarm.name}@${alarm.updatedAt || ''}`, site: true, tone: 'bad', title: alarm.name, detail: 'Alarm', to: '/admin/site-health' })
        }
    }
    for (const check of health.data?.checks || []) {
        if (!['healthy', 'ok', 'passing'].includes(String(check.status).toLowerCase())) {
            items.push({ key: `check-${check.id}@${check.status}`, site: true, tone: check.status === 'unknown' ? 'warn' : 'bad', title: check.label, detail: titleCase(check.status), to: '/admin/site-health' })
        }
    }
    for (const album of backups) {
        items.push({ key: `backup-${album.albumId}@failed`, tone: 'bad', title: 'Drive backup failed', detail: album.title, to: albumLink(album), retry: album })
    }
    for (const album of unlisted.data || []) {
        if (album.publishAt && Date.parse(album.publishAt) > now) {
            items.push({ key: `publish-${album.albumId}@${album.publishAt}`, tone: 'warn', title: `Publishes ${shortDate(album.publishAt)}`, detail: `${album.title} · link only until then`, to: albumLink({ ...album, visibility: 'unlisted' }), at: Date.parse(album.publishAt) })
        }
    }
    for (const album of deleted.data || []) {
        const days = daysUntilPurge(album, now)
        if (days <= 3) items.push({ key: `purge-${album.albumId}@${album.trashedAt}`, tone: 'warn', title: `Deletes for good ${days <= 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`}`, detail: album.title, to: '/admin/recently-deleted' })
    }
    return items
}

const visibilityLabel = (album) => album.visibility === 'public' ? 'Public' : album.visibility === 'private' ? 'Client' : 'Link only'

function AdminDashboard() {
    const { getIdToken } = useAuth()
    const { toasts, notify, dismiss } = useAdminToasts()
    const reports = useOverview()
    const [now] = useState(() => Date.now())
    const { published, unlisted, clients } = reports
    // Every album this page already loaded; backup status is only checked for these.
    const loaded = useMemo(() => {
        const byId = new Map()
        for (const album of [...(published.data || []), ...(unlisted.data || []), ...(clients.data || [])]) {
            if (album?.albumId && !byId.has(album.albumId)) byId.set(album.albumId, album)
        }
        return [...byId.values()]
    }, [published.data, unlisted.data, clients.data])
    const loadedIds = useMemo(() => loaded.map((album) => album.albumId).sort(), [loaded])
    const drive = useDriveBackupStatus(loadedIds, getIdToken, notify)
    const failedBackups = loaded.filter((album) => drive.statuses[album.albumId]?.status === 'failed')
    const [retrying, setRetrying] = useState(() => new Set())
    const retryBackup = async (albumId) => {
        setRetrying((current) => new Set(current).add(albumId))
        try {
            await drive.retry(albumId)
        } finally {
            setRetrying((current) => {
                const next = new Set(current)
                next.delete(albumId)
                return next
            })
        }
    }

    const allAttention = attentionItems(reports, failedBackups, now)
    const { isDismissed, dismiss: dismissItem, restore } = useDismissedAttention()
    const attention = allAttention.filter((item) => !isDismissed(item.key))
    const dismissedItems = allAttention.filter((item) => isDismissed(item.key))
    const siteItems = allAttention.filter((item) => item.site)
    const siteAcknowledged = siteItems.length > 0 && siteItems.every((item) => isDismissed(item.key))
    const attentionLoading = reports.health.loading && !reports.health.data
    const events = (reports.audit.data?.events || []).slice(0, 5)
    const recent = useMemo(() => [...loaded]
        .filter((album) => addedAt(album))
        .sort((a, b) => String(addedAt(b)).localeCompare(String(addedAt(a))))
        .slice(0, 5), [loaded])
    const recentLoading = [published, unlisted, clients].some((report) => report.loading && !report.data)
    const today = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(now)

    return (
        <AdminPage title="Overview" description={today} actions={(
            <>
                <Link to="/" className="admin-button admin-hide-phone">View site ↗</Link>
                <Link to="/admin/upload" className="admin-button is-primary">New album</Link>
            </>
        )}>
            <section className="admin-stats is-four" aria-label="At a glance">
                <SiteTile report={reports.health} acknowledged={siteAcknowledged} />
                <SpendTile report={reports.costs} />
                <VisitsTile report={reports.visits} />
                <DeletedTile report={reports.deleted} now={now} />
            </section>

            <LiveStatusPanel />

            <Panel title="Needs attention" flush action={(
                <span className="admin-panel-actions">
                    {attention.length > 0 && <span className="admin-stat-detail">{attention.length}</span>}
                    {dismissedItems.length > 0 && (
                        <button type="button" className="admin-button is-small is-quiet" onClick={() => restore(dismissedItems.map((item) => item.key))}>
                            Show {dismissedItems.length} dismissed
                        </button>
                    )}
                </span>
            )}>
                    {attentionLoading ? <PanelLoading block={false} /> : attention.length ? (
                        <ul className="admin-list">
                            {attention.map((item) => (
                                <li key={item.key}>
                                    <span className={`admin-dot is-${item.tone}`} aria-hidden="true" />
                                    <span className="admin-list-main"><span>{item.title}</span><small>{item.detail}</small></span>
                                    {item.retry && (
                                        <button type="button" className="admin-button is-small" disabled={retrying.has(item.retry.albumId)}
                                            aria-label={`Retry Drive backup for ${item.retry.title}`} onClick={() => retryBackup(item.retry.albumId)}>
                                            {retrying.has(item.retry.albumId) ? 'Retrying…' : 'Retry'}
                                        </button>
                                    )}
                                    <Link to={item.to} className="admin-link">Open</Link>
                                    <button type="button" className="admin-button is-small is-quiet admin-dismiss" aria-label={`Dismiss ${item.title}`} title="Dismiss"
                                        onClick={() => dismissItem(item.key)}>
                                        <span aria-hidden="true">×</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    ) : <EmptyState>Nothing needs you right now.</EmptyState>}
            </Panel>

            <div className="admin-grid-2">
                <Panel title="Recent activity" flush action={<Link to="/admin/audit-log" className="admin-link">Audit log →</Link>}>
                    {reports.audit.loading && !reports.audit.data ? <PanelLoading block={false} /> : events.length ? (
                        <ul className="admin-list">
                            {events.map((event, index) => (
                                <li key={`${event.timestamp}-${event.event_name}-${index}`}>
                                    <span className="admin-list-main">
                                        <span>{titleCase(String(event.event_name || '').replaceAll('.', ' '))}</span>
                                        <small>{shortTime(event.timestamp)} · {titleCase(event.actor_type)}</small>
                                    </span>
                                    {event.outcome && event.outcome !== 'success' && <StatusDot tone="bad">{titleCase(event.outcome)}</StatusDot>}
                                </li>
                            ))}
                        </ul>
                    ) : <EmptyState>{reports.audit.error ? 'Couldn’t load activity.' : 'No activity this week.'}</EmptyState>}
                </Panel>

                <Panel title="Recently added" flush action={<Link to="/admin/manage" className="admin-link">All albums →</Link>}>
                {recentLoading && !recent.length ? <PanelLoading block={false} /> : recent.length ? (
                    <ul className="admin-list">
                        {recent.map((album) => (
                            <li key={album.albumId}>
                                <span className="admin-list-main">
                                    <span>{album.title}</span>
                                    <small>{album.type === 'video' ? 'Video' : 'Photo'} · {visibilityLabel(album)}{album.visibility === 'private' && album.ownerEmail ? ` · ${album.ownerEmail}` : ''} · {shortDate(addedAt(album))}</small>
                                </span>
                                <Link to={albumLink(album)} className="admin-link">Manage</Link>
                            </li>
                        ))}
                    </ul>
                ) : <EmptyState action={<Link to="/admin/upload" className="admin-button is-small">New album</Link>}>No albums yet.</EmptyState>}
                </Panel>
            </div>
            <AdminToasts toasts={toasts} dismiss={dismiss} />
        </AdminPage>
    )
}

export default AdminDashboard
