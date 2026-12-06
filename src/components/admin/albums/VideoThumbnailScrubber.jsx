import { useEffect, useId, useMemo, useRef, useState } from 'react'

function ScrubberFrame({ label, videoProps, time, duration, onChange }) {
    const id = useId()
    return (
        <div className="admin-albums-scrubber">
            <div className="admin-albums-scrubber-frame">
                <video {...videoProps} muted playsInline />
            </div>
            <div className="admin-albums-scrubber-body">
                <label htmlFor={id} className="admin-albums-scrubber-name">{label}</label>
                <div className="admin-albums-scrubber-range">
                    <span>{time}s</span>
                    <input
                        id={id}
                        type="range"
                        min="0"
                        max={duration ? Math.floor(duration) : 100}
                        step="1"
                        value={time}
                        onChange={onChange}
                        aria-valuetext={`${time} seconds`}
                    />
                    <span>{Math.floor(duration)}s</span>
                </div>
            </div>
        </div>
    )
}

// Picks a thumbnail time for a video that is about to be uploaded.
export function VideoThumbnailScrubber({ file, time, onTimeChange }) {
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

    const handleChange = (e) => {
        const newTime = parseInt(e.target.value, 10)
        onTimeChange(newTime)
        if (videoRef.current) {
            videoRef.current.currentTime = newTime
        }
    }

    return (
        <ScrubberFrame
            label={file.name}
            videoProps={url ? { ref: videoRef, src: url, onLoadedMetadata: handleLoadedMetadata } : {}}
            time={time}
            duration={duration}
            onChange={handleChange}
        />
    )
}

// Scrubber for an already-uploaded video identified by URL (thumbnail re-generation).
export function VideoThumbnailFromUrl({ videoUrl, time, onTimeChange, onVideoRef }) {
    const videoRef = useRef(null)
    const [duration, setDuration] = useState(0)

    const setRef = (el) => {
        videoRef.current = el
        if (onVideoRef) onVideoRef(el)
    }

    const handleLoadedMetadata = () => {
        if (videoRef.current) {
            setDuration(videoRef.current.duration)
            videoRef.current.currentTime = time
        }
    }

    const handleChange = (e) => {
        const newTime = parseInt(e.target.value, 10)
        onTimeChange(newTime)
        if (videoRef.current) {
            videoRef.current.currentTime = newTime
        }
    }

    return (
        <ScrubberFrame
            label={videoUrl.split('/').pop()}
            videoProps={{
                ref: setRef,
                src: videoUrl,
                onLoadedMetadata: handleLoadedMetadata,
                onError: (e) => console.error('VideoThumbnailFromUrl load error:', e.target.error),
                crossOrigin: 'anonymous',
            }}
            time={time}
            duration={duration}
            onChange={handleChange}
        />
    )
}
