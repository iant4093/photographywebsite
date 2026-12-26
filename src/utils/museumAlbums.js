import { fetchAllAlbums } from './api'

// The gallery's list of albums. Asked for as the page opens, beside the
// gallery's own code instead of after it: when the copy near the visitor has
// run out, the server takes a second or more over a new one.

const ask = options => fetchAllAlbums({ type: 'photo', limit: 100 }, options)
const FRESH_MS = 30_000
let early = null

export function requestMuseumAlbums() {
    if (early && Date.now() - early.at < FRESH_MS) return
    early = { at: Date.now(), albums: ask() }
    // Whoever takes it hears of a failure; until then it is nobody's.
    early.albums.catch(() => {})
}

// The list asked for early, once; from then on (a retry, a later visit) a new one.
export function museumAlbums(options) {
    const first = early
    early = null
    return first && Date.now() - first.at < FRESH_MS ? first.albums : ask(options)
}
