import { act, render } from '@testing-library/react'
import { Suspense } from 'react'
import { expect, it, vi } from 'vitest'
import { MUSEUM_PHOTO_THEME_COMPONENTS, museumPhotoThemeKnown, preloadMuseumPhotoTheme, wantMuseumPhotoTheme } from './museumPhotoThemeLoader'

vi.mock('./MuseumPhotoRoom.jsx', () => ({ default: () => null }))
vi.mock('./themes/ReefTheme.jsx', () => ({ default: ({ name }) => <p>{name}</p> }))
vi.mock('./themes/LairTheme.jsx', () => ({ default: ({ name }) => <p>{name}</p> }))

const { reef: Reef, lair: Lair } = MUSEUM_PHOTO_THEME_COMPONENTS
const shown = room => render(<Suspense fallback="on its way">{room}</Suspense>).container

it('shows a room whose code is here at once, with no placeholder before it', async () => {
    expect(museumPhotoThemeKnown('reef')).toBe(false)
    await wantMuseumPhotoTheme('reef')
    expect(museumPhotoThemeKnown('reef')).toBe(true)
    expect(shown(<Reef name="coral" />).textContent).toBe('coral')
})

it('waits for one that is not, and keeps the same component once it is', async () => {
    const container = shown(<Lair name="lava" />)
    expect(container.textContent).toBe('on its way')
    await act(() => preloadMuseumPhotoTheme('lair'))
    await vi.waitFor(() => expect(container.textContent).toContain('lava'))
    expect(preloadMuseumPhotoTheme('nowhere')).toBe(null)
    expect(wantMuseumPhotoTheme('nowhere')).toBe(null)
})
