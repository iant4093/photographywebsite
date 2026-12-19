// Remembers, on this device only, whether an email last signed in with a
// passkey, so the email-first login can open the passkey prompt directly.
// Only a SHA-256 of the normalized email is stored, never the address, and
// nothing about it is sent to the server: the hint cannot reveal accounts.

const STORAGE_KEY = 'itp.login.passkeyEmail'

export function normalizeEmail(value) {
    return String(value || '').trim().toLowerCase()
}

async function emailDigest(email) {
    const subtle = globalThis.crypto?.subtle
    if (!subtle) return ''
    const bytes = new TextEncoder().encode(`itp-login-hint:${normalizeEmail(email)}`)
    const digest = await subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

function storage() {
    try { return globalThis.localStorage || null } catch { return null }
}

export async function prefersPasskey(email) {
    try {
        const stored = storage()?.getItem(STORAGE_KEY)
        if (!stored) return false
        return stored === await emailDigest(email)
    } catch {
        return false
    }
}

export async function rememberLoginMethod(email, method) {
    try {
        const store = storage()
        if (!store) return
        const digest = await emailDigest(email)
        if (!digest) return
        if (method === 'passkey') store.setItem(STORAGE_KEY, digest)
        else if (store.getItem(STORAGE_KEY) === digest) store.removeItem(STORAGE_KEY)
    } catch { /* A hint is optional; never block sign-in on storage. */ }
}
