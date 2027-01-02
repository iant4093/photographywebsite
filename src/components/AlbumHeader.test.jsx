import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import AlbumHeader from './AlbumHeader'
import AlbumQrCode from './AlbumQrCode'

describe('AlbumHeader', () => {
    const original = window.matchMedia
    let narrow
    let listeners

    beforeEach(() => {
        narrow = true
        listeners = new Set()
        window.matchMedia = (query) => ({
            get matches() { return query.includes('max-width: 767.98px') && narrow },
            addEventListener: (_type, listener) => listeners.add(listener),
            removeEventListener: (_type, listener) => listeners.delete(listener),
        })
    })
    afterEach(() => { window.matchMedia = original })

    const turn = (value) => act(() => {
        narrow = value
        listeners.forEach(listener => listener())
    })

    it('keeps the QR code open when the phone is turned', () => {
        const { container } = render(<AlbumHeader title={<h1>Trail</h1>} actions={
            <AlbumQrCode albumTitle="Trail" qrCodeUrl="https://media.test/qr.svg" />
        } />)
        fireEvent.click(screen.getByText('QR code'))
        expect(screen.getByRole('dialog', { name: 'QR code for Trail' })).toBeInTheDocument()

        turn(false)
        expect(container.querySelector('details')).toBeNull()
        expect(screen.getByRole('dialog', { name: 'QR code for Trail' })).toBeInTheDocument()
        turn(true)
        expect(screen.getByRole('dialog', { name: 'QR code for Trail' })).toBeInTheDocument()

        // Once closed it stays closed.
        fireEvent.click(screen.getByRole('button', { name: 'Close QR code' }))
        expect(screen.queryByRole('dialog')).toBeNull()
        turn(false)
        expect(screen.queryByRole('dialog')).toBeNull()
    })
})
