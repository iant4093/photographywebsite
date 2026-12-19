// Browser side of passkeys. Cognito sends and expects the WebAuthn JSON forms
// (base64url strings); navigator.credentials works with bytes. Newer browsers
// convert natively (parse*OptionsFromJSON / toJSON); the fallbacks cover the
// rest, including credentials proxied by password-manager extensions.

export function passkeysSupported() {
    return typeof window !== 'undefined'
        && typeof window.PublicKeyCredential === 'function'
        && typeof navigator !== 'undefined'
        && typeof navigator.credentials?.get === 'function'
        && typeof navigator.credentials?.create === 'function'
}

function fromBase64Url(value) {
    const base64 = String(value).replace(/-/g, '+').replace(/_/g, '/')
    const binary = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '='))
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
    return bytes.buffer
}

function toBase64Url(buffer) {
    if (!buffer) return undefined
    const bytes = new Uint8Array(buffer instanceof ArrayBuffer ? buffer : buffer.buffer)
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function withBinaryIds(descriptors) {
    return (descriptors || []).map(descriptor => ({ ...descriptor, id: fromBase64Url(descriptor.id) }))
}

function requestOptions(json) {
    const parse = window.PublicKeyCredential.parseRequestOptionsFromJSON
    if (typeof parse === 'function') return parse.call(window.PublicKeyCredential, json)
    return { ...json, challenge: fromBase64Url(json.challenge), allowCredentials: withBinaryIds(json.allowCredentials) }
}

function creationOptions(json) {
    const parse = window.PublicKeyCredential.parseCreationOptionsFromJSON
    if (typeof parse === 'function') return parse.call(window.PublicKeyCredential, json)
    return {
        ...json,
        challenge: fromBase64Url(json.challenge),
        user: { ...json.user, id: fromBase64Url(json.user.id) },
        excludeCredentials: withBinaryIds(json.excludeCredentials),
    }
}

function credentialJson(credential) {
    if (typeof credential.toJSON === 'function') {
        try {
            const json = credential.toJSON()
            if (json?.response?.clientDataJSON) return json
        } catch { /* Fall back to manual encoding. */ }
    }
    const { response } = credential
    const json = {
        id: credential.id,
        rawId: toBase64Url(credential.rawId),
        type: credential.type,
        authenticatorAttachment: credential.authenticatorAttachment || undefined,
        clientExtensionResults: credential.getClientExtensionResults?.() || {},
        response: { clientDataJSON: toBase64Url(response.clientDataJSON) },
    }
    if (response.attestationObject) {
        json.response.attestationObject = toBase64Url(response.attestationObject)
        json.response.transports = response.getTransports?.() || []
    } else {
        json.response.authenticatorData = toBase64Url(response.authenticatorData)
        json.response.signature = toBase64Url(response.signature)
        if (response.userHandle) json.response.userHandle = toBase64Url(response.userHandle)
    }
    return json
}

export async function getPasskeyAssertion(optionsJson, { signal } = {}) {
    const credential = await navigator.credentials.get({ publicKey: requestOptions(optionsJson), signal })
    if (!credential) throw new DOMException('No passkey was chosen.', 'NotAllowedError')
    return credentialJson(credential)
}

export async function createPasskey(optionsJson, { signal } = {}) {
    const credential = await navigator.credentials.create({ publicKey: creationOptions(optionsJson), signal })
    if (!credential) throw new DOMException('No passkey was created.', 'NotAllowedError')
    return credentialJson(credential)
}

// NotAllowedError covers a closed prompt, a timeout, no matching passkey on
// this device, and Safari refusing a prompt that started too long after the
// click. The UI offers a fresh click to retry in every case.
export function passkeyErrorMessage(error, mode = 'sign-in') {
    if (error?.name === 'InvalidStateError' && mode === 'setup') return 'This device already has a passkey for your account.'
    if (error?.name === 'SecurityError') return 'Passkeys only work on the live site address.'
    if (error?.name === 'NotAllowedError' || error?.name === 'AbortError') {
        return mode === 'setup'
            ? 'The passkey wasn’t saved. The prompt was closed or timed out.'
            : 'The passkey prompt was closed, timed out, or found no passkey for this account.'
    }
    return mode === 'setup' ? 'The passkey couldn’t be created on this device.' : 'Passkey sign-in didn’t work on this device.'
}
