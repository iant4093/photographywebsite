// The gallery's renderer, handed to the photo-room kit (which draws relief
// maps on the GPU). The gallery's canvas sets it as soon as it exists, so a
// theme that prebuilds its materials in idle time, before its room mounts,
// gets real relief maps rather than the flat fallback. Kept tiny and apart
// from the kit so the gallery does not load the kit to set it.
let renderer = null
const waiting = new Set()

export function setMuseumKitRenderer(next) {
    renderer = next
    if (!next) return
    for (const callback of waiting) callback(next)
    waiting.clear()
}

export function onMuseumKitRenderer(callback) {
    if (renderer) callback(renderer)
    else waiting.add(callback)
}
