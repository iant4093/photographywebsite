import { act, render } from '@testing-library/react'
import { Suspense } from 'react'
import { expect, it, vi } from 'vitest'
import { MUSEUM_PHOTO_THEME_COMPONENTS, museumPhotoThemeKnown, museumPhotoThemeMade, preloadMuseumPhotoTheme, wantMuseumPhotoTheme } from './museumPhotoThemeLoader'

vi.mock('./MuseumPhotoRoom.jsx', () => ({ default: () => null }))
const season = vi.hoisted(() => ({ come: null, fetched: 0 }))
vi.mock('./themes/ReefTheme.jsx', () => ({ default: Object.assign(({ name }) => <p>{name}</p>,
    { ahead: () => { season.fetched += 1; return new Promise((_, fail) => { season.come = fail }) } }) }))
vi.mock('./themes/LairTheme.jsx', () => ({ default: ({ name }) => <p>{name}</p> }))
const slow = vi.hoisted(() => ({ come: null }))
vi.mock('./themes/ZenTheme.jsx', () => ({ default: Object.assign(() => null, { ahead: () => new Promise(resolve => { slow.come = resolve }) }) }))
const first = vi.hoisted(() => vi.fn())
vi.mock('./themes/roomPrebuild', async original => ({ ...await original(), preferPrebuilds: first }))

const { reef: Reef, lair: Lair } = MUSEUM_PHOTO_THEME_COMPONENTS
const shown = room => render(<Suspense fallback="on its way">{room}</Suspense>).container

it('shows a room whose code is here at once, with no placeholder before it', async () => {
    expect(museumPhotoThemeKnown('reef')).toBe(false)
    const ready = vi.fn()
    const wanted = wantMuseumPhotoTheme('reef').then(ready)
    expect(museumPhotoThemeKnown('reef')).toBe(true)
    // With what it fetches apart, for a season; without, if that never comes.
    await vi.waitFor(() => expect(season.fetched).toBe(1))
    expect(ready).not.toHaveBeenCalled()
    expect(museumPhotoThemeMade('reef')).toBe(false)
    season.come(new Error('no'))
    await wanted
    expect(museumPhotoThemeMade('reef')).toBe(true)
    await wantMuseumPhotoTheme('reef')
    expect(season.fetched).toBe(1)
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

it('puts the photograph they stand at now before one whose code was slow to come', async () => {
    first.mockClear()
    const before = wantMuseumPhotoTheme('zen')
    await vi.waitFor(() => expect(slow.come).toBeTruthy())
    await wantMuseumPhotoTheme('lair')
    slow.come()
    await before
    expect(first.mock.calls).toEqual([['lair']])
})
