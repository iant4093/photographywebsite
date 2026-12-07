import { useMemo, useState } from 'react'
import { AboutData, AdminPage, EmptyState, Notice, Panel, SegmentedControl, StatCard } from '../components/admin/AdminKit'
import { BarList, ColumnChart, RefreshButton, ReportBody } from '../components/admin/reports/ReportParts'
import { useAdminReport } from '../hooks/useAdminReport'
import { fetchCostReport } from '../utils/adminApi'
import './AwsCosts.css'
import SiteSelect from '../components/SiteSelect'

function currencyFormatter(currency) {
    try {
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: currency || 'USD',
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        })
    } catch {
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: 'USD',
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        })
    }
}

function monthLabel(month, format = 'long') {
    if (!/^\d{4}-\d{2}$/.test(month || '')) return month || 'Unknown month'
    return new Intl.DateTimeFormat('en-US', {
        month: format,
        year: 'numeric',
        timeZone: 'UTC',
    }).format(new Date(`${month}-01T00:00:00Z`))
}

function dateLabel(value) {
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) return 'Unknown'
    return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
    }).format(parsed)
}

function CostTrend({ months, formatCurrency }) {
    const maximum = Math.max(0.01, ...months.map((month) => Math.max(0, Number(month.total) || 0)))
    const columns = months.map((month) => {
        const value = Number(month.total) || 0
        return {
            key: month.month,
            title: `${monthLabel(month.month, 'short')} · ${formatCurrency(value)}`,
            bars: [{ percent: Math.max(2, Math.min(100, (Math.max(0, value) / maximum) * 100)) }],
        }
    })

    return (
        <Panel title="Monthly cost trend" action={<span className="report-muted">Unblended cost</span>}>
            <ColumnChart label="Monthly AWS cost chart" columns={columns}>
                <p className="report-legend">
                    <span>{monthLabel(months[0]?.month, 'short')}</span>
                    <span>{monthLabel(months.at(-1)?.month, 'short')}</span>
                </p>
            </ColumnChart>
            <ul className="admin-sr-only">
                {months.map((month) => <li key={month.month}>{monthLabel(month.month)}: {formatCurrency(month.total)}</li>)}
            </ul>
        </Panel>
    )
}

// List prices used only to give a rough sense of scale per album.
const STORAGE_PRICE_PER_GB_MONTH = 0.023
const TRANSFER_PRICE_PER_GB = 0.085
const PLACES = { public: 'Main Gallery', unlisted: 'Link only', private: 'Client' }
const USAGE_VIEWS = [{ value: 'storage', label: 'Storage' }, { value: 'bandwidth', label: 'Bandwidth · 30 days' }]

function byteLabel(bytes) {
    const value = Math.max(0, Number(bytes) || 0)
    const units = ['B', 'KB', 'MB', 'GB', 'TB']
    const power = value > 0 ? Math.min(units.length - 1, Math.floor(Math.log10(value) / 3)) : 0
    const scaled = value / 1000 ** power
    return `${scaled >= 100 || power === 0 ? Math.round(scaled) : scaled.toFixed(1)} ${units[power]}`
}

function AlbumUsage({ usage, formatCurrency }) {
    const [view, setView] = useState('storage')
    const storage = view === 'storage'
    const rows = (storage ? usage?.byStorage : usage?.byBandwidth) || []
    const field = storage ? 'storageBytes' : 'bandwidthBytes'
    const largest = Math.max(1, ...rows.map((row) => Number(row[field]) || 0))
    const span = usage?.bandwidthWindow
    const estimate = (bytes) => (Number(bytes) || 0) / 1e9 * (storage ? STORAGE_PRICE_PER_GB_MONTH : TRANSFER_PRICE_PER_GB)

    return (
        <Panel title="Biggest albums" className="aws-usage" action={usage && (
            <SegmentedControl label="Rank albums by" options={USAGE_VIEWS} value={view} onChange={setView} />
        )}>
            {!usage ? <EmptyState>Available after the first daily run.</EmptyState> : (
                <>
                    <p className="aws-usage-total">
                        {storage
                            ? `${byteLabel(usage.storageBytes)} across ${usage.albumCount} album${usage.albumCount === 1 ? '' : 's'} · about ${formatCurrency(estimate(usage.storageBytes))}/month`
                            : `${byteLabel(usage.bandwidthBytes)} served${span?.days ? ` from ${dateLabel(span.from)} to ${dateLabel(span.to)}` : ''} · about ${formatCurrency(estimate(usage.bandwidthBytes))}`}
                    </p>
                    <BarList
                        empty={storage ? 'No album files were found.' : 'No album bandwidth was recorded in this window yet.'}
                        items={rows.map((row) => ({
                            key: row.albumId,
                            label: row.title,
                            meta: `${row.type === 'video' ? 'Video' : 'Photos'} · ${row.deleted ? 'Recently deleted' : PLACES[row.visibility] || 'Link only'}`,
                            value: byteLabel(row[field]),
                            percent: Math.max(1, (Number(row[field]) || 0) / largest * 100),
                            note: `≈ ${formatCurrency(estimate(row[field]))}${storage ? '/month' : ' over 30 days'}${storage && row.objectCount ? ` · ${row.objectCount} file${row.objectCount === 1 ? '' : 's'}` : ''}`,
                        }))}
                    />
                </>
            )}
        </Panel>
    )
}

