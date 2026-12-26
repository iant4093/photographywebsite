import { MathUtils } from 'three'

const { smoothstep } = MathUtils
// How much of dawn or dusk is in the light, 0 to 1: none by night, none under a high sun.
export const lowSun = strength => smoothstep(strength, 0.03, 0.26) * (1 - smoothstep(strength, 0.62, 0.92))

// The tundra's winter sun never clears the mountains: at noon it only warms
// the edge of the sky, and at either end of the day it reddens their tops.
export const ALPENGLOW = { value: 0 }
export const polarGlow = strength => Math.max(lowSun(strength), 0.4 * Math.min(1, strength * 2))
