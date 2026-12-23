import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, seeded } from '../kit'
import { rockPush } from './LairRock'

// The Island Lair's lava (see LairTheme): slabs of cooled crust riding a slow
// river of melt down both trenches, gas bubbles that swell under the skin and
// burst, and falls of it pouring out of clefts in the cave wall. Surface,
// falls and the droplets a burst throws up all read the same bubbles.

// The trenches run beside the walls (x ±9.9, 2.2 m wide) from the entrance back to `LAVA_END`.
export const LAVA_END = -20.3
const TRENCH = { x: 9.9, half: 1.12, top: 0.4, y: -0.12 }
const FLOW = 0.13

// Bubbles, one to each metre and a half of trench, each on its own clock:
// x the surface's rise, y how far under its dome a point is (0..1), z the
// heat of a fresh burst. `lairBubbleAt`: xy its centre, z its radius, w its
// age as a fraction of its life (it bursts at BURST), its life in `span`.
const BUBBLES = /* glsl */`
const float BURST = 0.6;
vec4 lairBubbleAt(float id, float t, out float span) {
    span = 5.0 + 7.0 * kitHash(vec3(id, 1.0, 2.0));
    float turn = t / span + kitHash(vec3(id, 3.0, 4.0));
    float cycle = floor(turn);
    float f = turn - cycle;
    float pick = kitHash(vec3(id, cycle, 5.0));
    float x = (kitHash(vec3(id, cycle, 6.0)) - 0.5) * 1.3;
    float z = (id + 0.2 + 0.6 * kitHash(vec3(id, cycle, 7.0))) * 1.5 - ${FLOW} * (f - 0.5) * span;
    return vec4(x, z, step(0.25, pick) * (0.13 + 0.24 * pick), f);
}
vec3 lairBubbles(vec2 p, float side, float t) {
    vec3 result = vec3(0.0);
    float near = floor(p.y / 1.5);
    for (int i = -1; i <= 1; i++) {
        float span;
        vec4 b = lairBubbleAt(near + float(i) + side * 300.0, t, span);
        b.y -= side * 450.0;
        if (b.z <= 0.0) continue;
        float d = length(p - b.xy);
        float swell = smoothstep(0.0, BURST * 0.92, b.w);
        // It trembles, more and more, before it goes.
        swell *= 1.0 + 0.05 * sin(t * 13.0 + b.x * 40.0) * smoothstep(0.35, BURST, b.w);
        float since = (b.w - BURST) * span;
        if (since < 0.0) {
            float r = b.z * (0.45 + 0.55 * swell);
            float q = max(0.0, 1.0 - d * d / (r * r));
            result.x += sqrt(q) * r * 0.95 * swell;
            result.y = max(result.y, smoothstep(0.0, 0.25, q) * swell);
        } else {
            float cooling = exp(-since * 1.1);
            float ring = b.z + since * 0.42;
            result.x += cooling * (0.09 * exp(-pow((d - ring) / 0.07, 2.0)) - 0.12 * exp(-pow(d / b.z, 2.0)) * cos(min(since * 7.0, 12.0)));
            result.z = max(result.z, cooling * (1.0 - smoothstep(b.z * 0.7, b.z * 1.5, d)));
        }
    }
    return result;
}
`

