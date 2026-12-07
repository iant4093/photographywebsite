import { useEffect, useId, useRef } from 'react'
import SiteSelect from '../../SiteSelect'
import { Field } from '../AdminKit'
import { PUBLISH_CHECK_MINUTES, formatPublishAt } from '../../../utils/publishSchedule'
import { shareLink } from './albumHelpers'

// Inline "Edit details" form shown below an album row.
export default function AlbumEditor({
    album, values, onChange, categories, saving, focusPublish = false, onSave, onCancel,
}) {
    const headingId = useId()
    const publishId = `publish-${album.albumId}`
    const titleRef = useRef(null)
    const publishRef = useRef(null)
    const link = album.visibility === 'unlisted' ? shareLink(album) : ''

    useEffect(() => {
        const target = focusPublish ? publishRef.current : titleRef.current
        target?.focus()
    }, [focusPublish])

    return (
        <section
            className="admin-albums-panel"
            aria-labelledby={headingId}
            onKeyDown={(event) => {
                // Open pickers handle their own Escape first.
                if (event.key !== 'Escape' || event.defaultPrevented || saving) return
                event.preventDefault()
                event.stopPropagation()
                onCancel()
            }}
        >
            <header className="admin-albums-panel-header">
                <h4 id={headingId}>Edit details</h4>
                <span className="admin-field-hint" aria-hidden="true">Esc to cancel</span>
            </header>
            <form
                className="admin-albums-editor"
                onSubmit={(event) => { event.preventDefault(); onSave() }}
            >
                <Field label="Title">
                    <input ref={titleRef} className="admin-input" value={values.title} onChange={(e) => onChange({ title: e.target.value })} />
                </Field>
                <Field label="Category">
                    <SiteSelect
                        editable
                        value={values.category}
                        onChange={(value) => onChange({ category: value })}
                        placeholder="Category (e.g. Wildlife, Sports)"
                        className="admin-input"
                        options={categories}
                    />
                </Field>
                <Field label="Description">
                    <textarea className="admin-input" rows={2} value={values.description} onChange={(e) => onChange({ description: e.target.value })} />
                </Field>
                <Field label="Date">
                    <input type="date" className="admin-input" value={values.date} onChange={(e) => onChange({ date: e.target.value })} />
                </Field>
                {album.visibility === 'unlisted' && (
                    <div className="admin-field admin-albums-publish">
                        <label htmlFor={publishId}>Publish on (optional)</label>
                        <div className="admin-albums-inline">
                            <input
                                ref={publishRef}
                                id={publishId}
                                type="datetime-local"
                                className="admin-input"
                                step={PUBLISH_CHECK_MINUTES * 60}
                                value={values.publish}
                                onChange={(e) => onChange({ publish: e.target.value })}
                            />
                            {values.publish && (
                                <button type="button" className="admin-button is-small" onClick={() => onChange({ publish: '' })}>Clear</button>
                            )}
                        </div>
                        {album.publishAt && (
                            <span className="admin-field-hint">Scheduled · publishes to the main gallery {formatPublishAt(album.publishAt)}</span>
                        )}
                    </div>
                )}
                {link && (
                    <div className="admin-field admin-albums-share">
                        Shared by link
                        <code>{link}</code>
                    </div>
                )}
                <div className="admin-albums-actions">
                    <button type="submit" className="admin-button is-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
                    <button type="button" className="admin-button" disabled={saving} onClick={onCancel}>Cancel</button>
                </div>
            </form>
        </section>
    )
}
