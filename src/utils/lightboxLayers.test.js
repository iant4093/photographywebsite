import { expect, it } from 'vitest'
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
