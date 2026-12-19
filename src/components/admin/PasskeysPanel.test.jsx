import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  loadAdminPasskeys: vi.fn(),
  beginAdminPasskeySetup: vi.fn(),
  completeAdminPasskeySetup: vi.fn(),
  enableAdminPasskeySignIn: vi.fn(),
  removeAdminPasskey: vi.fn(),
}))
const passkeys = vi.hoisted(() => ({
  passkeysSupported: vi.fn(() => true),
  createPasskey: vi.fn(),
  passkeyErrorMessage: vi.fn(() => 'The passkey wasn’t saved.'),
}))

vi.mock('../../context/auth', () => ({ useAuth: () => auth }))
vi.mock('../../utils/passkeys', () => passkeys)

import PasskeysPanel from './PasskeysPanel'

const macbook = { id: 'cred-1', name: 'iCloud Keychain', createdAt: new Date('2026-12-18T12:00:00Z'), attachment: 'platform' }
const yubikey = { id: 'cred-2', name: 'YubiKey', createdAt: null, attachment: 'cross-platform' }

describe('PasskeysPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    passkeys.passkeysSupported.mockReturnValue(true)
    auth.loadAdminPasskeys.mockResolvedValue({ passkeys: [], totpEnabled: true, passkeySignInEnabled: false })
    auth.beginAdminPasskeySetup.mockResolvedValue({ challenge: 'create' })
    passkeys.createPasskey.mockResolvedValue({ id: 'new', type: 'public-key' })
    auth.completeAdminPasskeySetup.mockResolvedValue(undefined)
    auth.enableAdminPasskeySignIn.mockResolvedValue(undefined)
    auth.removeAdminPasskey.mockResolvedValue(undefined)
  })

  it('adds a passkey and shows it in the list', async () => {
    auth.loadAdminPasskeys
      .mockResolvedValueOnce({ passkeys: [], totpEnabled: true, passkeySignInEnabled: false })
      .mockResolvedValueOnce({ passkeys: [macbook], totpEnabled: true, passkeySignInEnabled: true })
    render(<PasskeysPanel />)
    expect(await screen.findByText('None yet')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }))
    expect(await screen.findByText(/Passkey added/)).toBeInTheDocument()
    expect(passkeys.createPasskey).toHaveBeenCalledWith({ challenge: 'create' })
    expect(auth.completeAdminPasskeySetup).toHaveBeenCalledWith({ id: 'new', type: 'public-key' })
    expect(screen.getByText('iCloud Keychain')).toBeInTheDocument()
    expect(screen.getByText('1 saved')).toBeInTheDocument()
    expect(screen.queryByText(/Passkey sign-in is off/)).not.toBeInTheDocument()
  })

  it('reopens the device prompt with the same options after it was closed', async () => {
    passkeys.createPasskey.mockRejectedValueOnce(Object.assign(new Error('closed'), { name: 'NotAllowedError' }))
    render(<PasskeysPanel />)
    await screen.findByText('None yet')
    fireEvent.click(screen.getByRole('button', { name: 'Add a passkey' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The passkey wasn’t saved.')
    fireEvent.click(screen.getByRole('button', { name: 'Try adding the passkey again' }))
    await waitFor(() => expect(auth.completeAdminPasskeySetup).toHaveBeenCalledTimes(1))
    expect(auth.beginAdminPasskeySetup).toHaveBeenCalledTimes(1)
    expect(passkeys.createPasskey).toHaveBeenCalledTimes(2)
  })

  it('offers to turn passkey sign-in on when a saved passkey cannot be used yet', async () => {
    auth.loadAdminPasskeys
      .mockResolvedValueOnce({ passkeys: [macbook], totpEnabled: true, passkeySignInEnabled: false })
      .mockResolvedValueOnce({ passkeys: [macbook], totpEnabled: true, passkeySignInEnabled: true })
    render(<PasskeysPanel />)
    expect(await screen.findByText('Passkey sign-in is off for this account.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))
    await waitFor(() => expect(screen.queryByText('Passkey sign-in is off for this account.')).not.toBeInTheDocument())
    expect(auth.enableAdminPasskeySignIn).toHaveBeenCalledTimes(1)
  })

  it('confirms before removing and reports the remaining count', async () => {
    auth.loadAdminPasskeys
      .mockResolvedValueOnce({ passkeys: [macbook, yubikey], totpEnabled: true, passkeySignInEnabled: true })
      .mockResolvedValueOnce({ passkeys: [macbook], totpEnabled: true, passkeySignInEnabled: true })
    render(<PasskeysPanel />)
    expect(await screen.findByText('2 saved')).toBeInTheDocument()
    expect(screen.getByText('Security key or phone')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove passkey YubiKey' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('YubiKey')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(auth.removeAdminPasskey).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Remove passkey YubiKey' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove passkey' }))
    expect(await screen.findByText('Passkey removed.')).toBeInTheDocument()
    expect(auth.removeAdminPasskey).toHaveBeenCalledWith('cred-2', 1)
    expect(screen.getByText('1 saved')).toBeInTheDocument()
  })

  it('shows load failures with a retry and explains unsupported browsers', async () => {
    auth.loadAdminPasskeys.mockRejectedValueOnce(new Error('Your passkeys couldn’t be loaded.'))
    passkeys.passkeysSupported.mockReturnValue(false)
    render(<PasskeysPanel />)
    expect(await screen.findByText('Your passkeys couldn’t be loaded.')).toBeInTheDocument()
    expect(screen.getByText('This browser can’t create passkeys.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('None yet')).toBeInTheDocument()
  })
})