export default function AwsCosts() {
    const [selectedMonth, setSelectedMonth] = useState('')
    const report = useAdminReport((token, options) => fetchCostReport(token, options), '', { cacheKey: 'costs' })
    const data = report.data

    const formatter = useMemo(() => currencyFormatter(data?.currency), [data?.currency])
    const formatCurrency = (value) => formatter.format(Number(value) || 0)
    const months = Array.isArray(data?.months) ? data.months : []
    // Keep the chosen month across refreshes; fall back to the current month.
    const activeMonth = months.some((month) => month.month === selectedMonth)
        ? selectedMonth
        : data?.currentMonth || months.at(-1)?.month || ''
    const selectedIndex = months.findIndex((month) => month.month === activeMonth)
    const selected = selectedIndex >= 0 ? months[selectedIndex] : months.at(-1)
    const previous = selectedIndex > 0 ? months[selectedIndex - 1] : null
    const change = previous && Number(previous.total) !== 0
        ? ((Number(selected?.total) - Number(previous.total)) / Math.abs(Number(previous.total))) * 100
        : null
    const isCurrent = selected?.month === data?.currentMonth
    const forecast = isCurrent && data?.forecastTotal !== null && data?.forecastTotal !== undefined
        ? formatCurrency(data.forecastTotal)
        : 'Not available'

    return (
        <AdminPage title="AWS spend" description="Estimate, not an invoice · updated daily (UTC)" actions={(
            <>
                {selected && (
                    <div className="aws-month">
                        <SiteSelect aria-label="Report month" className="admin-input" value={selected.month} onChange={setSelectedMonth}
                            options={[...months].reverse().map((month) => ({ value: month.month, label: monthLabel(month.month) }))} />
                    </div>
                )}
                <RefreshButton onClick={report.refresh} disabled={report.loading} refreshing={report.refreshing} />
            </>
        )}>
            <ReportBody data={data} error={report.error} loading={report.loading} busy={report.refreshing} onRetry={report.refresh}
                loadingLabel="Loading AWS cost report" errorTitle="Couldn’t load AWS spend.">
                {(current) => selected && (
                    <>
                        {current.cacheStatus === 'stale' && <Notice>Showing last saved report.</Notice>}

                        <section className="admin-stats" aria-label="Spend summary">
                            <StatCard
                                label={isCurrent ? 'Month to date' : 'Selected month'}
                                value={formatCurrency(selected.total)}
                                detail={`${monthLabel(selected.month)}${selected.estimated ? ' · Estimated' : ''}`}
                            />
                            <StatCard label="Forecast month end" value={forecast} detail={isCurrent ? undefined : 'Current month only'} />
                            <StatCard
                                label="Next month forecast"
                                value={current.nextMonth ? formatCurrency(current.nextMonth.forecastTotal) : 'Not available'}
                                detail={current.nextMonth
                                    ? `${monthLabel(current.nextMonth.month)} · trend ${Number(current.nextMonth.trendPerMonth) >= 0 ? '+' : '−'}${formatCurrency(Math.abs(Number(current.nextMonth.trendPerMonth) || 0))}/month`
                                    : 'After next refresh'}
                            />
                            <StatCard label="Previous month" value={previous ? formatCurrency(previous.total) : 'Not available'} detail={previous ? monthLabel(previous.month) : '—'} />
                            <StatCard
                                label="Month-over-month"
                                value={change === null ? 'Not available' : `${change >= 0 ? '+' : ''}${change.toFixed(1)}%`}
                                detail={change === null ? '—' : `${formatCurrency(Math.abs(Number(selected.total) - Number(previous.total)))} ${change >= 0 ? 'higher' : 'lower'}`}
                            />
                        </section>

                        <CostTrend months={months} formatCurrency={formatCurrency} />

                        <Panel title={`Highest costs in ${monthLabel(selected.month, 'short')}`} flush>
                            {selected.services?.length ? (
                                <div className="admin-table-wrap">
                                    <table className="admin-table">
                                        <thead>
                                            <tr>
                                                <th scope="col">Service</th>
                                                <th scope="col" className="is-numeric">Cost</th>
                                                <th scope="col" className="is-numeric">Share</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {selected.services.map((service) => {
                                                const share = Math.max(0, Math.min(100, Number(service.share) || 0))
                                                return (
                                                    <tr key={service.name}>
                                                        <th scope="row">{service.name}</th>
                                                        <td className="is-numeric">{formatCurrency(service.amount)}</td>
                                                        <td className="is-numeric">
                                                            <span className="aws-share">
                                                                <span className="aws-share-track" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
                                                                {Number(service.share || 0).toFixed(1)}%
                                                            </span>
                                                        </td>
                                                    </tr>
                                                )
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            ) : <EmptyState>No AWS service costs were recorded for this month.</EmptyState>}
                        </Panel>

                        <AlbumUsage usage={current.albumUsage} formatCurrency={formatCurrency} />

                        <AboutData>
                            <p>Generated {dateLabel(current.generatedAt)} · Cost data through {dateLabel(current.dataThrough)}.</p>
                            <p>Cost Explorer unblended cost. Services list shows the top services plus Other. Album storage and bandwidth figures are list-price estimates, updated daily.</p>
                        </AboutData>
                    </>
                )}
            </ReportBody>
        </AdminPage>
    )
}
