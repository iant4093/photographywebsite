// Pixel size from the first bytes of a JPEG, WebP, PNG or AVIF file, so a
// cover can be decoded, cropped and resized in one off-thread
// createImageBitmap call. Returns null when the size is unknown or the file
// asks to be rotated (EXIF orientation 5-8, AVIF irot), where width and height
// as decoded would not match the header.
export function imageHeaderSize(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const text = (at, length) => String.fromCharCode(...bytes.subarray(at, at + length))
    try {
        if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpegSize(bytes, view)
        if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') return webpSize(bytes, view, text)
        if (bytes[0] === 0x89 && text(1, 3) === 'PNG') return valid(view.getUint32(16), view.getUint32(20))
        if (text(4, 4) === 'ftyp' && /avi[fs]/.test(text(8, 32))) return avifSize(bytes, view, text)
    } catch {
        // A truncated or unusual header: decode the slow way.
    }
    return null
}

function valid(width, height) {
    return width > 0 && height > 0 && width < 65536 && height < 65536 ? { width, height } : null
}

function jpegSize(bytes, view) {
    let at = 2
    let rotated = false
    while (at + 9 < bytes.length) {
        if (bytes[at] !== 0xff) return null
        const marker = bytes[at + 1]
        const length = view.getUint16(at + 2)
        if (marker === 0xe1 && exifRotates(bytes, view, at + 4, length - 2)) rotated = true
        // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC).
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
            return rotated ? null : valid(view.getUint16(at + 7), view.getUint16(at + 5))
        }
        at += 2 + length
    }
    return null
}

function exifRotates(bytes, view, start, length) {
    if (String.fromCharCode(...bytes.subarray(start, start + 4)) !== 'Exif') return false
    const tiff = start + 6
    const little = bytes[tiff] === 0x49
    const u16 = at => view.getUint16(at, little)
    const u32 = at => view.getUint32(at, little)
    const directory = tiff + u32(tiff + 4)
    if (directory + 2 > start + length) return false
    const entries = u16(directory)
    for (let entry = 0; entry < entries; entry += 1) {
        const at = directory + 2 + entry * 12
        if (at + 12 > start + length) return false
        if (u16(at) === 0x0112) return u16(at + 8) >= 5
    }
    return false
}

function webpSize(bytes, view, text) {
    const chunk = text(12, 4)
    if (chunk === 'VP8X') {
        return valid(1 + (bytes[24] | bytes[25] << 8 | bytes[26] << 16), 1 + (bytes[27] | bytes[28] << 8 | bytes[29] << 16))
    }
    if (chunk === 'VP8L') {
        const bits = view.getUint32(21, true)
        return valid((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1)
    }
    if (chunk === 'VP8 ') return valid(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff)
    return null
}

function avifSize(bytes, view, text) {
    let size = null
    for (let at = 8; at + 20 < bytes.length; at += 1) {
        const type = text(at, 4)
        // Image data follows the metadata: stop before reading it as boxes.
        if (type === 'mdat') break
        if (bytes[at] !== 0x69) continue // every box we look for starts with "i"
        if (type === 'irot' || type === 'imir') return null
        if (type === 'ispe' && !size) size = valid(view.getUint32(at + 8), view.getUint32(at + 12))
    }
    return size
}
