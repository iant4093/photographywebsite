import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetAnalyticsForTests } from '../utils/analytics'

// Contact submissions enqueue analytics; cancel the timer before jsdom teardown.
afterEach(resetAnalyticsForTests)

const api = vi.hoisted(() => ({
  createUser: vi.fn(), sendContactMessage: vi.fn(), listUsersPage: vi.fn(),
  deleteUser: vi.fn(), editUser: vi.fn(),
}))
const auth = vi.hoisted(() => ({
  getIdToken: vi.fn(), login: vi.fn(), completeNewPassword: vi.fn(), completeMfa: vi.fn(),
  startPasskeyLogin: vi.fn(), completePasskeyLogin: vi.fn(),
  user: null, isAdmin: false,
}))
const turnstileReset = vi.hoisted(() => vi.fn())
const passkeys = vi.hoisted(() => ({
  passkeysSupported: vi.fn(() => true),
  getPasskeyAssertion: vi.fn(),
  passkeyErrorMessage: vi.fn(() => 'The passkey prompt was closed.'),
}))
vi.mock('../utils/passkeys', () => passkeys)

vi.mock('../utils/api', () => api)
vi.mock('../utils/adminApi', () => api)
vi.mock('../context/auth', () => ({ useAuth: () => auth }))
vi.mock('@marsidev/react-turnstile', async () => {
  const React = await import('react')
  return {
    Turnstile: ({ onSuccess, onExpire, onError, scriptOptions, ref }) => {
      React.useImperativeHandle(ref, () => ({ reset: turnstileReset }), [])
      return <div>
        <button type="button" onClick={() => onSuccess?.('turnstile-token')}>Solve challenge</button>
        <button type="button" onClick={() => onExpire?.()}>Expire challenge</button>
        <button type="button" onClick={() => onError?.()}>Fail challenge</button>
        <button type="button" onClick={() => scriptOptions.onError()}>Block challenge</button>
      </div>
    },
  }
})
vi.mock('framer-motion', () => ({ motion: { div: ({ children, ...props }) => {
  const { variants: _variants, initial: _initial, animate: _animate, exit: _exit, ...domProps } = props
  return <div {...domProps}>{children}</div>
} } }))

import Contact from './Contact'
import Login from './Login'
import ManageUsers from './ManageUsers'

function routed(ui, path = '/') {
  return render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>)
}

function SearchProbe() {
  const location = useLocation()
  return <div data-testid="search">{location.search}</div>
}

function clients(path = '/admin/users') {
  return routed(<><ManageUsers /><SearchProbe /></>, path)
}

function loginRouted() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/admin" element={<div>Admin destination</div>} />
        <Route path="/dashboard" element={<div>User destination</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

function submitForm() {
  fireEvent.submit(document.querySelector('form'))
}

describe('Contact', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.sendContactMessage.mockResolvedValue({})
  })

  const fill = () => {
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ian' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ian@example.com' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Hello' } })
  }

  it('waits for the hidden check, reports a blocked one, sends, clears, and resets', async () => {
    routed(<Contact />)
    expect(screen.getByRole('link', { name: 'privacy notice' })).toHaveAttribute('href', '/privacy')
    expect(screen.getByLabelText('Name')).not.toHaveAttribute('placeholder')
    expect(screen.getByLabelText('Email')).not.toHaveAttribute('placeholder')
    expect(screen.getByLabelText('Message')).not.toHaveAttribute('placeholder')
    expect(screen.getByRole('button', { name: 'Send Message' })).toHaveClass('contact-submit')
    fill()
    // Neither an expired check nor one being retried interrupts someone typing.
    fireEvent.click(screen.getByRole('button', { name: 'Expire challenge' }))
    fireEvent.click(screen.getByRole('button', { name: 'Fail challenge' }))
    expect(screen.queryByRole('alert')).toBeNull()
    submitForm()
    expect(screen.getByRole('button', { name: 'Checking…' })).toBeDisabled()
    expect(api.sendContactMessage).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Block challenge' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/security check couldn’t load/)
    expect(screen.getByLabelText('Message')).toHaveValue('Hello')
    submitForm()
    fireEvent.click(screen.getByRole('button', { name: 'Solve challenge' }))
    expect(await screen.findByText(/message was sent/)).toBeInTheDocument()
    expect(api.sendContactMessage).toHaveBeenCalledWith({ name: 'Ian', email: 'ian@example.com', message: 'Hello', turnstileToken: 'turnstile-token' })
    expect(turnstileReset).toHaveBeenCalled()
    expect(screen.getByLabelText('Name')).toHaveValue('')
  })

  it('shows explicit and fallback API errors', async () => {
    api.sendContactMessage.mockRejectedValueOnce(new Error('Mail unavailable')).mockRejectedValueOnce({})
    routed(<Contact />)
    fill()
    fireEvent.click(screen.getByRole('button', { name: 'Solve challenge' }))
    submitForm()
    expect(await screen.findByText('Mail unavailable')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Solve challenge' }))
    submitForm()
    expect(await screen.findByText(/could not be sent/)).toBeInTheDocument()
  })
})

