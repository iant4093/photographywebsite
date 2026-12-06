// Maps service status words to a StatusDot tone; text always accompanies it.
export function statusTone(value) {
    const status = String(value || '').toLowerCase()
    if (['healthy', 'ok', 'success', 'passing'].includes(status)) return 'ok'
    if (['incident', 'alarm', 'failure', 'denied', 'timed_out'].includes(status)) return 'bad'
    if (['degraded', 'insufficient_data', 'unknown', 'in_progress', 'queued', 'pending', 'waiting'].includes(status)) return 'warn'
    return 'info'
}
