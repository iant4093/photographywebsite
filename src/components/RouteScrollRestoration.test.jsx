import { cleanup, render } from '@testing-library/react'
import { BrowserRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const savedTop = 900

beforeEach(() => {
  vi.resetModules()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { callback(); return 1 })
  sessionStorage.setItem('ian:route-scroll:v1', JSON.stringify([['default:/album/one', { top: savedTop, left: 0 }]]))
})

afterEach(() => {
  cleanup()
  delete window.performance.getEntriesByType
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

it.each([
  ['a fresh link', null, 'navigate', 0],
  ['Reload', { idx: 0 }, 'reload', savedTop],
  ['Reload after a link inside the page', null, 'reload', savedTop],
  ['Back from another site', { idx: 0 }, 'back_forward', savedTop],
  ['a tab the phone brings back', { idx: 0 }, 'navigate', savedTop],
])('opens the right place on %s', async (_name, state, type, top) => {
  window.history.replaceState(state, '', '/album/one')
  Object.defineProperty(window.performance, 'getEntriesByType', { configurable: true, value: () => [{ type }] })
  const { default: RouteScrollRestoration } = await import('./RouteScrollRestoration')
  render(<BrowserRouter><RouteScrollRestoration /></BrowserRouter>)
  expect(window.scrollTo.mock.calls.map(([place]) => place.top)).toEqual([top])
})
