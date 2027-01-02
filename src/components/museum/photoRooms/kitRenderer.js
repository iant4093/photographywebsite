// The gallery's renderer, handed to the photo-room kit (which draws relief
// maps on the GPU). The gallery's canvas sets it as soon as it exists, so a
// theme that prebuilds its materials in idle time, before its room mounts,
// gets real relief maps rather than the flat fallback. Kept tiny and apart
// from the kit so the gallery does not load the kit to set it.
let renderer = null
const wanting = new Set()

// (Every renderer, not only the first: a gallery that was left and entered again, or
// whose graphics side was lost, has another. None: the gallery was left.)
export function setMuseumKitRenderer(next) {
    renderer = next
    for (const callback of wanting) callback(next)
}

export function onMuseumKitRenderer(callback) {
    wanting.add(callback)
    if (renderer) callback(renderer)
}
