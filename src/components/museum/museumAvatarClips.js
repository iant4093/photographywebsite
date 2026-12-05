import { AnimationClip } from 'three'

const inPlace = new WeakMap()

// The source walk carries the hips about 1.2 m forward each cycle and snaps
// back when it loops. The gallery moves the visitor itself, so keep the bob
// and sway but remove that travel. Report how fast the planted foot moved so
// playback can be matched to the visitor's real speed.
export function museumInPlaceClip(clip) {
    if (!clip) return { clip, stride: 0 }
    if (inPlace.has(clip)) return inPlace.get(clip)
    let stride = 0
    const tracks = clip.tracks.map(track => {
        if (!/Hips\.position$/.test(track.name)) return track
        const copy = track.clone()
        const { times, values } = copy
        const last = times.length - 1
        const duration = times[last] - times[0] || 1
        const [x0, z0] = [values[0], values[2]]
        const [x1, z1] = [values[last * 3], values[last * 3 + 2]]
        stride = Math.hypot(x1 - x0, z1 - z0)
        for (let index = 0; index <= last; index++) {
            const t = (times[index] - times[0]) / duration
            values[index * 3] += (x1 - x0) * (1 - t)
            values[index * 3 + 2] += (z1 - z0) * (1 - t)
        }
        return copy
    })
    const result = { clip: new AnimationClip(clip.name, clip.duration, tracks, clip.blendMode), stride: stride / (clip.duration || 1) }
    inPlace.set(clip, result)
    return result
}
