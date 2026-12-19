import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPasskey, getPasskeyAssertion, passkeyErrorMessage, passkeysSupported } from './passkeys'

const bytes = (...values) => new Uint8Array(values).buffer
const text = buffer => Array.from(new Uint8Array(buffer))

describe('passkeys', () => {
  let get
  let create

  beforeEach(() => {
    get = vi.fn()
    create = vi.fn()
    vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {})
    Object.defineProperty(navigator, 'credentials', { configurable: true, value: { get, create } })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete navigator.credentials
  })

  it('detects browser support', () => {
    expect(passkeysSupported()).toBe(true)
    vi.stubGlobal('PublicKeyCredential', undefined)
    expect(passkeysSupported()).toBe(false)
  })

  it('decodes request options and encodes the assertion when the browser lacks JSON helpers', async () => {
    get.mockResolvedValue({
      id: 'AQI',
      rawId: bytes(1, 2),
      type: 'public-key',
      authenticatorAttachment: 'platform',
      getClientExtensionResults: () => ({}),
      response: {
        clientDataJSON: bytes(123, 125),
        authenticatorData: bytes(255, 254),
        signature: bytes(3),
        userHandle: bytes(4, 5),
      },
    })
    const controller = new AbortController()
    const result = await getPasskeyAssertion({
      challenge: '_-8',
      rpId: 'iantruongphotography.com',
      allowCredentials: [{ type: 'public-key', id: 'AQI', transports: ['internal'] }],
      userVerification: 'required',
    }, { signal: controller.signal })

    const { publicKey, signal } = get.mock.calls[0][0]
    expect(signal).toBe(controller.signal)
    expect(text(publicKey.challenge)).toEqual([255, 239])
    expect(text(publicKey.allowCredentials[0].id)).toEqual([1, 2])
    expect(publicKey.rpId).toBe('iantruongphotography.com')
    expect(result).toEqual({
      id: 'AQI',
      rawId: 'AQI',
      type: 'public-key',
      authenticatorAttachment: 'platform',
      clientExtensionResults: {},
      response: { clientDataJSON: 'e30', authenticatorData: '__4', signature: 'Aw', userHandle: 'BAU' },
    })
  })

  it('prefers the browser’s own JSON conversion when available', async () => {
    const parsed = { challenge: bytes(9) }
    window.PublicKeyCredential.parseCreationOptionsFromJSON = vi.fn(() => parsed)
    const json = { id: 'x', type: 'public-key', response: { clientDataJSON: 'abc', attestationObject: 'def' } }
    create.mockResolvedValue({ toJSON: () => json })
    expect(await createPasskey({ challenge: 'CQ', user: { id: 'AQ' } })).toBe(json)
    expect(create).toHaveBeenCalledWith({ publicKey: parsed, signal: undefined })
  })

  it('encodes a new passkey and its transports by hand when toJSON is missing or broken', async () => {
    create.mockResolvedValue({
      id: 'Bw',
      rawId: bytes(7),
      type: 'public-key',
      toJSON: () => { throw new Error('extension proxy') },
      response: { clientDataJSON: bytes(1), attestationObject: bytes(2), getTransports: () => ['internal', 'hybrid'] },
    })
    const result = await createPasskey({
      challenge: 'AQ',
      user: { id: 'Ag', name: 'admin@example.com' },
      excludeCredentials: [{ type: 'public-key', id: 'Aw' }],
    })
    const { publicKey } = create.mock.calls[0][0]
    expect(text(publicKey.user.id)).toEqual([2])
    expect(text(publicKey.excludeCredentials[0].id)).toEqual([3])
    expect(result.response).toEqual({ clientDataJSON: 'AQ', attestationObject: 'Ag', transports: ['internal', 'hybrid'] })
    expect(result.clientExtensionResults).toEqual({})
  })

  it('treats an empty browser result as a cancelled prompt', async () => {
    get.mockResolvedValue(null)
    create.mockResolvedValue(null)
    await expect(getPasskeyAssertion({ challenge: 'AQ' })).rejects.toMatchObject({ name: 'NotAllowedError' })
    await expect(createPasskey({ challenge: 'AQ', user: { id: 'AQ' } })).rejects.toMatchObject({ name: 'NotAllowedError' })
  })

  it('explains browser errors in plain words', () => {
    expect(passkeyErrorMessage({ name: 'NotAllowedError' })).toMatch(/closed, timed out, or found no passkey/)
    expect(passkeyErrorMessage({ name: 'AbortError' }, 'setup')).toMatch(/wasn’t saved/)
    expect(passkeyErrorMessage({ name: 'InvalidStateError' }, 'setup')).toMatch(/already has a passkey/)
    expect(passkeyErrorMessage({ name: 'SecurityError' })).toMatch(/live site address/)
    expect(passkeyErrorMessage(new Error('other'))).toMatch(/didn’t work/)
    expect(passkeyErrorMessage(new Error('other'), 'setup')).toMatch(/couldn’t be created/)
  })
})
