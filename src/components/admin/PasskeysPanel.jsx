import { useCallback, useEffect, useRef, useState } from 'react'
import { ConfirmDialog, Notice, Panel, PanelLoading, StatusDot } from './AdminKit'
import { useAuth } from '../../context/auth'
import { createPasskey, passkeyErrorMessage, passkeysSupported } from '../../utils/passkeys'

const TEXT_STYLE = { margin: 0, color: 'var(--admin-ink-soft)', fontSize: '0.9rem', lineHeight: 1.55 }
const MUTED_STYLE = { margin: 0, color: 'var(--admin-muted)', fontSize: '0.8rem' }
const dateFormat = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' })

function describe(passkey) {
    const kind = passkey.attachment === 'platform' ? 'This kind of device'
        : passkey.attachment === 'cross-platform' ? 'Security key or phone' : ''
    const added = passkey.createdAt ? `Added ${dateFormat.format(passkey.createdAt)}` : ''
    return [added, kind].filter(Boolean).join(' · ')
}

// Shown on /admin/security once the authenticator app is enabled. A passkey
// then signs the administrator in on its own; the app stays the backup.
export default function PasskeysPanel() {
    const {
        loadAdminPasskeys,
        beginAdminPasskeySetup,
        completeAdminPasskeySetup,
        enableAdminPasskeySignIn,
        removeAdminPasskey,
    } = useAuth()
    const [state, setState] = useState({ status: 'loading', passkeys: [], passkeySignInEnabled: false })
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState('')
    // Creation options kept after a closed or refused browser prompt, so the
    // next click reopens it without another round trip (Safari needs the
    // prompt to start right after a click).
    const [pendingOptions, setPendingOptions] = useState(null)
    const [confirming, setConfirming] = useState(null)
    const [supported] = useState(passkeysSupported)
    const mounted = useRef(true)
    useEffect(() => () => { mounted.current = false }, [])

    const reload = useCallback(async () => {
        try {
            const result = await loadAdminPasskeys()
            if (mounted.current) setState({ status: 'ready', ...result })
        } catch (loadError) {
            if (mounted.current) setState(current => ({ ...current, status: 'error', message: loadError.message }))
        }
    }, [loadAdminPasskeys])

    useEffect(() => { void reload() }, [reload])

    async function addPasskey() {
        setError('')
        setNotice('')
        setBusy('add')
        let options = pendingOptions
        try {
            if (!options) options = await beginAdminPasskeySetup()
            let credential
            try {
                credential = await createPasskey(options)
            } catch (passkeyError) {
                if (mounted.current) setPendingOptions(options)
                throw new Error(passkeyErrorMessage(passkeyError, 'setup'), { cause: passkeyError })
            }
            if (mounted.current) setPendingOptions(null)
            await completeAdminPasskeySetup(credential)
            if (mounted.current) setNotice('Passkey added. Next time, choose Sign in with a passkey.')
            await reload()
        } catch (addError) {
            if (mounted.current) setError(addError.message || 'The passkey couldn’t be added. Please try again.')
        } finally {
            if (mounted.current) setBusy('')
        }
    }

    async function turnOnSignIn() {
        setError('')
        setBusy('enable')
        try {
            await enableAdminPasskeySignIn()
            await reload()
        } catch (enableError) {
            if (mounted.current) setError(enableError.message)
        } finally {
            if (mounted.current) setBusy('')
        }
    }

    async function confirmRemove() {
        const passkey = confirming
        setError('')
        setNotice('')
        setBusy('remove')
        try {
            await removeAdminPasskey(passkey.id, state.passkeys.length - 1)
            if (mounted.current) setNotice('Passkey removed.')
            await reload()
        } catch (removeError) {
            if (mounted.current) setError(removeError.message)
        } finally {
            if (mounted.current) {
                setBusy('')
                setConfirming(null)
            }
        }
    }

    const count = state.passkeys.length
    const status = state.status === 'ready'
        ? <StatusDot tone={count ? 'ok' : 'info'}>{count ? `${count} saved` : 'None yet'}</StatusDot>
        : null

    return (
        <Panel title="Passkeys" action={status}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <p style={TEXT_STYLE}>
                    Sign in with Face ID, Touch ID or your device PIN. No password or code needed.
                    Your authenticator app stays as the backup.
                </p>

                {error && <Notice tone="bad">{error}</Notice>}
                {notice && <Notice tone="ok">{notice}</Notice>}

                {state.status === 'loading' && <PanelLoading label="Loading passkeys" block={false} />}
                {state.status === 'error' && (
                    <Notice tone="bad" action={<button type="button" className="admin-button is-small" onClick={reload}>Try again</button>}>
                        {state.message || 'Your passkeys couldn’t be loaded.'}
                    </Notice>
                )}

                {state.status === 'ready' && count > 0 && !state.passkeySignInEnabled && (
                    <Notice action={(
                        <button type="button" className="admin-button is-small" onClick={turnOnSignIn} disabled={Boolean(busy)}>
                            {busy === 'enable' ? 'Turning on…' : 'Turn on'}
                        </button>
                    )}>
                        Passkey sign-in is off for this account.
                    </Notice>
                )}

                {state.status === 'ready' && count > 0 && (
                    <ul style={{ listStyle: 'none', margin: 0, padding: 0, borderTop: '1px solid var(--admin-rule)' }}>
                        {state.passkeys.map(passkey => (
                            <li key={passkey.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', padding: '0.75rem 0', borderBottom: '1px solid var(--admin-rule)' }}>
                                <span style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem', minWidth: 0 }}>
                                    <strong style={{ fontSize: '0.9rem', fontWeight: 600, overflowWrap: 'anywhere' }}>{passkey.name}</strong>
                                    <span style={MUTED_STYLE}>{describe(passkey)}</span>
                                </span>
                                <button type="button" className="admin-button is-small" onClick={() => setConfirming(passkey)} disabled={Boolean(busy)}
                                    aria-label={`Remove passkey ${passkey.name}`}>
                                    Remove
                                </button>
                            </li>
                        ))}
                    </ul>
                )}

                {supported ? (
                    <button type="button" className="admin-button is-primary" style={{ alignSelf: 'flex-start' }}
                        onClick={addPasskey} disabled={Boolean(busy) || state.status === 'loading'}>
                        {busy === 'add' ? 'Waiting for your device…' : pendingOptions ? 'Try adding the passkey again' : 'Add a passkey'}
                    </button>
                ) : (
                    <p style={MUTED_STYLE}>This browser can’t create passkeys.</p>
                )}
            </div>

            {confirming && (
                <ConfirmDialog
                    title="Remove this passkey?"
                    message={`You won’t be able to sign in with “${confirming.name}” anymore. Your password and authenticator app still work.`}
                    confirmLabel="Remove passkey"
                    danger
                    busy={busy === 'remove'}
                    onConfirm={confirmRemove}
                    onCancel={() => setConfirming(null)}
                />
            )}
        </Panel>
    )
}
