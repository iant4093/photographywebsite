import { useEffect, useMemo, useRef, useState } from 'react'
import { AdminPage, Notice, Panel, StatusDot } from '../components/admin/AdminKit'
import { useAuth } from '../context/auth'
import { completeHeroUpload, requestHeroUploadUrl, uploadFileToS3 } from '../utils/adminApi'
import { cdnUrl, heroCoverUrl, heroManifestImageUrl } from '../utils/mediaUrls'
import HeroReelManager from '../components/HeroReelManager'
import { waitForHeroPublication } from '../utils/heroPublication'
import usePublishedHero from '../hooks/usePublishedHero'
import { useLeaveGuard } from '../hooks/useLeaveGuard'

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
const MAX_BYTES = 50 * 1024 * 1024
const MIN_BYTES = 1024
const HERO_TABS = [
    { id: 'photo', label: 'Photo gallery', description: 'photography homepage', fallback: '/images/heroes/photo-1280.jpg' },
    { id: 'video', label: 'Video page', description: 'video page', fallback: '/images/heroes/video-1280.jpg' },
]

function formatMegabytes(bytes) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function validateFile(file) {
    if (!file || !ALLOWED_TYPES.has(file.type)) {
        return 'Choose a JPEG, PNG, WebP, or AVIF image.'
    }
    if (file.size < MIN_BYTES) return 'The selected image is too small.'
    if (file.size > MAX_BYTES) return 'The hero image must be 50 MB or smaller.'
    return ''
}

