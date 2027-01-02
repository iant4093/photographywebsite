import { useEffect, useRef, useState } from 'react'
import { browserName, speedTestReport, speedTestVerdict } from '../../utils/museumSpeedTest'
import { createSpeedWalk, SpeedTestStopped } from './museumSpeedWalk'
import './MuseumSpeedTest.css'

// ?speed-test: the gallery walks through itself for about a minute and says how
// smoothly that went here, for computers and phones nobody can measure from afar.
// Nothing leaves the page; whoever ran it may copy the result.
const WHY = {
    stopped: 'You stopped the test before it was through.',
    interrupted: 'The test needs this page in front the whole time. Something paused it.',
    empty: 'There is no album here to walk through.',
}

function deviceOf(gl) {
    const context = gl.getContext()
    const names = context.getExtension('WEBGL_debug_renderer_info')
    const graphics = (names && context.getParameter(names.UNMASKED_RENDERER_WEBGL)) || context.getParameter(context.RENDERER)
    return {
        graphics,
        browser: browserName(navigator.userAgent),
        screen: `${window.innerWidth} × ${window.innerHeight} at ${Math.round(window.devicePixelRatio * 100) / 100}×`,
        picture: `${gl.domElement.width} × ${gl.domElement.height}`,
        cores: navigator.hardwareConcurrency ?? '?',
        memory: navigator.deviceMemory,
    }
}
const buildOf = () => document.querySelector('script[src*="/assets/app-"]')?.src.match(/app-([\w-]+)\.js/)?.[1] ?? ''

export default function MuseumSpeedTest({ stage, ready, onStart, onEnd }) {
    const [state, setState] = useState({ phase: 'asking' })
    const [copied, setCopied] = useState(false)
    // (From the address being asked for until somebody can go in.)
    const loading = useRef(0)
    useEffect(() => { if (ready) loading.current ||= performance.now() }, [ready])
    const running = useRef(null)
    useEffect(() => () => running.current?.abort(), [])

    const run = async () => {
        running.current = new AbortController()
        setState({ phase: 'running', name: 'Getting ready', index: -1 })
        setCopied(false)
        onStart()
        try {
            // (Until the walk has begun.)
            for (let tries = 0; !stage.current.walking && tries < 40; tries += 1) await new Promise(resolve => setTimeout(resolve, 50))
            const walk = createSpeedWalk(stage, { signal: running.current.signal, onPart: (name, index) => setState({ phase: 'running', name, index }) })
            const { parts, entries } = await walk()
            const result = { device: deviceOf(stage.current.three().gl), loading: loading.current, parts, entries, version: buildOf() }
            setState({ phase: 'done', result })
        } catch (error) {
            setState({ phase: 'stopped', why: WHY[error instanceof SpeedTestStopped ? error.message : 'interrupted'] })
        } finally {
            running.current = null
            onEnd()
        }
    }
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(speedTestReport(state.result))
            setCopied(true)
        } catch { /* It can be read, or a picture of it taken. */ }
    }

    if (!ready) return null
    if (state.phase === 'running') return (
        <div className="museum-speed-progress" role="status">
            <strong>Speed test</strong>
            <span>{state.name}</span>
            <button type="button" onClick={() => running.current?.abort()}>Stop</button>
        </div>
    )
    const { result } = state
    return (
        <div className="museum-entry-panel museum-speed-panel" data-speed-result={result ? JSON.stringify(result) : undefined}>
            <span className="museum-entry-number">Speed test</span>
            {state.phase === 'asking' && <>
                <h1>How fast is it here?</h1>
                <p>The gallery will walk through itself for about a minute and measure how smoothly it runs on this device. Keep this page in front and leave the controls alone until it is done. Nothing is sent anywhere.</p>
                <button type="button" id="museum-speed-start" onClick={run}>Start the speed test</button>
            </>}
            {state.phase === 'stopped' && <>
                <h1>Not finished</h1>
                <p>{state.why}</p>
                <button type="button" onClick={() => window.location.reload()}>Start again</button>
            </>}
            {result && <>
                <h1>{speedTestVerdict(result.parts)}</h1>
                <p>{result.device.graphics}, {result.device.browser}. Ready to enter after {(result.loading / 1000).toFixed(1)} s.</p>
                <table>
                    <thead><tr><th scope="col">Part of the walk</th><th scope="col">Frames a second</th><th scope="col">Freezes</th><th scope="col">Hitches</th><th scope="col">Longest</th></tr></thead>
                    <tbody>{result.parts.map(part => <tr key={part.name} data-bad={part.freezes > 0 || undefined}>
                        <th scope="row">{part.name}</th><td>{Math.round(part.fps)}</td><td>{part.freezes}</td><td>{part.hitches}</td><td>{Math.round(part.worst)} ms</td>
                    </tr>)}</tbody>
                </table>
                <p className="museum-speed-entries">{result.entries.filter(entry => !/^Back/.test(entry.name)).map(entry => `${entry.name}: ${(entry.ms / 1000).toFixed(1)} s`).join(' · ')}</p>
                <button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy the result'}</button>
                <button type="button" className="museum-invite" onClick={() => window.location.reload()}>Run it again</button>
            </>}
        </div>
    )
}
