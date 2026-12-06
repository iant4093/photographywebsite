import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import AdminToasts from './AdminToasts'
import { useAdminToasts } from '../hooks/useAdminToasts'
function Harness() {
    const { toasts, notify, dismiss } = useAdminToasts()
    return <div style={{ transform: 'translateY(1px)' }}><button onClick={() => notify('Saved')}>Save</button><button onClick={() => notify('Failed', 'error')}>Fail</button><AdminToasts toasts={toasts} dismiss={dismiss} /></div>
}
afterEach(() => vi.useRealTimers())
it('portals outside the page and keeps newer successes for their own duration', () => {
    vi.useFakeTimers()
    const { container } = render(<Harness />)
    fireEvent.click(screen.getByText('Save'))
    expect(container.querySelector('[aria-label="Notifications"]')).toBeNull()
    expect(screen.getByLabelText('Notifications').className).toContain('fixed')
    act(() => vi.advanceTimersByTime(3000))
    fireEvent.click(screen.getByText('Save'))
    act(() => vi.advanceTimersByTime(1100))
    expect(screen.getAllByRole('status')).toHaveLength(1)
    act(() => vi.advanceTimersByTime(3000))
    expect(screen.queryByRole('status')).toBeNull()
})
it('keeps errors until dismissed and pauses successes while focused', () => {
    vi.useFakeTimers()
    render(<Harness />)
    fireEvent.click(screen.getByText('Fail'))
    act(() => vi.advanceTimersByTime(10000))
    expect(screen.getByRole('alert')).toHaveTextContent('Failed')
    fireEvent.click(screen.getByLabelText('Dismiss notification'))
    fireEvent.click(screen.getByText('Save'))
    fireEvent.focus(screen.getByLabelText('Dismiss notification'))
    act(() => vi.advanceTimersByTime(10000))
    expect(screen.getByRole('status')).toBeInTheDocument()
})
function ActionHarness({ onUndo }) {
    const { toasts, notify, dismiss } = useAdminToasts()
    return <div>
        <button onClick={() => notify('Moved to Recently deleted.', 'success', { action: { label: 'Undo', onClick: onUndo } })}>Move</button>
        <button onClick={() => notify('Quick', 'success', { duration: 1000 })}>Quick</button>
        <AdminToasts toasts={toasts} dismiss={dismiss} />
    </div>
}
it('keeps action toasts for about 8 seconds, pauses on hover, and runs the action once', () => {
    vi.useFakeTimers()
    const onUndo = vi.fn()
    render(<ActionHarness onUndo={onUndo} />)
    fireEvent.click(screen.getByText('Move'))
    act(() => vi.advanceTimersByTime(5000))
    expect(screen.getByRole('status')).toHaveTextContent('Moved to Recently deleted.')
    fireEvent.mouseEnter(screen.getByRole('status'))
    act(() => vi.advanceTimersByTime(20000))
    expect(screen.getByRole('status')).toBeInTheDocument()
    fireEvent.mouseLeave(screen.getByRole('status'))
    act(() => vi.advanceTimersByTime(7900))
    expect(screen.getByRole('status')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(onUndo).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.click(screen.getByText('Move'))
    act(() => vi.advanceTimersByTime(8000))
    expect(screen.queryByRole('status')).toBeNull()
})
it('honors a custom duration', () => {
    vi.useFakeTimers()
    render(<ActionHarness onUndo={vi.fn()} />)
    fireEvent.click(screen.getByText('Quick'))
    act(() => vi.advanceTimersByTime(900))
    expect(screen.getByRole('status')).toHaveTextContent('Quick')
    act(() => vi.advanceTimersByTime(200))
    expect(screen.queryByRole('status')).toBeNull()
})
