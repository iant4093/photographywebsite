import { persistentStorage } from '../utils/browserStorage'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const apiCache = vi.hoisted(() => ({ clearApiCache: vi.fn(), clearCatalogSnapshots: vi.fn() }))
const cognito = vi.hoisted(() => ({
  currentUser: null,
  pools: [],
  users: [],
  sessions: [],
  userData: { UserMFASettingList: [] },
  secret: 'ABCDEF234567',
  userDataError: null,
  userDataHandler: null,
  associateError: null,
  verifyError: null,
  preferenceError: null,
  globalSignOutError: null,
  revokeHandler: null,
}))

vi.mock('../utils/api', () => ({ clearApiCache: apiCache.clearApiCache }))
vi.mock('../utils/catalogState', () => ({ clearCatalogSnapshots: apiCache.clearCatalogSnapshots }))
vi.mock('amazon-cognito-identity-js', () => {
  class Token {
    constructor(value) { this.value = Object.values(value)[0] }
    getJwtToken() { return this.value }
  }
  class CognitoUserSession {
    constructor(tokens) { this.tokens = tokens; cognito.sessions.push(this) }
    getIdToken() { return this.tokens.IdToken }
    getAccessToken() { return this.tokens.AccessToken }
    isValid() { return true }
  }
  class CognitoUserPool {
    constructor(options) { this.options = options; cognito.pools.push(this) }
    getCurrentUser() { return cognito.currentUser }
  }
  class CognitoUser {
    constructor(options) {
      this.options = options
      this.setSignInUserSession = vi.fn((session) => { this.session = session })
      this.getSession = vi.fn((callback) => callback(null, this.session))
      this.getUserData = vi.fn((callback) => cognito.userDataHandler ? cognito.userDataHandler(callback) : callback(cognito.userDataError, cognito.userData))
      this.associateSoftwareToken = vi.fn((callbacks) => (
        cognito.associateError ? callbacks.onFailure(cognito.associateError) : callbacks.associateSecretCode(cognito.secret)
      ))
      this.verifySoftwareToken = vi.fn((code, name, callbacks) => (
        cognito.verifyError ? callbacks.onFailure(cognito.verifyError) : callbacks.onSuccess({ Status: 'SUCCESS' })
      ))
      this.setUserMfaPreference = vi.fn((sms, software, callback) => callback(cognito.preferenceError, cognito.preferenceError ? null : 'SUCCESS'))
      this.globalSignOut = vi.fn((callbacks) => (
        cognito.globalSignOutError ? callbacks.onFailure(cognito.globalSignOutError) : callbacks.onSuccess('SUCCESS')
      ))
      this.signOut = vi.fn()
      this.client = {
        request: vi.fn((operation, params, callback) => (
          cognito.clientError ? callback(cognito.clientError) : callback(null, cognito.clientResponses[operation] || {})
        )),
      }
      this.revokeToken = vi.fn(({ callback }) => cognito.revokeHandler ? cognito.revokeHandler(callback) : callback())
      cognito.users.push(this)
    }
  }
  return {
    CognitoIdToken: Token,
    CognitoAccessToken: Token,
    CognitoRefreshToken: Token,
    CognitoUserSession,
    CognitoUserPool,
    CognitoUser,
  }
})

import { useState } from 'react'
import { useAuth } from './auth'
import { AuthProvider } from './authContext'

function jwt(payload) {
  const encoded = btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `header.${encoded}.signature`
}

function response(body, status = 200, brokenJson = false) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: brokenJson ? vi.fn().mockRejectedValue(new Error('bad json')) : vi.fn().mockResolvedValue(body),
  }
}

