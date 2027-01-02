import { expect, it, vi } from 'vitest'
import { registerLightboxLayer } from './lightboxLayers'

it('leaves a security check usable over an open photo', () => {
    document.body.innerHTML = '<main></main><div data-above-lightbox="true"></div><div role="dialog"></div>'
    const [page, check, dialog] = document.body.children
    const release = registerLightboxLayer(dialog)
    expect(page).toHaveAttribute('inert')
    expect(check).not.toHaveAttribute('inert')
    expect(check).not.toHaveAttribute('aria-hidden')
    release()
    expect(page).not.toHaveAttribute('inert')
    document.body.innerHTML = ''
})

it('returns to the photo when the phone was turned, and to the same offset otherwise', () => {
    document.body.innerHTML = '<main><button></button></main><div role="dialog"></div>'
    const trigger = document.querySelector('button')
    const dialog = document.querySelector('[role="dialog"]')
    const width = window.innerWidth
    trigger.scrollIntoView = vi.fn()
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const open = () => { trigger.focus(); window.scrollY = 2000; return registerLightboxLayer(dialog) }

    let close = open()
    window.scrollY = 0
    close()
    expect(scrollTo).toHaveBeenCalledWith({ left: 0, top: 2000, behavior: 'instant' })
    expect(trigger.scrollIntoView).not.toHaveBeenCalled()

    scrollTo.mockClear()
    close = open()
    window.innerWidth = width / 2
    close()
    expect(trigger.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'instant' })
    expect(scrollTo).not.toHaveBeenCalled()

    window.innerWidth = width
    window.scrollY = 0
    scrollTo.mockRestore()
    document.body.innerHTML = ''
})
