import { useState } from 'react'
import { AboutData, AdminPage, EmptyState, Notice, Panel, StatCard, StatusDot } from '../components/admin/AdminKit'
import { BarList, ColumnChart, Figures, RefreshButton, ReportBody } from '../components/admin/reports/ReportParts'
import { statusTone } from '../components/admin/reports/statusTone'
import { useAdminReport } from '../hooks/useAdminReport'
import { fetchGitHubAnalytics } from '../utils/adminApi'
import './GitHubAnalytics.css'
import SiteSelect from '../components/SiteSelect'

const REPOSITORIES = [
    { name: 'photographywebsite', label: 'Photography Website' },
    { name: 'TruongCam', label: 'TruongCam' },
    { name: 'TruongNoiser', label: 'TruongNoiser' },
    { name: 'TruongScaler', label: 'TruongScaler' },
    { name: 'TruongFlix', label: 'TruongFlix' },
    { name: 'TruongCleaner', label: 'TruongCleaner' },
    { name: 'TruongPaper', label: 'TruongPaper' },
    { name: 'TruongStream', label: 'TruongStream' },
    { name: 'TruongPhoto', label: 'TruongPhoto' },
    { name: 'TruongSync', label: 'TruongSync' },
    { name: 'TruongClips', label: 'TruongClips' },
    { name: 'TruongChat', label: 'TruongChat' },
    { name: 'TruongFiles', label: 'TruongFiles' },
    { name: 'TruongCode', label: 'TruongCode' },
    { name: 'TruongRadar', label: 'TruongRadar' },
    { name: 'TruongLauncher', label: 'TruongLauncher' },
    { name: 'TruongRoom', label: 'TruongRoom' },
    { name: 'TruongPlusPlus', label: 'TruongPlusPlus' },
]
const ALL_REPOS = 'all'
const REPO_OPTIONS = [
    { value: ALL_REPOS, label: 'All repos' },
    ...REPOSITORIES.map((repo) => ({ value: repo.name, label: `${repo.label} · ${repo.name}` })),
]

const number = (value) => Number(value || 0).toLocaleString()

function safeGitHubUrl(value) {
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    if (!trimmed) return null
    try {
        const parsed = new URL(trimmed)
        if (parsed.protocol !== 'https:') return null
        if (parsed.hostname.toLowerCase() !== 'github.com') return null
        if (parsed.username || parsed.password || parsed.port) return null
        return parsed.href
    } catch {
        return null
    }
}

function GitHubExternalLink({ href, className, fallbackClassName, children }) {
    const safeHref = safeGitHubUrl(href)
    if (!safeHref) return <span className={fallbackClassName}>{children}</span>
    return <a className={className} href={safeHref} target="_blank" rel="noreferrer">{children}</a>
}

function dateLabel(value, includeTime = true) {
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) return 'Unknown'
    return new Intl.DateTimeFormat('en-US', {
        month: 'short', day: 'numeric', year: 'numeric',
        ...(includeTime ? { hour: 'numeric', minute: '2-digit' } : {}),
    }).format(parsed)
}

function durationLabel(seconds) {
    if (seconds == null || seconds === '' || !Number.isFinite(Number(seconds))) return '—'
    const minutes = Math.floor(Number(seconds) / 60)
    const remaining = Number(seconds) % 60
    return minutes ? `${minutes}m ${remaining}s` : `${remaining}s`
}

function breakdownBars(items = [], valueKey = 'lines') {
    const max = Math.max(1, ...items.map((item) => Number(item[valueKey] || 0)))
    return items.map((item) => ({
        key: item.name,
        label: item.name,
        value: `${number(item[valueKey])}${valueKey === 'bytes' ? ' bytes' : ''}`,
        percent: Math.max(1.5, Number(item[valueKey] || 0) / max * 100),
    }))
}