describe('Clients (ManageUsers)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    auth.getIdToken.mockResolvedValue('token')
    api.createUser.mockResolvedValue({})
    api.listUsersPage.mockResolvedValue({ users: [
      { email: 'iant4093@gmail.com' },
      { email: 'viewer@example.com', status: '', createdAt: null },
      { email: 'other@example.com', status: 'CONFIRMED', createdAt: '2026-01-01' },
      { email: 'new@example.com', status: 'FORCE_CHANGE_PASSWORD', createdAt: '2026-02-01' },
    ], nextCursor: null })
    api.deleteUser.mockResolvedValue({ albumsDeleted: 2 })
    api.editUser.mockResolvedValue({})
  })
  afterEach(() => vi.useRealTimers())

  async function loaded(path) {
    const view = clients(path)
    await act(async () => vi.runOnlyPendingTimersAsync())
    expect(await screen.findByRole('rowheader', { name: 'viewer@example.com' })).toBeInTheDocument()
    return view
  }

  it('lists accounts in a table with status, hides the owner, and filters by search', async () => {
    await loaded()
    expect(screen.getByRole('heading', { level: 1, name: 'Clients' })).toBeInTheDocument()
    expect(screen.getByText('3 accounts')).toBeInTheDocument()
    expect(screen.queryByText('iant4093@gmail.com')).toBeNull()
    const rows = screen.getAllByRole('row')
    expect(rows).toHaveLength(4)
    expect(within(rows[1]).getByText('Active')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Unknown')).toBeInTheDocument()
    expect(within(rows[3]).getByText('Invited')).toBeInTheDocument()
    expect(within(rows[1]).getByRole('link', { name: 'New album for viewer@example.com' }))
      .toHaveAttribute('href', '/admin/upload?client=viewer%40example.com')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'none' } })
    expect(screen.getByText('No clients found.')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'OTHER' } })
    expect(screen.getAllByRole('row')).toHaveLength(2)
    expect(screen.getByRole('rowheader', { name: 'other@example.com' })).toBeInTheDocument()
  })

  it('invites a client from the header, reloads, and keeps the address on errors', async () => {
    await loaded()
    api.createUser.mockRejectedValueOnce(new Error('Already exists')).mockRejectedValueOnce({})
    fireEvent.click(screen.getByRole('button', { name: 'Invite client' }))
    const dialog = screen.getByRole('dialog', { name: 'Invite a client' })
    const input = within(dialog).getByLabelText('Email')
    expect(input).toHaveFocus()
    fireEvent.change(input, { target: { value: 'same@example.com' } })
    fireEvent.submit(dialog.querySelector('form'))
    expect(await within(dialog).findByText('Already exists')).toBeInTheDocument()
    fireEvent.submit(dialog.querySelector('form'))
    expect(await within(dialog).findByText('Failed to create user.')).toBeInTheDocument()
    expect(input).toHaveValue('same@example.com')

    fireEvent.change(input, { target: { value: 'viewer2@example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send invite' }))
    expect(await screen.findByText(/Invitation sent to viewer2@example.com/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Create their album' })).toHaveAttribute('href', '/admin/upload?client=viewer2%40example.com')
    expect(api.createUser).toHaveBeenLastCalledWith('token', 'viewer2@example.com')
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(api.listUsersPage).toHaveBeenCalledTimes(2))

    fireEvent.click(screen.getByRole('button', { name: 'Invite client' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens the invite dialog from ?invite=1 and clears the parameter', async () => {
    clients('/admin/users?invite=1')
    expect(screen.getByRole('dialog', { name: 'Invite a client' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('search')).toHaveTextContent(/^$/))
    await act(async () => vi.runOnlyPendingTimersAsync())
    expect(screen.getByRole('dialog', { name: 'Invite a client' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('requires typing confirm before removing, reloads, and reports removal errors', async () => {
    await loaded()
    fireEvent.click(screen.getByRole('button', { name: 'Remove viewer@example.com' }))
    let dialog = screen.getByRole('dialog', { name: 'Remove viewer@example.com' })
    expect(within(dialog).getByText(/can’t be undone/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Delete permanently' })).toBeDisabled()
    fireEvent.change(within(dialog).getByPlaceholderText('Type confirm...'), { target: { value: 'Confirm' } })
    expect(within(dialog).getByRole('button', { name: 'Delete permanently' })).toBeDisabled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.deleteUser).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Remove viewer@example.com' }))
    dialog = screen.getByRole('dialog')
    expect(within(dialog).getByPlaceholderText('Type confirm...')).toHaveValue('')
    fireEvent.change(within(dialog).getByLabelText(/to proceed/), { target: { value: 'confirm' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete permanently' }))
    expect(await screen.findByText(/Deleted viewer@example.com and 2 album/)).toBeInTheDocument()
    expect(api.deleteUser).toHaveBeenCalledWith('token', 'viewer@example.com', expect.objectContaining({ userId: undefined, signal: expect.any(AbortSignal) }))
    await waitFor(() => expect(api.listUsersPage).toHaveBeenCalledTimes(2))

    api.deleteUser.mockRejectedValueOnce({})
    fireEvent.click(screen.getByRole('button', { name: 'Remove viewer@example.com' }))
    expect(screen.queryByText(/Deleted viewer@example.com/)).toBeNull()
    dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByPlaceholderText('Type confirm...'), { target: { value: 'confirm' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete permanently' }))
    expect(await within(dialog).findByText('The client could not be removed.')).toBeInTheDocument()
  })

  it('changes an email (albums move), cancels, and reports errors', async () => {
    await loaded()
    fireEvent.click(screen.getByRole('button', { name: 'Change email for viewer@example.com' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Change email' })).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Change email for viewer@example.com' }))
    let dialog = screen.getByRole('dialog', { name: 'Change email' })
    const email = within(dialog).getByDisplayValue('viewer@example.com')
    expect(within(dialog).queryByText(/Albums will move to the new email/)).toBeNull()
    fireEvent.change(email, { target: { value: 'moved@example.com' } })
    expect(within(dialog).getByText(/Albums will move to the new email/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText(/Albums moved to the new email/)).toBeInTheDocument()
    expect(api.editUser).toHaveBeenCalledWith('token', 'viewer@example.com', { email: 'moved@example.com', userId: undefined }, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await act(async () => vi.advanceTimersByTimeAsync(5_000))

    api.editUser.mockRejectedValueOnce(new Error('Edit failed'))
    fireEvent.click(screen.getByRole('button', { name: 'Change email for viewer@example.com' }))
    expect(screen.queryByText(/Albums moved to the new email/)).toBeNull()
    dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(await within(dialog).findByText('Edit failed')).toBeInTheDocument()
    expect(api.editUser).toHaveBeenLastCalledWith('token', 'viewer@example.com', { email: 'viewer@example.com', userId: undefined }, expect.any(Object))
  })

  it('survives a user-list failure, clears loading, and retries', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    api.listUsersPage.mockRejectedValueOnce(new Error('list failed'))
    clients()
    await act(async () => vi.runOnlyPendingTimersAsync())
    expect(await screen.findByText('Accounts could not be fully loaded.')).toBeInTheDocument()
    expect(screen.getByText(/list failed/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('rowheader', { name: 'viewer@example.com' })).toBeInTheDocument()
    expect(screen.queryByText('Accounts could not be fully loaded.')).toBeNull()
  })

  it('shows first-page results while the rest of the directory loads', async () => {
    let finish
    api.listUsersPage.mockResolvedValueOnce({ users: [{ sub: 'a', email: 'viewer@example.com' }], nextCursor: 'next' })
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    clients()
    await act(async () => vi.runOnlyPendingTimersAsync())
    expect(await screen.findByRole('rowheader', { name: 'viewer@example.com' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/Loading all accounts/)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'later' } })
    expect(screen.getByText('Searching all accounts…')).toBeInTheDocument()
    await act(async () => finish({ users: [{ sub: 'b', email: 'later@example.com' }], nextCursor: null }))
    expect(screen.getByRole('rowheader', { name: 'later@example.com' })).toBeInTheDocument()
    expect(screen.getByText('2 accounts')).toBeInTheDocument()
  })
})

describe('Login challenge workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    auth.user = null
    auth.isAdmin = false
    auth.login.mockResolvedValue({})
    auth.completeNewPassword.mockResolvedValue({})
    auth.completeMfa.mockResolvedValue({})
    passkeys.passkeysSupported.mockReturnValue(true)
  })

  const solve = () => fireEvent.click(screen.getByRole('button', { name: 'Solve challenge' }))
  const toPassword = async (email = 'viewer@example.com') => {
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
    solve()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    return screen.findByLabelText('Password')
  }
  const credentials = async () => {
    fireEvent.change(await toPassword(), { target: { value: 'OldPassword1!' } })
  }

  it('redirects existing users according to role', async () => {
    auth.user = { id: 'u' }
    auth.isAdmin = true
    const first = loginRouted()
    expect(await screen.findByText('Admin destination')).toBeInTheDocument()
    first.unmount()
    auth.isAdmin = false
    loginRouted()
    expect(await screen.findByText('User destination')).toBeInTheDocument()
  })

  it('asks only for the email first and contacts nobody before a method is chosen', async () => {
    loginRouted()
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email address.')
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'Unknown@Example.com ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('button', { name: 'Continuing…' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Block challenge' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/security check couldn’t load/)
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    solve()
    expect(await screen.findByLabelText('Password')).toBeInTheDocument()
    expect(screen.getByTestId('signin-email')).toHaveTextContent('unknown@example.com')
    expect(screen.getByRole('button', { name: 'Use a passkey instead' })).toBeInTheDocument()
    expect(auth.login).not.toHaveBeenCalled()
    expect(auth.startPasskeyLogin).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    expect(screen.getByLabelText('Email')).toHaveValue('Unknown@Example.com')
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
  })

  it('requires a password and human verification, and maps failures without revealing accounts', async () => {
    loginRouted()
    await toPassword()
    submitForm()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your password.')
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'OldPassword1!' } })
    auth.login.mockRejectedValueOnce(Object.assign(new Error('raw'), { code: 'NotAuthorizedException' }))
    submitForm()
    expect(await screen.findByText('Incorrect email or password.')).toBeInTheDocument()
    expect(auth.login).toHaveBeenCalledWith('viewer@example.com', 'OldPassword1!', 'turnstile-token', expect.any(AbortSignal))
    expect(turnstileReset).toHaveBeenCalled()
    // Each attempt waits for its own token.
    auth.login.mockRejectedValueOnce({})
    submitForm()
    expect(auth.login).toHaveBeenCalledTimes(1)
    solve()
    expect(await screen.findByText(/Sign in could not be completed/)).toBeInTheDocument()
  })

  it('completes the new-password flow and transitions into MFA', async () => {
    auth.login.mockResolvedValueOnce({ challengeName: 'NEW_PASSWORD_REQUIRED', challengeSession: 's1' })
    auth.completeNewPassword.mockResolvedValueOnce({ challengeName: 'SOFTWARE_TOKEN_MFA', challengeSession: 's2' })
    loginRouted()
    await credentials()
    submitForm()
    expect(await screen.findByRole('heading', { name: 'Choose a New Password' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'StrongPassword1!' } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'MismatchPassword1!' } })
    solve()
    submitForm()
    expect(screen.getByText(/do not match/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'weak password' } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'weak password' } })
    submitForm()
    expect(screen.getAllByText(/12–128 characters/)).toHaveLength(2)
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'StrongPassword1!' } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'StrongPassword1!' } })
    submitForm()
    expect(await screen.findByRole('heading', { name: 'Verify Your Sign-In' })).toBeInTheDocument()
    expect(auth.completeNewPassword).toHaveBeenCalledWith(expect.objectContaining({ email: 'viewer@example.com', challengeSession: 's1' }))
    fireEvent.change(screen.getByLabelText('Authenticator code'), { target: { value: '12ab' } })
    solve()
    submitForm()
    expect(screen.getByText(/6-digit code/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Authenticator code'), { target: { value: '1234567' } })
    submitForm()
    await waitFor(() => expect(auth.completeMfa).toHaveBeenCalledWith(expect.objectContaining({ code: '123456', challengeSession: 's2' })))
  })

  it('handles direct MFA and ordinary successful login', async () => {
    auth.login.mockResolvedValueOnce({ challengeName: 'SOFTWARE_TOKEN_MFA', challengeSession: 'mfa' }).mockResolvedValueOnce({})
    const first = loginRouted()
    await credentials()
    submitForm()
    await screen.findByRole('heading', { name: 'Verify Your Sign-In' })
    fireEvent.change(screen.getByLabelText('Authenticator code'), { target: { value: '123456' } })
    solve()
    submitForm()
    await waitFor(() => expect(auth.completeMfa).toHaveBeenCalled())
    first.unmount()

    loginRouted()
    await credentials()
    submitForm()
    await waitFor(() => expect(auth.login).toHaveBeenCalledTimes(2))
  })
})

describe('Login with a passkey', () => {
  const options = { challenge: 'abc', rpId: 'iantruongphotography.com' }
  const assertion = { id: 'cred', type: 'public-key', response: {} }

  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    auth.user = null
    auth.isAdmin = false
    passkeys.passkeysSupported.mockReturnValue(true)
    auth.login.mockResolvedValue({})
    auth.startPasskeyLogin.mockResolvedValue({ challengeName: 'WEB_AUTHN', challengeSession: 'pk-session', credentialRequestOptions: options })
    auth.completePasskeyLogin.mockResolvedValue({})
    passkeys.getPasskeyAssertion.mockResolvedValue(assertion)
  })

  const enterEmail = (email = 'admin@example.com') => {
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
    fireEvent.click(screen.getByRole('button', { name: 'Solve challenge' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  }

  it('switches from the password view to a passkey and remembers it on this device', async () => {
    const first = loginRouted()
    enterEmail(' Admin@Example.com ')
    fireEvent.click(await screen.findByRole('button', { name: 'Use a passkey instead' }))
    await waitFor(() => expect(auth.completePasskeyLogin).toHaveBeenCalledWith(expect.objectContaining({
      email: 'admin@example.com', credential: assertion, challengeSession: 'pk-session',
    })))
    expect(auth.startPasskeyLogin).toHaveBeenCalledWith('admin@example.com', 'turnstile-token', expect.any(AbortSignal))
    expect(passkeys.getPasskeyAssertion).toHaveBeenCalledWith(options, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(turnstileReset).toHaveBeenCalled()
    expect(auth.login).not.toHaveBeenCalled()
    await waitFor(() => expect(localStorage.getItem('itp.login.passkeyEmail')).toMatch(/^[0-9a-f]{64}$/))
    expect(localStorage.getItem('itp.login.passkeyEmail')).not.toContain('admin')
    first.unmount()

    // Next time the same email goes straight to the passkey prompt.
    vi.clearAllMocks()
    loginRouted()
    enterEmail('admin@example.com')
    await waitFor(() => expect(auth.completePasskeyLogin).toHaveBeenCalledTimes(1))
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
  })

  it('keeps other emails on the password view even after a passkey sign-in here', async () => {
    loginRouted()
    enterEmail('admin@example.com')
    fireEvent.click(await screen.findByRole('button', { name: 'Use a passkey instead' }))
    await waitFor(() => expect(localStorage.getItem('itp.login.passkeyEmail')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'client@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Solve challenge' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByLabelText('Password')).toBeInTheDocument()
    expect(auth.startPasskeyLogin).toHaveBeenCalledTimes(1)
  })

  it('reopens a closed passkey prompt on the next click and offers the password', async () => {
    passkeys.getPasskeyAssertion.mockRejectedValueOnce(Object.assign(new Error('closed'), { name: 'NotAllowedError' }))
    loginRouted()
    enterEmail()
    fireEvent.click(await screen.findByRole('button', { name: 'Use a passkey instead' }))
    expect(await screen.findByText('The passkey prompt was closed.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Try passkey again/ }))
    await waitFor(() => expect(auth.completePasskeyLogin).toHaveBeenCalledTimes(1))
    expect(auth.startPasskeyLogin).toHaveBeenCalledTimes(1)
    expect(passkeys.getPasskeyAssertion).toHaveBeenCalledTimes(2)
  })

  it('falls back to the password after a rejected passkey', async () => {
    auth.completePasskeyLogin.mockRejectedValueOnce(new Error('Your passkey wasn’t accepted.'))
    loginRouted()
    enterEmail()
    fireEvent.click(await screen.findByRole('button', { name: 'Use a passkey instead' }))
    expect(await screen.findByText('Your passkey wasn’t accepted.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Use your password instead' }))
    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'Password1!' } })
    fireEvent.click(screen.getByRole('button', { name: 'Solve challenge' }))
    submitForm()
    await waitFor(() => expect(auth.login).toHaveBeenCalledWith('admin@example.com', 'Password1!', 'turnstile-token', expect.any(AbortSignal)))
    expect(localStorage.getItem('itp.login.passkeyEmail')).toBeNull()
  })

  it('hides the passkey option where the browser has no passkey support', async () => {
    passkeys.passkeysSupported.mockReturnValue(false)
    localStorage.setItem('itp.login.passkeyEmail', 'stale')
    loginRouted()
    enterEmail()
    expect(await screen.findByLabelText('Password')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /passkey/i })).not.toBeInTheDocument()
  })
})
