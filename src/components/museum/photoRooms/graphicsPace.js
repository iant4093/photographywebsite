// How far behind the graphics side is. A shader is only finished at its first
// draw, over there, while the page goes on handing it more: a new one every
// frame, on a machine that needs longer for each, piles up until one frame
// waits for them all. So: mark() after handing over something heavy, and hold
// the next one back while behind() says the last is still being done.
// behind(2) lets one more wait in line behind the one being done: nobody over
// there is ever idle, so it is as quick as handing over everything at once,
// and no more than two are ever owed.
// Asking never waits. An answer that has not come within `limit` ms is not
// waited for, and until it does come nothing else is: where fences do not work
// all goes on as if there were none. But late is not never. One slow moment
// used to end this for good, and the rest of the room then went over in a heap,
// a second of it. So the pace is kept again from the moment the late one
// answers, and a machine known to answer is given longer before it is late.
const answers = new WeakSet()
const LONGER = 3

export function createGraphicsPace(gl, { limit = 250, now = () => performance.now() } = {}) {
    const context = gl.getContext?.()
    const able = Boolean(context?.fenceSync)
    let late = false
    let owed = []
    let waits = 0
    const letGo = list => { for (const { fence } of list) context.deleteSync(fence) }
    const forget = () => {
        letGo(owed)
        owed = []
        late = false
    }
    return {
        mark() {
            if (!able || late) return
            owed.push({ fence: context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0), since: now(), asked: 0 })
            context.flush()
        },
        behind(line = 1) {
            while (owed.length && context.getSyncParameter(owed[0].fence, context.SYNC_STATUS) === context.SIGNALED) {
                context.deleteSync(owed[0].fence)
                waits = owed.shift().asked
                answers.add(context)
                late = false
                // (The next is only now being done.)
                if (owed.length) owed[0].since = now()
            }
            if (!owed.length || late) return false
            owed[0].asked += 1
            if (now() - owed[0].since < limit * (answers.has(context) ? LONGER : 1)) return owed.length >= line
            late = true
            letGo(owed.splice(1))
            return false
        },
        // How many times the last thing done was still being done when asked after.
        get waits() { return waits },
        forget,
    }
}
