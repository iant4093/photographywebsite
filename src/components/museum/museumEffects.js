// Effects any prop can fire, drawn by components in MuseumGalleryProps.jsx.

// Flash bursts: <MuseumFlashBursts /> draws and ages them.
export const museumFlashBursts = []
export const BURST_SECONDS = 0.55

// A flash of light at `position`, `delay` seconds from now, in `color`.
export function fireMuseumFlash(position, { delay = 0, size = 2.4, color = '#ffffff' } = {}) {
    museumFlashBursts.push({ position, size, color, age: -delay })
    while (museumFlashBursts.length > 4) museumFlashBursts.shift()
}

// Asks for a snapshot of the visitor's view: <MuseumSnapshot /> renders the
// next frame into an image and announces it with `museum-snapshot-taken`.
export function requestMuseumSnapshot() {
    window.dispatchEvent(new CustomEvent('museum-snapshot'))
}
