// Effects any prop can fire, drawn by components in MuseumGalleryProps.jsx.

// Flash bursts: <MuseumFlashBursts /> draws and ages them.
export const museumFlashBursts = []
export const BURST_SECONDS = 0.55

// A flash of light at `position`, `delay` seconds from now, in `color`.
export function fireMuseumFlash(position, { delay = 0, size = 2.4, color = '#ffffff' } = {}) {
    museumFlashBursts.push({ position, size, color, age: -delay })
    while (museumFlashBursts.length > 4) museumFlashBursts.shift()
}

// A camera flash going off in the visitor's own face: the page whites out
// the screen for a moment (see .museum-camera-flash).
export function flashMuseumScreen() {
    window.dispatchEvent(new CustomEvent('museum-camera-flash'))
}
