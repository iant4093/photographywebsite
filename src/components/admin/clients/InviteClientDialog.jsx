import { useState } from 'react'
import AccountDialog from '../../AccountDialog'
import { useAuth } from '../../../context/auth'
import { createUser } from '../../../utils/adminApi'
import '../admin.css'
import './clients.css'

// Invite a client: the backend creates the account and emails a temporary password.
export default function InviteClientDialog({ onClose, onInvited }) {
    const { getIdToken } = useAuth()
    const [email, setEmail] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [error, setError] = useState('')

    async function handleSubmit(event) {
        event.preventDefault()
        setError('')
        setSubmitting(true)
        try {
            const token = await getIdToken()
            await createUser(token, email)
            onInvited(email)
        } catch (err) {
            setError(err.message || 'Failed to create user.')
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <AccountDialog label="Invite a client" onClose={onClose}>
            <form className="admin-dialog" onSubmit={handleSubmit}>
                <h2>Invite a client</h2>
                <div className="admin-field">
                    <label htmlFor="invite-client-email">Email</label>
                    <input
                        id="invite-client-email"
                        className="admin-input"
                        type="email"
                        autoComplete="off"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        required
                        aria-describedby="invite-client-hint"
                        placeholder="name@example.com"
                    />
                </div>
                <p id="invite-client-hint">We’ll email them a temporary password.</p>
                {error && <p role="alert" className="admin-clients-dialog-error">{error}</p>}
                <div className="admin-dialog-actions">
                    <button type="button" className="admin-button" onClick={onClose}>Cancel</button>
                    <button type="submit" className="admin-button is-primary" disabled={submitting}>
                        {submitting ? 'Sending…' : 'Send invite'}
                    </button>
                </div>
            </form>
        </AccountDialog>
    )
}