const LAVA_VERTEX = /* glsl */`
attribute vec3 lava; // x: 1 on a fall, y: across it (-1..1), z: metres down it
uniform float time; uniform float surge;
varying vec3 vAt; varying vec3 vLava; varying float vRise; varying vec4 vSlow;
${GLSL_NOISE}
${BUBBLES}
void main() {
    vec3 p = position;
    vLava = lava;
    vRise = 0.0;
    if (lava.x < 0.5) {
        float side = sign(p.x);
        vec2 at = vec2(abs(p.x) - ${TRENCH.x}, p.z);
        // Long slow heaves rolling down the channel, higher in a surge, stiller at the banks.
        float bank = 1.0 - pow(min(1.0, abs(at.x) / ${TRENCH.half}), 3.0);
        float heave = (kitNoise(vec3(at.x * 0.9, at.y * 0.8 + time * ${FLOW}, time * 0.22 + side)) - 0.5) * (0.12 + 0.2 * surge);
        vRise = heave * bank + lairBubbles(at, side, time).x;
        p.y += vRise;
    } else {
        // Ropes of melt thicken and thin as they slide.
        p.x -= sign(p.x) * 0.09 * kitNoise(vec3(lava.y * 2.2, lava.z * 1.3 - time * 0.8, p.z)) * (1.0 - lava.y * lava.y);
    }
    vAt = p;
    // What changes slowly over the melt, for the fragments: how it is drawn aside, where the crust has parted, how ragged the banks are.
    bool fall = lava.x > 0.5;
    vec2 near = fall ? vec2(lava.y * 0.6, -lava.z) : vec2(abs(p.x) - ${TRENCH.x}, p.z);
    vec2 ride = vec2(near.x, near.y + time * (fall ? 0.5 : ${FLOW})) * (fall ? vec2(2.6, 0.6) : vec2(1.0)) + sign(p.x) * 37.0;
    vSlow = vec4(vec2(kitNoise(vec3(ride * 1.3, time * 0.06)), kitNoise(vec3(ride * 1.3 + 7.0, time * 0.06))) - 0.5,
        smoothstep(0.42, 0.72, kitNoise(vec3(ride * vec2(0.8, 0.45), 3.0 + time * 0.03))), kitNoise(vec3(near.x, near.y * 1.6, sign(p.x) * 5.0)));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`

const LAVA_FRAGMENT = /* glsl */`
uniform float time; uniform float heat; uniform float surge;
varying vec3 vAt; varying vec3 vLava; varying float vRise; varying vec4 vSlow;
${GLSL_NOISE}
${BUBBLES}
// Slabs: xy how far in from the nearest edge, and the slab's own number.
vec2 lairSlabs(vec2 p, float t) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    float nearest = 8.0; float second = 8.0; float id = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 o = vec2(float(x), float(y));
        float h = kitHash(vec3(cell + o, 1.7));
        float g = kitHash(vec3(cell + o, 9.3));
        // Slabs jostle as they ride along.
        vec2 at = o + 0.5 + 0.32 * vec2(sin(t * 0.21 + h * 40.0), cos(t * 0.17 + g * 40.0));
        float d = length(at - f);
        if (d < nearest) { second = nearest; nearest = d; id = h; } else if (d < second) second = d;
    }
    return vec2(second - nearest, id);
}
vec3 lairMelt(float h) {
    vec3 c = mix(vec3(0.012, 0.002, 0.001), vec3(0.2, 0.012, 0.001), smoothstep(0.0, 0.34, h));
    c = mix(c, vec3(0.62, 0.095, 0.004), smoothstep(0.3, 0.62, h));
    return mix(c, vec3(1.25, 0.46, 0.05), smoothstep(0.66, 1.0, h));
}
void main() {
    bool fall = vLava.x > 0.5;
    // A fall's ragged edge, and the cleft it breaks out of.
    if (fall && abs(vLava.y) > 0.72 + 0.28 * kitNoise(vec3(vLava.y * 3.0 + vAt.z, vLava.z * 3.5, vAt.z)) - 0.5 * smoothstep(0.5, 0.0, vLava.z)) discard;
    float side = sign(vAt.x);
    vec2 at = fall ? vec2(vLava.y * 0.6, -vLava.z) : vec2(abs(vAt.x) - ${TRENCH.x}, vAt.z);
    float speed = fall ? 0.5 : ${FLOW};
    // Riding with the flow, drawn out along it on a fall.
    vec2 ride = vec2(at.x, at.y + time * speed) * (fall ? vec2(2.6, 0.6) : vec2(1.0)) + side * 37.0;
    vec2 warp = vSlow.xy;
    vec2 q = ride + warp * 0.75;
    // The melt: streaks drawn out along the channel, quicker than the crust on it.
    float streak = kitNoise(vec3(q.x * 5.0 + warp.x * 3.0, (at.y + time * speed * 1.9) * 1.1, time * 0.12)) * 0.6
        + kitNoise(vec3(q * 6.5 + warp.yx * 3.0, time * 0.2)) * 0.4;
    vec2 big = lairSlabs(q * 1.35, time);
    vec2 small = lairSlabs(q * 3.6 + 9.0, time * 1.4);
    // Open reaches where the crust has parted, and closed ones where it packs together.
    float open = vSlow.z;
    open = clamp(open + (fall ? 0.42 : 0.0) + surge * 0.45 + heat * 0.3, 0.0, 1.0);
    float gap = mix(0.05, 0.42, open);
    float slab = smoothstep(gap, gap + 0.1, big.x);
    float chip = smoothstep(0.12 + 0.3 * open, 0.2 + 0.3 * open, small.x) * step(0.35, small.y);
    float crust = max(slab, chip * 0.85);
    float bank = fall ? smoothstep(0.42, 0.72, abs(vLava.y) + (streak - 0.5) * 0.6)
        : smoothstep(0.74, 1.02, abs(at.x) + (vSlow.w - 0.5) * 0.7);
    crust = max(crust, bank);
    vec3 bubble = fall ? vec3(0.0) : lairBubbles(at, side, time);
    crust *= 1.0 - max(bubble.z, bubble.y * 0.55);
    // Melt, hottest where it runs open; it cools toward each slab's edge.
    float melt = 0.34 + 0.44 * streak + 0.2 * open + 0.35 * bubble.z + 0.18 * bubble.y;
    vec3 colour = lairMelt(clamp(melt, 0.0, 1.0));
    // Crust: ropy basalt, dull red still showing through its thin places.
    float rope = kitNoise(vec3(q.x * 9.0, q.y * 4.0 + sin(q.x * 6.0 + warp.x * 9.0) * 1.4, big.y * 9.0));
    float grain = kitNoise(vec3(q * 22.0, 2.0));
    float thick = smoothstep(gap, gap + 0.45, big.x) * 0.7 + 0.3 * rope;
    vec3 rock = vec3(0.02, 0.0135, 0.0115) * (0.1 + 1.5 * rope * rope + 0.8 * grain) * (0.7 + 0.7 * big.y);
    // Lit from the cave above and by the melt beside it.
    vec3 n = normalize(cross(dFdx(vAt + vec3(0.0, (rope * 0.05 + slab * 0.05), 0.0)), dFdy(vAt + vec3(0.0, (rope * 0.05 + slab * 0.05), 0.0))) + 1e-6);
    rock *= 0.6 + 0.9 * abs(dot(n, normalize(vec3(-0.5 * side, 0.7, 0.3))));
    rock += lairMelt(0.4) * (1.0 - thick) * 0.35 * (0.5 + 0.5 * sin(time * 0.7 + big.y * 30.0)) + lairMelt(0.3) * (1.0 - smoothstep(0.0, 0.14, big.x - gap)) * 0.6;
    colour = mix(colour, rock, crust);
    // A bubble's skin: stretched thin and glowing at the crown, crazed as it is about to go.
    float craze = smoothstep(0.1, 0.0, small.x) * bubble.y;
    colour = mix(colour, lairMelt(0.55 + 0.3 * bubble.y) + lairMelt(1.0) * craze * 0.6, bubble.y * 0.75);
    // The alarm and a surge drive heat up through all of it, in waves.
    float wave = 0.6 + 0.4 * sin(at.y * 1.4 - time * 2.4);
    colour *= 1.0 + surge * wave * 0.9 + heat * (0.55 + 0.35 * sin(time * 7.0));
    colour += vec3(0.16, 0.02, 0.0) * (surge * wave * 0.5 + heat * 0.7) * (1.0 - 0.6 * crust);
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`

