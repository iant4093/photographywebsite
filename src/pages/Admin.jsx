import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { v4 as uuidv4 } from 'uuid'
import SiteSelect from '../components/SiteSelect'
import UploadProgress from '../components/UploadProgress'
import { AdminPage, SegmentedControl } from '../components/admin/AdminKit'
import AudienceField from '../components/admin/upload/AudienceField'
import MediaDropZone, { SelectedFiles, VideoThumbnailScrubber } from '../components/admin/upload/MediaDropZone'
import useUploadChoices from '../components/admin/upload/useUploadChoices'
import '../components/admin/upload/upload.css'
import { useAuth } from '../context/auth'
import { useLeaveGuard } from '../hooks/useLeaveGuard'
import { useUploadProgress } from '../hooks/useUploadProgress'
import { createAlbum, updateAlbum } from '../utils/adminApi'
import { albumPath } from '../utils/albumRoutes'
import { currentLocalDateInputValue } from '../utils/date'
import { createMediaUploadSession, UPLOAD_RETRY_HINT } from '../utils/mediaUpload'
import { processImage, processVideo } from '../utils/mediaUtils'
import { defaultPublishValue, formatPublishAt, publishAtIso, publishScheduleError } from '../utils/publishSchedule'
import { formatUploadBytes } from '../utils/uploadProgress'

const TYPES = [{ value: 'photo', label: 'Photos' }, { value: 'video', label: 'Videos' }]

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

function UploadError({ error }) {
    if (!error) return null
    return (
        <div className="admin-notice is-error admin-upload-result" role="alert">
            <p>{error}</p>
            <p className="admin-upload-hint">{UPLOAD_RETRY_HINT}</p>
        </div>
    )
}

// Where a new album lives in Albums: its type plus the scope it is listed under
// (main gallery, link only, or the client's email).
function albumsLink({ albumId, type, audience, ownerEmail }) {
    const scope = audience === 'public' ? 'public' : audience === 'private' ? ownerEmail : 'unlisted'
    return `/admin/manage?${new URLSearchParams({ type, scope, album: albumId })}`
}

// After a create: say what happened and offer the next steps instead of a
// blank form. Copying awaits the clipboard; if it fails the link is shown in a
// selected field to copy by hand.
function UploadDone({ result, onCreateAnother }) {
    const headingRef = useRef(null)
    const copyFieldRef = useRef(null)
    const [copy, setCopy] = useState('idle')
    const video = result.type === 'video'
    const viewUrl = result.audience === 'public' ? result.publicPath : result.audience === 'unlisted' ? result.shareLink : ''

    useEffect(() => { headingRef.current?.focus() }, [])
    useEffect(() => {
        if (copy === 'failed') copyFieldRef.current?.select()
    }, [copy])

    async function copyLink() {
        try {
            if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
            await navigator.clipboard.writeText(result.shareLink)
            setCopy('copied')
        } catch {
            setCopy('failed')
        }
    }

    let message = 'Album created.'
    if (result.scheduledFor) message = `Scheduled for ${formatPublishAt(result.scheduledFor)}.`
    else if (video) message = 'Album created. Videos play in a few minutes.'

    return (
        <section className="admin-upload-done" aria-labelledby="admin-upload-done-title">
            <div className="admin-notice is-ok admin-upload-result" role="status">
                <p id="admin-upload-done-title" ref={headingRef} tabIndex={-1}>{message}</p>
                {result.shareLink && <p>Share link: <code>{result.shareLink}</code></p>}
            </div>
            {copy === 'failed' && (
                <div className="admin-field">
                    <label htmlFor="admin-upload-done-link">Couldn’t copy. Select the link and copy it.</label>
                    <input id="admin-upload-done-link" ref={copyFieldRef} className="admin-input" type="text" readOnly value={result.shareLink} onFocus={(event) => event.target.select()} />
                </div>
            )}
            <div className="admin-upload-done-actions">
                <Link className="admin-button is-primary" to={albumsLink(result)}>Open in Albums</Link>
                {viewUrl && (
                    <a className="admin-button" href={viewUrl} target="_blank" rel="noopener noreferrer">
                        View on site<span className="admin-sr-only"> (opens in a new tab)</span>
                    </a>
                )}
                {result.shareLink && (
                    <button type="button" className="admin-button" onClick={copyLink}>
                        {copy === 'copied' ? 'Link copied' : 'Copy link'}
                    </button>
                )}
                <button type="button" className="admin-button" onClick={onCreateAnother}>Create another</button>
            </div>
            {copy === 'copied' && <p className="admin-sr-only" role="status">Link copied.</p>}
        </section>
    )
}

