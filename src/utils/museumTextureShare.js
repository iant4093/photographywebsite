// Three.js bumps the shared image's version on every Texture.clone(), so the
// next frame that draws any clone re-uploads the full image and rebuilds its
// mipmaps. Museum surfaces clone the same few material images per wall, floor
// and album bay only to vary repeat/offset, which turned every room or album
// bay mount into a burst of redundant uploads. Keep the image version: the
// renderer still uploads it once per sampler configuration it has not seen.
export function shareTextureImage(texture) {
    const version = texture.source.version
    const view = texture.clone()
    view.source.version = version
    return view
}
