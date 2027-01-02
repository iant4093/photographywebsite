import { act, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { expect, it, vi } from 'vitest'

const widget = vi.hoisted(() => ({ props: null }))
vi.mock('@marsidev/react-turnstile', () => ({
  Turnstile: (props) => {
    widget.props = props
    return <div data-testid="widget" />
  },
}))

import SecurityCheck from './SecurityCheck'

it('stays out of sight unless Cloudflare asks the visitor to click', async () => {
  const ref = createRef()
  render(<SecurityCheck ref={ref} theme="dark" action="contact" />)
  expect(widget.props.options).toEqual({ theme: 'dark', action: 'contact', appearance: 'interaction-only' })
  expect(screen.queryByRole('status')).toBeNull()
  const { scriptOptions } = widget.props

  act(() => widget.props.onBeforeInteractive())
  expect(screen.getByRole('status')).toHaveTextContent('Please complete this quick check to continue.')
  act(() => widget.props.onAfterInteractive())
  expect(screen.queryByRole('status')).toBeNull()
  // A new object here would make the widget reload its script on every render.
  expect(widget.props.scriptOptions).toBe(scriptOptions)

  act(() => widget.props.onSuccess('token'))
  const request = vi.fn().mockResolvedValue('ok')
  await act(async () => expect(await ref.current.run(request)).toBe('ok'))
  expect(request).toHaveBeenCalledWith('token')
})

it('stands over an open photo when a renewal needs a click', () => {
  const { container, unmount } = render(<SecurityCheck ref={createRef()} action="shared_album" floating />)
  expect(container).toBeEmptyDOMElement()
  act(() => widget.props.onBeforeInteractive())
  const check = screen.getByRole('status').parentElement
  expect(check.parentElement).toBe(document.body)
  expect(check).toHaveAttribute('data-above-lightbox')
  expect(check).toHaveClass('z-[1100]')
  unmount()
  expect(screen.queryByRole('status')).toBeNull()
})
