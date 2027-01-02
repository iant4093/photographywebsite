import { useEffect } from 'react'
import { useLocation } from 'react-router'

// Names the tab after the open album, in the same words the server uses.
// The address is a dependency because changing it resets the name.
export default function AlbumTitle({ album }) {
    const { pathname } = useLocation()
    const title = album.title || 'Untitled Album'
    useEffect(() => {
        document.title = `${title} — Ian Truong Photography`
    }, [title, pathname])
    return null
}
