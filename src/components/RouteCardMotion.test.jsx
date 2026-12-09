import { act, fireEvent, render } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RouteCardMotion from './RouteCardMotion'

function page(name, to) {
  return <div><h1>{name}</h1><Link to={to}>next</Link></div>
}

function app(start) {
  return render(
    <MemoryRouter initialEntries={[start]}>
      <RouteCardMotion />
      <main id="main-content">
        <Routes>
          <Route path="/admin" element={<div data-route-main>{page('Overview', '/admin/costs')}</div>} />
          <Route path="/admin/costs" element={<div data-route-main>{page('Costs', '/admin')}</div>} />
          <Route path="/" element={page('Home', '/videos')} />
          <Route path="/videos" element={page('Videos', '/')} />
        </Routes>
      </main>
    </MemoryRouter>,
  )
}

describe('route transitions', () => {
  let animate
  beforeEach(() => {
    animate = vi.fn(() => ({ cancel: vi.fn(), finished: Promise.resolve(), onfinish: null, addEventListener: vi.fn() }))
    Element.prototype.animate = animate
    vi.spyOn(window, 'matchMedia').mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => { callback(0); return 1 })
  })
  afterEach(() => {
    delete Element.prototype.animate
    vi.restoreAllMocks()
  })

  it('switches between admin pages without fading them', () => {
    const view = app('/admin')
    act(() => { fireEvent.click(view.getByRole('link', { name: 'next' })) })
    expect(view.getByRole('heading', { name: 'Costs' })).toBeInTheDocument()
    act(() => { fireEvent.click(view.getByRole('link', { name: 'next' })) })
    expect(view.getByRole('heading', { name: 'Overview' })).toBeInTheDocument()
    expect(animate).not.toHaveBeenCalled()
  })

  it('still fades public page changes', () => {
    const view = app('/')
    act(() => { fireEvent.click(view.getByRole('link', { name: 'next' })) })
    expect(view.getByRole('heading', { name: 'Videos' })).toBeInTheDocument()
    expect(animate).toHaveBeenCalled()
  })
})
