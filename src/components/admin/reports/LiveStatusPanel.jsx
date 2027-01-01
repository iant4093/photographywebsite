import { useGalleryStatus, useNow, useOnionStatus } from '../../../hooks/useLiveStatus'
import { galleryView, onionView } from '../../../utils/liveStatus'
import { Panel } from '../AdminKit'
import './LiveStatusPanel.css'

function LiveRow({ name, view, action }) {
    return (
        <li>
            <span className="admin-list-main"><span>{name}</span><small>{view.detail}</small></span>
            <span className="admin-status" aria-live="polite">
                <span className={`admin-dot is-${view.tone}${view.busy ? ' is-busy' : ''}`} aria-hidden="true" />
                {view.label}
            </span>
            {action}
        </li>
    )
}

// Up or down right now, on Overview and Site health. Words and times come from utils/liveStatus.js.
function LiveStatusPanel() {
    const tick = useNow()
    const onion = useOnionStatus()
    const gallery = useGalleryStatus()
    // A new result can be newer than the last tick.
    const now = Math.max(tick, onion.status?.heardAt ?? 0, gallery.result?.at ?? 0)
    const onionRow = onionView({ status: onion.status, link: onion.link, now })
    const galleryRow = galleryView({ result: gallery.result, checking: gallery.checking, now })

    return (
        <Panel title="Live status" flush>
            <ul className="admin-list live-status">
                <LiveRow name="Onion site" view={onionRow} action={!onionRow.waiting && (
                    <button type="button" className="admin-button is-small" onClick={onion.check} aria-label="Check the onion site now"
                        disabled={onionRow.busy || onionRow.idle}>Check now</button>
                )} />
                {onionRow.waiting?.map((server) => (
                    <li key={server.id}>
                        <span className="admin-list-main">
                            <span>{server.place || 'Unknown place'}</span>
                            <small>Let it in if this is your Oracle server</small>
                        </span>
                        <button type="button" className="admin-button is-small is-primary" onClick={() => onion.letIn(server.id)}
                            aria-label={`Let in the server at ${server.place || 'an unknown place'}`}>Let in</button>
                    </li>
                ))}
                <LiveRow name="Multiplayer gallery" view={galleryRow} action={(
                    <button type="button" className="admin-button is-small" onClick={gallery.check} aria-label="Check the multiplayer gallery now"
                        disabled={galleryRow.busy || galleryRow.idle}>Check now</button>
                )} />
            </ul>
        </Panel>
    )
}

export default LiveStatusPanel