function Harness({ signal }) {
  const auth = useAuth()
  const [result, setResult] = useState('')
  const invoke = (promise) => promise.then((value) => setResult(typeof value === 'string' ? value : value?.challengeName || 'ok')).catch((error) => setResult(`${error.code || ''}:${error.message}`))
  return <div>
    <span data-testid="state">{auth.loading ? 'loading' : 'ready'}|{auth.userEmail}|{auth.isAdmin ? 'admin' : 'viewer'}|{auth.user ? 'signed' : 'out'}|{auth.adminMfaStatus}</span>
    <span data-testid="result">{result}</span>
    <button onClick={() => invoke(auth.login('viewer@example.com', 'Password1!', 'turn', signal))}>login</button>
    <button onClick={() => invoke(auth.completeNewPassword({ email: 'viewer@example.com', newPassword: 'NewPassword1!', challengeSession: 'session', turnstileToken: 'turn' }))}>new-password</button>
    <button onClick={() => invoke(auth.completeMfa({ email: 'viewer@example.com', code: '123456', challengeSession: 'session', turnstileToken: 'turn' }))}>mfa</button>
    <button onClick={() => invoke(auth.beginAdminMfaSetup())}>begin-mfa-setup</button>
    <button onClick={() => invoke(auth.completeAdminMfaSetup('123456'))}>complete-mfa-setup</button>
    <button onClick={() => invoke(auth.refreshAdminMfaStatus())}>refresh-mfa-status</button>
    <button onClick={() => invoke(auth.getIdToken())}>token</button>
    <button onClick={() => invoke(auth.startPasskeyLogin('admin@example.com', 'turn', signal))}>passkey-start</button>
    <button onClick={() => invoke(auth.completePasskeyLogin({ email: 'admin@example.com', credential: { id: 'cred' }, challengeSession: 'pk' }))}>passkey-complete</button>
    <button onClick={() => invoke(auth.loadAdminPasskeys().then(value => { window.loadedPasskeys = value }))}>load-passkeys</button>
    <button onClick={() => invoke(auth.beginAdminPasskeySetup().then(value => { window.passkeyOptions = value }))}>begin-passkey</button>
    <button onClick={() => invoke(auth.completeAdminPasskeySetup({ id: 'new' }))}>complete-passkey</button>
    <button onClick={() => invoke(auth.enableAdminPasskeySignIn())}>enable-passkey</button>
    <button onClick={() => invoke(auth.removeAdminPasskey('cred-1', 0))}>remove-last-passkey</button>
    <button onClick={auth.logout}>logout</button>
  </div>
}

function mount(signal) {
  return render(<AuthProvider><Harness signal={signal} /></AuthProvider>)
}

const clientStorageKey = `CognitoIdentityServiceProvider.${import.meta.env.VITE_COGNITO_CLIENT_ID}.viewer`

