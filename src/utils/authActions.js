import { cognitoOperation } from './cognitoOperation'

// Loaded when signing in or configuring MFA, alongside the lazy Cognito SDK.
function safeLoginError(status) {
    if (status === 429) return 'Too many login attempts. Please wait and try again.'
    if (status === 401) return 'Incorrect email or password.'
    if (status === 403) return 'The security check expired. Please try again.'
    return 'Sign in is temporarily unavailable. Please try again.'
}

function requestBody(kind, input) {
    const { email, turnstileToken, challengeSession } = input
    if (kind === 'login') return { email, password: input.password, turnstileToken }
    if (kind === 'passkey') return { email, method: 'passkey', turnstileToken }
    if (kind === 'password') return { email, newPassword: input.newPassword, session: challengeSession, turnstileToken }
    if (kind === 'passkey-complete') return { email, challengeName: 'WEB_AUTHN', credential: input.credential, session: challengeSession }
    return { email, challengeName: 'SOFTWARE_TOKEN_MFA', code: input.code, session: challengeSession, turnstileToken }
}

export async function requestAuthentication(kind, input, { timeoutMs = 20_000 } = {}) {
    // Both 'login' (password) and 'passkey' start a sign-in at /login.
    const login = kind === 'login' || kind === 'passkey'
    const body = requestBody(kind, input)
    const apiBase = import.meta.env.VITE_API_BASE_URL || '/api'
    const controller = new AbortController()
    const cancel = () => controller.abort(new DOMException('Sign in cancelled.', 'AbortError'))
    if (input.signal?.aborted) cancel()
    else input.signal?.addEventListener('abort', cancel, { once: true })
    const timer = setTimeout(() => controller.abort(new Error(safeLoginError(503))), timeoutMs)
    // Keep the deadline around body consumption as well as receiving headers.
    const wait = promise => new Promise((resolve, reject) => {
        const stop = () => reject(controller.signal.reason)
        if (controller.signal.aborted) stop()
        else controller.signal.addEventListener('abort', stop, { once: true })
        Promise.resolve(promise).then(resolve, reject).finally(() => controller.signal.removeEventListener('abort', stop))
    })
    let response, data
    try {
        controller.signal.throwIfAborted()
        response = await wait(fetch(`${apiBase}/login${login ? '' : '/challenge'}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
            signal: controller.signal,
        }))
        data = await wait(response.json().catch(() => ({})))
        controller.signal.throwIfAborted()
    } catch (error) {
        // fetch rejects with a TypeError ("Failed to fetch") when offline;
        // show the same wording as an unavailable sign-in service.
        if (error instanceof TypeError) throw new Error(safeLoginError(503), { cause: error })
        throw error
    } finally {
        clearTimeout(timer)
        input.signal?.removeEventListener('abort', cancel)
        controller.abort()
    }
    if (!response.ok) {
        if (kind === 'passkey-complete') {
            throw new Error(response.status === 401 || response.status === 400
                ? 'Your passkey wasn’t accepted. Try again or sign in with your password.'
                : 'Passkey sign-in is temporarily unavailable. Please try again.')
        }
        if (kind === 'passkey') {
            throw new Error(response.status === 401 || response.status === 400
                ? 'Passkey sign-in isn’t available for this account. Use your password.'
                : safeLoginError(response.status))
        }
        if (login) {
            const error = new Error(safeLoginError(response.status))
            error.code = response.status === 401 ? 'NotAuthorizedException' : 'LoginFailed'
            throw error
        }
        if (kind === 'password') {
            throw new Error(response.status === 400
                ? 'Choose a stronger password and try again.'
                : 'Password setup is temporarily unavailable. Please try again.')
        }
        throw new Error(response.status === 401 || response.status === 400
            ? 'That verification code was not accepted. Try a fresh code.'
            : 'Verification is temporarily unavailable. Please try again.')
    }
    if (kind === 'passkey') {
        if (data.ChallengeName !== 'WEB_AUTHN' || !data.Session || !data.CredentialRequestOptions?.challenge) {
            throw new Error('Passkey sign-in is temporarily unavailable. Please try again.')
        }
        return data
    }
    const challenge = kind === 'password' ? data.ChallengeName
        : login && ['NEW_PASSWORD_REQUIRED', 'SOFTWARE_TOKEN_MFA'].includes(data.ChallengeName)
    if (challenge) return data
    if (!data.AuthenticationResult) throw new Error('The sign-in response was incomplete.')
    return { AuthenticationResult: data.AuthenticationResult }
}

async function validateSession(user, assertCurrent) {
    const session = await cognitoOperation(user, (scoped, done) => scoped.getSession(done), { assertCurrent })
    if (!session?.isValid()) throw new Error('Your session has expired. Please sign in again.')
    assertCurrent()
}

export async function beginMfaSetup(user, assertCurrent) {
    await validateSession(user, assertCurrent)
    // Check the provider after a prior ambiguous setup before replacing it.
    const data = await cognitoOperation(user, (scoped, done) => scoped.getUserData(done, { bypassCache: true }), { assertCurrent })
    if ((data?.UserMFASettingList || []).includes('SOFTWARE_TOKEN_MFA')) {
        throw new Error('Two-factor authentication is already enabled. Sign in again to continue.')
    }
    return cognitoOperation(user, (scoped, done) => scoped.associateSoftwareToken({
        associateSecretCode: secret => done(null, secret),
        onFailure: () => done(new Error('Authenticator setup could not be started. Please try again.')),
    }), { assertCurrent })
}

export async function completeMfaSetup(user, code, assertCurrent) {
    if (!/^[0-9]{6}$/.test(code || '')) throw new Error('Enter the 6-digit code from your authenticator app.')
    await validateSession(user, assertCurrent)
    const data = await cognitoOperation(user, (scoped, done) => scoped.getUserData(done, { bypassCache: true }), { assertCurrent })
    if (!(data?.UserMFASettingList || []).includes('SOFTWARE_TOKEN_MFA')) {
        await cognitoOperation(user, (scoped, done) => scoped.verifySoftwareToken(code, 'Ian Truong Photography admin', {
            onSuccess: value => done(null, value),
            onFailure: () => done(new Error('That verification code was not accepted. Try a fresh code.')),
        }), { assertCurrent })
        await cognitoOperation(user, (scoped, done) => scoped.setUserMfaPreference(null,
            { Enabled: true, PreferredMfa: true }, error => done(error
                ? new Error('Two-factor authentication could not be activated. Please try again.') : null)), { assertCurrent })
    }
    let globallySignedOut = true
    try {
        await cognitoOperation(user, (scoped, done) => scoped.globalSignOut({
            onSuccess: value => done(null, value),
            onFailure: error => done(error || new Error('Sign out failed')),
        }), { assertCurrent })
    } catch {
        globallySignedOut = false
        // A timeout is also ambiguous; always fence local credential cleanup.
        assertCurrent()
        user.signOut()
    }
    assertCurrent()
    return { globallySignedOut }
}

// Passkeys (WebAuthn credentials) are managed with the signed-in user's own
// access token. The Cognito SDK has no wrappers for these operations, so they
// go through its low-level client, still bounded by cognitoOperation.
async function accessTokenRequest(user, assertCurrent, operation, params, failureMessage) {
    const session = await cognitoOperation(user, (scoped, done) => scoped.getSession(done), { assertCurrent })
    if (!session?.isValid()) throw new Error('Your session has expired. Please sign in again.')
    assertCurrent()
    const AccessToken = session.getAccessToken().getJwtToken()
    return cognitoOperation(user, (scoped, done) => scoped.client.request(
        operation,
        { ...params, AccessToken },
        (error, data) => done(error ? new Error(failureMessage) : null, data),
    ), { assertCurrent })
}

function passkeySummary(credential) {
    const created = Number(credential.CreatedAt)
    return {
        id: credential.CredentialId,
        name: credential.FriendlyCredentialName || 'Passkey',
        createdAt: Number.isFinite(created) ? new Date(created * 1000) : null,
        attachment: credential.AuthenticatorAttachment || '',
    }
}

export async function readPasskeys(user, assertCurrent) {
    const passkeys = []
    let NextToken
    do {
        const data = await accessTokenRequest(user, assertCurrent, 'ListWebAuthnCredentials',
            { MaxResults: 20, ...(NextToken ? { NextToken } : {}) },
            'Your passkeys couldn’t be loaded. Please try again.')
        passkeys.push(...(data?.Credentials || []).map(passkeySummary))
        NextToken = data?.NextToken
    } while (NextToken && passkeys.length < 100)
    const userData = await cognitoOperation(user, (scoped, done) => scoped.getUserData(done, { bypassCache: true }), { assertCurrent })
    const settings = userData?.UserMFASettingList || []
    return {
        passkeys,
        totpEnabled: settings.includes('SOFTWARE_TOKEN_MFA'),
        passkeySignInEnabled: settings.includes('WEB_AUTHN_MFA'),
    }
}

export async function beginPasskeySetup(user, assertCurrent) {
    const data = await accessTokenRequest(user, assertCurrent, 'StartWebAuthnRegistration', {},
        'Passkey setup couldn’t be started. Please try again.')
    if (!data?.CredentialCreationOptions?.challenge) throw new Error('Passkey setup couldn’t be started. Please try again.')
    return data.CredentialCreationOptions
}

// Passkey sign-in for an account that also has an authenticator app needs
// Cognito's per-account passkey MFA setting. Cognito only accepts it alongside
// the authenticator-app setting, which is resent unchanged (on, preferred).
export async function setPasskeySignIn(user, enabled, assertCurrent) {
    await accessTokenRequest(user, assertCurrent, 'SetUserMFAPreference', {
        SoftwareTokenMfaSettings: { Enabled: true, PreferredMfa: true },
        WebAuthnMfaSettings: { Enabled: enabled },
    }, enabled
        ? 'Your passkey was saved, but passkey sign-in couldn’t be turned on. Try again.'
        : 'Passkey sign-in couldn’t be turned off. Please try again.')
}

export async function completePasskeySetup(user, credential, assertCurrent) {
    await accessTokenRequest(user, assertCurrent, 'CompleteWebAuthnRegistration', { Credential: credential },
        'The passkey couldn’t be saved. Please try again.')
    await setPasskeySignIn(user, true, assertCurrent)
}

export async function deletePasskey(user, credentialId, remaining, assertCurrent) {
    await accessTokenRequest(user, assertCurrent, 'DeleteWebAuthnCredential', { CredentialId: credentialId },
        'The passkey couldn’t be removed. Please try again.')
    if (remaining === 0) {
        // With no passkeys left the flag does nothing; clearing it is tidy, not required.
        try { await setPasskeySignIn(user, false, assertCurrent) } catch { /* Best effort. */ }
    }
}
