import { onTestFinished } from 'vitest'

// A screen whose width crosses one media query while the page is open.
export function resizableScreen(wideQuery) {
  let wide = false
  const listeners = new Set()
  const original = window.matchMedia
  window.matchMedia = (query) => ({
    media: query,
    matches: query === wideQuery && wide,
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
  })
  onTestFinished(() => { window.matchMedia = original })
  return {
    setWide(next) {
      wide = next
      listeners.forEach((listener) => listener())
    },
  }
}
