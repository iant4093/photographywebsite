import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import SiteSelect from '../../SiteSelect'
import InviteClientDialog from '../clients/InviteClientDialog'
import { PUBLISH_CHECK_MINUTES, localDateTimeValue, timeZoneName } from '../../../utils/publishSchedule'

// "Who can see it" maps onto the album's visibility. Scheduled is a main
// gallery album held back (link-only, sharing off) until its publish time.
const AUDIENCES = [
    { value: 'public', label: 'Public', hint: 'Main gallery' },
    { value: 'unlisted', label: 'Link only', hint: 'Anyone with the link' },
    { value: 'scheduled', label: 'Scheduled', hint: 'Hidden until a date, then public' },
    { value: 'private', label: 'One client', hint: 'Private album' },
]

function PublishOnField({ value, onChange, disabled }) {
    const id = useId()
    const [minimum] = useState(() => localDateTimeValue(new Date()))
    const zone = timeZoneName()
    return (
        <div className="admin-field admin-upload-publish">
            <label htmlFor={`${id}-time`}>Publish on</label>
            <input
                id={`${id}-time`}
                className="admin-input"
                type="datetime-local"
                value={value}
                min={minimum}
                step={PUBLISH_CHECK_MINUTES * 60}
                required
                disabled={disabled}
                aria-describedby={`${id}-hint`}
                onChange={(event) => onChange(event.target.value)}
            />
            <span id={`${id}-hint`} className="admin-field-hint">
                The album stays hidden until then and goes live within {PUBLISH_CHECK_MINUTES} minutes of this time{zone ? ` (${zone})` : ''}. You can change or cancel it in Albums.
            </span>
        </div>
    )
}

// The invite dialog is portalled out of the album form, and its submit is
// stopped here so it cannot also submit the album through React's tree.
const stopSubmit = (event) => event.stopPropagation()

function ClientField({ value, onChange, clients, status, onRetry, onInvited }) {
    const id = useId()
    const [inviting, setInviting] = useState(false)
    const [invitedEmail, setInvitedEmail] = useState('')

    function handleInvited(email) {
        setInviting(false)
        setInvitedEmail(email)
        onInvited(email)
    }

    return (
        <div className="admin-field">
            <label htmlFor={`${id}-client`}>Client</label>
            <SiteSelect
                id={`${id}-client`}
                value={value}
                onChange={onChange}
                required
                className="admin-input"
                aria-label="Client"
                options={[{ value: '', label: 'Select a client…' }, ...clients.map(user => ({ value: user.email, label: user.email }))]}
            />
            {status === 'loading' && <span className="admin-field-hint" role="status">Loading clients…</span>}
            {status === 'error' && (
                <span className="admin-field-error admin-upload-inline" role="alert">
                    Couldn’t load clients.
                    <button type="button" className="admin-button is-small" onClick={onRetry}>Try again</button>
                </span>
            )}
            <span className="admin-upload-inline">
                <button type="button" className="admin-button is-small" onClick={() => setInviting(true)}>Invite client…</button>
                {invitedEmail && <span className="admin-field-hint" role="status">Invitation sent to {invitedEmail}.</span>}
            </span>
            {inviting && createPortal(
                <div onSubmit={stopSubmit}>
                    <InviteClientDialog onClose={() => setInviting(false)} onInvited={handleInvited} />
                </div>,
                document.body,
            )}
        </div>
    )
}

export default function AudienceField({
    value, onChange, publishValue, onPublishValueChange, publishDisabled,
    ownerEmail, onOwnerEmailChange, clients, clientsStatus, onRetryClients, onClientInvited,
}) {
    const id = useId()
    return (
        <>
            <fieldset className="admin-upload-audience">
                <legend>Who can see it</legend>
                {AUDIENCES.map((audience) => {
                    const labelId = `${id}-${audience.value}-label`
                    const hintId = `${id}-${audience.value}-hint`
                    return (
                        <label key={audience.value} className="admin-upload-choice-card" data-selected={value === audience.value || undefined}>
                            <input
                                type="radio"
                                name={`${id}-audience`}
                                value={audience.value}
                                checked={value === audience.value}
                                onChange={() => onChange(audience.value)}
                                aria-labelledby={labelId}
                                aria-describedby={hintId}
                            />
                            <span id={labelId} className="admin-upload-choice-label">{audience.label}</span>
                            <span id={hintId} className="admin-upload-choice-hint">{audience.hint}</span>
                        </label>
                    )
                })}
            </fieldset>
            {value === 'scheduled' && (
                <PublishOnField value={publishValue} onChange={onPublishValueChange} disabled={publishDisabled} />
            )}
            {value === 'private' && (
                <ClientField
                    value={ownerEmail}
                    onChange={onOwnerEmailChange}
                    clients={clients}
                    status={clientsStatus}
                    onRetry={onRetryClients}
                    onInvited={onClientInvited}
                />
            )}
        </>
    )
}
