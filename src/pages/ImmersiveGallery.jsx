import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { supportsImmersiveGallery } from '../utils/museumSupport'
import { museumArrived, prepareImmersiveGallery } from '../utils/museumAhead'
import { requestMuseumAlbums } from '../utils/museumAlbums'
import './ImmersiveGallery.css'

// Opened straight from a link, before there is a page to show it on.
export function openMuseumAtOnce() {
    prepareImmersiveGallery({ sure: true })
    museumArrived()
}

let desktop = null
const loadDesktop = () => import('./ImmersiveGalleryDesktop').then(module => { desktop = module.default })

// Not a lazy component: React holds one back for up to 300 ms, so that two
// placeholders do not flash by, and this is what everybody is waiting for.
function Gallery() {
    const [state, setState] = useState(() => ({ Desktop: desktop, error: null }))
    const { Desktop, error } = state
    useEffect(() => {
        if (Desktop) return
        let left = false
        loadDesktop().then(() => { if (!left) setState({ Desktop: desktop, error: null }) }, failure => { if (!left) setState({ Desktop: null, error: failure }) })
        return () => { left = true }
    }, [Desktop])
    if (error) throw error
    return Desktop ? <Desktop /> : <GalleryLoading />
}

function GalleryLoading() {
    return (
        <div className="museum-loading" role="status">
            <span className="museum-loading-mark">IT</span>
            <p>Preparing the gallery…</p>
        </div>
    )
}

function WebGlRequired() {
    return (
        <section className="museum-device-gate" aria-labelledby="museum-device-title">
            <span className="museum-device-gate-mark">IT</span>
            <p className="museum-kicker">Immersive gallery</p>
            <h1 id="museum-device-title">This browser cannot open the gallery</h1>
            <p>
                The walk-through needs WebGL graphics support. Try an up-to-date browser or another
                device to explore the collection.
            </p>
            <Link to="/explore" state={{ restoreScroll: '/explore' }}>← Back to Explore</Link>
        </section>
    )
}

export default function ImmersiveGallery() {
    const [supported, setSupported] = useState(() => {
        const able = supportsImmersiveGallery()
        museumArrived()
        if (able) requestMuseumAlbums()
        return able
    })

    useEffect(() => {
        const pointer = window.matchMedia?.('(any-pointer: fine)')
        const update = () => setSupported(supportsImmersiveGallery())
        window.addEventListener('resize', update)
        pointer?.addEventListener?.('change', update)
        return () => {
            window.removeEventListener('resize', update)
            pointer?.removeEventListener?.('change', update)
        }
    }, [])

    if (!supported) return <WebGlRequired />
    return <Gallery />
}
