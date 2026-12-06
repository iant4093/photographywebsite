import { useCallback, useMemo, useState } from 'react'
import { AboutData, AdminPage, Panel, SegmentedControl, StatCard } from '../components/admin/AdminKit'
import { BarList, ColumnChart, Figures, RefreshButton, ReportBody } from '../components/admin/reports/ReportParts'
import { useAdminReport } from '../hooks/useAdminReport'
import { fetchAnalyticsReport } from '../utils/adminApi'
import './Analytics.css'

const RANGE_OPTIONS = [7, 30, 90, 365].map((value) => ({ value, label: `${value} days` }))
const INTERVALS = ['daily', 'weekly', 'monthly']
const INTERVAL_LABELS = { daily: 'Day', weekly: 'Week', monthly: 'Month' }
const MEASURES = { visits: 'Website visits', albumViews: 'Album views' }
const number = new Intl.NumberFormat('en-US')

function countryName(code) {
    if (code === 'XX') return 'Unknown country'
    try {
        return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code
    } catch {
        return code
    }
}

function titleCase(value) {
    return String(value || '').replaceAll('-', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function bars(items, valueKey, label) {
    const maximum = Math.max(1, ...items.map((item) => Number(item[valueKey]) || 0))
    return items.map((item, index) => ({
        key: `${label(item)}-${item.albumId || ''}-${index}`,
        label: label(item),
        value: number.format(item[valueKey] || 0),
        percent: Math.max(2, ((item[valueKey] || 0) / maximum) * 100),
    }))
}

function Trend({ report, interval, setInterval, measure, setMeasure }) {
    const points = report.trends?.[interval] || []
    const maximum = Math.max(1, ...points.map((item) => Number(item[measure]) || 0))
    const selectedTotal = measure === 'visits' ? report.visits?.selectedRange : report.totals?.albumViews
    const columns = points.map((point) => {
        const key = point.date || point.period
        return {
            key,
            title: `${key}: ${point[measure]} ${MEASURES[measure].toLowerCase()}`,
            tick: key.slice(interval === 'daily' ? 5 : interval === 'monthly' ? 5 : 6),
            bars: [{ percent: Math.max(3, (point[measure] / maximum) * 100) }],
        }
    })
    return (
        <Panel title="Activity over time" action={(
            <div className="report-panel-controls">
                <SegmentedControl label="Chart measure" value={measure} onChange={setMeasure}
                    options={Object.entries(MEASURES).map(([value, label]) => ({ value, label }))} />
                <SegmentedControl label="Chart interval" value={interval} onChange={setInterval}
                    options={INTERVALS.map((value) => ({ value, label: INTERVAL_LABELS[value] }))} />
            </div>
        )}>
            {columns.length
                ? <ColumnChart label={`${titleCase(interval)} ${MEASURES[measure].toLowerCase()} chart`} columns={columns} />
                : <p className="report-empty">No activity recorded for this range.</p>}
            <p className="report-legend"><span>{number.format(selectedTotal || 0)} in selected range</span></p>
        </Panel>
    )
}

function vitalBar(item) {
    const unit = item.metric === 'CLS' ? '' : ' ms'
    const good = item.ratings?.good || 0
    const share = item.samples ? Math.round((good / item.samples) * 100) : 0
    return {
        key: item.metric,
        label: item.metric,
        value: item.average === null ? 'No samples' : `${number.format(item.average)}${unit}`,
        note: item.samples ? `${share}% good · ${number.format(item.samples)} samples` : 'No data yet',
        percent: share,
    }
}

export default function Analytics() {
    const [range, setRange] = useState(30)
    const [interval, setInterval] = useState('daily')
    const [measure, setMeasure] = useState('visits')
    // Tag each result with its range so a kept report keeps its own label.
    const report = useAdminReport(
        (token, options) => fetchAnalyticsReport(token, range, options).then((data) => ({ range, data })),
        range,
        { cacheKey: `analytics:${range}` },
    )

    const changeRange = useCallback((value) => {
        const next = Number(value)
        setRange(next)
        setInterval(next <= 30 ? 'daily' : next <= 90 ? 'weekly' : 'monthly')
    }, [])

    const data = report.data?.data
    const sources = useMemo(() => bars(data?.sources || [], 'count', (item) => titleCase(item.name)), [data])
    const devices = useMemo(() => bars(data?.devices || [], 'count', (item) => titleCase(item.name)), [data])
    const countries = useMemo(() => bars(data?.countries || [], 'count', (item) => countryName(item.countryCode)), [data])

    return (
        <AdminPage title="Visits" actions={(
            <>
                <SegmentedControl label="Report range" options={RANGE_OPTIONS} value={range} onChange={changeRange} />
                <RefreshButton onClick={report.refresh} disabled={report.loading} refreshing={report.refreshing} />
            </>
        )}>
            <ReportBody data={data} error={report.error} loading={report.loading} busy={report.refreshing} onRetry={report.refresh}
                loadingLabel="Loading website analytics" errorTitle="Couldn’t load visits.">
                {(current) => (
                    <>
                        <section className="admin-stats" aria-label="Traffic summary">
                            <StatCard label="Visits today" value={number.format(current.visits?.today || 0)} />
                            <StatCard label="Visits this week" value={number.format(current.visits?.last7Days || 0)} detail="Rolling seven days" />
                            <StatCard label="Visits this month" value={number.format(current.visits?.currentMonth || 0)} detail="Calendar month" />
                            <StatCard label="Total page views" value={number.format(current.totals?.pageViews || 0)} detail={`Last ${report.data.range} days`} />
                        </section>

                        <Trend report={current} interval={interval} setInterval={setInterval} measure={measure} setMeasure={setMeasure} />

                        <div className="admin-grid-2">
                            <Panel title="Most-viewed photo albums">
                                <BarList items={bars(current.albums?.photo || [], 'views', (item) => item.title)} empty="No photo album views recorded yet." />
                            </Panel>
                            <Panel title="Most-viewed video albums">
                                <BarList items={bars(current.albums?.video || [], 'views', (item) => item.title)} empty="No video album views recorded yet." />
                            </Panel>
                        </div>

                        <Panel title="Portfolio engagement">
                            <Figures items={[
                                { label: 'Photo downloads', value: number.format(current.totals?.photoDownloads || 0) },
                                { label: 'Download-all requests', value: number.format(current.totals?.zipRequests || 0) },
                                { label: 'Contact submissions', value: number.format(current.totals?.contactSubmissions || 0) },
                                { label: 'Explore Photos clicks', value: number.format(current.totals?.explorePhotosClicks || 0) },
                                { label: 'Explore Videos clicks', value: number.format(current.totals?.exploreVideosClicks || 0) },
                                { label: 'Album views', value: number.format(current.totals?.albumViews || 0) },
                            ]} />
                        </Panel>

                        <div className="analytics-grid-3">
                            <Panel title="Views by category">
                                <BarList items={bars(current.categories || [], 'views', (item) => item.category)} empty="No data recorded yet." />
                            </Panel>
                            <Panel title="Traffic sources"><BarList items={sources} empty="No data recorded yet." /></Panel>
                            <Panel title="Device class"><BarList items={devices} empty="No data recorded yet." /></Panel>
                        </div>

                        <div className="admin-grid-2">
                            <Panel title="Country traffic"><BarList items={countries} empty="No data recorded yet." /></Panel>
                            <Panel title="Core Web Vitals">
                                <BarList items={(current.webVitals || []).map(vitalBar)} empty="No data recorded yet." />
                            </Panel>
                        </div>

                        <Panel title="Load errors" action={<span className="report-muted">{number.format(current.totals?.frontendErrors || 0)} total</span>}>
                            <BarList items={bars(current.frontendErrors || [], 'count', (item) => titleCase(item.kind))} empty="No frontend errors recorded in this range." />
                        </Panel>

                        <AboutData>
                            <p>Anonymous, cookie-free. Kept 400 days. Visits are page loads, not unique visitors.</p>
                            <p>Updated {new Date(current.generatedAt).toLocaleString()}</p>
                        </AboutData>
                    </>
                )}
            </ReportBody>
        </AdminPage>
    )
}
