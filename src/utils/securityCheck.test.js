import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createSecurityCheck,
  SECURITY_CHECK_SCRIPT_ID,
  SECURITY_CHECK_TOKEN_MAX_AGE_MS,
  SECURITY_CHECK_WAIT_MS,
  SecurityCheckError,
} from './securityCheck'

describe('security check controller', () => {
  let widget
  let restartWidget
  let onPrompt
  let check

  beforeEach(() => {
    vi.useFakeTimers()
    widget = { reset: vi.fn() }
    restartWidget = vi.fn()
    onPrompt = vi.fn()
    check = createSecurityCheck({ restartWidget, onPrompt })
    check.attachWidget(widget)
  })
  afterEach(() => vi.useRealTimers())

  it('hands each request its own token and prepares the next one', async () => {
    const request = vi.fn(async token => `sent ${token}`)
    const first = check.run(request)
    expect(request).not.toHaveBeenCalled()
    check.handlers.onSuccess('one')
    await expect(first).resolves.toBe('sent one')
    expect(widget.reset).toHaveBeenCalledOnce()

    const second = check.run(async () => { throw new Error('refused') })
    check.handlers.onSuccess('two')
    await expect(second).rejects.toThrow('refused')
    expect(widget.reset).toHaveBeenCalledTimes(2)
  })

  it('keeps a token that was only checked, but not an expired or old one', async () => {
    check.handlers.onSuccess('one')
    await expect(check.ready()).resolves.toBe('one')
    await expect(check.ready()).resolves.toBe('one')
    vi.setSystemTime(Date.now() + SECURITY_CHECK_TOKEN_MAX_AGE_MS)
    const renewed = check.ready()
    check.handlers.onSuccess('two')
    await expect(renewed).resolves.toBe('two')
    check.handlers.onExpire()
    const afterExpiry = check.ready()
    check.handlers.onSuccess('three')
    await expect(afterExpiry).resolves.toBe('three')
  })

  it('gives up after a wait, then restarts the widget for the next try', async () => {
    const failed = expect(check.ready()).rejects.toBeInstanceOf(SecurityCheckError)
    await vi.advanceTimersByTimeAsync(SECURITY_CHECK_WAIT_MS)
    await failed
    expect(restartWidget).not.toHaveBeenCalled()
    const retry = check.ready()
    expect(restartWidget).toHaveBeenCalledOnce()
    check.handlers.onSuccess('late')
    await expect(retry).resolves.toBe('late')
  })

  it('still gives up when the widget keeps retrying and failing', async () => {
    const failed = expect(check.ready()).rejects.toBeInstanceOf(SecurityCheckError)
    check.handlers.onError()
    await vi.advanceTimersByTimeAsync(SECURITY_CHECK_WAIT_MS * 0.7)
    check.handlers.onError()
    await vi.advanceTimersByTimeAsync(SECURITY_CHECK_WAIT_MS * 0.3)
    await failed
  })

  it('does not time out while the visitor is being asked to click', async () => {
    const waiting = check.ready()
    check.handlers.onBeforeInteractive()
    expect(onPrompt).toHaveBeenLastCalledWith('needed')
    await vi.advanceTimersByTimeAsync(SECURITY_CHECK_WAIT_MS * 5)
    check.handlers.onAfterInteractive()
    expect(onPrompt).toHaveBeenLastCalledWith('done')
    check.handlers.onSuccess('clicked')
    await expect(waiting).resolves.toBe('clicked')

    check.handlers.onExpire()
    check.handlers.onBeforeInteractive()
    const failed = expect(check.ready()).rejects.toBeInstanceOf(SecurityCheckError)
    check.handlers.onError()
    await vi.advanceTimersByTimeAsync(SECURITY_CHECK_WAIT_MS)
    await failed
  })

  it('fails at once when the script is blocked and lets it load again', async () => {
    const script = document.createElement('script')
    script.id = SECURITY_CHECK_SCRIPT_ID
    document.head.append(script)
    const failed = expect(check.ready()).rejects.toThrow(/couldn’t load/)
    check.onScriptError()
    await failed
    expect(document.getElementById(SECURITY_CHECK_SCRIPT_ID)).toBeNull()
  })

  it('stops waiting when the caller aborts or the page closes', async () => {
    const controller = new AbortController()
    const aborted = expect(check.ready(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    controller.abort()
    await aborted
    await expect(check.ready(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    const closed = expect(check.ready()).rejects.toMatchObject({ name: 'AbortError' })
    check.dispose()
    await closed
  })
})
