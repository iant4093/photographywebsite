import { useEffect, useImperativeHandle, useState } from 'react'
import { createPortal } from 'react-dom'
import { Turnstile } from '@marsidev/react-turnstile'
import { createSecurityCheck, SECURITY_CHECK_SCRIPT_ID } from '../utils/securityCheck'

// Bot protection that stays hidden unless Cloudflare needs a click. Forms hold
// a ref and call `ref.current.run(token => request, signal)`. A `floating` check
// stands over the page, and over an open photo or video, instead of in it, for a
// request the visitor didn't make.
export default function SecurityCheck({ ref, theme = 'light', action, floating = false }) {
    const [attempt, setAttempt] = useState(0)
    const [prompt, setPrompt] = useState('hidden')
    const [{ attachWidget, dispose, handlers, onScriptError, ready, run }] = useState(() => createSecurityCheck({
        restartWidget: () => setAttempt(current => current + 1),
        onPrompt: setPrompt,
    }))
    // Must keep one identity: the widget reloads its script when this changes.
    const [scriptOptions] = useState(() => ({ id: SECURITY_CHECK_SCRIPT_ID, onError: onScriptError }))

    useImperativeHandle(ref, () => ({ ready, run }), [ready, run])
    useEffect(() => dispose, [dispose])

    const className = !floating ? (prompt === 'hidden' ? undefined : 'mb-6')
        : prompt === 'hidden' ? 'pointer-events-none fixed bottom-0 left-0 opacity-0'
            : 'fixed inset-x-0 bottom-4 z-[1100] mx-auto w-fit rounded-xl border border-warm-border bg-cream px-6 py-4 shadow-warm-lg'
    const check = (
        <div className={className} data-above-lightbox={floating || undefined}>
            {prompt === 'needed' && (
                <p role="status" className="mb-3 text-center text-sm text-charcoal">Please complete this quick check to continue.</p>
            )}
            <div className="flex justify-center">
                <Turnstile
                    key={`${theme}-${attempt}`}
                    ref={attachWidget}
                    siteKey={import.meta.env.VITE_TURNSTILE_SITE_KEY}
                    scriptOptions={scriptOptions}
                    options={{ theme, action, appearance: 'interaction-only' }}
                    {...handlers}
                />
            </div>
        </div>
    )
    return floating ? createPortal(check, document.body) : check
}
