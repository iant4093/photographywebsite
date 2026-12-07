import { useId } from 'react'
import { Link } from 'react-router'
import AccountDialog from '../AccountDialog'
import './admin.css'

// Shared building blocks for every admin page. Styling lives in admin.css.

export function AdminPage({ title, description, actions, narrow = false, className = '', children, ...props }) {
    return (
        <div className={`admin-page${narrow ? ' is-narrow' : ''}${className ? ` ${className}` : ''}`} {...props}>
            <header className="admin-page-header">
                <div>
                    <h1 tabIndex={-1}>{title}</h1>
                    {description && <p>{description}</p>}
                </div>
                {actions && <div className="admin-page-actions">{actions}</div>}
            </header>
            {children}
        </div>
    )
}

export function StatCard({ label, value, detail, to, tone }) {
    const body = (
        <>
            <span className="admin-stat-label">{label}</span>
            <span className="admin-stat-value">{tone && <span className={`admin-dot is-${tone}`} aria-hidden="true" />}{value}</span>
            {detail && <span className="admin-stat-detail">{detail}</span>}
        </>
    )
    return to ? <Link to={to} className="admin-stat">{body}</Link> : <div className="admin-stat">{body}</div>
}

export function Panel({ title, action, flush = false, className = '', headingLevel = 2, children, ...props }) {
    const Heading = `h${headingLevel}`
    return (
        <section className={`admin-panel${className ? ` ${className}` : ''}`} {...props}>
            {(title || action) && (
                <header className="admin-panel-header">
                    {title && <Heading>{title}</Heading>}
                    {action}
                </header>
            )}
            <div className={`admin-panel-body${flush ? ' is-flush' : ''}`}>{children}</div>
        </section>
    )
}

export function StatusDot({ tone = 'info', children }) {
    return (
        <span className="admin-status">
            <span className={`admin-dot is-${tone}`} aria-hidden="true" />
            {children}
        </span>
    )
}

export function EmptyState({ children, action }) {
    return <div className="admin-empty"><p>{children}</p>{action}</div>
}

export function PanelLoading({ label = 'Loading', block = true }) {
    return (
        <div className="admin-skeleton" role="status">
            <span className="admin-sr-only">{label}</span>
            <span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" />
            {block && <span aria-hidden="true" className="is-block" />}
        </div>
    )
}

export function LoadError({ title = 'Couldn’t load this.', message, onRetry }) {
    return (
        <div className="admin-error" role="alert">
            <p>{title}</p>
            {message && message !== title && <code>{message}</code>}
            {onRetry && <button type="button" className="admin-button is-small" onClick={onRetry}>Try again</button>}
        </div>
    )
}

export function Notice({ tone = 'warn', children, action, role }) {
    return (
        <div className={`admin-notice${tone === 'warn' ? '' : ` is-${tone === 'bad' ? 'error' : tone}`}`} role={role || (tone === 'bad' ? 'alert' : 'status')}>
            <span>{children}</span>
            {action}
        </div>
    )
}

export function StaleNotice({ children = 'Refresh failed. Showing last data.', onRetry }) {
    return (
        <Notice action={onRetry && <button type="button" className="admin-button is-small" onClick={onRetry}>Try again</button>}>
            {children}
        </Notice>
    )
}

export function AboutData({ summary = 'About this data', children }) {
    return (
        <details className="admin-about">
            <summary>{summary}</summary>
            {children}
        </details>
    )
}

export function SegmentedControl({ label, options, value, onChange, disabled = false }) {
    return (
        <div role="group" aria-label={label} className="admin-segmented">
            {options.map(option => (
                <button key={option.value} type="button" aria-pressed={option.value === value} disabled={disabled}
                    onClick={() => { if (option.value !== value) onChange(option.value) }}>
                    {option.label}
                </button>
            ))}
        </div>
    )
}

export function Field({ label, hint, error, children }) {
    const id = useId()
    return (
        <label className="admin-field">
            {label}
            {typeof children === 'function' ? children({ describedBy: error || hint ? id : undefined }) : children}
            {error ? <span id={id} className="admin-field-error">{error}</span> : hint && <span id={id} className="admin-field-hint">{hint}</span>}
        </label>
    )
}

export function ConfirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, busy = false, onConfirm, onCancel }) {
    return (
        <AccountDialog label={title} onClose={() => { if (!busy) onCancel() }}>
            <div className="admin-dialog">
                <h2>{title}</h2>
                {message && <p>{message}</p>}
                <div className="admin-dialog-actions">
                    <button type="button" className="admin-button" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
                    <button type="button" className={`admin-button ${danger ? 'is-danger' : 'is-primary'}`} onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
                </div>
            </div>
        </AccountDialog>
    )
}
