import { AdminPage, EmptyState, Notice, Panel, StatCard, StatusDot } from '../components/admin/AdminKit'
import LiveStatusPanel from '../components/admin/reports/LiveStatusPanel'
import { RefreshButton, ReportBody } from '../components/admin/reports/ReportParts'
import { statusTone } from '../components/admin/reports/statusTone'
import { useAdminReport } from '../hooks/useAdminReport'
import { fetchSiteHealth } from '../utils/adminApi'
import './AdminObservability.css'

const titleCase = (value) => String(value || 'unknown').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())

function formatDate(value) {
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) return 'Unknown'
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(parsed)
}

function HealthReport({ report }) {
    const headline = report.overall === 'healthy' ? 'All good' : report.overall === 'incident' ? 'Needs a look' : 'Unclear'
    const unknown = report.summary?.unknownAlarms || 0
    return (
        <>
            <section className="admin-stats is-four" aria-label="Site health summary">
                <StatCard label="Current status" value={headline} tone={statusTone(report.overall)} detail={`${titleCase(report.overall)} · Checked ${formatDate(report.generatedAt)}`} />
                <StatCard label="Checks passing" value={`${report.summary?.checksPassing || 0} / ${report.summary?.checksTotal || 0}`} />
                <StatCard label="Active alarms" value={report.summary?.activeAlarms || 0} detail={unknown ? `${unknown} can’t be read right now` : undefined} />
                <StatCard label="Monitored alarms" value={report.summary?.monitoredAlarms || 0} />
            </section>

            <Panel title="Website and infrastructure" flush>
                {report.checks?.length ? (
                    <ul className="admin-list">
                        {report.checks.map((check) => (
                            <li key={check.id}>
                                <span className="admin-list-main"><span>{check.label}</span><small>{check.detail}</small></span>
                                <span className="report-list-meta">
                                    <StatusDot tone={statusTone(check.status)}>{titleCase(check.status)}</StatusDot>
                                    {check.latencyMs != null && <span>{Number(check.latencyMs).toLocaleString()} ms</span>}
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : <EmptyState>No checks reported.</EmptyState>}
            </Panel>

            <Panel title="Operational alarms" flush>
                {report.alarmError && <div className="observability-notice"><Notice>{report.alarmError}</Notice></div>}
                {report.alarms?.length ? (
                    <ul className="admin-list">
                        {report.alarms.map((alarm) => (
                            <li key={alarm.name}>
                                <span className="admin-list-main"><span>{alarm.name}</span><small>{alarm.description}</small></span>
                                <span className="report-list-meta">
                                    <StatusDot tone={statusTone(alarm.state)}>{titleCase(alarm.state)}</StatusDot>
                                    {alarm.updatedAt && <time>{formatDate(alarm.updatedAt)}</time>}
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : !report.alarmError && <EmptyState>No alarms.</EmptyState>}
            </Panel>
        </>
    )
}

function SiteHealth() {
    const report = useAdminReport((token, options) => fetchSiteHealth(token, options), '', { cacheKey: 'health' })

    return (
        <AdminPage title="Site health" actions={<RefreshButton onClick={report.refresh} disabled={report.loading} refreshing={report.refreshing} />}>
            <LiveStatusPanel />
            <ReportBody data={report.data} error={report.error} loading={report.loading} busy={report.refreshing} onRetry={report.refresh}
                loadingLabel="Checking website health" errorTitle="Couldn’t check site health.">
                {(current) => <HealthReport report={current} />}
            </ReportBody>
        </AdminPage>
    )
}

export default SiteHealth
