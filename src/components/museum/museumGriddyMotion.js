import { MathUtils } from 'three'

const { euclideanModulo, lerp, smoothstep } = MathUtils
// Jefferson hits five two-foot shuffles in roughly two seconds. The lead
// heel sets down first and the rear shoe closes the gap shortly after.
const SHUFFLES_PER_BEAT = 1.25
const CONTACT = [{ land: .83, lift: .14 }, { land: .96, lift: .27 }]

export function griddyStep(beat, foot, beatSeconds) {
    const { land, lift } = CONTACT[foot]
    const support = 1 + lift - land
    const step = beat * SHUFFLES_PER_BEAT
    const phase = euclideanModulo(step - land, 1)
    const swing = smoothstep(phase, support, 1)
    const arc = Math.sin(Math.PI * swing)
    const rock = smoothstep(phase, support * .48, support) * (1 - smoothstep(swing, .22, .85))
    const heel = 1 - smoothstep(phase, 0, support * .47) + smoothstep(swing, .42, 1)
    const cadence = Math.floor(step - land)
    const height = 1 + .09 * Math.sin(cadence * Math.PI * .4 + foot * .7)
    // Counter the room velocity while the shoe is down. Bring it forward
    // again on the airborne part of the same shuffle.
    const travelTime = (beatSeconds / SHUFFLES_PER_BEAT) * (support / 2 - phase + swing)
    return {
        travelTime,
        lift: (foot ? .205 : .118) * height * arc ** 1.26,
        forward: foot ? -.111 - .18 * arc : .115 + .108 * arc,
        lateral: (foot ? .025 : .038) * arc,
        pitch: foot ? -.62 * rock - .20 * arc : .30 * heel - .16 * rock,
        toeBend: (foot ? .29 : .15) * rock - (foot ? 0 : .12 * heel),
    }
}

export function griddyBody(beat) {
    const count = euclideanModulo(beat, 8)
    const phase = euclideanModulo(beat * SHUFFLES_PER_BEAT, 1)
    const flight = smoothstep(phase, .12, .50) * (1 - smoothstep(phase, .56, .91))
    const rise = lerp(-.078, .030, flight)
    const load = Math.sin(phase * 2 * Math.PI + .46)
    const glasses = (smoothstep(count, 2.16, 2.59) * (1 - smoothstep(count, 2.70, 3.23)))
        + (smoothstep(count, 6.07, 6.40) * (1 - smoothstep(count, 6.59, 7.03)))
    return { rise, load, glasses }
}
