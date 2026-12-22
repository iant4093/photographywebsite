// Cloudflare Turnstile runs out of sight, so nothing on the page tells a
// visitor whether it has finished. This controller lets a form be submitted at
// any time: the request waits for a token, and only fails, with a message worth
// showing, when the check really cannot complete.
export const SECURITY_CHECK_WAIT_MS = 12_000
// Cloudflare accepts a token for five minutes; stop using it a little earlier.
export const SECURITY_CHECK_TOKEN_MAX_AGE_MS = 280_000
export const SECURITY_CHECK_SCRIPT_ID = 'cf-turnstile-script'

export class SecurityCheckError extends Error {
    constructor() {
        super('The security check couldn’t load. Check your connection, pause any ad blocker for this site, then try again.')
        this.name = 'SecurityCheckError'
    }
}

// `restartWidget` mounts a fresh widget after a failure, and `onPrompt` reports whether Cloudflare wants
// the visitor to click ('needed'), has just been satisfied ('done'), or is
// working out of sight ('hidden').
export function createSecurityCheck({ restartWidget, onPrompt }) {
    const waiters = new Set()
    let widget = null
    let token = null
    let failed = false
    let interactive = false

    function rejectAll(error) {
        for (const waiter of [...waiters]) waiter.finish(waiter.reject, error)
    }

    function fail() {
        failed = true
        rejectAll(new SecurityCheckError())
    }

    // A visitor who has been asked to click gets as long as they need. Otherwise
    // the wait keeps running: a failing widget reports an error on every retry,
    // and restarting the wait each time would never let it end.
    function setInteractive(next) {
        if (next === interactive) return
        interactive = next
        for (const waiter of waiters) waiter.schedule()
    }

    function ready(signal) {
        if (signal?.aborted) return Promise.reject(signal.reason)
        if (token && Date.now() - token.issuedAt < SECURITY_CHECK_TOKEN_MAX_AGE_MS) return Promise.resolve(token.value)
        token = null
        if (failed) {
            failed = false
            interactive = false
            onPrompt('hidden')
            restartWidget()
        }
        return new Promise((resolve, reject) => {
            let timer
            const onAbort = () => waiter.finish(reject, signal.reason)
            const waiter = {
                resolve,
                reject,
                schedule() {
                    clearTimeout(timer)
                    if (!interactive) timer = setTimeout(fail, SECURITY_CHECK_WAIT_MS)
                },
                finish(settle, value) {
                    clearTimeout(timer)
                    signal?.removeEventListener('abort', onAbort)
                    waiters.delete(waiter)
                    settle(value)
                },
            }
            signal?.addEventListener('abort', onAbort, { once: true })
            waiters.add(waiter)
            waiter.schedule()
        })
    }

    return {
        // Resolves once a token is available, without using it up.
        ready,
        // Hands one token to `request`. Tokens work once, so a new one is
        // prepared as soon as the request settles.
        async run(request, signal) {
            const value = await ready(signal)
            token = null
            try {
                return await request(value)
            } finally {
                interactive = false
                onPrompt('hidden')
                widget?.reset()
            }
        },
        // Callback ref for the mounted widget.
        attachWidget(instance) { widget = instance },
        dispose() {
            rejectAll(new DOMException('The security check was closed.', 'AbortError'))
        },
        handlers: {
            onSuccess(value) {
                token = { value, issuedAt: Date.now() }
                failed = false
                interactive = false
                for (const waiter of [...waiters]) waiter.finish(waiter.resolve, value)
            },
            // The widget renews an expired token by itself.
            onExpire() { token = null },
            // The widget also retries by itself; waiting requests time out.
            onError() {
                token = null
                setInteractive(false)
            },
            onUnsupported: fail,
            onBeforeInteractive() {
                setInteractive(true)
                onPrompt('needed')
            },
            onAfterInteractive() {
                setInteractive(false)
                onPrompt('done')
            },
        },
        // A blocked script would otherwise stay in the page and stop any later
        // widget from loading it again.
        onScriptError() {
            document.getElementById(SECURITY_CHECK_SCRIPT_ID)?.remove()
            fail()
        },
    }
}
