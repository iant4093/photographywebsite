import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeEmail, prefersPasskey, rememberLoginMethod } from './loginMethodHint'

describe('loginMethodHint', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.unstubAllGlobals())

  it('normalizes emails', () => {
    expect(normalizeEmail('  Admin@Example.COM ')).toBe('admin@example.com')
    expect(normalizeEmail(null)).toBe('')
  })

  it('remembers a passkey per email as a hash and forgets it after a password sign-in', async () => {
    expect(await prefersPasskey('admin@example.com')).toBe(false)
    await rememberLoginMethod('Admin@Example.com', 'passkey')
    const stored = localStorage.getItem('itp.login.passkeyEmail')
    expect(stored).toMatch(/^[0-9a-f]{64}$/)
    expect(await prefersPasskey(' admin@example.com')).toBe(true)
    expect(await prefersPasskey('other@example.com')).toBe(false)

    await rememberLoginMethod('other@example.com', 'password')
    expect(localStorage.getItem('itp.login.passkeyEmail')).toBe(stored)
    await rememberLoginMethod('admin@example.com', 'password')
    expect(localStorage.getItem('itp.login.passkeyEmail')).toBeNull()
  })

  it('never fails sign-in when storage or hashing is unavailable', async () => {
    vi.stubGlobal('crypto', {})
    await rememberLoginMethod('admin@example.com', 'passkey')
    expect(localStorage.getItem('itp.login.passkeyEmail')).toBeNull()
    localStorage.setItem('itp.login.passkeyEmail', 'stale')
    expect(await prefersPasskey('admin@example.com')).toBe(false)

    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked') }, setItem() { throw new Error('blocked') } })
    await expect(rememberLoginMethod('admin@example.com', 'passkey')).resolves.toBeUndefined()
    await expect(prefersPasskey('admin@example.com')).resolves.toBe(false)
  })
})