function ActivityChart({ weeks = [] }) {
    const visible = weeks.slice(-16)
    const max = Math.max(1, ...visible.map((week) => Number(week.additions || 0) + Number(week.deletions || 0)))
    const columns = visible.map((week) => {
        const additions = Number(week.additions || 0)
        const deletions = Number(week.deletions || 0)
        return {
            key: week.week,
            title: `${dateLabel(week.week * 1000, false)}: +${number(additions)} / −${number(deletions)}`,
            bars: [
                { percent: Math.max(2, additions / max * 100) },
                { percent: Math.max(2, deletions / max * 100), tone: 'soft' },
            ],
        }
    })
    return <ColumnChart label="Weekly additions and deletions for the latest sixteen weeks" columns={columns} />
}

function RunStatus({ conclusion, status }) {
    const value = conclusion || status || 'unknown'
    return <StatusDot tone={statusTone(value)}><span className="report-capitalize">{value.replaceAll('_', ' ')}</span></StatusDot>
}

function mergeBreakdown(items, valueKey) {
    const totals = new Map()
    for (const { name, [valueKey]: value } of items) {
        totals.set(name, (totals.get(name) || 0) + value)
    }
    return [...totals].filter(([, value]) => value > 0)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([name, value]) => ({ name, [valueKey]: value }))
}

function recentAcrossRepos(entries, field, dateKey, limit) {
    return entries.flatMap(({ name, label, snapshot }) =>
        (snapshot[field] || []).map((item) => ({ ...item, repoName: name, repoLabel: label })))
        .sort((a, b) => (Date.parse(b[dateKey]) || 0) - (Date.parse(a[dateKey]) || 0))
        .slice(0, limit)
}

function buildOverview({ reports, repositories, nextRefreshAt }) {
    const entries = repositories.map((repo) => ({ ...repo, snapshot: reports[repo.name] }))
    const available = entries.filter(({ snapshot }) => snapshot)
    const snapshots = available.map(({ snapshot }) => snapshot)
    const sum = (items, key) => items.reduce((total, item) => total + (item?.[key] || 0), 0)
    const workflows = snapshots.map((snapshot) => snapshot.workflow)
    const successfulRuns = sum(workflows, 'successfulRuns')
    const completedRuns = sum(workflows, 'completedRuns')
    const activity = snapshots.map((snapshot) => snapshot.activity)
        .filter((item) => item?.status === 'ready' && item.weeks?.length)
    const weeks = new Map()
    for (const { week, additions, deletions } of activity.flatMap((item) => item.weeks)) {
        const total = weeks.get(week) || { week, additions: 0, deletions: 0 }
        total.additions += additions
        total.deletions += deletions
        weeks.set(week, total)
    }
    const code = snapshots.map((snapshot) => snapshot.loc)
    return {
        entries,
        availableCount: available.length,
        staleCount: snapshots.filter((snapshot) => snapshot.cacheStatus === 'stale').length,
        activityCount: activity.length,
        summary: {
            nextRefreshAt,
            totalCommits: sum(snapshots, 'totalCommits'),
            commits30d: sum(snapshots, 'commits30d'),
            loc: {
                total: sum(code, 'total'),
                files: sum(code, 'files'),
                areas: mergeBreakdown(code.flatMap((loc) => loc?.areas || []), 'lines'),
                method: 'Excludes generated and vendor files.',
            },
            languages: mergeBreakdown(snapshots.flatMap((snapshot) => snapshot.languages || []), 'bytes'),
            workflow: {
                successfulRuns,
                completedRuns,
                successRate: completedRuns ? Number((successfulRuns / completedRuns * 100).toFixed(1)) : null,
            },
            activity: { status: activity.length ? 'ready' : 'preparing', weeks: [...weeks.values()].sort((a, b) => a.week - b.week) },
            recentRuns: recentAcrossRepos(available, 'recentRuns', 'createdAt', 15),
            recentCommits: recentAcrossRepos(available, 'recentCommits', 'date', 10),
        },
    }
}

function successLabel(workflow) {
    return workflow?.successRate == null ? '—' : `${workflow.successRate}%`
}

function testMetrics(loc) {
    const testLines = loc?.areas?.find((item) => item.name === 'Tests')?.lines || 0
    const applicationLines = Number(loc?.total || 0) - testLines
    return { testLines, testRatio: applicationLines > 0 ? `${Math.round(testLines / applicationLines * 100)}%` : '—' }
}

