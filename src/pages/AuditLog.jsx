import { useMemo, useState } from 'react'
import { AdminPage, EmptyState, Notice, Panel, SegmentedControl, StatCard, StatusDot } from '../components/admin/AdminKit'
import { RefreshButton, ReportBody } from '../components/admin/reports/ReportParts'
import { statusTone } from '../components/admin/reports/statusTone'
import { useAdminReport } from '../hooks/useAdminReport'
import { fetchAuditLog } from '../utils/adminApi'
import './AdminObservability.css'
import SiteSelect from '../components/SiteSelect'

const RANGES = [{ value: 1, label: '24 hours' }, { value: 7, label: '7 days' }, { value: 30, label: '30 days' }]
const OUTCOMES = [{ value: 'all', label: 'All outcomes' }, { value: 'success', label: 'Success' }, { value: 'denied', label: 'Denied' }, { value: 'failure', label: 'Failure' }]

const titleCase = (value) => String(value || 'unknown').replace(/[._]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())

function formatDate(value) {
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) return 'Unknown'
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(parsed)
}

function AuditLog() {
    const [days, setDays] = useState(7)
    const [outcome, setOutcome] = useState('all')
    const [resource, setResource] = useState('all')
    const [search, setSearch] = useState('')
    const report = useAdminReport((token, options) => fetchAuditLog(token, days, options), days, { cacheKey: `audit:${days}` })
    const data = report.data

    const resources = useMemo(() => [...new Set((data?.events || []).map((event) => event.resource_type))].sort(), [data])
    const visibleEvents = useMemo(() => {
        const needle = search.trim().toLowerCase()
        return (data?.events || []).filter((event) => {
            if (outcome !== 'all' && event.outcome !== outcome) return false
            if (resource !== 'all' && event.resource_type !== resource) return false
            if (!needle) return true
            return [event.event_name, event.action, event.reason_code, event.actor_type, event.resource_type]
                .some((value) => String(value || '').toLowerCase().includes(needle))
        })
    }, [outcome, data, resource, search])

    return (
        <AdminPage title="Audit log" actions={(
            <>
                <SegmentedControl label="Time range" options={RANGES} value={days} onChange={(value) => setDays(Number(value))} />
                <RefreshButton onClick={report.refresh} disabled={report.loading} refreshing={report.refreshing} />
            </>
        )}>
            <section className="audit-filters" aria-label="Audit log filters">
                <div className="admin-field"><span aria-hidden="true">Outcome</span>
                    <SiteSelect aria-label="Outcome" className="admin-input" value={outcome} onChange={setOutcome} options={OUTCOMES} />
                </div>
                <div className="admin-field"><span aria-hidden="true">Resource</span>
                    <SiteSelect aria-label="Resource" className="admin-input" value={resource} onChange={setResource}
                        options={[{ value: 'all', label: 'All resources' }, ...resources.map((value) => ({ value, label: titleCase(value) }))]} />
                </div>
                <label className="admin-field audit-search">Search
                    <input type="search" className="admin-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Action, event, or reason" />
                </label>
            </section>

            <ReportBody data={data} error={report.error} loading={report.loading} busy={report.refreshing} onRetry={report.refresh}
                loadingLabel="Loading audit events" errorTitle="Couldn’t load audit events.">
                {(current) => (
                    <>
                        <section className="admin-stats" aria-label="Audit summary">
                            <StatCard label="Events returned" value={Number(current.summary?.returned || 0).toLocaleString()} />
                            <StatCard label="Successful" value={Number(current.summary?.outcomes?.success || 0).toLocaleString()} />
                            <StatCard label="Denied" value={Number(current.summary?.outcomes?.denied || 0).toLocaleString()} />
                            <StatCard label="Failures" value={Number(current.summary?.outcomes?.failure || 0).toLocaleString()} />
                        </section>

                        <Panel title={`${visibleEvents.length.toLocaleString()} visible events`} action={<span className="report-muted">Newest first</span>} flush>
                            {current.limited && <div className="observability-notice"><Notice>Showing newest 200. Narrow the range for more.</Notice></div>}
                            {visibleEvents.length ? (
                                <div className="admin-table-wrap">
                                    <table className="admin-table audit-table" aria-label="Privacy-safe audit events">
                                        <thead>
                                            <tr>
                                                <th scope="col">Time</th>
                                                <th scope="col">Event</th>
                                                <th scope="col">Outcome</th>
                                                <th scope="col">Actor</th>
                                                <th scope="col">Resource</th>
                                                <th scope="col">Reason</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {visibleEvents.map((event, index) => (
                                                <tr key={`${event.timestamp}-${event.event_name}-${index}`}>
                                                    <td className="audit-time"><time>{formatDate(event.timestamp)}</time></td>
                                                    <td className="audit-event"><span>{titleCase(event.event_name)}</span><small>{event.action}</small></td>
                                                    <td><StatusDot tone={statusTone(event.outcome)}>{titleCase(event.outcome)}</StatusDot></td>
                                                    <td>{titleCase(event.actor_type)}</td>
                                                    <td>{titleCase(event.resource_type)}</td>
                                                    <td>{titleCase(event.reason_code)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            ) : <EmptyState>No events match these filters.</EmptyState>}
                        </Panel>
                    </>
                )}
            </ReportBody>
        </AdminPage>
    )
}

export default AuditLog
