// How far behind the graphics side is. A shader is only finished at its first
// draw, over there, while the page goes on handing it more: a new one every
// frame, on a machine that needs longer for each, piles up until one frame
// waits for them all. So: mark() after handing over something heavy, and hold
// the next one back while behind() says the last is still being done.
// Asking never waits. An answer that has not come within `limit` ms is not
// waited for, and nor is any after it: where fences do not work, or the
// machine is too slow for them to help, all goes on as if there were none.
export function createGraphicsPace(gl, { limit = 250, now = () => performance.now() } = {}) {
    const context = gl.getContext?.()
    let working = Boolean(context?.fenceSync)
    let fence = null
    let since = 0
    let asked = 0
    let waits = 0
    const forget = () => {
        if (fence) context.deleteSync(fence)
        fence = null
    }
    return {
        mark() {
            if (!working) return
            forget()
            fence = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0)
            since = now()
            asked = 0
            context.flush()
        },
        behind() {
            if (!fence) return false
            if (context.getSyncParameter(fence, context.SYNC_STATUS) !== context.SIGNALED) {
                asked += 1
                if (now() - since < limit) return true
                working = false
            }
            waits = asked
            forget()
            return false
        },
        // How many times the last thing marked was still being done when asked after.
        get waits() { return waits },
        forget,
    }
}
