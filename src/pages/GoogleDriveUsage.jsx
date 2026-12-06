import { AboutData, AdminPage, Notice, Panel, StatCard } from '../components/admin/AdminKit'
import { RefreshButton, ReportBody } from '../components/admin/reports/ReportParts'
import { useAdminReport } from '../hooks/useAdminReport'
import { fetchGoogleDriveUsage } from '../utils/adminApi'
import { formatBytes } from '../utils/formatBytes'
import './GoogleDriveUsage.css'

function dateTimeLabel(value) {
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) return 'Unknown'
    return new Intl.DateTimeFormat('en-US', {
        month: 'short', day: 'numeric', year: 'numeric',
        hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
    }).format(parsed)
}

function Breakdown({ rows }) {
    return (
        <ul className="admin-list">
            {rows.map((row) => (
                <li key={row.label}>
                    <span className="admin-list-main">
                        <span>{row.label}</span>
                        {row.note && <small>{row.note}</small>}
                    </span>
                    <span className="report-list-value">{formatBytes(row.value)}</span>
                </li>
            ))}
        </ul>
    )
}

const files = (category) => `${(category?.fileCount || 0).toLocaleString()} files`

function DriveReport({ report }) {
    const backup = report.websiteBackup
    const rawBackup = report.rawPhotoBackup
    if (!backup || !rawBackup) return null
    const categories = backup.categories || {}
    const rawCategories = rawBackup.categories || {}
    const percentUsed = Number(report.percentUsed)
    const hasPercent = Number.isFinite(percentUsed) && report.percentUsed !== null
    const boundedPercent = hasPercent ? Math.max(0, Math.min(100, percentUsed)) : 0

    return (
        <>
            {report.cacheStatus === 'stale' && <Notice>Showing last saved report.</Notice>}

            <section className="admin-stats" aria-label="Storage summary">
                <StatCard label="Account used" value={formatBytes(report.usageBytes)} />
                <StatCard label="Account limit" value={formatBytes(report.limitBytes)} />
                <StatCard label="Remaining" value={formatBytes(report.remainingBytes)} />
                <StatCard label="Website backups" value={formatBytes(backup.totalBytes)} detail={`${backup.fileCount.toLocaleString()} files in ${backup.folderCount.toLocaleString()} folders`} />
                <StatCard label="Raw photo backups" value={formatBytes(rawBackup.totalBytes)} detail={`${rawBackup.fileCount.toLocaleString()} files in ${rawBackup.folderCount.toLocaleString()} folders`} />
            </section>

            <Panel title="Storage allocation" action={<span className="report-muted">{hasPercent ? `${percentUsed.toFixed(1)}% used` : 'Limit unavailable'}</span>}>
                {hasPercent ? (
                    <div
                        className="drive-capacity"
                        role="progressbar"
                        aria-label="Google account storage used"
                        aria-valuemin="0"
                        aria-valuemax="100"
                        aria-valuenow={boundedPercent}
                    >
                        <span style={{ width: `${boundedPercent}%` }} />
                    </div>
                ) : <p className="report-empty">No storage limit reported.</p>}
            </Panel>

            <div className="drive-grid">
                <Panel title="Where storage is used" flush>
                    <Breakdown rows={[
                        { label: 'Google Drive', value: report.driveBytes, note: 'Includes trash' },
                        { label: 'Drive trash', value: report.trashBytes },
                        { label: 'Other Google services', value: report.otherGoogleBytes, note: 'Gmail, Photos, etc.' },
                    ]} />
                </Panel>
                <Panel title="Website backup" flush>
                    <Breakdown rows={[
                        { label: 'Photos', value: categories.photos?.bytes, note: files(categories.photos) },
                        { label: 'Videos', value: categories.videos?.bytes, note: files(categories.videos) },
                        { label: 'Other', value: categories.other?.bytes, note: files(categories.other) },
                    ]} />
                </Panel>
                <Panel title="Raw photo backup" flush>
                    <Breakdown rows={[
                        { label: 'Images', value: rawCategories.images?.bytes, note: files(rawCategories.images) },
                        { label: 'Videos', value: rawCategories.videos?.bytes, note: files(rawCategories.videos) },
                        { label: 'Other', value: rawCategories.other?.bytes, note: files(rawCategories.other) },
                    ]} />
                </Panel>
            </div>

            <AboutData>
                <p>Generated {dateTimeLabel(report.generatedAt)} · Next update {dateTimeLabel(report.nextRefreshAt)}.</p>
                <p>Maximum single-file upload reported by Google: {formatBytes(report.maxUploadBytes)}.</p>
            </AboutData>
        </>
    )
}

export default function GoogleDriveUsage() {
    const report = useAdminReport((token, options) => fetchGoogleDriveUsage(token, options), '', { cacheKey: 'drive-usage' })

    return (
        <AdminPage title="Drive storage" actions={<RefreshButton onClick={report.refresh} disabled={report.loading} refreshing={report.refreshing} />}>
            <ReportBody data={report.data} error={report.error} loading={report.loading} busy={report.refreshing} onRetry={report.refresh}
                loadingLabel="Loading Google Drive usage report" errorTitle="Couldn’t load Drive usage.">
                {(current) => <DriveReport report={current} />}
            </ReportBody>
        </AdminPage>
    )
}
