import { useEffect, useState } from 'react'
import MuseumEmoteWheelFace from './MuseumEmoteWheelFace'

// Lettering over the picture is painted by the same graphics process as the
// picture. The first time there is some of a new kind (thin lines, a blur of what
// is behind, small type), that builds shaders of its own, and the gallery stood
// still for a sixth of a second as "Jump into …" came up at the first painting. So
// one of each (and the emote wheel itself: it is what comes together in one picture
// that counts, not each thing in it) is painted, too faint to be seen, as soon as the
// hall is there: while somebody still reads the start panel, or has only just set off.
const SHOWN_MS = 1500
let painted = false

export default function MuseumPromptsAhead() {
    const [shown, setShown] = useState(!painted)
    useEffect(() => {
        if (!shown) return undefined
        const timer = window.setTimeout(() => {
            painted = true
            setShown(false)
        }, SHOWN_MS)
        return () => window.clearTimeout(timer)
    }, [shown])
    if (!shown) return null
    return <>
        <div className="museum-prompt-ahead museum-prompt-ahead--blur" aria-hidden="true"><span>E</span><p>Jump into the album</p></div>
        <div className="museum-prompt-ahead" aria-hidden="true"><strong>Seated</strong><kbd>F</kbd><u>Cancel</u></div>
        <div className="museum-emote-overlay museum-emote-overlay--ahead" aria-hidden="true" inert><MuseumEmoteWheelFace selection={0} /></div>
    </>
}
