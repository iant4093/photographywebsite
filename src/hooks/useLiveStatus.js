import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/auth'
import { checkGallery, GALLERY_RECHECK_MS, onThisClock, statusDeskUrl } from '../utils/liveStatus'
import { museumMultiplayerUrl } from '../utils/museumMultiplayerJoin'

const ALIVE_MS = 45_000
const TICK_MS = 15_000
const GIVE_UP_MS = 10_000
const ROOM_URL = museumMultiplayerUrl(import.meta.env.VITE_MULTIPLAYER_URL)

// The last gallery check is shared by Overview and Site health.
let lastGallery = null

// The time, kept current while the page is in view, so "up" never outlives its report.
export function useNow() {
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        const tick = () => setNow(Date.now())
        const timer = setInterval(tick, TICK_MS)
        document.addEventListener('visibilitychange', tick)
        return () => {
            clearInterval(timer)
            document.removeEventListener('visibilitychange', tick)
        }
    }, [])
    return now
}

// Holds one connection to the status desk while the page is in view. The desk
// sends every new report by itself, so there is no polling.
export function useOnionStatus(roomUrl = ROOM_URL) {
    const { getIdToken } = useAuth()
    const url = statusDeskUrl(roomUrl)
    const [status, setStatus] = useState(null)
    const [link, setLink] = useState(url ? 'connecting' : 'failed')
    const [attempt, setAttempt] = useState(0)
    const line = useRef(null)

    useEffect(() => {
        if (!url) return undefined
        let socket = null
        let retry = 0
        let retryTimer = 0
        let giveUp = 0
        let alive = 0
        let heard = 0
        let ended = false

        const drop = () => {
            clearTimeout(giveUp)
            clearInterval(alive)
            line.current = null
            if (!socket) return
            socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null
            if (socket.readyState < 2) socket.close()
            socket = null
        }
        const failed = () => {
            drop()
            if (ended || document.hidden) return
            setLink('failed')
            retry += 1
            retryTimer = setTimeout(open, Math.min(60_000, 2_000 * 2 ** retry))
        }
        const open = async () => {
            clearTimeout(retryTimer)
            drop()
            giveUp = setTimeout(failed, GIVE_UP_MS)
            let token
            let opened
            try {
                token = await getIdToken()
                if (ended || document.hidden) return
                opened = new WebSocket(url)
            } catch {
                failed()
                return
            }
            socket = opened
            socket.onopen = () => opened.send(JSON.stringify({ type: 'sign-in', token }))
            socket.onmessage = (event) => {
                heard = Date.now()
                let message = null
                try { message = JSON.parse(event.data) } catch { /* Not the desk. */ }
                if (message?.type !== 'status') return
                clearTimeout(giveUp)
                retry = 0
                line.current = opened
                setStatus(onThisClock(message))
                setLink('open')
            }
            socket.onclose = socket.onerror = failed
            // The desk repeats this word. Silence means the connection died, as after the computer slept.
            heard = Date.now()
            alive = setInterval(() => {
                if (Date.now() - heard > 2 * ALIVE_MS) failed()
                else if (opened.readyState === 1) opened.send('{"type":"alive"}')
            }, ALIVE_MS)
        }
        const seen = () => {
            if (document.hidden) {
                clearTimeout(retryTimer)
                drop()
            } else if (!socket) {
                setLink('connecting')
                open()
            }
        }
        if (!document.hidden) open()
        document.addEventListener('visibilitychange', seen)
        return () => {
            ended = true
            document.removeEventListener('visibilitychange', seen)
            clearTimeout(retryTimer)
            drop()
        }
    }, [attempt, getIdToken, url])

    const check = useCallback(() => {
        if (line.current) line.current.send('{"type":"check"}')
        else if (url) {
            setLink('connecting')
            setAttempt((count) => count + 1)
        }
    }, [url])
    const letIn = useCallback((id) => line.current?.send(JSON.stringify({ type: 'let-in', id })), [])
    return { status, link, check, letIn }
}

export function useGalleryStatus(url = ROOM_URL) {
    const [result, setResult] = useState(lastGallery)
    const [checking, setChecking] = useState(Boolean(url) && !lastGallery)
    const running = useRef(false)

    const check = useCallback(async () => {
        if (!url || running.current) return
        running.current = true
        setChecking(true)
        lastGallery = await checkGallery(url)
        running.current = false
        setResult(lastGallery)
        setChecking(false)
    }, [url])

    useEffect(() => {
        const due = () => {
            if (!document.hidden && (!lastGallery || Date.now() - lastGallery.at >= GALLERY_RECHECK_MS)) check()
        }
        const first = setTimeout(due, 0)
        const timer = setInterval(due, 30_000)
        document.addEventListener('visibilitychange', due)
        return () => {
            clearTimeout(first)
            clearInterval(timer)
            document.removeEventListener('visibilitychange', due)
        }
    }, [check])

    return { result, checking, check }
}
