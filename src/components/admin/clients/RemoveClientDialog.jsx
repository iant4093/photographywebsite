import { useState } from 'react'
import AccountDialog from '../../AccountDialog'
import { useAuth } from '../../../context/auth'
import useDialogOperation from '../../../hooks/useDialogOperation'
import { deleteUser } from '../../../utils/adminApi'
import '../admin.css'
import './clients.css'

const CONFIRM_WORD = 'confirm'

// Remove a client: deletes the account and its albums once "confirm" is typed.
export default function RemoveClientDialog({ user, onClose, onRemoved }) {
    const { getIdToken } = useAuth()
    const operation = useDialogOperation()
    const [confirmText, setConfirmText] = useState('')
    const [deleting, setDeleting] = useState(false)
    const [error, setError] = useState('')
    const confirmed = confirmText === CONFIRM_WORD

    function close() {
        operation.cancel()
        onClose()
    }

    async function handleDelete(event) {
        event.preventDefault()
        if (!confirmed || deleting) return
        const request = operation.begin()
        setDeleting(true)
        setError('')
        try {
            const token = await getIdToken()
            if (!request.current()) return
            const result = await deleteUser(token, user.email, { userId: user.sub, signal: request.signal })
            if (!request.current()) return
            onRemoved(`Deleted ${user.email} and ${result.albumsDeleted} album(s).`)
        } catch (err) {
            if (!request.current()) return
            setError(err.message || 'The client could not be removed.')
        } finally {
            if (request.current()) setDeleting(false)
        }
    }

    return (
        <AccountDialog label={`Remove ${user.email}`} onClose={close}>
            <form className="admin-dialog admin-clients-danger" onSubmit={handleDelete}>
                <h2>Remove <span className="admin-clients-email">{user.email}</span>?</h2>
                <p>
                    Deletes the account and its albums. This can’t be undone. Drive backups, archives, emails and print records are kept; review those for privacy requests.
                </p>
                <div className="admin-field">
                    <label htmlFor="remove-client-confirm">
                        Type <code className="admin-clients-confirm-word">{CONFIRM_WORD}</code> to proceed
                    </label>
                    <input
                        id="remove-client-confirm"
                        className="admin-input"
                        type="text"
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={confirmText}
                        onChange={(event) => setConfirmText(event.target.value)}
                        placeholder="Type confirm..."
                    />
                </div>
                {error && <p role="alert" className="admin-clients-dialog-error">{error}</p>}
                {deleting && <p role="status">Deleting… closing won’t cancel.</p>}
                <div className="admin-dialog-actions">
                    <button type="button" className="admin-button" onClick={close}>Cancel</button>
                    <button type="submit" className="admin-button is-danger" disabled={!confirmed || deleting}>
                        {deleting ? 'Deleting…' : 'Delete permanently'}
                    </button>
                </div>
            </form>
        </AccountDialog>
    )
}
