import { useEffect, useLayoutEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { createMuseumResolutionController, museumSharpness, museumResolutionProfile } from '../../utils/museumResolution'
import { museumFrameWork } from '../../utils/museumFrameDriver'
import { disableMuseumGpuTimer, enableMuseumGpuTimer, museumGpuTimer } from '../../utils/museumGpuTimer'

export default function MuseumAdaptiveResolution({ enabled, touchMode = true, firefox, windowsFirefox = false, requestFrames, onDprChange }) {
    // Selected fields only: a whole-store subscription would rerender this on
    // every drawing-buffer change it makes itself.
    const gl = useThree(state => state.gl)
    const width = useThree(state => state.size.width)
    const height = useThree(state => state.size.height)
    const setDpr = useThree(state => state.setDpr)
    // Moving a window to another display changes the native ratio.
    const nativeDpr = window.devicePixelRatio
    const profile = useMemo(() => museumResolutionProfile({
        touchMode,
        width,
        height,
        devicePixelRatio: nativeDpr,
        deviceMemory: navigator.deviceMemory,
        firefox,
        windowsFirefox,
    }), [touchMode, width, height, nativeDpr, firefox, windowsFirefox])
    const controller = useMemo(() => createMuseumResolutionController({
        ...profile,
        // Safari's address bar (or a dragged desktop window edge) can resize
        // the viewport while walking. Preserve a learned resolution rather
        // than raising GPU load on every resize.
        initialDpr: gl.getPixelRatio(),
    }), [gl, profile])

    // Desktop: time the main draw on the GPU where the browser allows it
    // (museumGpuTimer), so only GPU-bound frames cost resolution.
    useEffect(() => {
        if (touchMode) return undefined
        enableMuseumGpuTimer(gl)
        return () => disableMuseumGpuTimer(gl)
    }, [gl, touchMode])

    // Resize the existing drawing buffer; the world, textures and player stay
    // mounted. The pixel budget also applies after a tablet rotates.
    useLayoutEffect(() => {
        const dpr = controller.snapshot().dpr
        setDpr(dpr)
        onDprChange(dpr)
        requestFrames(2)
    }, [controller, onDprChange, requestFrames, setDpr])

    useLayoutEffect(() => {
        const settle = (value, budgetMs) => {
            const dpr = controller.settle(value, budgetMs)
            setDpr(dpr)
            onDprChange(dpr)
        }
        // A new controller (the window was resized) keeps to the rule, at the ratio it has.
        if (museumSharpness.measured) settle(controller.snapshot().dpr)
        return museumSharpness.subscribe(settle)
    }, [controller, onDprChange, setDpr])

    useEffect(() => {
        controller.reset()
        const reset = () => controller.reset()
        document.addEventListener('visibilitychange', reset)
        document.addEventListener('freeze', reset)
        window.addEventListener('blur', reset)
        window.addEventListener('focus', reset)
        window.addEventListener('pagehide', reset)
        window.addEventListener('pageshow', reset)
        return () => {
            document.removeEventListener('visibilitychange', reset)
            document.removeEventListener('freeze', reset)
            window.removeEventListener('blur', reset)
            window.removeEventListener('focus', reset)
            window.removeEventListener('pagehide', reset)
            window.removeEventListener('pageshow', reset)
        }
    }, [controller, enabled])

    useFrame(() => {
        // Simulation delta is deliberately clamped by MuseumFrameDriver. Real
        // wall time is needed to notice sustained slow rendering.
        const nextDpr = controller.sample(performance.now(), enabled
            && document.visibilityState !== 'hidden' && document.hasFocus(), museumFrameWork.ms)
        museumGpuTimer(gl)?.collect(controller.recordGpu)
        if (nextDpr !== null) {
            setDpr(nextDpr)
            onDprChange(nextDpr)
            requestFrames(2)
        }
    })
    return null
}
