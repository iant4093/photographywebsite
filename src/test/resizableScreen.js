import { vi } from 'vitest'

// A screen whose width crosses one media query while the page is open.
export function resizableScreen(wideQuery) {
  let wide = false
  const listeners = new Set()
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    media: query,
    matches: query === wideQuery && wide,
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
  }))
  return {
    setWide(next) {
      wide = next
      listeners.forEach((listener) => listener())
    },
  }
}