function RepositoryComparison({ entries, onSelect }) {
    return (
        <Panel title="By repository" aria-label="By repository" flush>
            <ul className="admin-list github-compare">
                {entries.map(({ name, label, snapshot }) => (
                    <li key={name}>
                        <div className="github-compare-name">
                            <button type="button" className="github-repo-button" onClick={() => onSelect(name)}>{label} <span aria-hidden="true">→</span></button>
                            <small>{snapshot ? `${snapshot.cacheStatus === 'stale' ? 'Stale snapshot' : 'Snapshot'} · ${dateLabel(snapshot.generatedAt)}` : 'Snapshot pending'}</small>
                        </div>
                        {snapshot && (
                            <Figures className="github-compare-figures" items={[
                                { label: 'Lines of code', value: number(snapshot.loc?.total) },
                                { label: 'Total commits', value: number(snapshot.totalCommits) },
                                { label: 'Commits in 30 days', value: number(snapshot.commits30d) },
                                { label: 'CI success', value: successLabel(snapshot.workflow) },
                                { label: 'Median workflow', value: durationLabel(snapshot.workflow?.medianDurationSeconds) },
                                { label: 'Test-to-code ratio', value: testMetrics(snapshot.loc).testRatio },
                            ]} />
                        )}
                    </li>
                ))}
            </ul>
        </Panel>
    )
}

