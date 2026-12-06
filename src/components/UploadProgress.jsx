import { formatUploadBytes, formatUploadTime } from '../utils/uploadProgress'
import './admin/upload/progress.css'

export default function UploadProgress({ progress }) {
    if (!progress) return null
    const { phase, loadedBytes, totalBytes, bytesPerSecond, remainingSeconds, completedFiles, totalFiles } = progress
    const saving = phase === 'saving'
    const transferred = loadedBytes >= totalBytes && totalBytes > 0
    const percent = saving ? 100 : Math.min(99, totalBytes > 0 ? Math.floor(loadedBytes / totalBytes * 100) : 0)
    const status = saving ? 'Saving album…'
        : transferred ? 'Finishing uploads…'
            : 'Uploading…'
    return (
        <div className="admin-progress">
            <div className="admin-progress-head">
                <span role="status">{status}</span>
                <span className="admin-progress-count">{completedFiles} / {totalFiles} files</span>
            </div>
            <div role="progressbar" aria-label="File upload progress" aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={percent} aria-valuetext={saving ? 'Files uploaded. Saving album.' : `${percent}% uploaded`}
                className="admin-progress-track">
                <div className="admin-progress-bar" style={{ width: `${percent}%` }} />
            </div>
            {saving ? null : (
                <>
                    <dl className="admin-progress-stats">
                        <div><dt>Upload speed</dt>
                            <dd>{bytesPerSecond === null ? 'Measuring…' : `${formatUploadBytes(bytesPerSecond)}/s`}</dd></div>
                        <div><dt>Time left</dt>
                            <dd>{transferred ? 'Confirming transfer…' : remainingSeconds !== null ? `About ${formatUploadTime(remainingSeconds)}`
                                : bytesPerSecond === 0 ? 'Waiting for transfer…' : 'Calculating…'}</dd></div>
                    </dl>
                    <p className="admin-progress-note">{formatUploadBytes(loadedBytes)} of {formatUploadBytes(totalBytes)} · Album saving follows upload.</p>
                </>
            )}
        </div>
    )
}