describe('AuthProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    localStorage.clear()
    cognito.currentUser = null
    cognito.users.length = 0
    cognito.sessions.length = 0
    cognito.userData = { UserMFASettingList: [] }
    cognito.secret = 'ABCDEF234567'
    cognito.userDataHandler = null
    cognito.userDataError = null
    cognito.associateError = null
    cognito.verifyError = null
    cognito.preferenceError = null
    cognito.globalSignOutError = null
    cognito.revokeHandler = null
    cognito.clientError = null
    cognito.clientResponses = {}
    vi.stubGlobal('fetch', vi.fn())
  })

  it('starts and completes a passkey sign-in through the login proxy', async () => {
    const options = { challenge: 'abc', rpId: 'iantruongphotography.com' }
    fetch
      .mockResolvedValueOnce(response({ ChallengeName: 'WEB_AUTHN', Session: 'pk', CredentialRequestOptions: options }))
      .mockResolvedValueOnce(response({ AuthenticationResult: {
        IdToken: jwt({ email: 'admin@example.com', 'cognito:groups': ['Admins'] }), AccessToken: 'access', RefreshToken: 'refresh',
      } }))
    cognito.userData = { UserMFASettingList: ['SOFTWARE_TOKEN_MFA', 'WEB_AUTHN_MFA'] }
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'passkey-start' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('WEB_AUTHN'))
    expect(fetch.mock.calls[0][0]).toMatch(/\/login$/)
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ email: 'admin@example.com', method: 'passkey', turnstileToken: 'turn' })

    fireEvent.click(screen.getByRole('button', { name: 'passkey-complete' }))
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('admin@example.com|admin|signed|enabled'))
    expect(fetch.mock.calls[1][0]).toMatch(/\/login\/challenge$/)
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
      email: 'admin@example.com', challengeName: 'WEB_AUTHN', credential: { id: 'cred' }, session: 'pk',
    })
  })

  it('maps passkey sign-in failures without revealing account details', async () => {
    fetch
      .mockResolvedValueOnce(response({}, 401))
      .mockResolvedValueOnce(response({}, 429))
      .mockResolvedValueOnce(response({ ChallengeName: 'SELECT_CHALLENGE', Session: 's' }))
      .mockResolvedValueOnce(response({}, 401))
      .mockResolvedValueOnce(response({}, 500))
      .mockResolvedValueOnce(response({ ChallengeName: 'WEB_AUTHN', Session: 'x' }))
    mount()
    for (const expected of ['isn’t available for this account', 'Too many login attempts', 'temporarily unavailable']) {
      fireEvent.click(screen.getByRole('button', { name: 'passkey-start' }))
      await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent(expected))
    }
    for (const expected of ['wasn’t accepted', 'temporarily unavailable', 'response was incomplete']) {
      fireEvent.click(screen.getByRole('button', { name: 'passkey-complete' }))
      await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent(expected))
    }
    expect(screen.getByTestId('state')).toHaveTextContent('out')
  })

  it('manages an admin’s passkeys with their own access token', async () => {
    fetch.mockResolvedValueOnce(response({ AuthenticationResult: {
      IdToken: jwt({ email: 'admin@example.com', 'cognito:groups': ['Admins'] }), AccessToken: 'access', RefreshToken: 'refresh',
    } }))
    cognito.userData = { UserMFASettingList: ['SOFTWARE_TOKEN_MFA'] }
    cognito.clientResponses = {
      ListWebAuthnCredentials: { Credentials: [{ CredentialId: 'cred-1', FriendlyCredentialName: 'iCloud Keychain', CreatedAt: 1797595200, AuthenticatorAttachment: 'platform' }] },
      StartWebAuthnRegistration: { CredentialCreationOptions: { challenge: 'create' } },
    }
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('admin|signed|enabled'))
    const client = cognito.users.at(-1).client
    const calls = () => client.request.mock.calls.map(([operation, params]) => [operation, params])

    fireEvent.click(screen.getByRole('button', { name: 'load-passkeys' }))
    await waitFor(() => expect(window.loadedPasskeys).toBeDefined())
    expect(window.loadedPasskeys).toEqual({
      passkeys: [{ id: 'cred-1', name: 'iCloud Keychain', createdAt: new Date(1797595200 * 1000), attachment: 'platform' }],
      totpEnabled: true,
      passkeySignInEnabled: false,
    })
    expect(calls()[0]).toEqual(['ListWebAuthnCredentials', { MaxResults: 20, AccessToken: 'access' }])

    fireEvent.click(screen.getByRole('button', { name: 'begin-passkey' }))
    await waitFor(() => expect(window.passkeyOptions).toEqual({ challenge: 'create' }))

    client.request.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'complete-passkey' }))
    await waitFor(() => expect(client.request).toHaveBeenCalledTimes(2))
    expect(calls()).toEqual([
      ['CompleteWebAuthnRegistration', { Credential: { id: 'new' }, AccessToken: 'access' }],
      ['SetUserMFAPreference', {
        SoftwareTokenMfaSettings: { Enabled: true, PreferredMfa: true },
        WebAuthnMfaSettings: { Enabled: true },
        AccessToken: 'access',
      }],
    ])

    client.request.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'remove-last-passkey' }))
    await waitFor(() => expect(client.request).toHaveBeenCalledTimes(2))
    expect(calls()[0]).toEqual(['DeleteWebAuthnCredential', { CredentialId: 'cred-1', AccessToken: 'access' }])
    expect(calls()[1][1].WebAuthnMfaSettings).toEqual({ Enabled: false })

    cognito.clientError = new Error('raw provider detail')
    fireEvent.click(screen.getByRole('button', { name: 'enable-passkey' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('passkey sign-in couldn’t be turned on'))
    expect(screen.getByTestId('result')).not.toHaveTextContent('raw provider detail')
    delete window.loadedPasskeys
    delete window.passkeyOptions
  })

  it('refuses passkey management for non-admin accounts', async () => {
    fetch.mockResolvedValueOnce(response({ AuthenticationResult: {
      IdToken: jwt({ email: 'viewer@example.com', 'cognito:groups': [] }), AccessToken: 'access', RefreshToken: 'refresh',
    } }))
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('viewer|signed'))
    fireEvent.click(screen.getByRole('button', { name: 'begin-passkey' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('Administrator access is required'))
    expect(cognito.users.at(-1).client.request).not.toHaveBeenCalled()
  })

  it('migrates an open tab session to persistent storage', async () => {
    sessionStorage.setItem(clientStorageKey, 'open-tab-session')
    mount()
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out'))
    expect(localStorage.getItem(clientStorageKey)).toBe('open-tab-session')
    expect(sessionStorage.getItem(clientStorageKey)).toBeNull()
    expect(cognito.pools.at(-1).options.Storage).toBe(persistentStorage)
  })

  it('restores a valid browser session and ignores invalid/unavailable users', async () => {
    localStorage.setItem(clientStorageKey, 'present')
    cognito.currentUser = {
      getSession: (callback) => callback(null, {
        isValid: () => true,
        getIdToken: () => ({ getJwtToken: () => jwt({ email: 'admin@example.com', 'cognito:groups': ['Admins'] }) }),
      }),
    }
    const first = mount()
    expect(screen.getByTestId('state')).toHaveTextContent('loading')
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready|admin@example.com|admin|signed'))
    first.unmount()

    cognito.currentUser = { getSession: (callback) => callback(new Error('expired'), null) }
    mount()
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out'))
  })

  it.each([
    [429, 'Too many login attempts', 'LoginFailed'],
    [401, 'Incorrect email or password', 'NotAuthorizedException'],
    [403, 'security check expired', 'LoginFailed'],
    [500, 'temporarily unavailable', 'LoginFailed'],
  ])('maps login HTTP %i safely', async (status, message, code) => {
    fetch.mockResolvedValueOnce(response({}, status))
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent(`${code}:`))
    expect(screen.getByTestId('result')).toHaveTextContent(message)
  })

  it('shows a friendly message instead of the browser’s network error', async () => {
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'passkey-start' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('Sign in is temporarily unavailable'))
    expect(screen.getByTestId('result')).not.toHaveTextContent('Failed to fetch')
  })

  it('returns supported login challenges and rejects incomplete/broken responses', async () => {
    fetch
      .mockResolvedValueOnce(response({ ChallengeName: 'NEW_PASSWORD_REQUIRED', Session: 's', ChallengeParameters: { required: true } }))
      .mockResolvedValueOnce(response({ ChallengeName: 'SOFTWARE_TOKEN_MFA', Session: 'm' }))
      .mockResolvedValueOnce(response({}))
      .mockResolvedValueOnce(response({}, 503, true))
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('NEW_PASSWORD_REQUIRED'))
    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('SOFTWARE_TOKEN_MFA'))
    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('response was incomplete'))
    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('temporarily unavailable'))
  })

  it('establishes a Cognito session, decodes claims, and handles malformed JWT claims', async () => {
    fetch
      .mockResolvedValueOnce(response({ AuthenticationResult: { IdToken: jwt({ email: 'viewer@example.com', 'cognito:groups': [] }), AccessToken: 'access', RefreshToken: 'refresh' } }))
      .mockResolvedValueOnce(response({ AuthenticationResult: { IdToken: 'invalid', AccessToken: 'access', RefreshToken: 'refresh' } }))
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('viewer@example.com|viewer|signed'))
    expect(cognito.users.at(-1).setSignInUserSession).toHaveBeenCalled()
    expect(cognito.users.at(-1).options.Storage).toBe(persistentStorage)
    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|signed'))
  })

  it('handles new-password challenge, validation failures, and successful session establishment', async () => {
    fetch
      .mockResolvedValueOnce(response({}, 400))
      .mockResolvedValueOnce(response({}, 500))
      .mockResolvedValueOnce(response({ ChallengeName: 'SOFTWARE_TOKEN_MFA', Session: 'next' }))
      .mockResolvedValueOnce(response({}))
      .mockResolvedValueOnce(response({ AuthenticationResult: { IdToken: jwt({ email: 'new@example.com' }), AccessToken: 'a', RefreshToken: 'r' } }))
    mount()
    for (const expected of ['stronger password', 'temporarily unavailable', 'SOFTWARE_TOKEN_MFA', 'response was incomplete', 'ok']) {
      fireEvent.click(screen.getByRole('button', { name: 'new-password' }))
      await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent(expected))
    }
    expect(screen.getByTestId('state')).toHaveTextContent('new@example.com|viewer|signed')
  })

  it('handles MFA errors, incomplete responses, and success', async () => {
    fetch
      .mockResolvedValueOnce(response({}, 401))
      .mockResolvedValueOnce(response({}, 500))
      .mockResolvedValueOnce(response({}))
      .mockResolvedValueOnce(response({ AuthenticationResult: { IdToken: jwt({ email: 'mfa@example.com', 'cognito:groups': ['Admins'] }), AccessToken: 'a', RefreshToken: 'r' } }))
    mount()
    for (const expected of ['verification code was not accepted', 'temporarily unavailable', 'response was incomplete', 'ok']) {
      fireEvent.click(screen.getByRole('button', { name: 'mfa' }))
      await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent(expected))
    }
    expect(screen.getByTestId('state')).toHaveTextContent('mfa@example.com|admin|signed')
  })

  it('finishes admin MFA state when a successful redirect unmounts the login form', async () => {
    let finish
    cognito.userDataHandler = callback => { finish = callback }
    fetch.mockResolvedValueOnce(response({ AuthenticationResult: {
      IdToken: jwt({ email: 'admin@example.com', 'cognito:groups': ['Admins'] }), AccessToken: 'access', RefreshToken: 'refresh',
    } }))
    const controller = new AbortController()
    mount(controller.signal)
    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('admin|signed|checking'))
    await act(async () => { controller.abort(); finish(null, { UserMFASettingList: ['SOFTWARE_TOKEN_MFA'] }) })
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('admin|signed|enabled'))
    expect(screen.getByTestId('result')).toHaveTextContent('ok')
  })

  it('requires and completes authenticator enrollment for an admin account', async () => {
    fetch.mockResolvedValueOnce(response({
      AuthenticationResult: {
        IdToken: jwt({ email: 'admin@example.com', 'cognito:groups': ['Admins'] }),
        AccessToken: 'access',
        RefreshToken: 'refresh',
      },
    }))
    mount()

    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('admin@example.com|admin|signed|required'))

    fireEvent.click(screen.getByRole('button', { name: 'begin-mfa-setup' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('ABCDEF234567'))

    fireEvent.click(screen.getByRole('button', { name: 'complete-mfa-setup' }))
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out|not-required'))
    const adminUser = cognito.users.at(-1)
    expect(adminUser.verifySoftwareToken).toHaveBeenCalledWith('123456', 'Ian Truong Photography admin', expect.any(Object))
    expect(adminUser.setUserMfaPreference).toHaveBeenCalledWith(null, { Enabled: true, PreferredMfa: true }, expect.any(Function))
    expect(adminUser.globalSignOut).toHaveBeenCalled()
  })

  it('recognizes an existing software-token factor and fails closed on status errors', async () => {
    cognito.userData = { UserMFASettingList: ['SOFTWARE_TOKEN_MFA'] }
    fetch.mockResolvedValueOnce(response({
      AuthenticationResult: {
        IdToken: jwt({ email: 'admin@example.com', 'cognito:groups': ['Admins'] }),
        AccessToken: 'access',
        RefreshToken: 'refresh',
      },
    }))
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('admin@example.com|admin|signed|enabled'))

    cognito.userDataError = new Error('unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'refresh-mfa-status' }))
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('admin@example.com|admin|signed|error'))
  })

  it('rejects enrollment helpers for non-admin users', async () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'begin-mfa-setup' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('Administrator access is required'))
    fireEvent.click(screen.getByRole('button', { name: 'complete-mfa-setup' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('Administrator access is required'))
  })

  it('validates current sessions, returns a token, and logs out defensively', async () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'token' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('No active user session'))

    localStorage.setItem(clientStorageKey, 'present')
    cognito.currentUser = null
    fireEvent.click(screen.getByRole('button', { name: 'token' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('No active user session'))

    cognito.currentUser = { getSession: (callback) => callback(null, { isValid: () => false }) }
    fireEvent.click(screen.getByRole('button', { name: 'token' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('session has expired'))

    const signOut = vi.fn()
    cognito.currentUser = {
      getSession: (callback) => callback(null, { isValid: () => true, getIdToken: () => ({ getJwtToken: () => 'valid-token' }) }),
      signOut,
    }
    fireEvent.click(screen.getByRole('button', { name: 'token' }))
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('ok'))
    fireEvent.click(screen.getByRole('button', { name: 'logout' }))
    expect(apiCache.clearApiCache).toHaveBeenCalled()
    expect(apiCache.clearCatalogSnapshots).toHaveBeenCalled()
    expect(localStorage.getItem(clientStorageKey)).toBeNull()
    expect(sessionStorage.getItem(clientStorageKey)).toBeNull()
    await waitFor(() => expect(signOut).toHaveBeenCalled())
  })
  function storedUser(email, groups = []) {
    const prefix = `CognitoIdentityServiceProvider.${import.meta.env.VITE_COGNITO_CLIENT_ID}`
    const idToken = jwt({ email, sub: email, iss: 'pool', 'cognito:groups': groups })
    localStorage.setItem(`${prefix}.LastAuthUser`, email)
    localStorage.setItem(`${prefix}.${email}.idToken`, idToken)
    const session = { isValid: () => true, getIdToken: () => ({ getJwtToken: () => idToken }) }
    const account = {
      getUsername: () => email,
      getSession: vi.fn(callback => callback(null, session)),
      getUserData: vi.fn(callback => callback(null, { UserMFASettingList: ['SOFTWARE_TOKEN_MFA'] })),
      signOut: vi.fn(),
    }
    cognito.currentUser = account
    return { prefix, account, session }
  }

  function storageChange(key, storageArea = localStorage) {
    const event = new StorageEvent('storage', { key })
    Object.defineProperty(event, 'storageArea', { value: storageArea })
    fireEvent(window, event)
  }

  it('clears an already-open tab when another tab logs out or clears storage', async () => {
    storedUser('first@example.com')
    mount()
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('first@example.com|viewer|signed'))
    apiCache.clearApiCache.mockClear()
    localStorage.clear()
    storageChange(null)
    expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out|not-required')
    expect(apiCache.clearApiCache).toHaveBeenCalledWith({ sessionChanged: true })
    expect(apiCache.clearCatalogSnapshots).toHaveBeenCalled()
  })

  it('shows the visitor as signed out once Cognito refuses to renew an old sign-in', async () => {
    const { account } = storedUser('first@example.com')
    // Like the library, which deletes the saved sign-in it was refused for.
    const refused = (callback) => { localStorage.clear(); callback(new Error('expired'), null) }
    account.getSession.mockImplementationOnce(refused)
    const reopened = mount()
    expect(screen.getByTestId('state')).toHaveTextContent('loading')
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out'))
    reopened.unmount()

    storedUser('first@example.com')
    mount()
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('first@example.com|viewer|signed'))
    cognito.currentUser.getSession.mockImplementationOnce((callback) => callback(new Error('offline'), null))
    fireEvent.click(screen.getByRole('button', { name: 'token' }))
    await waitFor(() => expect(screen.getByTestId('result')).not.toBeEmptyDOMElement())
    expect(screen.getByTestId('state')).toHaveTextContent('signed')
    cognito.currentUser.getSession.mockImplementationOnce(refused)
    fireEvent.click(screen.getByRole('button', { name: 'token' }))
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out'))
  })

  it('switches accounts across tabs, ignores unrelated storage, and does not recheck MFA on token refresh', async () => {
    const { prefix, account } = storedUser('admin@example.com', ['Admins'])
    mount()
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('admin@example.com|admin|signed|enabled'))
    const calls = account.getUserData.mock.calls.length
    localStorage.setItem(`${prefix}.admin@example.com.idToken`, jwt({ email: 'admin@example.com', sub: 'admin@example.com', iss: 'pool', exp: 999999, 'cognito:groups': ['Admins'] }))
    storageChange(`${prefix}.admin@example.com.idToken`)
    storageChange('unrelated')
    storageChange(null, sessionStorage)
    expect(account.getUserData).toHaveBeenCalledTimes(calls)
    storedUser('second@example.com')
    storageChange(`${prefix}.LastAuthUser`)
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('second@example.com|viewer|signed|not-required'))
    expect(apiCache.clearApiCache).toHaveBeenCalledWith({ sessionChanged: true })
  })

  it('does not restore an initial session after logout while Cognito is still responding', async () => {
    const { account, session } = storedUser('old@example.com')
    let finish
    account.getSession.mockImplementation(callback => { finish = callback })
    mount()
    await waitFor(() => expect(account.getSession).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'logout' }))
    await act(async () => { finish(null, session) })
    expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out|not-required')
  })

  it('does not persist a delayed login response after logout', async () => {
    let finish
    fetch.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(finish).toBeTypeOf('function'))
    fireEvent.click(screen.getByRole('button', { name: 'logout' }))
    await act(async () => finish(response({ AuthenticationResult: { IdToken: jwt({ email: 'old@example.com' }), AccessToken: 'a', RefreshToken: 'r' } })))
    expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out')
    expect(cognito.users).toHaveLength(0)
    expect(screen.getByTestId('result')).toHaveTextContent('Sign in cancelled')
  })

  it('rejects a login response if another tab changed the session before its storage event arrived', async () => {
    let finish
    fetch.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'login' }))
    await waitFor(() => expect(finish).toBeTypeOf('function'))
    localStorage.setItem(`ian:auth-session:${import.meta.env.VITE_COGNITO_CLIENT_ID}`, 'other-tab-logout')
    await act(async () => finish(response({ AuthenticationResult: { IdToken: jwt({ email: 'old@example.com' }), AccessToken: 'a', RefreshToken: 'r' } })))
    expect(cognito.users).toHaveLength(0)
    expect(screen.getByTestId('result')).toHaveTextContent('session changed')
  })

  it('does not return a pending identity token after logout', async () => {
    const { account, session } = storedUser('old@example.com')
    mount()
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('old@example.com|viewer|signed'))
    let finish
    account.getSession.mockImplementation(callback => { finish = callback })
    fireEvent.click(screen.getByRole('button', { name: 'token' }))
    await waitFor(() => expect(finish).toBeTypeOf('function'))
    fireEvent.click(screen.getByRole('button', { name: 'logout' }))
    await act(async () => { finish(null, session) })
    expect(screen.getByTestId('result')).toHaveTextContent('session changed')
    expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out')
  })

  it('does not apply an old MFA response after another account signs in', async () => {
    const { prefix, account } = storedUser('admin@example.com', ['Admins'])
    let finish
    account.getUserData.mockImplementation(callback => { finish = callback })
    mount()
    await waitFor(() => expect(account.getUserData).toHaveBeenCalled())
    storedUser('viewer@example.com')
    storageChange(`${prefix}.LastAuthUser`)
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('viewer@example.com|viewer|signed|not-required'))
    await act(async () => { finish(null, { UserMFASettingList: ['SOFTWARE_TOKEN_MFA'] }) })
    expect(screen.getByTestId('state')).toHaveTextContent('viewer@example.com|viewer|signed|not-required')
  })

  it('revokes the stored refresh token only after signing out locally', async () => {
    const { prefix, account } = storedUser('first@example.com')
    localStorage.setItem(`${prefix}.first@example.com.refreshToken`, 'refresh-first')
    mount()
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('first@example.com|viewer|signed'))
    const nonce = localStorage.getItem(`ian:auth-session:${import.meta.env.VITE_COGNITO_CLIENT_ID}`)
    let finishRevoke
    cognito.revokeHandler = (callback) => { finishRevoke = callback }

    fireEvent.click(screen.getByRole('button', { name: 'logout' }))
    // Local sign-out and the cross-tab notice are synchronous; revocation is not awaited.
    expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out')
    expect(account.signOut).toHaveBeenCalledWith()
    expect(Object.keys(localStorage).filter(key => key.startsWith(prefix))).toEqual([])
    expect(localStorage.getItem(`ian:auth-session:${import.meta.env.VITE_COGNITO_CLIENT_ID}`)).not.toBe(nonce)

    await waitFor(() => expect(cognito.users.at(-1)?.revokeToken).toHaveBeenCalledWith({ token: 'refresh-first', callback: expect.any(Function) }))
    const revoker = cognito.users.at(-1)
    expect(revoker.options).toMatchObject({ Username: 'first@example.com', Pool: cognito.pools.at(-1), Storage: persistentStorage })
    act(() => finishRevoke(new Error('offline')))
    expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out')
  })

  it('swallows synchronous revocation failures and skips revocation without a refresh token', async () => {
    const { prefix } = storedUser('first@example.com')
    localStorage.setItem(`${prefix}.first@example.com.refreshToken`, 'refresh-first')
    mount()
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('first@example.com|viewer|signed'))
    cognito.revokeHandler = () => { throw new Error('network unavailable') }
    fireEvent.click(screen.getByRole('button', { name: 'logout' }))
    await waitFor(() => expect(cognito.users.at(-1)?.revokeToken).toHaveBeenCalled())
    expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out')

    const users = cognito.users.length
    fireEvent.click(screen.getByRole('button', { name: 'logout' }))
    await act(async () => {})
    expect(cognito.users).toHaveLength(users)
  })

  it('revokes the discarded refresh token after MFA setup only when global sign-out failed', async () => {
    const prefix = `CognitoIdentityServiceProvider.${import.meta.env.VITE_COGNITO_CLIENT_ID}`
    const login = async () => {
      fetch.mockResolvedValueOnce(response({
        AuthenticationResult: {
          IdToken: jwt({ email: 'admin@example.com', 'cognito:groups': ['Admins'] }),
          AccessToken: 'access',
          RefreshToken: 'refresh',
        },
      }))
      fireEvent.click(screen.getByRole('button', { name: 'login' }))
      await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('admin@example.com|admin|signed|required'))
      // The real SDK caches these while establishing the session.
      localStorage.setItem(`${prefix}.LastAuthUser`, 'viewer@example.com')
      localStorage.setItem(`${prefix}.viewer@example.com.refreshToken`, 'refresh-admin')
    }
    const revoked = () => cognito.users.flatMap(user => user.revokeToken.mock.calls)
    mount()

    await login()
    fireEvent.click(screen.getByRole('button', { name: 'complete-mfa-setup' }))
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out|not-required'))
    await act(async () => {})
    expect(revoked()).toEqual([])

    cognito.globalSignOutError = new Error('offline')
    await login()
    const adminUser = cognito.users.at(-1)
    fireEvent.click(screen.getByRole('button', { name: 'complete-mfa-setup' }))
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out|not-required'))
    expect(adminUser.signOut).toHaveBeenCalled()
    expect(localStorage.getItem(`${prefix}.viewer@example.com.refreshToken`)).toBeNull()
    await waitFor(() => expect(revoked()).toEqual([[{ token: 'refresh-admin', callback: expect.any(Function) }]]))
  })

  it('clears admin dismissal and ZIP polling keys on explicit logout without touching unrelated preferences', async () => {
    storedUser('admin@example.com', ['Admins'])
    localStorage.setItem('ian-photography-admin-dismissed', JSON.stringify({ 'alarm-API@2026-12-01': Date.now() }))
    localStorage.setItem('photography.zip.album:private-1', JSON.stringify({ startedAt: Date.now(), status: 'processing' }))
    sessionStorage.setItem('photography.zip.album:private-2', JSON.stringify({ startedAt: Date.now(), status: 'processing' }))
    localStorage.setItem('ian-photography-theme', 'dark')

    mount()
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('admin@example.com|admin|signed|enabled'))
    // While signed in, browser storage and dismissals stay intact.
    expect(localStorage.getItem('ian-photography-admin-dismissed')).not.toBeNull()
    expect(sessionStorage.getItem('photography.zip.album:private-2')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'logout' }))
    expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out')
    expect(localStorage.getItem('ian-photography-admin-dismissed')).toBeNull()
    expect(localStorage.getItem('photography.zip.album:private-1')).toBeNull()
    expect(sessionStorage.getItem('photography.zip.album:private-2')).toBeNull()
    expect(localStorage.getItem('ian-photography-theme')).toBe('dark')
  })

  it('keeps logout working when the browser lacks randomUUID', async () => {
    const savedCrypto = globalThis.crypto
    vi.stubGlobal('crypto', {})
    try {
      mount()
      fireEvent.click(screen.getByRole('button', { name: 'logout' }))
      const signal = localStorage.getItem(`ian:auth-session:${import.meta.env.VITE_COGNITO_CLIENT_ID}`)
      expect(signal).toMatch(/^[0-9]+-/)
      expect(screen.getByTestId('state')).toHaveTextContent('ready||viewer|out')
    } finally {
      vi.stubGlobal('crypto', savedCrypto)
    }
  })

})