function GitHubReport({ snapshot, overview, onSelect }) {
    const report = overview?.summary || snapshot
    const loc = report.loc || {}
    const workflow = report.workflow || {}
    const repository = report.repository || {}
    const { testLines, testRatio } = testMetrics(loc)
    const activityReady = report.activity?.status === 'ready' && report.activity.weeks?.length

    return (
        <>
            {report.cacheStatus === 'stale' && <Notice>Showing last saved snapshot.</Notice>}
            {overview?.staleCount > 0 && <Notice>Combined totals include stale snapshots from {number(overview.staleCount)} {overview.staleCount === 1 ? 'repository' : 'repositories'}.</Notice>}

            <section className="admin-stats" aria-label={overview ? 'All repositories summary' : 'Repository summary'}>
                <StatCard label="Total code" value={number(loc.total)} detail={`${number(loc.files)} counted source files`} />
                <StatCard label="Total commits" value={number(report.totalCommits)} detail={`${number(report.commits30d)} in the last 30 days`} />
                <StatCard label="CI success" value={successLabel(workflow)} detail={`${number(workflow.successfulRuns)} of ${number(workflow.completedRuns)} recent completed runs`} />
                {overview
                    ? <StatCard label="Repositories" value={number(overview.entries.length)} detail={`${number(overview.availableCount)} with a snapshot`} />
                    : <StatCard label="Median workflow" value={durationLabel(workflow.medianDurationSeconds)} detail={`Latest · ${workflow.latestConclusion || 'unknown'}`} />}
                <StatCard label="Test-to-code ratio" value={testRatio} detail={`${number(testLines)} nonblank test lines`} />
            </section>

            {overview && <RepositoryComparison entries={overview.entries} onSelect={onSelect} />}

            <div className="admin-grid-2">
                <Panel title="Lines by area">
                    <BarList items={breakdownBars(loc.areas)} empty="No line counts yet." />
                </Panel>
                <Panel title="GitHub languages">
                    <BarList items={breakdownBars(report.languages, 'bytes')} empty="No language data yet." />
                </Panel>
            </div>

            <Panel title="Weekly code movement" action={activityReady ? (
                <span className="report-legend github-legend">
                    <span className="report-legend-key"><i aria-hidden="true" /> Additions</span>
                    <span className="report-legend-key"><i aria-hidden="true" className="is-soft" /> Deletions</span>
                </span>
            ) : null}>
                {activityReady ? <ActivityChart weeks={report.activity.weeks} /> : <EmptyState>Activity not ready yet.</EmptyState>}
            </Panel>

            <Panel title="Recent Actions runs" aria-label="Recent Actions runs" flush>
                {report.recentRuns?.length ? (
                    <ul className="admin-list">
                        {report.recentRuns.map((run) => (
                            <li key={run.repoName ? `${run.repoName}/${run.id}` : run.id}>
                                <GitHubExternalLink className="admin-list-main report-list-link" fallbackClassName="admin-list-main" href={run.url}>
                                    <span>{run.title || run.name}</span>
                                    <small>{run.repoLabel && `${run.repoLabel} · `}{run.name} · {run.branch || 'detached'} · {dateLabel(run.createdAt)}</small>
                                </GitHubExternalLink>
                                <span className="report-list-meta">
                                    <RunStatus conclusion={run.conclusion} status={run.status} />
                                    <span>{durationLabel(run.durationSeconds)}</span>
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : <EmptyState>{overview ? 'No recent Actions runs in the available snapshots.' : 'No recent Actions runs for this repository.'}</EmptyState>}
            </Panel>

            <Panel title="Recent commits" aria-label="Recent commits" flush>
                {report.recentCommits?.length ? (
                    <ul className="admin-list">
                        {report.recentCommits.map((commit) => (
                            <li key={commit.repoName ? `${commit.repoName}/${commit.sha}` : commit.sha}>
                                <GitHubExternalLink className="admin-list-main report-list-link" fallbackClassName="admin-list-main" href={commit.url}>
                                    <span>{commit.message}</span>
                                    <small>{commit.repoLabel && `${commit.repoLabel} · `}{commit.author} · {dateLabel(commit.date)}</small>
                                </GitHubExternalLink>
                                <code className="github-sha">{commit.shortSha}</code>
                            </li>
                        ))}
                    </ul>
                ) : <EmptyState>{overview ? 'No recent commits in the available snapshots.' : 'No recent commits for this repository.'}</EmptyState>}
            </Panel>

            {!overview && (
                <Panel title="Repository" action={repository.fullName ? (
                    <GitHubExternalLink className="admin-link" href={repository.url}>{repository.fullName}</GitHubExternalLink>
                ) : null}>
                    <Figures items={[
                        { label: 'Branch', value: repository.defaultBranch },
                        { label: 'Last push', value: dateLabel(repository.pushedAt) },
                        { label: 'Open issues', value: number(repository.openIssues) },
                    ]} />
                </Panel>
            )}

            <AboutData>
                <p>{overview ? `${overview.availableCount}/${overview.entries.length} repos` : `Generated ${dateLabel(report.generatedAt)}`} · Next refresh {dateLabel(report.nextRefreshAt)}</p>
                {loc.method && <p>{loc.method}</p>}
                {overview?.activityCount > 0 && overview.activityCount < overview.entries.length && (
                    <p>Weekly activity is available for {overview.activityCount} of {overview.entries.length} repositories.</p>
                )}
            </AboutData>
        </>
    )
}

export default function GitHubAnalytics() {
    const [selectedRepo, setSelectedRepo] = useState('photographywebsite')
    // Tag each result with its repo: a kept report from another repo is never shown.
    const report = useAdminReport(
        (token, { signal }) => fetchGitHubAnalytics(token, { signal, repo: selectedRepo }).then((data) => ({ repo: selectedRepo, data })),
        selectedRepo,
        { cacheKey: `github:${selectedRepo}` },
    )
    const snapshot = report.data?.repo === selectedRepo ? report.data.data : null

    const selectRepository = (value) => {
        if (value === selectedRepo) return
        setSelectedRepo(value)
    }

    return (
        <AdminPage title="GitHub" actions={(
            <>
                <div className="github-picker">
                    <SiteSelect id="github-repository" aria-label="Repository" className="admin-input" value={selectedRepo} onChange={selectRepository} options={REPO_OPTIONS} />
                </div>
                <RefreshButton onClick={report.refresh} disabled={report.loading} refreshing={report.refreshing} />
            </>
        )}>
            <ReportBody data={snapshot} error={report.error} loading={report.loading} busy={report.refreshing} onRetry={report.refresh}
                loadingLabel="Loading GitHub analytics" errorTitle="Couldn’t load GitHub analytics.">
                {(current) => (
                    <GitHubReport
                        snapshot={current}
                        overview={selectedRepo === ALL_REPOS ? buildOverview(current) : null}
                        onSelect={(value) => {
                            selectRepository(value)
                            document.getElementById('github-repository')?.focus()
                        }}
                    />
                )}
            </ReportBody>
        </AdminPage>
    )
}
