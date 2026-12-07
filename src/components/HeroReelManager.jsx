import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/auth'
import { Notice, Panel, PanelLoading, SegmentedControl, StatusDot } from './admin/AdminKit'
import { canPlayHlsNatively, isHlsUrl, loadHlsLibrary } from '../utils/hlsSource'
import { fetchHeroReelStatus, publishHeroReel, requestHeroReelDraft } from '../utils/videoHeroApi'
import './HeroReelManager.css'

export const HERO_REEL_POLL_MS = 4000
const ACTIVE = new Set(['queued', 'running'])
const REASONS = {
    not_enough_footage: 'Not enough footage. Publish more videos.',
    no_ready_videos: 'Videos still processing. Try again soon.',
    sources_changed: 'A video used in this draft is no longer public, so it was not published. Generate a new draft.',
    draft_missing: 'That draft is no longer available. Generate a new one.',
}
const GENERIC_FAILURE = 'The video could not be generated this time. Try again.'

function formatDate(value) {
    const date = value ? new Date(value) : null
    return date && !Number.isNaN(date.getTime())
        ? date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
        : ''
}

function describe(record) {
    if (!record) return ''
    const parts = []
    const cuts = record.cuts?.length || 0
    if (cuts > 1) parts.push(`${cuts} cuts`)
    if (record.duration) parts.push(`about ${Math.round(record.duration)} seconds each`)
    if (record.clipCount) parts.push(`~${record.clipCount} clips per cut from ${record.sourceCount} ${record.sourceCount === 1 ? 'video' : 'videos'}`)
    return parts.join(' · ')
}

function pickSource(cut, view) {
    const stream = cut?.streams?.[view === 'phone' ? 'portrait' : 'landscape']
    if (stream?.url) return stream.url
    const renditions = cut?.renditions || []
    const portrait = renditions.filter(item => item.height > item.width)
    const landscape = renditions.filter(item => item.width >= item.height).sort((a, b) => b.width - a.width)
    return (view === 'phone' ? (portrait[0] || landscape[0]) : (landscape[0] || portrait[0]))?.url || ''
}

// Plays an MP4 directly, or an adaptive stream natively (Safari) or via hls.js.
function PreviewVideo({ url, ...props }) {
    const ref = useRef(null)
    useEffect(() => {
        const video = ref.current
        if (!video) return undefined
        let hls = null
        let disposed = false
        if (!isHlsUrl(url) || canPlayHlsNatively(video)) {
            video.src = url
        } else {
            loadHlsLibrary().then((Hls) => {
                if (disposed || !Hls) return
                hls = new Hls({ capLevelToPlayerSize: true })
                hls.loadSource(url)
                hls.attachMedia(video)
            }).catch(() => {})
        }
        return () => {
            disposed = true
            hls?.destroy()
            video.removeAttribute('src')
            video.load()
        }
    }, [url])
    return <video ref={ref} {...props} />
}

const VIEW_OPTIONS = [{ value: 'desktop', label: 'Desktop' }, { value: 'phone', label: 'Phone' }]

function ReelPreview({ record, label }) {
    const [view, setView] = useState('desktop')
    const [cutIndex, setCutIndex] = useState(0)
    const cuts = record?.cuts || []
    const cut = cuts[Math.min(cutIndex, cuts.length - 1)]
    const source = pickSource(cut, view)
    if (!source) return null
    const phone = view === 'phone'
    const cutLabel = cuts.length > 1 ? ` cut ${Math.min(cutIndex, cuts.length - 1) + 1}` : ''
    return (
        <div className="hero-admin-stack" style={{ gap: '0.75rem' }}>
            <div className="hero-admin-actions">
                {cuts.length > 1 && (
                    <SegmentedControl
                        label={`${label} cut`}
                        options={cuts.map((_, index) => ({ value: index, label: `Cut ${index + 1}` }))}
                        value={cutIndex}
                        onChange={setCutIndex}
                    />
                )}
                <SegmentedControl label={`${label} preview size`} options={VIEW_OPTIONS} value={view} onChange={setView} />
            </div>
            <div className={`hero-reel-preview${phone ? ' is-phone' : ''}`}>
                <PreviewVideo
                    key={source}
                    url={source}
                    poster={cut.posterUrl || undefined}
                    aria-label={`${label}${cutLabel} (${phone ? 'phone' : 'desktop'} version)`}
                    muted
                    loop
                    autoPlay
                    playsInline
                    preload="metadata"
                />
            </div>
        </div>
    )
}

