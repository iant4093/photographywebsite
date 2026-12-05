// A small status line under the exit link. It never blocks the walk-through:
// every state except a live room is already exploring alone.
export default function MuseumRoomStatus({ view }) {
    if (!view) return null
    return (
        <p className="museum-room-status" data-tone={view.tone} role="status">
            <i aria-hidden="true" />
            <span>{view.label}</span>
            {view.refresh && <button type="button" onClick={() => window.location.reload()}>Refresh</button>}
        </p>
    )
}
