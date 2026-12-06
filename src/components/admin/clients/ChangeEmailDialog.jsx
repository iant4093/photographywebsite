import { useState } from 'react'
import AccountDialog from '../../AccountDialog'
import { useAuth } from '../../../context/auth'
import useDialogOperation from '../../../hooks/useDialogOperation'
import { editUser } from '../../../utils/adminApi'
import '../admin.css'
import './clients.css'

// Change a client's email. Their albums move with it. Closing stops waiting,
// not a save the server already accepted.
export default function ChangeEmailDialog({ user, onClose, onSaved }) {
    const { getIdToken } = useAuth()
    const operation = useDialogOperation()
    const [newEmail, setNewEmail] = useState(user.email)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const moving = newEmail !== user.email

    function close() {
        operation.cancel()
        onClose()
    }

    async function handleSave(event) {
        event.preventDefault()
        if (!newEmail || saving) return
        const request = operation.begin()
        setSaving(true)
        setError('')
        try {
            const token = await getIdToken()
            if (!request.current()) return
            await editUser(token, user.email, { email: newEmail, userId: user.sub }, { signal: request.signal })
            if (!request.current()) return
            onSaved(`Saved.${moving ? ' Albums moved to the new email.' : ''}`)
        } catch (err) {
            if (!request.current()) return
            setError(err.message || 'The client could not be updated.')
        } finally {
            if (request.current()) setSaving(false)
        }
    }

    return (
        <AccountDialog label="Change email" onClose={close}>
            <form className="admin-dialog" onSubmit={handleSave}>
                <h2>Change email</h2>
                <p>Editing: <strong className="admin-clients-email">{user.email}</strong></p>
                <div className="admin-field">
                    <label htmlFor="change-client-email">Email</label>
                    <input
                        id="change-client-email"
                        className="admin-input"
                        type="email"
                        autoComplete="off"
                        value={newEmail}
                        onChange={(event) => setNewEmail(event.target.value)}
                        required
                        aria-describedby={moving ? 'change-client-email-hint' : undefined}
                    />
                    {moving && <span id="change-client-email-hint" className="admin-field-hint admin-clients-warn">Albums will move to the new email.</span>}
                </div>
                {error && <p role="alert" className="admin-clients-dialog-error">{error}</p>}
                {saving && <p role="status">Saving… closing won’t cancel.</p>}
                <div className="admin-dialog-actions">
                    <button type="button" className="admin-button" onClick={close}>Cancel</button>
                    <button type="submit" className="admin-button is-primary" disabled={!newEmail || saving}>
                        {saving ? 'Saving…' : 'Save changes'}
                    </button>
                </div>
            </form>
        </AccountDialog>
    )
}
