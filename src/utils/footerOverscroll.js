// Misty only listens to someone who has stopped at the bottom: scrolling into
// the footer, momentum tails, and quick flicks never count.
const REST_MS = 2000
const RELEASE_MS = 550
const WHEEL_PULL_PX = 650
const WHEEL_PULL_MS = 900
const TOUCH_PULL_PX = 200
const TOUCH_PULL_MS = 650
const LAYOUT_SETTLE_MS = 750
const LOADING_CONTENT = '[aria-busy="true"], .animate-spin, .skeleton-shimmer'
const INTERACTIVE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="slider"], [role="listbox"], [role="dialog"], [aria-modal="true"]'

// A pull only arms after the page has sat still at the footer for REST_MS with
// no scroll input. Once armed, its natural taper must not erase progress.
export function installFooterOverscroll({ onAttempt, onTrigger, onProgress, onCancel }) {
    let bottomSince = null
    let lastWheelAt = -Infinity
    let lastInputAt = -Infinity
    let wheelArmed = false
    let distance = 0
    let startedAt = null
    let warmed = false
    let triggered = false
    let releaseTimer
    let touch = null
    let activeKey = null
    const root = document.scrollingElement || document.documentElement
    const content = document.getElementById('main-content') || document.querySelector('main') || document.body
    let pageHeight = root.scrollHeight
    let wasLoading = null
    let stableSince = performance.now()
    let settleTimer

    const resetPull = () => {
        clearTimeout(releaseTimer)
        distance = 0
        startedAt = null
        warmed = false
        triggered = false
        wheelArmed = false
        onProgress?.(0)
    }

    const pageReady = () => {
        const height = root.scrollHeight
        const loading = document.readyState !== 'complete'
            || content.matches(LOADING_CONTENT) || Boolean(content.querySelector(LOADING_CONTENT))
        if (loading || loading !== wasLoading || Math.abs(height - pageHeight) > 2) {
            const changed = loading !== wasLoading || Math.abs(height - pageHeight) > 2
            pageHeight = height
            wasLoading = loading
            stableSince = performance.now()
            clearTimeout(settleTimer)
            if (!loading) settleTimer = setTimeout(updateBottom, LAYOUT_SETTLE_MS)
            bottomSince = null
            touch = null
            activeKey = null
            resetPull()
            if (changed) onCancel?.()
        }
        return !loading && performance.now() - stableSince >= LAYOUT_SETTLE_MS
    }

    const atFooter = () => {
        if (!pageReady()) return false
        const footer = document.querySelector('.linen-footer')
        if (!footer || document.visibilityState === 'hidden') return false
        const viewport = window.innerHeight
        const rect = footer.getBoundingClientRect()
        const bodyStyle = getComputedStyle(document.body)
        const rootStyle = getComputedStyle(document.documentElement)
        return rect.height > 0 && rect.bottom <= viewport + 12 && rect.bottom > 0
            && root.scrollHeight - viewport - Math.max(0, window.scrollY) <= 12
            && !document.querySelector('[aria-modal="true"], dialog[open]')
            && !['hidden', 'clip'].includes(bodyStyle.overflowY || bodyStyle.overflow)
            && !['hidden', 'clip'].includes(rootStyle.overflowY || rootStyle.overflow)
    }

    // Rested: at the footer, and no scroll, wheel, drag, or key input for REST_MS.
    const rested = now => bottomSince !== null && now - bottomSince >= REST_MS && now - lastInputAt >= REST_MS
    const markInput = () => { lastInputAt = performance.now() }
    const onScroll = () => { markInput(); updateBottom() }

    const updateBottom = () => {
        if (!atFooter()) {
            bottomSince = null
            resetPull()
            touch = null
        } else if (bottomSince === null) {
            bottomSince = performance.now()
        }
    }

    const eligibleTarget = (target, keyboard = false) => {
        if (!(target instanceof Element) || target.closest(INTERACTIVE)
            || (keyboard && target.closest('a, button'))) return false
        // Scrolling a panel belongs to that panel, even at its own bottom.
        for (let node = target; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
            const style = getComputedStyle(node)
            if (/(auto|scroll)/.test(`${style.overflowY} ${style.overflowX}`)
                && (node.scrollHeight > node.clientHeight + 2 || node.scrollWidth > node.clientWidth + 2)) return false
        }
        return true
    }

    const applyPull = (nextDistance, requiredDistance, requiredMs) => {
        if (triggered) return
        const now = performance.now()
        startedAt ??= now
        distance = nextDistance
        const progress = Math.min(1, distance / requiredDistance)
        if (!warmed && distance >= requiredDistance * 0.2) {
            warmed = true
            onAttempt?.()
        }
        onProgress?.(progress)
        if (progress >= 1 && now - startedAt >= requiredMs) {
            triggered = true
            onProgress?.(0)
            onTrigger()
        }
    }

    const onWheel = (event) => {
        const now = performance.now()
        const wasRested = (updateBottom(), rested(now))
        lastInputAt = now
        if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey
            || event.deltaY < -6 || !eligibleTarget(event.target)) {
            resetPull()
            return
        }
        // Small sign changes and sideways jitter are common during a real
        // trackpad pull. Leave existing progress alone until the release timer.
        if (event.deltaY < 0.5 || Math.abs(event.deltaX) >= event.deltaY) return
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1
        const delta = event.deltaY * unit
        if (now - lastWheelAt > RELEASE_MS) resetPull()
        lastWheelAt = now
        if (bottomSince === null) {
            resetPull()
            return
        }
        // Only a gesture that begins after resting at the footer can arm.
        if (!wheelArmed) {
            wheelArmed = wasRested
            if (!wheelArmed) return
        }
        clearTimeout(releaseTimer)
        releaseTimer = setTimeout(resetPull, RELEASE_MS)
        applyPull(distance + Math.min(delta, 80), WHEEL_PULL_PX, WHEEL_PULL_MS)
    }

    const onTouchStart = (event) => {
        resetPull()
        updateBottom()
        touch = pageReady() && !event.defaultPrevented && event.touches.length === 1
            && eligibleTarget(event.target) && rested(performance.now())
            ? { x: event.touches[0].clientX, bottomY: event.touches[0].clientY, id: event.touches[0].identifier }
            : null
        if (touch) startedAt = performance.now()
    }
    const cancelTouch = () => {
        touch = null
        resetPull()
    }
    const onTouchMove = (event) => {
        markInput()
        if (!touch) return
        const current = event.touches[0]
        if (event.defaultPrevented || event.touches.length !== 1 || current.identifier !== touch.id
            || Math.abs(current.clientX - touch.x) > 60 || !eligibleTarget(event.target)) {
            cancelTouch()
            return
        }
        updateBottom()
        if (bottomSince === null) {
            cancelTouch()
            return
        }
        // Keep the finger down and pulling upward; any reversal starts over.
        const travel = Math.max(0, touch.bottomY - current.clientY)
        if (travel < distance - 6) {
            cancelTouch()
            return
        }
        if (travel > 0) applyPull(travel, TOUCH_PULL_PX, TOUCH_PULL_MS)
    }
    const onKeyDown = (event) => {
        if (['ArrowUp', 'PageUp', 'Home', 'Escape'].includes(event.key)) {
            activeKey = null
            resetPull()
        }
        if (!['ArrowDown', 'PageDown', 'End', ' '].includes(event.key)
            || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
        const now = performance.now()
        const wasRested = (updateBottom(), rested(now))
        lastInputAt = now
        if (bottomSince === null || !eligibleTarget(event.target, true)) {
            activeKey = null
            resetPull()
            return
        }
        if (!event.repeat) { resetPull(); activeKey = wasRested ? event.key : null }
        if (activeKey !== event.key) return
        clearTimeout(releaseTimer)
        releaseTimer = setTimeout(resetPull, RELEASE_MS + 400)
        applyPull(distance + 48, WHEEL_PULL_PX, WHEEL_PULL_MS)
    }
    const onKeyUp = () => {
        if (activeKey) markInput()
        activeKey = null
        resetPull()
    }
    const onBlur = () => {
        bottomSince = null
        activeKey = null
        cancelTouch()
    }

    // Mobile toolbars resize the viewport mid-scroll: restart the rest timer.
    const onResize = () => { onBlur(); updateBottom() }

    const listeners = [
        [window, 'scroll', onScroll], [window, 'resize', onResize],
        [window, 'load', updateBottom], [document, 'readystatechange', updateBottom],
        [window, 'wheel', onWheel], [window, 'touchstart', onTouchStart],
        [window, 'touchmove', onTouchMove], [window, 'touchend', cancelTouch],
        [window, 'touchcancel', cancelTouch], [window, 'keydown', onKeyDown],
        [window, 'keyup', onKeyUp], [window, 'blur', onBlur], [document, 'visibilitychange', onBlur],
    ]
    const resizeObserver = new ResizeObserver(updateBottom)
    resizeObserver.observe(document.body)
    const contentObserver = new MutationObserver(updateBottom)
    contentObserver.observe(content, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-busy'] })
    for (const [target, type, handler] of listeners) target.addEventListener(type, handler, { passive: true })
    updateBottom()
    return () => {
        clearTimeout(releaseTimer)
        clearTimeout(settleTimer)
        resizeObserver.disconnect()
        contentObserver.disconnect()
        for (const [target, type, handler] of listeners) target.removeEventListener(type, handler)
    }
}