const isScheduled = (details) => details?.visibility === 'public' && details.scheduled

// An upload may finish after the time it was `submitted` with; it then
// publishes on the next check.
function detailsProblem(details, submitted) {
    if (!details.category.trim()) return 'Enter a category before uploading.'
    return isScheduled(details) && !isScheduled(submitted) ? publishScheduleError(details.publishValue) : ''
}

// One form for photo and video albums. Each type keeps its own pipeline:
// photos are resized in the browser, videos get a chosen poster frame and are
// transcoded by the backend after the album is saved.
function UploadForm({ type, initialClient, onBusyChange }) {
    const video = type === 'video'
    const id = useId()
    const { getIdToken } = useAuth()
    const { categories, clients, clientsStatus, loadClients, addClient } = useUploadChoices(type, getIdToken)

    // Form state
    const [title, setTitle] = useState('')
    const [description, setDescription] = useState('')
    const [backupToGoogleDrive, setBackupToGoogleDrive] = useState(false)
    const [entries, setEntries] = useState([]) // photos: [{ file }], videos: [{ file, time }]
    // ?client=<email> (from Clients) starts on "One client" with that client.
    const [visibility, setVisibility] = useState(initialClient ? 'private' : 'public')
    const [ownerEmail, setOwnerEmail] = useState(initialClient)
    const [albumDate, setAlbumDate] = useState(currentLocalDateInputValue)
    const [category, setCategory] = useState('')
    const [scheduled, setScheduled] = useState(false)
    const [publishValue, setPublishValue] = useState(defaultPublishValue)
    const audience = visibility === 'public' && scheduled ? 'scheduled' : visibility
    const form = useRef(null)
    useLayoutEffect(() => {
        form.current = { title, description, category, albumDate, visibility, ownerEmail, scheduled, publishValue, backupToGoogleDrive }
    })

    // File input ref to clear after upload
    const fileInputRef = useRef(null)
    const uploadSession = useRef(null)
    useEffect(() => () => uploadSession.current?.cancel(), [])

    // Upload progress
    const [uploading, setUploading] = useState(false)
    const { progress, startUpload } = useUploadProgress()
    const [result, setResult] = useState(null)
    const [error, setError] = useState('')
    const titleRef = useRef(null)
    const focusTitle = useRef(false)

    useEffect(() => {
        if (initialClient) loadClients()
    }, [initialClient, loadClients])

    // Switching Photos/Videos keeps every field; only the files (and the video
    // thumbnail picks that live with them) start over.
    const [formType, setFormType] = useState(type)
    if (formType !== type) {
        setFormType(type)
        setEntries([])
        setResult(null)
        setError('')
    }
    useEffect(() => {
        uploadSession.current?.cancel()
        uploadSession.current = null
        if (fileInputRef.current) fileInputRef.current.value = ''
    }, [type])

    useEffect(() => {
        if (!result && focusTitle.current) {
            focusTitle.current = false
            titleRef.current?.focus()
        }
    }, [result])

    function createAnother() {
        focusTitle.current = true
        setResult(null)
    }

    function handleAudienceChange(next) {
        setVisibility(next === 'scheduled' ? 'public' : next)
        if (next === 'scheduled' || next === 'public') setScheduled(next === 'scheduled')
        if (next === 'private') loadClients()
        else setOwnerEmail('')
    }

    function handleFiles(files) {
        setEntries(files.map(file => (video ? { file, time: 0 } : { file })))
    }

    function handleClientInvited(email) {
        addClient(email)
        setOwnerEmail(email)
    }

    function handleTimeChange(index, time) {
        setEntries(previous => previous.map((entry, at) => (at === index ? { ...entry, time } : entry)))
    }

    async function handleSubmit(event) {
        event.preventDefault()
        setError('')
        setResult(null)
        const submitted = form.current
        const problem = detailsProblem(submitted)
        if (problem) {
            setError(problem)
            return
        }
        setUploading(true)
        onBusyChange(true)
        const transfer = startUpload(entries.map(({ file }) => file))

        try {
            if (!uploadSession.current?.matches(entries)) {
                const albumId = uuidv4()
                const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
                uploadSession.current = createMediaUploadSession({
                    albumId, s3Prefix: `albums/${slug}-${albumId.slice(0, 8)}/`, entries, video,
                })
            }
            const session = uploadSession.current
            const { albumId, s3Prefix } = session
            const finalImages = await session.run({
                getIdToken, transfer,
                prepare: video
                    ? async (file, time, index) => {
                        // Preserve the initial browser media-subsystem warmup.
                        if (index === 0) await new Promise(resolve => setTimeout(resolve, 200))
                        return processVideo(file, time)
                    }
                    : (file, _time, _index, options) => processImage(file, options),
            })
            const cover = finalImages[0]
            transfer.finalize()
            const token = await getIdToken()

            // The form stays open while files upload, so save what it says now.
            const details = form.current
            const problem = detailsProblem(details, submitted)
            if (problem) throw new Error(problem)
            const isPrivate = details.visibility === 'private'
            const publishAt = isScheduled(details) ? publishAtIso(details.publishValue) : null
            const body = {
                albumId,
                uploadRequestId: albumId,
                // Video albums tell the backend to start transcoding.
                ...(video ? { type: 'video' } : {}),
                title: details.title,
                description: details.description,
                category: details.category.trim(),
                // A video album's cover is its poster image.
                coverImageUrl: video ? cover.thumbKey : cover.rawKey,
                coverThumbKey: cover.thumbKey,
                coverBlurhash: cover.blurhash,
                images: finalImages, // Persist specific processed manifest
                s3Prefix,
                createdAt: new Date(details.albumDate + 'T12:00:00').toISOString(),
                // A scheduled album stays link-only, with sharing off, until its time.
                visibility: publishAt ? 'unlisted' : details.visibility,
                ownerEmail: isPrivate ? details.ownerEmail : '',
                isShared: !publishAt && details.visibility === 'unlisted',
                ...(publishAt ? { publishAt } : {}),
                backupToGoogleDrive: details.backupToGoogleDrive,
            }
            const createdAlbum = await session.commit(body, {
                create: next => createAlbum(token, next),
                update: () => updateAlbum(token, albumId, {
                    title: body.title,
                    description: body.description,
                    category: body.category,
                    createdAt: body.createdAt,
                    visibility: body.visibility,
                    ...(isPrivate ? { ownerEmail: body.ownerEmail } : {}),
                    ...(body.visibility === 'unlisted' ? { isShared: body.isShared, publishAt } : {}),
                }),
            })
            uploadSession.current = null

            const createdId = createdAlbum?.albumId || albumId
            setResult({
                albumId: createdId,
                type,
                audience: publishAt ? 'scheduled' : details.visibility,
                ownerEmail: isPrivate ? details.ownerEmail : '',
                scheduledFor: publishAt ? (createdAlbum?.publishAt || publishAt) : null,
                shareLink: !publishAt && createdAlbum?.shareCode ? `${window.location.origin}/sharedalbum/${createdAlbum.shareCode}` : '',
                publicPath: albumPath({ ...createdAlbum, albumId: createdId, type }),
            })
            setTitle('')
            setCategory('')
            setDescription('')
            setEntries([])
            setOwnerEmail('')
            setAlbumDate(currentLocalDateInputValue())
            setScheduled(false)
            setPublishValue(defaultPublishValue())
        } catch (err) {
            setError(err.message || 'Upload failed.')
        } finally {
            transfer.stop()
            setUploading(false)
            onBusyChange(false)
        }
    }

    const count = entries.length
    const summary = video
        ? `${plural(count, 'video')} · drag to pick each thumbnail`
        : `${plural(count, 'photo')} selected — first photo will be the cover`

    if (result) return <UploadDone result={result} onCreateAnother={createAnother} />

    return (
        <form onSubmit={handleSubmit} className="admin-upload-form" aria-busy={uploading || undefined}>
            <div className="admin-upload-columns">
                <div className="admin-upload-fields">
                    <div className="admin-field">
                        <label htmlFor={`${id}-title`}>Title</label>
                        <input
                            ref={titleRef}
                            id={`${id}-title`}
                            className="admin-input"
                            type="text"
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            required
                            placeholder={video ? 'e.g. Cinematic Wedding Highlight' : 'e.g. Summer Solstice 2026'}
                        />
                    </div>

                    <div className="admin-field">
                        <label htmlFor={`${id}-category`}>Category</label>
                        <SiteSelect editable required maxLength={100} aria-label="Category"
                            id={`${id}-category`}
                            value={category}
                            onChange={(value) => setCategory(value)}
                            className="admin-input"
                            placeholder="Pick or type a category"
                            options={categories}
                        />
                    </div>

                    <div className="admin-field">
                        <label htmlFor={`${id}-description`}>Description <span className="admin-upload-optional">(optional)</span></label>
                        <textarea
                            id={`${id}-description`}
                            className="admin-input"
                            value={description}
                            onChange={(event) => setDescription(event.target.value)}
                            rows={3}
                        />
                    </div>

                    <div className="admin-field admin-upload-publish">
                        <label htmlFor={`${id}-date`}>Album date</label>
                        <input
                            id={`${id}-date`}
                            className="admin-input"
                            type="date"
                            value={albumDate}
                            onChange={(event) => setAlbumDate(event.target.value)}
                        />
                    </div>

                    <AudienceField
                        value={audience}
                        onChange={handleAudienceChange}
                        publishValue={publishValue}
                        onPublishValueChange={setPublishValue}
                        publishDisabled={uploading}
                        ownerEmail={ownerEmail}
                        onOwnerEmailChange={setOwnerEmail}
                        clients={clients}
                        clientsStatus={clientsStatus}
                        onRetryClients={loadClients}
                        onClientInvited={handleClientInvited}
                    />

                    <label className="admin-check">
                        <input
                            type="checkbox"
                            checked={backupToGoogleDrive}
                            onChange={(event) => setBackupToGoogleDrive(event.target.checked)}
                        />
                        Back up originals to Drive
                    </label>
                </div>

                <div className="admin-upload-media">
                    <MediaDropZone kind={type} inputRef={fileInputRef} disabled={uploading} onFiles={handleFiles} />
                    {count > 0 && (
                        <SelectedFiles heading={video ? 'Thumbnails' : 'Photos'} summary={summary}>
                            {entries.map((entry, index) => (
                                <li key={index}>
                                    {video ? (
                                        <VideoThumbnailScrubber
                                            file={entry.file}
                                            time={entry.time}
                                            disabled={uploading}
                                            onTimeChange={(value) => handleTimeChange(index, value)}
                                        />
                                    ) : (
                                        <>
                                            <span className="admin-upload-file-name">{entry.file.name}</span>
                                            <span className="admin-upload-file-meta">{index === 0 ? 'Cover · ' : ''}{formatUploadBytes(entry.file.size)}</span>
                                        </>
                                    )}
                                </li>
                            ))}
                        </SelectedFiles>
                    )}
                    {uploading && <UploadProgress progress={progress} />}
                </div>
            </div>

            <UploadError error={error} />

            <div className="admin-upload-bar">
                <p>Keep this page open while it uploads.</p>
                <button type="submit" className="admin-button is-primary" disabled={uploading}>
                    {uploading ? 'Uploading…' : 'Create album'}
                </button>
            </div>
        </form>
    )
}

// New album: photos or videos, chosen with ?type= (photos by default).
// ?client=<email> preselects "One client" with that client.
function Upload() {
    const [searchParams, setSearchParams] = useSearchParams()
    const type = searchParams.get('type') === 'video' ? 'video' : 'photo'
    const [initialClient] = useState(() => searchParams.get('client')?.trim() || '')
    const [busy, setBusy] = useState(false)
    useLeaveGuard(busy)

    function chooseType(next) {
        setSearchParams((previous) => {
            const params = new URLSearchParams(previous)
            if (next === 'video') params.set('type', 'video')
            else params.delete('type')
            return params
        }, { replace: true })
    }

    return (
        <AdminPage
            title="New album"
            className="admin-upload"
            actions={<SegmentedControl label="Album type" options={TYPES} value={type} onChange={chooseType} disabled={busy} />}
        >
            {/* Switching type keeps the fields and clears the files; the switch
                is locked while an upload runs so it cannot cancel it. */}
            <UploadForm type={type} initialClient={initialClient} onBusyChange={setBusy} />
        </AdminPage>
    )
}

export default Upload
