// How many photos stand in the first row, so they can start loading at once.
export function firstRowPhotoCount() {
    if (window.matchMedia?.('(min-width: 1024px)').matches) return 3
    return window.matchMedia?.('(min-width: 640px)').matches ? 2 : 1
}
