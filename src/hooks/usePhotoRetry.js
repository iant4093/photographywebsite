import { useCallback, useEffect, useRef, useState } from 'react'
import { cacheBustedSource, isPrivateMediaSource } from '../utils/imageRetry'

const RETRY_DELAYS_MS = [1500, 4000]

// A photo that fails to load is asked for twice more, then reported as failed
// until the visitor tries again or the connection comes back.
export default function usePhotoRetry(id) {
    const [state, setState] = useState({ id, attempt: 0, round: 0, failed: false })
    const current = state.id === id ? state : { id, attempt: 0, round: 0, failed: false }
    const { attempt, round, failed } = current
    const timer = useRef(0)

    useEffect(() => () => window.clearTimeout(timer.current), [id])

    const settle = useCallback(() => window.clearTimeout(timer.current), [])
    const report = useCallback(() => {
        window.clearTimeout(timer.current)
        const delay = RETRY_DELAYS_MS[attempt]
        if (delay === undefined) setState({ id, attempt, round, failed: true })
        else timer.current = window.setTimeout(() => setState({ id, attempt: attempt + 1, round, failed: false }), delay)
    }, [id, attempt, round])
    const tryAgain = useCallback(() => setState({ id, attempt: 0, round: round + 1, failed: false }), [id, round])

    useEffect(() => {
        if (!failed) return undefined
        window.addEventListener('online', tryAgain)
        return () => window.removeEventListener('online', tryAgain)
    }, [failed, tryAgain])

    const repeat = round * (RETRY_DELAYS_MS.length + 1) + attempt
    const sourceFor = (src) => repeat && isPrivateMediaSource(src) ? cacheBustedSource(src, repeat) : src
    return {
        // A new element asks again; the same one would keep its failed answer.
        repeat,
        firstAttempt: attempt === 0,
        failed,
        sourceFor,
        // One missing size must not stop the photo's main file, so the last try
        // leaves the sizes out. Until then a phone never asks for the full file.
        srcSetFor: (srcSet) => attempt < RETRY_DELAYS_MS.length && srcSet
            ? srcSet.split(', ').map((candidate) => {
                const [url, width] = candidate.split(' ')
                return `${sourceFor(url)} ${width}`
            }).join(', ')
            : undefined,
        report,
        settle,
        tryAgain,
    }
}
