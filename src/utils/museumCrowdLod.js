// Level of detail for visitor avatars. A phone can afford a few fully
// animated people; the rest of a crowd keeps walking but samples its
// skeleton less often and drops the motion nobody can see from across a room.
export const MUSEUM_CROWD_LOD_PROFILES = Object.freeze({
    touch: Object.freeze({ fullDetail: 3, fullDistance: 7, midDistance: 15, midInterval: 2, farInterval: 4, shadowDistance: 6 }),
    desktop: Object.freeze({ fullDetail: 6, fullDistance: 11, midDistance: 24, midInterval: 2, farInterval: 3, shadowDistance: 12 }),
})

// Skinned meshes skip three's culling because their rest-pose bounds miss
// limbs in a wheelchair, a portal stretch or an emote. Cull the whole visitor
// against one generous sphere instead: it holds a backflip's apex (3.45 m),
// the Worm lying flat and a wheelchair with room to spare.
export const MUSEUM_VISITOR_BOUNDS = Object.freeze({ centerY: 1.25, radius: 2.3 })

// Distance a visitor must cross past a threshold before it changes level,
// so someone pacing along a boundary does not flicker between them.
const HYSTERESIS = 0.9
const RANK = { full: 0, mid: 1, far: 2 }

export function museumCrowdLodProfile(touchMode) {
    return touchMode ? MUSEUM_CROWD_LOD_PROFILES.touch : MUSEUM_CROWD_LOD_PROFILES.desktop
}

// entries: [{ id, distance, inView, pinned }]. Returns id -> 'full' | 'mid' | 'far'.
// Visitors in view take the full-detail slots first, nearest first; a pinned
// visitor (an avatar preview or a portal crossing) always gets full detail.
export function planMuseumCrowdLod(entries, profile, previous = null) {
    const plan = new Map()
    const ordered = [...entries].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
        || Number(Boolean(b.inView)) - Number(Boolean(a.inView)) || a.distance - b.distance)
    let fullSlots = profile.fullDetail
    for (const entry of ordered) {
        const before = previous?.get(entry.id)
        const fullLimit = profile.fullDistance + (before === 'full' ? HYSTERESIS : 0)
        const midLimit = profile.midDistance + (before && RANK[before] <= RANK.mid ? HYSTERESIS : 0)
        let tier = entry.distance <= midLimit ? 'mid' : 'far'
        if (entry.pinned || (fullSlots > 0 && entry.distance <= fullLimit)) {
            tier = 'full'
            fullSlots -= 1
        }
        plan.set(entry.id, tier)
    }
    return plan
}

// Whether a visitor at this level samples its skeleton on this frame. Each
// visitor has its own slot so reduced updates spread across frames instead
// of all landing on the same one.
export function museumCrowdUpdateDue(tier, frame, slot, profile) {
    if (tier === 'culled') return false
    const interval = tier === 'far' ? profile.farInterval : tier === 'mid' ? profile.midInterval : 1
    return interval <= 1 || (frame + slot) % interval === 0
}

// Hair spring, breathing and weight shifts only read up close; contact blobs
// under hands and feet are a few pixels beyond the shadow distance.
export function museumCrowdDetail(tier, distance, profile) {
    const full = tier === 'full'
    return { secondary: full, contactShadows: full && distance <= profile.shadowDistance }
}

// Conservative visibility: the visitor's bounding sphere against the
// camera frustum. `frustum` is a THREE.Frustum, `sphere` a scratch THREE.Sphere.
export function museumVisitorInView(frustum, sphere, x, y, z, scale = 1) {
    sphere.center.set(x, y + MUSEUM_VISITOR_BOUNDS.centerY * scale, z)
    sphere.radius = MUSEUM_VISITOR_BOUNDS.radius * Math.max(1, scale)
    return frustum.intersectsSphere(sphere)
}
