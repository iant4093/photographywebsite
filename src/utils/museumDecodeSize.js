// The size to decode an image at. Covers are cropped to their frame's aspect
// and decoded `target` pixels wide. Prints (`fit`) keep the whole picture,
// no longer than `target` on the long side: a 4000 px original for a 1.6 m
// frame is resized as it is decoded, off the main thread, rather than drawn
// down on a canvas (or uploaded at full size) afterwards.
export function museumDecodeSize(width, height, target, { fit = false, aspect = 1 } = {}) {
    if (fit) {
        const scale = Math.min(1, target / Math.max(width, height, 1))
        return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), resized: scale < 1 }
    }
    const resizeWidth = Math.max(1, Math.round(Math.min(target, width)))
    return { width: resizeWidth, height: Math.max(1, Math.round(resizeWidth / aspect)), resized: true }
}
