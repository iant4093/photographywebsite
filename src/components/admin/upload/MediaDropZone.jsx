import { useEffect, useId, useMemo, useRef, useState } from 'react'

const COPY = {
    photo: { title: 'Drop photos here', hint: 'Any image format. Add as many as you like.', accept: 'image/*', prefix: 'image/' },
    video: { title: 'Drop videos here', hint: 'H.264 MP4 works best. You can pick thumbnails after.', accept: 'video/*', prefix: 'video/' },
}

// Drop target plus the native file input (kept required so the browser blocks
// an empty submit). Dropped files are copied into the input for that reason.
export default function MediaDropZone({ kind, inputRef, disabled, onFiles }) {
    const id = useId()
    const copy = COPY[kind]
    const [dragging, setDragging] = useState(false)

    function accepts(event) {
        if (disabled || !event.dataTransfer?.types?.includes('Files')) return false
        event.preventDefault()
        return true
    }

    function handleDrop(event) {
        if (!accepts(event)) return
        setDragging(false)
        // Files with no reported type (some HEIC/RAW) are let through, as the picker would.
        const dropped = Array.from(event.dataTransfer.files).filter(file => !file.type || file.type.startsWith(copy.prefix))
        if (!dropped.length) return
        try {
            const transfer = new DataTransfer()
            dropped.forEach(file => transfer.items.add(file))
            if (inputRef.current) inputRef.current.files = transfer.files
        } catch {
            // Older browsers cannot assign files; the selection still uploads.
        }
        onFiles(dropped)
    }

    return (
        <div
            className="admin-upload-drop"
            data-dragging={dragging || undefined}
            onDragEnter={(event) => { if (accepts(event)) setDragging(true) }}
            onDragOver={(event) => { if (accepts(event)) event.dataTransfer.dropEffect = 'copy' }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) }}
            onDrop={handleDrop}
        >
            <p className="admin-upload-drop-title">{copy.title}</p>
            <p id={`${id}-hint`} className="admin-upload-drop-hint">{copy.hint}</p>
            <input
                ref={inputRef}
                id={`${id}-files`}
                className="admin-sr-only admin-upload-file"
                type="file"
                disabled={disabled}
                accept={copy.accept}
                multiple
                required
                aria-describedby={`${id}-hint`}
                onChange={(event) => onFiles(Array.from(event.target.files))}
            />
            <label htmlFor={`${id}-files`} className="admin-button">Choose files</label>
        </div>
    )
}

export function SelectedFiles({ heading, summary, children }) {
    return (
        <section className="admin-upload-files" aria-label={heading}>
            <header>
                <h2>{heading}</h2>
                {summary && <p>{summary}</p>}
            </header>
            <ul>{children}</ul>
        </section>
    )
}

// Picks the poster frame for one video, in whole seconds. The time is read when
// the upload starts, so the slider is locked from then on.
export function VideoThumbnailScrubber({ file, time, onTimeChange, disabled = false }) {
    const videoRef = useRef(null)
    const [duration, setDuration] = useState(0)
    const url = useMemo(() => URL.createObjectURL(file), [file])

    useEffect(() => {
        return () => URL.revokeObjectURL(url)
    }, [url])

    const handleLoadedMetadata = () => {
        if (videoRef.current) {
            setDuration(videoRef.current.duration)
            videoRef.current.currentTime = time
        }
    }

    const handleChange = (event) => {
        const newTime = parseInt(event.target.value, 10)
        onTimeChange(newTime)
        if (videoRef.current) {
            videoRef.current.currentTime = newTime
        }
    }

    return (
        <div className="admin-upload-thumb">
            <div className="admin-upload-thumb-frame">
                {url && (
                    <video ref={videoRef} src={url} onLoadedMetadata={handleLoadedMetadata} muted playsInline aria-hidden="true" />
                )}
            </div>
            <div className="admin-upload-thumb-body">
                <span className="admin-upload-file-name">{file.name}</span>
                <div className="admin-upload-thumb-range">
                    <span>{time}s</span>
                    <input
                        type="range"
                        min="0"
                        max={duration ? Math.floor(duration) : 100}
                        step="1"
                        value={time}
                        onChange={handleChange}
                        disabled={disabled}
                        aria-label={`Thumbnail time for ${file.name}`}
                        aria-valuetext={`${time} seconds`}
                    />
                    <span>{Math.floor(duration)}s</span>
                </div>
            </div>
        </div>
    )
}