export default function ManageHero() {
    const { getIdToken } = useAuth()
    const [heroType, setHeroType] = useState('photo')
    const [file, setFile] = useState(null)
    const [dimensions, setDimensions] = useState(null)
    const [uploading, setUploading] = useState(false)
    const [status, setStatus] = useState('')
    const [error, setError] = useState('')
    const [success, setSuccess] = useState(false)
    const [currentFailed, setCurrentFailed] = useState(false)
    const publishedHero = usePublishedHero(heroType)
    const [confirmedHero, setConfirmedHero] = useState(null)
    const fileInputRef = useRef(null)
    const requestRef = useRef(null)
    const activeTab = HERO_TABS.find(({ id }) => id === heroType) || HERO_TABS[0]
    const manifest = confirmedHero || publishedHero
    const currentHero = manifest
        ? heroManifestImageUrl(manifest)
        : (heroType === 'video' ? cdnUrl('site/hero/video/home') : heroCoverUrl())
    // Leaving aborts the upload and the wait for it to publish.
    useLeaveGuard(uploading, 'The cover is still uploading. Leaving cancels it.')
    const previewUrl = useMemo(() => file ? URL.createObjectURL(file) : '', [file])

    useEffect(() => () => {
        if (previewUrl) URL.revokeObjectURL(previewUrl)
    }, [previewUrl])

    useEffect(() => () => requestRef.current?.abort(), [])

    function selectHeroType(nextType) {
        if (uploading || nextType === heroType) return
        setHeroType(nextType)
        setConfirmedHero(null)
        setFile(null)
        setDimensions(null)
        setStatus('')
        setError('')
        setSuccess(false)
        setCurrentFailed(false)
        if (fileInputRef.current) fileInputRef.current.value = ''
    }

    function handleFileChange(event) {
        const selected = event.target.files?.[0] || null
        setError('')
        setSuccess(false)
        setDimensions(null)
        const validationError = validateFile(selected)
        if (validationError) {
            setFile(null)
            setError(validationError)
            event.target.value = ''
            return
        }
        setFile(selected)
    }

    async function handleSubmit(event) {
        event.preventDefault()
        const validationError = validateFile(file)
        if (validationError) {
            setError(validationError)
            return
        }

        const controller = new AbortController()
        requestRef.current = controller
        setUploading(true)
        setSuccess(false)
        setError('')
        try {
            setStatus('Preparing secure upload…')
            const token = await getIdToken()
            const authorization = await requestHeroUploadUrl(token, file, { signal: controller.signal })

            setStatus('Uploading…')
            const uploadResponse = await uploadFileToS3(
                authorization.uploadUrl,
                file,
                authorization.requiredHeaders,
                { signal: controller.signal, retries: 1 },
            )
            const etag = uploadResponse.headers.get('ETag')
            if (!etag) throw new Error('The upload finished without a receipt. Try again.')

            setStatus('Processing…')
            await completeHeroUpload(token, etag, { signal: controller.signal })
            setStatus('Publishing…')
            const published = await waitForHeroPublication(heroType, etag, { signal: controller.signal })
            setConfirmedHero(published)
            setSuccess(true)
            setStatus('')
            setFile(null)
            setDimensions(null)
            setCurrentFailed(false)
            if (fileInputRef.current) fileInputRef.current.value = ''
        } catch (uploadError) {
            if (uploadError?.name !== 'AbortError') {
                setError(uploadError?.message || 'The hero cover could not be updated.')
            }
        } finally {
            if (requestRef.current === controller) requestRef.current = null
            setUploading(false)
            setStatus('')
        }
    }

    const displayedImage = previewUrl || (!currentFailed ? currentHero : '') || activeTab.fallback

    return (
        <AdminPage title="Homepage covers" actions={(
            <div className="admin-segmented hero-admin-tabs" role="tablist" aria-label="Hero page">
                {HERO_TABS.map((tab) => (
                    <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={heroType === tab.id}
                        aria-controls="hero-cover-panel"
                        disabled={uploading}
                        onClick={() => selectHeroType(tab.id)}
                    >
                        {tab.label}
                    </button>
                ))}
            </div>
        )}>
            {success && <Notice tone="ok">{activeTab.label} cover is live.</Notice>}
            {error && <Notice tone="bad">{error}</Notice>}

            {heroType === 'video' ? <HeroReelManager id="hero-cover-panel" role="tabpanel" /> : (
                <Panel title="Photo gallery cover" id="hero-cover-panel" role="tabpanel">
                    <form onSubmit={handleSubmit} className="hero-admin-stack">
                        <div className="hero-cover-preview">
                            <img
                                key={displayedImage}
                                src={displayedImage}
                                alt={previewUrl ? 'Selected hero cover preview' : `Current ${activeTab.description} hero cover`}
                                onLoad={(event) => {
                                    if (previewUrl) {
                                        setDimensions({
                                            width: event.currentTarget.naturalWidth,
                                            height: event.currentTarget.naturalHeight,
                                        })
                                    }
                                }}
                                onError={() => {
                                    if (!previewUrl && currentHero) setCurrentFailed(true)
                                }}
                            />
                        </div>

                        <div className="admin-field">
                            <label htmlFor="hero-file">New hero image</label>
                            <input
                                ref={fileInputRef}
                                id="hero-file"
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif"
                                onChange={handleFileChange}
                                disabled={uploading}
                                required
                                aria-describedby="hero-file-hint"
                                className="admin-input hero-file-input"
                            />
                            <span id="hero-file-hint" className="admin-field-hint">
                                JPEG, PNG, WebP or AVIF · max 50 MB · 2560px+ wide · Updating: {activeTab.label}
                            </span>
                        </div>
                        {file && (
                            <p className="hero-admin-meta" style={{ color: 'var(--admin-ink)' }}>
                                {file.name} · {formatMegabytes(file.size)}
                                {dimensions ? ` · ${dimensions.width} × ${dimensions.height}` : ''}
                            </p>
                        )}
                        {dimensions && dimensions.width < 2560 && (
                            <p className="hero-admin-meta"><StatusDot tone="warn">Under 2560px wide; may look soft.</StatusDot></p>
                        )}

                        {status && (
                            <p className="hero-admin-meta" role="status" aria-live="polite">
                                <StatusDot tone="info">{status}</StatusDot>
                            </p>
                        )}
                        <div className="hero-admin-actions">
                            <button type="submit" disabled={!file || uploading} className="admin-button is-primary">
                                {uploading ? 'Updating cover…' : 'Upload and change cover'}
                            </button>
                        </div>
                    </form>
                </Panel>
            )}
        </AdminPage>
    )
}
