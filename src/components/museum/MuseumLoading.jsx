import { useEffect, useState } from 'react'

// The loading screen, from the first moment until the hall is there with all that
// is in it: the page's own (ImmersiveGallery) and then the gallery's look the same,
// and the line under the title fills on from where the first one was.
let begun = 0
const STALE_MS = 15000
function filledFor() {
    const now = performance.now()
    if (!begun || now - begun > STALE_MS) begun = now
    return Math.round(now - begun)
}

export default function MuseumLoading({ leaving = false }) {
    const [filled] = useState(filledFor)
    useEffect(() => { if (leaving) begun = 0 }, [leaving])
    return (
        <div className={`museum-loading museum-loading--scene${leaving ? ' museum-loading--leaving' : ''}`} role="status" aria-live="polite">
            <span className="museum-loading-mark" aria-hidden="true">IT</span>
            <p className="museum-kicker">Preparing the virtual archive</p>
            <h1>Opening the gallery</h1>
            <span className="museum-loading-progress" aria-hidden="true"><i style={{ animationDelay: `${-filled}ms` }} /></span>
        </div>
    )
}
