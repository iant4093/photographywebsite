import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import QRCode from 'qrcode'
import { AdminPage, Field, Notice, Panel, PanelLoading, StatusDot } from '../components/admin/AdminKit'
import PasskeysPanel from '../components/admin/PasskeysPanel'
import { useAuth } from '../context/auth'

const ISSUER = 'Ian Truong Photography'
const ACTIONS_STYLE = { display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginTop: '1.1rem' }

function authenticatorUri(secret, email) {
    const label = encodeURIComponent(`${ISSUER}:${email}`)
    const issuer = encodeURIComponent(ISSUER)
    return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`
}

function AdminSecurity() {
    const navigate = useNavigate()
    const {
        adminMfaStatus,
        userEmail,
        refreshAdminMfaStatus,
        beginAdminMfaSetup,
        completeAdminMfaSetup,
        logout,
    } = useAuth()
    const [secret, setSecret] = useState('')
    const [qrCode, setQrCode] = useState('')
    const [code, setCode] = useState('')
    const [error, setError] = useState('')
    const [starting, setStarting] = useState(false)
    const [verifying, setVerifying] = useState(false)
    const [copied, setCopied] = useState(false)

    const formattedSecret = useMemo(
        () => secret.match(/.{1,4}/g)?.join(' ') || secret,
        [secret],
    )

    async function startSetup() {
        setError('')
        setStarting(true)
        try {
            const nextSecret = await beginAdminMfaSetup()
            const dataUrl = await QRCode.toDataURL(authenticatorUri(nextSecret, userEmail), {
                width: 320,
                margin: 2,
                errorCorrectionLevel: 'M',
                color: { dark: '#29251f', light: '#ffffff' },
            })
            setSecret(nextSecret)
            setQrCode(dataUrl)
        } catch (setupError) {
            setSecret('')
            setQrCode('')
            setError(setupError.message || 'Authenticator setup could not be started. Try again.')
        } finally {
            setStarting(false)
        }
    }

    async function copySecret() {
        try {
            await navigator.clipboard.writeText(secret)
            setCopied(true)
            window.setTimeout(() => setCopied(false), 2000)
        } catch {
            setError('The setup key could not be copied. Select and copy it manually.')
        }
    }

    async function verifyCode(event) {
        event.preventDefault()
        setError('')
        if (!/^[0-9]{6}$/.test(code)) {
            setError('Enter the 6-digit code from your authenticator app.')
            return
        }

        setVerifying(true)
        try {
            const result = await completeAdminMfaSetup(code)
            navigate('/login', {
                replace: true,
                state: {
                    mfaEnabled: true,
                    globalSignOutSucceeded: result.globallySignedOut,
                },
            })
        } catch (verificationError) {
            setError(verificationError.message || 'Two-factor authentication could not be enabled. Try again.')
            setCode('')
        } finally {
            setVerifying(false)
        }
    }

    if (!adminMfaStatus || ['checking', 'not-required'].includes(adminMfaStatus)) {
        return (
            <AdminPage title="Security" narrow>
                <Panel>
                    <PanelLoading label="Checking two-factor authentication" block={false} />
                </Panel>
            </AdminPage>
        )
    }

    if (adminMfaStatus === 'error') {
        return (
            <AdminPage title="Security" narrow>
                <Panel title="Security check unavailable">
                    <p role="alert" style={{ margin: 0, fontSize: '0.875rem' }}>
                        <StatusDot tone="bad">Couldn't check 2FA. Admin stays locked.</StatusDot>
                    </p>
                    <div style={ACTIONS_STYLE}>
                        <button type="button" onClick={() => refreshAdminMfaStatus().catch(() => {})} className="admin-button is-primary">
                            Try again
                        </button>
                        <button type="button" onClick={logout} className="admin-button">
                            Sign out
                        </button>
                    </div>
                </Panel>
            </AdminPage>
        )
    }

    if (adminMfaStatus === 'enabled') {
        return (
            <AdminPage title="Security" narrow>
                <PasskeysPanel />
                <Panel title="Two-factor authentication is enabled" action={<StatusDot tone="ok">On</StatusDot>}>
                    <p style={{ margin: 0, color: 'var(--admin-ink-soft)', fontSize: '0.9rem', lineHeight: 1.55 }}>
                        Password sign-in needs your password and an app code.
                    </p>
                </Panel>
            </AdminPage>
        )
    }

    return (
        <AdminPage title="Security" description="Required for admin access." narrow>
            <Panel title="Set up two-factor authentication" action={<StatusDot tone="warn">Not set up</StatusDot>}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                    {error && <Notice tone="bad">{error}</Notice>}

                    {!secret ? (
                        <>
                            <ol style={{ margin: 0, paddingLeft: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.9rem', lineHeight: 1.5 }}>
                                <li>Open an authenticator app.</li>
                                <li>Choose to add an account by QR code.</li>
                                <li>Start setup, scan, then enter the code.</li>
                            </ol>
                            <button type="button" onClick={startSetup} disabled={starting} className="admin-button is-primary" style={{ alignSelf: 'flex-start' }}>
                                {starting ? 'Preparing authenticator…' : 'Set up authenticator'}
                            </button>
                        </>
                    ) : (
                        <>
                            <div style={{ width: 'min(16rem, 100%)', alignSelf: 'center', padding: '0.75rem', background: 'var(--admin-surface)', border: '1px solid var(--admin-rule)' }}>
                                <img src={qrCode} alt="Authenticator setup QR code" style={{ display: 'block', width: '100%', aspectRatio: '1 / 1' }} />
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                <p style={{ margin: 0, color: 'var(--admin-muted)', fontSize: '0.85rem' }}>Can’t scan it? Enter this setup key manually:</p>
                                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', padding: '0.75rem 1rem', border: '1px solid var(--admin-rule)' }}>
                                    <code style={{ overflowWrap: 'anywhere', fontSize: '0.9rem', fontWeight: 600, letterSpacing: '0.15em' }}>{formattedSecret}</code>
                                    <button type="button" onClick={copySecret} className="admin-button is-small">
                                        {copied ? 'Copied' : 'Copy key'}
                                    </button>
                                </div>
                            </div>

                            <form onSubmit={verifyCode} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                                <Field label="Authenticator code">
                                    <input
                                        id="adminMfaCode"
                                        type="text"
                                        value={code}
                                        onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                                        required
                                        inputMode="numeric"
                                        pattern="[0-9]{6}"
                                        autoComplete="one-time-code"
                                        maxLength={6}
                                        autoFocus
                                        className="admin-input"
                                        style={{ minHeight: '3.25rem', textAlign: 'center', fontSize: '1.5rem', letterSpacing: '0.4em' }}
                                    />
                                </Field>
                                <button type="submit" disabled={verifying} className="admin-button is-primary">
                                    {verifying ? 'Verifying…' : 'Enable two-factor authentication'}
                                </button>
                                <p style={{ margin: 0, color: 'var(--admin-muted)', fontSize: '0.78rem' }}>
                                    You’ll be signed out everywhere.
                                </p>
                            </form>
                        </>
                    )}
                </div>
            </Panel>
        </AdminPage>
    )
}

export default AdminSecurity
