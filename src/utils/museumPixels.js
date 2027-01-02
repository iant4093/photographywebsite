// A photograph that is on the graphics card is not needed in the page as well,
// where it takes up as much again: a hundred megabytes in an album, and a phone
// closes a page that takes too much. Its pixels are let go of; whoever needs them
// once more (a renderer that has to start afresh) loads it again.
export function letGoOfPixels(texture) {
    const { image } = texture
    if (typeof image?.close === 'function') image.close()
    else if (typeof image?.getContext === 'function') image.width = image.height = 0
    else return false
    texture.userData.pixelsGone = true
    return true
}
