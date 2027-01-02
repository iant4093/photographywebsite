import { createContext } from 'react'

// The album header swaps its layout when a phone is turned, which remakes the
// QR button. The header keeps whether its code is open.
export const AlbumQrContext = createContext(null)
