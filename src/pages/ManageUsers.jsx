import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { AdminPage, EmptyState, LoadError, Notice, Panel, PanelLoading, StatusDot } from '../components/admin/AdminKit'
import ChangeEmailDialog from '../components/admin/clients/ChangeEmailDialog'
import InviteClientDialog from '../components/admin/clients/InviteClientDialog'
import RemoveClientDialog from '../components/admin/clients/RemoveClientDialog'
import '../components/admin/clients/clients.css'
import { useAuth } from '../context/auth'
import useAccountDirectory from '../hooks/useAccountDirectory'

// Account states as the directory reports them, in plain words.
const STATUS = {
    CONFIRMED: ['Active', 'ok'],
    FORCE_CHANGE_PASSWORD: ['Invited', 'warn'],
    RESET_REQUIRED: ['Password reset needed', 'warn'],
    UNCONFIRMED: ['Unconfirmed', 'warn'],
    COMPROMISED: ['Compromised', 'bad'],
    ARCHIVED: ['Archived', 'info'],
    UNKNOWN: ['Unknown', 'info'],
}
const titleCase = (value) => String(value).toLowerCase().replaceAll('_', ' ').replace(/^\w/, (letter) => letter.toUpperCase())

function accountStatus(status) {
    if (!status) return ['Active', 'ok']
    return STATUS[status] || [titleCase(status), 'info']
}

function createdDate(value) {
    if (!value) return null
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? null : parsed.toLocaleDateString()
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

// New album, preselected for one client (the upload picker keys clients by email).
const newAlbumLink = (email) => `/admin/upload?${new URLSearchParams({ client: email })}`

// Clients: every viewer account, with invite, change-email and remove dialogs.
function ManageUsers() {
    const { getIdToken } = useAuth()
    const { users, loading, listError, loadUsers } = useAccountDirectory(getIdToken)
    const [searchParams, setSearchParams] = useSearchParams()
    const [search, setSearch] = useState('')
    const [dialog, setDialog] = useState(null)
    const [notice, setNotice] = useState(null) // { message, client? }

    // /admin/users?invite=1 (the old Add User route) opens the invite dialog once.
    const inviteRequested = searchParams.get('invite') === '1'
    if (inviteRequested && dialog?.kind !== 'invite') setDialog({ kind: 'invite' })
    useEffect(() => {
        if (!inviteRequested) return
        setSearchParams((previous) => {
            const next = new URLSearchParams(previous)
            next.delete('invite')
            return next
        }, { replace: true })
    }, [inviteRequested, setSearchParams])

    function open(next) {
        setNotice(null)
        setDialog(next)
    }

    function closeDialog() { setDialog(null) }

    // A finished action closes its own dialog (not one opened since) and refreshes the list.
    function finish(kind, message, client) {
        setNotice({ message, client })
        setDialog((current) => (current?.kind === kind ? null : current))
        loadUsers()
    }

    const query = search.trim().toLowerCase()
    const filteredUsers = users.filter((user) => user.email.toLowerCase().includes(query))
    const description = loading
        ? (users.length ? `${plural(users.length, 'account')} so far · loading the rest` : 'Loading accounts…')
        : `${plural(users.length, 'account')}${listError ? ' (incomplete)' : ''}`

    let body
    if (loading && users.length === 0) {
        body = <PanelLoading label="Loading accounts…" />
    } else if (listError && users.length === 0) {
        body = <LoadError title="Accounts could not be fully loaded." message={listError} onRetry={loadUsers} />
    } else if (filteredUsers.length === 0) {
        body = (
            <EmptyState action={!query && !loading && (
                <button type="button" className="admin-button is-small" onClick={() => open({ kind: 'invite' })}>Invite client</button>
            )}>
                {loading ? 'Searching all accounts…' : listError ? 'Accounts could not be fully loaded.' : query ? 'No clients found.' : 'No clients yet.'}
            </EmptyState>
        )
    } else {
        body = (
            <div className="admin-table-wrap">
                <table className="admin-table admin-clients-table">
                    <caption className="admin-sr-only">Client accounts</caption>
                    <thead>
                        <tr>
                            <th scope="col">Email</th>
                            <th scope="col">Status</th>
                            <th scope="col">Created</th>
                            <th scope="col"><span className="admin-sr-only">Actions</span></th>
                        </tr>
                    </thead>
                    <tbody>
                        {filteredUsers.map((user) => {
                            const [label, tone] = accountStatus(user.status)
                            const created = createdDate(user.createdAt)
                            return (
                                <tr key={user.sub || user.email}>
                                    <th scope="row">{user.email}</th>
                                    <td><StatusDot tone={tone}>{label}</StatusDot></td>
                                    <td className={`admin-clients-created${created ? '' : ' admin-clients-muted'}`}>{created || 'Unknown'}</td>
                                    <td className="admin-clients-actions-cell">
                                        <div className="admin-clients-actions">
                                            <Link className="admin-button is-quiet" to={newAlbumLink(user.email)}>
                                                New album<span className="admin-sr-only"> for {user.email}</span>
                                            </Link>
                                            <button type="button" className="admin-button is-quiet" onClick={() => open({ kind: 'email', user })}>
                                                Change email<span className="admin-sr-only"> for {user.email}</span>
                                            </button>
                                            <button type="button" className="admin-button is-quiet is-danger-text" onClick={() => open({ kind: 'remove', user })}>
                                                Remove<span className="admin-sr-only"> {user.email}</span>
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
            </div>
        )
    }

    return (
        <AdminPage
            title="Clients"
            description={description}
            actions={<button type="button" className="admin-button is-primary" onClick={() => open({ kind: 'invite' })}>Invite client</button>}
        >
            {notice && (
                <Notice
                    tone="ok"
                    action={notice.client && (
                        <Link className="admin-button is-small" to={newAlbumLink(notice.client)}>Create their album</Link>
                    )}
                >
                    {notice.message}
                </Notice>
            )}

            <div className="admin-field admin-clients-search">
                <label htmlFor="clients-search">Search</label>
                <input
                    id="clients-search"
                    className="admin-input"
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Email"
                    autoComplete="off"
                />
            </div>

            {(loading && users.length > 0) && (
                <p role="status" className="admin-clients-status">Loading all accounts… search covers the ones loaded so far.</p>
            )}
            {listError && users.length > 0 && (
                <Notice tone="bad" action={<button type="button" className="admin-button is-small" onClick={loadUsers}>Try again</button>}>
                    {listError}
                </Notice>
            )}

            <Panel flush>{body}</Panel>

            {dialog?.kind === 'invite' && (
                <InviteClientDialog
                    onClose={closeDialog}
                    onInvited={(email) => finish('invite', `Invitation sent to ${email}.`, email)}
                />
            )}
            {dialog?.kind === 'email' && (
                <ChangeEmailDialog
                    key={dialog.user.sub || dialog.user.email}
                    user={dialog.user}
                    onClose={closeDialog}
                    onSaved={(message) => finish('email', message)}
                />
            )}
            {dialog?.kind === 'remove' && (
                <RemoveClientDialog
                    key={dialog.user.sub || dialog.user.email}
                    user={dialog.user}
                    onClose={closeDialog}
                    onRemoved={(message) => finish('remove', message)}
                />
            )}
        </AdminPage>
    )
}

export default ManageUsers
