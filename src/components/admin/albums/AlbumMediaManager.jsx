import { useEffect, useId, useRef } from 'react'
import UploadProgress from '../../UploadProgress'
import { PanelLoading } from '../AdminKit'
import { rememberLightboxTrigger } from '../../../utils/lightboxOrigin'
import { mediaDisplayUrl, mediaId, mediaThumbnailUrl } from '../../../utils/mediaUrls'
import { managementMediaKey, photoSelectionKey } from './albumHelpers'
import { VideoThumbnailFromUrl, VideoThumbnailScrubber } from './VideoThumbnailScrubber'

const CloseIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
    </svg>
)

function MediaTile({ img, index, isVideo, editingThumb, savingFavorite, onOpen, onSetCover, onToggleFavorite, onRemove, onToggleThumb }) {
    const favorite = img.isFavorite === true
    const open = (event) => {
        rememberLightboxTrigger(event.currentTarget, 'photo', mediaId(img))
        onOpen(photoSelectionKey(img, index))
    }
    return (
        <div
            data-lightbox-item={mediaId(img)}
            tabIndex={0}
            role="group"
            aria-label={`Item ${index + 1} controls`}
            aria-description={isVideo ? undefined : 'Click the photo or press Enter to view it larger.'}
            onClick={(event) => {
                if (!isVideo && !event.target.closest('button')) open(event)
            }}
            onKeyDown={(event) => {
                if (!isVideo && event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                    event.preventDefault()
                    open(event)
                }
            }}
            className={`admin-media-tile${isVideo ? ' is-video' : ''}`}
        >
            <img
                src={mediaThumbnailUrl(img)}
                alt=""
                width={img.width}
                height={img.height}
                loading="lazy"
                decoding="async"
            />
            <button type="button" onClick={() => onSetCover(img)} title="Set as album cover" className="admin-media-action admin-media-cover">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" />
                </svg>
            </button>
            {!isVideo && (
                <button
                    type="button"
                    onClick={() => onToggleFavorite(img)}
                    title={favorite ? 'Unfavorite photo' : 'Favorite photo'}
                    aria-label={favorite ? 'Unfavorite photo' : 'Favorite photo'}
                    aria-pressed={favorite}
                    disabled={savingFavorite}
                    className="admin-media-action admin-media-favorite"
                >
                    <svg viewBox="0 0 24 24" fill={favorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 000-7.78z" />
                    </svg>
                </button>
            )}
            <button type="button" onClick={() => onRemove(img)} title="Remove" className="admin-media-action admin-media-remove">
                <CloseIcon />
            </button>
            {isVideo && (
                <>
                    <span className="admin-media-play" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                    </span>
                    <button
                        type="button"
                        onClick={onToggleThumb}
                        title="Change thumbnail"
                        aria-pressed={editingThumb}
                        className="admin-media-action admin-media-thumb"
                    >
                        Thumbnail
                    </button>
                </>
            )}
        </div>
    )
}

// "Add or remove photos/videos": upload more, set the cover, feature, remove,
// and pick video thumbnails. All state and requests live in the page.
export default function AlbumMediaManager({
    album, type, items, loading, nextCursor, loadingMore, onLoadMore, onClose,
    addFilesRef, addCount, uploading, uploadProgress, onPhotoFiles, onVideoFiles, addingVideoFiles, onVideoTimeChange, onAdd,
    savingFavorites, onOpenPhoto, onSetCover, onToggleFavorite, onRemove,
    editingThumbKey, setEditingThumbKey, editingThumbTime, setEditingThumbTime, onScrubberVideo, onScrubberRefused, updatingThumb, onSaveThumb,
}) {
    const isVideo = type === 'video'
    const noun = isVideo ? 'videos' : 'photos'
    const headingId = useId()
    const fileId = useId()
    const headingRef = useRef(null)
    useEffect(() => { headingRef.current?.focus() }, [])
    const editingItem = isVideo && editingThumbKey && items.some((item) => (item.rawKey || item.key) === editingThumbKey)
        ? items.find((item) => (item.rawKey || item.key || item.id) === editingThumbKey)
        : null

    return (
        <section className="admin-albums-panel" aria-labelledby={headingId}>
            <header className="admin-albums-panel-header">
                <h4 id={headingId} ref={headingRef} tabIndex={-1}>{isVideo ? 'Videos' : 'Photos'} in “{album.title}”</h4>
                <button type="button" aria-label="Close album media" className="admin-albums-icon-button" onClick={onClose}>
                    <CloseIcon />
                </button>
            </header>

            <div className="admin-albums-add">
                <label htmlFor={fileId} className="admin-albums-add-label">Add more {noun}</label>
                <div className="admin-albums-inline">
                    <input
                        id={fileId}
                        ref={addFilesRef}
                        type="file"
                        disabled={uploading}
                        accept={isVideo ? 'video/*' : 'image/*'}
                        multiple
                        onChange={isVideo ? onVideoFiles : onPhotoFiles}
                        className="admin-albums-file"
                    />
                    <button type="button" className="admin-button is-primary" onClick={onAdd} disabled={!addCount || uploading}>
                        {uploading ? 'Uploading…' : 'Add'}
                    </button>
                </div>
                {uploading && <UploadProgress progress={uploadProgress} />}
                {isVideo && addingVideoFiles.length > 0 && (
                    <div className="admin-albums-stack">
                        <p className="admin-albums-add-label">Thumbnails</p>
                        {addingVideoFiles.map((vf, i) => (
                            <VideoThumbnailScrubber
                                key={i}
                                file={vf.file}
                                time={vf.time}
                                disabled={uploading}
                                onTimeChange={(val) => onVideoTimeChange(i, val)}
                            />
                        ))}
                    </div>
                )}
            </div>

            {loading ? (
                <PanelLoading label={`Loading ${noun}`} block={false} />
            ) : items.length === 0 ? (
                <p className="admin-albums-muted">No items yet.</p>
            ) : (
                <>
                    <div data-lightbox-grid className="admin-media-grid">
                        {items.map((img, idx) => {
                            const imgKey = img.rawKey || img.key || img.id || `fallback-${idx}`
                            const editingThis = editingThumbKey === imgKey
                            return (
                                <MediaTile
                                    key={imgKey}
                                    img={img}
                                    index={idx}
                                    isVideo={isVideo}
                                    editingThumb={editingThis}
                                    savingFavorite={savingFavorites.has(managementMediaKey(img))}
                                    onOpen={onOpenPhoto}
                                    onSetCover={onSetCover}
                                    onToggleFavorite={onToggleFavorite}
                                    onRemove={onRemove}
                                    onToggleThumb={() => {
                                        if (editingThis) {
                                            setEditingThumbKey(null)
                                        } else {
                                            setEditingThumbKey(imgKey)
                                            setEditingThumbTime(0)
                                        }
                                    }}
                                />
                            )
                        })}
                    </div>

                    {nextCursor && (
                        <div className="admin-albums-center">
                            <button type="button" className="admin-button" onClick={onLoadMore} disabled={loadingMore}>
                                {loadingMore ? 'Loading more…' : `Load more ${noun}`}
                            </button>
                        </div>
                    )}

                    {editingItem && (
                        <div className="admin-albums-add">
                            <div className="admin-albums-panel-header is-inner">
                                <p className="admin-albums-add-label">Change thumbnail</p>
                                <button type="button" aria-label="Close thumbnail editor" className="admin-albums-icon-button" onClick={() => setEditingThumbKey(null)}>
                                    <CloseIcon />
                                </button>
                            </div>
                            <VideoThumbnailFromUrl
                                key={editingThumbKey}
                                videoUrl={mediaDisplayUrl(editingItem)}
                                time={editingThumbTime}
                                onTimeChange={setEditingThumbTime}
                                onVideoRef={onScrubberVideo}
                                onRefused={onScrubberRefused}
                            />
                            <div className="admin-albums-actions">
                                <button type="button" className="admin-button is-primary" onClick={() => onSaveThumb(editingItem)} disabled={updatingThumb}>
                                    {updatingThumb ? 'Saving…' : 'Save thumbnail'}
                                </button>
                                <button type="button" className="admin-button" onClick={() => setEditingThumbKey(null)}>Cancel</button>
                            </div>
                        </div>
                    )}
                </>
            )}
        </section>
    )
}