export function lavaMaterial() {
    return new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, heat: { value: 0 }, surge: { value: 0 } },
        vertexShader: LAVA_VERTEX, fragmentShader: LAVA_FRAGMENT, fog: false, side: THREE.DoubleSide })
}

// The cave walls the falls run down: which rock (its seed, see LairTheme's
// Cave) and how a point along it sits on that rock's plane.
const WALLS = {
    right: { seed: 3, side: 1, along: z => z + 13 },
    leftFar: { seed: 7, side: -1, along: z => -20.4 - z },
}
// Where melt breaks out of a cleft: [wall, z, height, width].
export const LAVA_FALLS = [['right', -14.35, 5.3, 0.9], ['right', -9.45, 4.4, 0.7], ['leftFar', -18.3, 5.2, 1.0], ['leftFar', -15.7, 4.2, 0.75]]

function fallGeometry([name, z, height, width]) {
    const wall = WALLS[name]
    const push = rockPush(wall.seed)
    const columns = 8
    const rows = Math.round(height * 9)
    const position = []
    const lava = []
    const index = []
    for (let row = 0; row <= rows; row += 1) {
        const down = row / rows * (height + 0.2)
        const y = height - down
        // Narrow where it breaks out, pooling wide at the foot; it wanders a little on the way.
        const w = width * (0.35 + 0.4 * Math.min(1, down / 0.8) + 0.5 * THREE.MathUtils.smoothstep(down, height - 1.1, height))
        const drift = Math.sin(down * 1.3 + z) * 0.12
        for (let column = 0; column <= columns; column += 1) {
            const u = column / columns * 2 - 1
            const at = z + drift + u * w / 2
            const proud = push(wall.along(at), y - 4.6) + 0.02 + 0.14 * Math.sqrt(1 - u * u) * Math.min(1, down * 3)
            position.push(wall.side * (11.6 - proud), y, at)
            lava.push(1, u, down)
            if (row < rows && column < columns) {
                const i = row * (columns + 1) + column
                index.push(i, i + 1, i + columns + 1, i + 1, i + columns + 2, i + columns + 1)
            }
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    geometry.setAttribute('lava', new THREE.Float32BufferAttribute(lava, 3))
    geometry.setIndex(index)
    return geometry
}

// Both trenches' surfaces (fine enough for the bubbles' domes) and every fall, in one draw.
export function lavaGeometry(fine = true) {
    const length = TRENCH.top - LAVA_END
    const trench = side => {
        const plane = new THREE.PlaneGeometry(TRENCH.half * 2, length, fine ? 16 : 10, fine ? 150 : 80).rotateX(-Math.PI / 2)
            .translate(side * TRENCH.x, TRENCH.y, (TRENCH.top + LAVA_END) / 2)
        plane.deleteAttribute('normal')
        plane.deleteAttribute('uv')
        plane.setAttribute('lava', new THREE.BufferAttribute(new Float32Array(plane.getAttribute('position').count * 3), 3))
        return plane
    }
    const parts = [trench(-1), trench(1), ...LAVA_FALLS.map(fallGeometry)]
    const geometry = mergeGeometries(parts)
    parts.forEach(part => part.dispose())
    // Room for the domes to rise.
    geometry.computeBoundingSphere()
    geometry.boundingSphere.radius += 1
    return geometry
}

// Droplets thrown up as each bubble bursts, falling back into the melt.
const SPATTER_VERTEX = /* glsl */`
attribute vec4 drop; // which bubble, which side, and two of its own numbers
uniform float time; uniform float pixelRatio;
varying float vHot;
${GLSL_NOISE}
${BUBBLES}
void main() {
    float span;
    vec4 b = lairBubbleAt(drop.x + drop.y * 300.0, time, span);
    b.y -= drop.y * 450.0;
    float t = (b.w - BURST) * span;
    float angle = drop.z * 6.2832;
    float out_ = 0.25 + 0.75 * fract(drop.w * 7.0);
    vec3 v = vec3(cos(angle) * out_ * 0.8, 1.5 + 1.9 * drop.w, sin(angle) * out_ * 0.8);
    vec3 p = vec3(drop.y * (${TRENCH.x} + b.x), ${TRENCH.y} + 0.08, b.y) + v * t + vec3(0.0, -4.9 * t * t, 0.0);
    float alive = step(0.0, t) * step(0.001, b.z) * step(${TRENCH.y}, p.y);
    vHot = exp(-t * 1.6);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = alive * (0.06 + 0.08 * fract(drop.w * 13.0)) * pixelRatio * (240.0 / max(-mv.z, 0.5));
}`
const SPATTER_FRAGMENT = /* glsl */`
varying float vHot;
void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    gl_FragColor = vec4(mix(vec3(0.9, 0.12, 0.02), vec3(1.0, 0.8, 0.4), vHot), smoothstep(1.0, 0.55, r));
    #include <colorspace_fragment>
}`

export function lavaSpatter(perBubble = 9) {
    const random = seeded(77)
    const drops = []
    for (const side of [-1, 1]) for (let id = Math.floor(LAVA_END / 1.5); id <= 0; id += 1) for (let k = 0; k < perBubble; k += 1) drops.push(id, side, random(), random())
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(drops.length / 4 * 3), 3))
    geometry.setAttribute('drop', new THREE.Float32BufferAttribute(drops, 4))
    const material = new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) } },
        vertexShader: SPATTER_VERTEX, fragmentShader: SPATTER_FRAGMENT, transparent: true, depthWrite: false, fog: false, toneMapped: false })
    const points = new THREE.Points(geometry, material)
    points.frustumCulled = false
    points.renderOrder = 5
    return points
}
