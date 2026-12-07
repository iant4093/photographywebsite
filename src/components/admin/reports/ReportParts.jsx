import { LoadError, Panel, PanelLoading, StaleNotice } from '../AdminKit'
import './ReportParts.css'

// Shared pieces for the admin report pages (Visits, AWS spend, Drive storage,
// GitHub, Site health, Audit log). Kit parts live in AdminKit.jsx.

// First load → skeleton, error with no data → LoadError, refresh failed with
// data kept → StaleNotice above the content. While a refresh or a new range
// loads over the old data, the content is marked busy and dimmed.
export function ReportBody({ data, error, loading, busy = false, onRetry, loadingLabel, errorTitle, children }) {
    if (!data) {
        return (
            <Panel>
                {error && !loading ? <LoadError title={errorTitle} message={error} onRetry={onRetry} /> : <PanelLoading label={loadingLabel} />}
            </Panel>
        )
    }
    return (
        <div className={`report-body${busy ? ' is-busy' : ''}`} aria-busy={busy || undefined}>
            {error && !busy && <StaleNotice onRetry={onRetry} />}
            {children(data)}
        </div>
    )
}

export function RefreshButton({ onClick, disabled, refreshing = false }) {
    return (
        <button type="button" className="admin-button" onClick={onClick} disabled={disabled || refreshing}>
            {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
    )
}

// Horizontal bars. Each item: { key, label, meta, value, note, percent }.
export function BarList({ items, empty }) {
    if (!items.length) return <p className="report-empty">{empty}</p>
    return (
        <ol className="report-bars">
            {items.map((item) => (
                <li key={item.key}>
                    <div className="report-bars-row">
                        <span className="report-bars-label" title={typeof item.label === 'string' ? item.label : undefined}>
                            {item.label}
                            {item.meta && <small>{item.meta}</small>}
                        </span>
                        <span className="report-bars-value">{item.value}</span>
                    </div>
                    <span className="report-bars-track" aria-hidden="true">
                        <span style={{ width: `${item.percent}%` }} />
                    </span>
                    {item.note && <small className="report-bars-note">{item.note}</small>}
                </li>
            ))}
        </ol>
    )
}

// Vertical columns. Each column: { key, title, tick, bars: [{ percent, tone }] }.
// tone 'soft' draws the second series in a lighter ink.
export function ColumnChart({ label, columns, children }) {
    return (
        <>
            <div className="report-columns" role="img" aria-label={label}>
                {columns.map((column) => (
                    <div className="report-column" key={column.key} title={column.title}>
                        <div className="report-column-bars">
                            {column.bars.map((bar, index) => (
                                <span key={index} className={bar.tone === 'soft' ? 'is-soft' : undefined} style={{ height: `${bar.percent}%` }} />
                            ))}
                        </div>
                        {column.tick !== undefined && <small>{column.tick}</small>}
                    </div>
                ))}
            </div>
            {children}
        </>
    )
}

// Small label/value figures inside a panel. Each item: { label, value, note }.
export function Figures({ items, className = '' }) {
    return (
        <dl className={`report-figures${className ? ` ${className}` : ''}`}>
            {items.map((item) => (
                <div key={item.label}>
                    <dt>{item.label}</dt>
                    <dd>{item.value}</dd>
                    {item.note && <dd className="report-figures-note">{item.note}</dd>}
                </div>
            ))}
        </dl>
    )
}
