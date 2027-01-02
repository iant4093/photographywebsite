export function isPrivateMediaSource(value) {
    try {
        const url = new URL(value, window.location.href)
        return url.origin === window.location.origin && url.pathname.startsWith('/private-media/')
    } catch {
        return false
    }
}

// A query the edge ignores, so a repeat is a new request. Only for the site's
// own private-media addresses: it would break a signed link.
export function cacheBustedSource(src, attempt) {
    return attempt > 0 ? `${src}${src.includes('?') ? '&' : '?'}r=${attempt}` : src
}
