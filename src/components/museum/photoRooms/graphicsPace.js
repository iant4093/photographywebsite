// How far behind the graphics side is. A shader is only finished at its first
// draw, over there, while the page goes on handing it more: a new one every
// frame, on a machine that needs longer for each, piles up until one frame
// waits for them all. So: mark() after handing over something heavy, and hold
// the next one back while behind() says the last is still being done.
// behind(2) lets one more wait in line behind the one being done: nobody over
// there is ever idle, so it is as quick as handing over everything at once,
// and no more than two are ever owed.
// Asking never waits. An answer that has not come within `limit` ms is not
// waited for, and nor is any after it: where fences do not work, or the
// machine is too slow for them to help, all goes on as if there were none.
export function createGraphicsPace(gl, { limit = 250, now = () => performance.now() } = {}) {
    const context = gl.getContext?.()
    let working = Boolean(context?.fenceSync)
    let owed = []
    let waits = 0
    const forget = () => {
        for (const { fence } of owed) context.deleteSync(fence)
        owed = []
    }
    return {
        mark() {
            if (!working) return
            owed.push({ fence: context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0), since: now(), asked: 0 })
            context.flush()
        },
        behind(line = 1) {
            while (owed.length && context.getSyncParameter(owed[0].fence, context.SYNC_STATUS) === context.SIGNALED) {
                context.deleteSync(owed[0].fence)
                waits = owed.shift().asked
                // (The next is only now being done.)
                if (owed.length) owed[0].since = now()
            }
            if (!owed.length) return false
            owed[0].asked += 1
            if (now() - owed[0].since < limit) return owed.length >= line
            working = false
            forget()
            return false
        },
        // How many times the last thing done was still being done when asked after.
        get waits() { return waits },
        forget,
    }
}
