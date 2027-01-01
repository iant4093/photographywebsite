// Checks that a token is a current Cognito ID token of an administrator with
// two-factor sign-in, by the same rules as backend/functions/auth_helpers.py.
// Nothing here is secret: the issuer and client ID are in the public site, and
// the signing keys are public. Without both settings nobody gets in.

const KEYS_MS = 600_000
const MAX_TOKEN = 16_384
const encoder = new TextEncoder()
const decoder = new TextDecoder()

function bytes(text) {
  const plain = atob(text.replaceAll('-', '+').replaceAll('_', '/'))
  return Uint8Array.from(plain, (letter) => letter.charCodeAt(0))
}

const json = (part) => JSON.parse(decoder.decode(bytes(part)))

export function createAdminCheck({ issuer, clientId, now = () => Date.now(), load = (url) => fetch(url) }) {
  let keys = null
  let loadedAt = -Infinity

  async function signingKey(kid) {
    const missing = !keys?.some((key) => key.kid === kid)
    // An unknown key ID reloads the set, at most every 30 seconds.
    if (now() - loadedAt > KEYS_MS || (missing && now() - loadedAt > 30_000)) {
      loadedAt = now()
      const response = await load(`${issuer}/.well-known/jwks.json`)
      keys = (await response.json()).keys
    }
    const key = keys?.find((entry) => entry.kid === kid && entry.kty === 'RSA')
    return key && crypto.subtle.importKey('jwk', { kty: key.kty, n: key.n, e: key.e },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  }

  // The time the token runs out, or 0 when it isn't an administrator's.
  return async function adminUntil(token) {
    if (!issuer || !clientId || typeof token !== 'string' || token.length > MAX_TOKEN) return 0
    try {
      const [head, body, signature, extra] = token.split('.')
      const header = json(head)
      if (extra !== undefined || header.alg !== 'RS256' || typeof header.kid !== 'string') return 0
      const claims = json(body)
      const until = Number(claims.exp) * 1000
      const groups = Array.isArray(claims['cognito:groups']) ? claims['cognito:groups'] : []
      if (claims.iss !== issuer || claims.aud !== clientId || claims.token_use !== 'id' || !(until > now())
        || !groups.includes('Admins') || claims.admin_mfa !== 'enabled') return 0
      const key = await signingKey(header.kid)
      const signed = key && await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(signature), encoder.encode(`${head}.${body}`))
      return signed ? until : 0
    } catch {
      return 0
    }
  }
}