// Admin controls for the Video page hero: the reel rebuilds itself after new
// public videos, and can be regenerated, previewed, and published by hand.
export default function HeroReelManager(panelProps) {
    const { getIdToken } = useAuth()
    const [state, setState] = useState(null)
    const [loading, setLoading] = useState(true)
    const [sending, setSending] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const lastJobRef = useRef(null)

    const applyStatus = useCallback((next) => {
        setState(next)
        setLoading(false)
        const job = next?.job
        const previous = lastJobRef.current
        lastJobRef.current = job
        if (!job || !previous || previous.requestId !== job.requestId || !ACTIVE.has(previous.status)) return
        if (job.status === 'failed') setError(REASONS[job.reason] || GENERIC_FAILURE)
        if (job.status === 'ready') setNotice('Reels ready to preview.')
        if (job.status === 'published') setNotice('The new reels are live on the Video page.')
    }, [])
    const loadStatus = useCallback(
        async (signal) => fetchHeroReelStatus(await getIdToken(), { signal }),
        [getIdToken],
    )

    const jobActive = ACTIVE.has(state?.job?.status)

    useEffect(() => {
        const controller = new AbortController()
        loadStatus(controller.signal).then(applyStatus, (requestError) => {
            if (requestError?.name === 'AbortError') return
            setLoading(false)
            setError(requestError?.message || 'The hero video status could not be loaded.')
        })
        return () => controller.abort()
    }, [applyStatus, loadStatus])

    useEffect(() => {
        if (!jobActive) return undefined
        const controller = new AbortController()
        const timer = window.setInterval(() => {
            loadStatus(controller.signal).then(applyStatus, () => {})
        }, HERO_REEL_POLL_MS)
        return () => {
            window.clearInterval(timer)
            controller.abort()
        }
    }, [applyStatus, jobActive, loadStatus])

    async function send(action) {
        setSending(true)
        setError('')
        setNotice('')
        try {
            const token = await getIdToken()
            const response = action === 'publish'
                ? await publishHeroReel(token, state.draft.version)
                : await requestHeroReelDraft(token)
            lastJobRef.current = response.job
            setState(current => ({ ...current, job: response.job }))
        } catch (requestError) {
            setError(requestError?.message || 'The request could not be sent.')
        } finally {
            setSending(false)
        }
    }

    const { job, draft, published, auto } = state || {}
    const publishing = jobActive && job.mode === 'publish'
    const generating = jobActive && !publishing
    const draftIsNew = draft && draft.version !== published?.version

    const liveMeta = published && [formatDate(published.publishedAt) && `Published ${formatDate(published.publishedAt)}`, published.mode === 'auto' ? 'built automatically' : '', describe(published)].filter(Boolean).join(' · ')
    const draftMeta = draftIsNew && [formatDate(draft.createdAt) && `Generated ${formatDate(draft.createdAt)}`, describe(draft)].filter(Boolean).join(' · ')

    return (
        <Panel title="Video page hero reel" {...panelProps}>
            <div className="hero-admin-stack">
                <p className="hero-admin-meta">
                    5 silent reels from your public videos; one plays per visit. They rebuild daily after new uploads.
                </p>
                {error && <Notice tone="bad">{error}</Notice>}
                {notice && <Notice tone="ok">{notice}</Notice>}
            </div>

            <section aria-labelledby="hero-reel-live" className="hero-admin-stack">
                <h3 id="hero-reel-live" className="hero-admin-subhead">Live now</h3>
                {loading ? (
                    <PanelLoading label="Loading hero reel status" />
                ) : published ? (
                    <>
                        <ReelPreview record={published} label="Live hero video" />
                        <p className="hero-admin-meta">{liveMeta}</p>
                    </>
                ) : (
                    <p className="hero-admin-meta">No reel yet; Video page shows a still image.</p>
                )}
                {auto?.status === 'failed' && (
                    <p className="hero-admin-meta">
                        <StatusDot tone="warn">The last automatic rebuild did not finish: {REASONS[auto.reason] || GENERIC_FAILURE}</StatusDot>
                    </p>
                )}
            </section>

            {draftIsNew && !generating && (
                <section aria-labelledby="hero-reel-draft" className="hero-admin-stack">
                    <h3 id="hero-reel-draft" className="hero-admin-subhead">New draft</h3>
                    <ReelPreview record={draft} label="Draft hero video" />
                    <p className="hero-admin-meta">{draftMeta}</p>
                    <div className="hero-admin-actions">
                        <button
                            type="button"
                            onClick={() => send('publish')}
                            disabled={sending || jobActive}
                            className="admin-button is-primary"
                        >
                            {publishing ? 'Publishing…' : 'Publish these reels'}
                        </button>
                    </div>
                </section>
            )}

            <div className="hero-admin-stack">
                {jobActive && (
                    <p className="hero-admin-meta" role="status" aria-live="polite">
                        <StatusDot tone="info">
                            {publishing
                                ? 'Publishing the new reels…'
                                : `Generating${job?.total ? ` cut ${Math.min((job.progress || 0) + 1, job.total)} of ${job.total}` : ' new reels'} (~15–20 min). Safe to leave.`}
                        </StatusDot>
                    </p>
                )}
                <div className="hero-admin-actions">
                    <button
                        type="button"
                        onClick={() => send('generate')}
                        disabled={loading || sending || jobActive}
                        className={`admin-button${draftIsNew && !generating ? '' : ' is-primary'}`}
                    >
                        {generating ? 'Generating…' : 'Regenerate videos'}
                    </button>
                </div>
            </div>
        </Panel>
    )
}
