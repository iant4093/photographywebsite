import * as THREE from 'three'
import { lookMaterial, shaderFamily } from './shaderFamily'
import { STRAND_SWAY } from './strandSway'
import { ROOM_GUST, roomWindUniform } from './roomWind'

// Everything the outdoor rooms draw as points, in one shader (shaderFamily.js):
// motes and flakes, sparks and spray, fireflies, moths, halos, fairy lights.
export const FIREWORK_SLOTS = 6

const LOOKS = {
    // Motes in the air: 0 drifting dust, 1 falling snow or rain (`streak`), 2 rising embers and
    // smoke, 3 fireflies. `carried`: how far (m) the room's gust takes them.
    motes: {
        vertex: /* glsl */`attribute vec4 seed;
            uniform float time; uniform vec3 low; uniform vec3 high; uniform float size; uniform float speed; uniform float pixelRatio; uniform float way; uniform float carried;
            varying float vAlpha; varying float vSeed;
            void main() {
                vec3 span = high - low;
                vec3 p = low + seed.xyz * span;
                float t = time * speed * (0.6 + 0.8 * seed.w);
                vSeed = seed.w;
                if (way < 0.5) {
                    p += vec3(sin(t * 0.21 + seed.x * 20.0), sin(t * 0.17 + seed.y * 20.0) * 0.5, cos(t * 0.19 + seed.z * 20.0)) * 0.7;
                    vAlpha = 0.5 + 0.5 * sin(t + seed.w * 40.0);
                } else if (way < 1.5) {
                    p.y = high.y - mod(t + seed.y * span.y, span.y);
                    p.x += sin(t * 0.8 + seed.x * 30.0) * 0.6;
                    p.z += cos(t * 0.6 + seed.z * 30.0) * 0.4;
                    vAlpha = smoothstep(low.y, low.y + 0.6, p.y);
                } else if (way < 2.5) {
                    p.y = low.y + mod(t + seed.y * span.y, span.y);
                    p.x += sin(t * 1.3 + seed.x * 30.0) * 0.25;
                    p.z += cos(t * 1.1 + seed.z * 30.0) * 0.25;
                    float life = (p.y - low.y) / span.y;
                    vAlpha = smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.55, 1.0, life));
                } else {
                    p += vec3(sin(t * 0.7 + seed.x * 40.0), 0.6 * sin(t * 0.9 + seed.y * 30.0), cos(t * 0.6 + seed.z * 50.0)) * 0.9;
                    vAlpha = pow(0.5 + 0.5 * sin(time * (1.2 + seed.w * 2.0) + seed.x * 80.0), 4.0);
                }
                if (carried > 0.0) {
                    // What rises bends over in a gust, what falls slants.
                    vec3 at = (modelMatrix * vec4(p, 1.0)).xyz;
                    float along = clamp((p.y - low.y) / span.y, 0.0, 1.0);
                    if (way > 0.5 && way < 1.5) along = 1.0 - along;
                    p.xz += vec2(carried, carried * 0.35) * along * roomGust(at.xz, museumAmbientTime) * (0.6 + 0.8 * seed.w);
                }
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = size * pixelRatio * (0.6 + 0.8 * fract(seed.w * 13.0)) * (240.0 / max(-mv.z, 0.5));
            }`,
        fragment: /* glsl */`uniform vec3 colour; uniform vec3 colourB; uniform float opacity; uniform float streak; varying float vAlpha; varying float vSeed;
            void main() {
                vec2 c = gl_PointCoord - 0.5;
                float a = streak > 0.5 ? smoothstep(0.08, 0.0, abs(c.x)) * smoothstep(0.5, 0.1, abs(c.y)) : pow(max(0.0, 1.0 - length(c) * 2.0), 1.8);
                gl_FragColor = vec4(mix(colour, colourB, vSeed), a * vAlpha * opacity);
                #include <colorspace_fragment>
            }`,
    },
    // Weather blowing through a box, behind its front (DriftField in SkyLife).
    drift: {
        vertex: /* glsl */`attribute vec4 seed;
            uniform float time; uniform vec3 low; uniform vec3 high; uniform vec3 blow; uniform float size; uniform float pixelRatio;
            uniform float front; uniform float frontSoft; uniform float side; uniform float gust;
            varying float vAlpha; varying float vSeed;
            void main() {
                vec3 span = high - low;
                float pace = 0.7 + 0.6 * seed.w;
                vec3 p = seed.xyz * span + blow * time * pace;
                p.x += sin(time * 0.9 + seed.y * 30.0) * 0.4 * gust;
                // Eddies: neighbours swirl together as the wind tumbles over the ground, dipping and lifting in gusts.
                float eddy = time * 1.3 + p.x * 0.35;
                p += vec3(sin(eddy + p.y * 0.8) * 0.55, sin(eddy * 1.3 + p.z * 0.55) * 0.5, cos(eddy + p.y * 0.6) * 0.6) * (0.5 + 0.5 * gust);
                p = low + mod(p, span);
                vec3 edge = min(p - low, high - p);
                vAlpha = smoothstep(0.0, 1.5, edge.x) * smoothstep(0.0, 1.5, edge.z) * smoothstep(0.0, 0.8, edge.y);
                // A weather front: only the side of the room it has reached.
                vAlpha *= smoothstep(front + frontSoft, front - frontSoft, p.x * side);
                vSeed = seed.w;
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = size * pixelRatio * (0.6 + 0.8 * fract(seed.w * 13.0)) * (240.0 / max(-mv.z, 0.5));
            }`,
        fragment: /* glsl */`uniform vec3 colour; uniform vec3 colourB; uniform float opacity;
            varying float vAlpha; varying float vSeed;
            void main() {
                vec2 c = gl_PointCoord - 0.5;
                float a = pow(max(0.0, 1.0 - length(c) * 2.0), 1.6);
                gl_FragColor = vec4(mix(colour, colourB, vSeed), a * vAlpha * opacity);
                #include <colorspace_fragment>
            }`,
    },
    // Puffs of smoke, breath, snow or petals let go in a burst (usePuffs in roomAmbience.js).
    puffs: {
        vertex: /* glsl */`attribute vec4 seed;
            uniform float age; uniform float emit; uniform float life; uniform vec3 origin; uniform vec3 drift; uniform vec3 spread;
            uniform float lift; uniform float size; uniform float grow; uniform float pixelRatio;
            varying float vAlpha; varying float vSeed;
            void main() {
                float t = age - seed.w * emit;
                float span = life * (0.7 + 0.6 * seed.x);
                float k = clamp(t / span, 0.0, 1.0);
                float travel = 1.0 - exp(-max(t, 0.0) * 3.0 / span);
                vec3 scatter = (seed.xyz - 0.5) * 2.0;
                vec3 p = origin + drift * travel * (0.6 + 0.8 * seed.y) + scatter * spread * (0.12 + travel) + vec3(0.0, lift * t * max(t, 0.0), 0.0);
                vAlpha = (t > 0.0 && t < span) ? smoothstep(0.0, 0.1, k) * pow(1.0 - k, 1.4) : 0.0;
                vSeed = seed.w;
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = vAlpha > 0.001 ? size * pixelRatio * (1.0 + grow * k) * (0.7 + 0.6 * seed.z) * (240.0 / max(-mv.z, 0.5)) : 0.0;
            }`,
        fragment: /* glsl */`uniform vec3 colour; uniform vec3 colourB; uniform float opacity; uniform float petal;
            varying float vAlpha; varying float vSeed;
            void main() {
                vec2 c = gl_PointCoord - 0.5;
                float r = length(c) * 2.0;
                float a = pow(max(0.0, 1.0 - r), 1.6);
                if (petal > 0.5) {
                    // A small leaf or petal, turned by its seed.
                    float turn = vSeed * 6.2832;
                    c = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * c;
                    a = smoothstep(0.3, 0.2, length(vec2(c.x * 1.8, c.y)));
                }
                gl_FragColor = vec4(mix(colour, colourB, vSeed), a * vAlpha * opacity);
                #include <colorspace_fragment>
            }`,
    },
    // Halos of small lamps, each of its own colour, as three's own points would draw them, fog and all (`haloMaterial`).
    halos: {
        vertex: /* glsl */`attribute vec4 color; uniform float size; uniform float scale; varying vec3 vColour; varying float vDepth;
            void main() {
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                vColour = color.rgb; vDepth = -mv.z;
                gl_Position = projectionMatrix * mv;
                gl_PointSize = size * scale / -mv.z;
            }`,
        fragment: /* glsl */`uniform float opacity; uniform vec3 fogColour; uniform vec2 fogReach; varying vec3 vColour; varying float vDepth;
            void main() {
                float a = pow(max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0), 1.4);
                gl_FragColor = vec4(vColour, a * opacity);
                #include <colorspace_fragment>
                gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColour, smoothstep(fogReach.x, fogReach.y, vDepth));
            }`,
    },
    // Fireflies over the grass, each flash a quick rise and a slow fade (ForestAir).
    flashes: {
        vertex: /* glsl */`attribute vec4 seed; attribute vec4 more;
            uniform float time; uniform vec3 low; uniform vec3 high; uniform float size; uniform float pixelRatio;
            varying float vGlow; varying float vSeed;
            void main() {
                float beat = time / (3.6 + 0.5 * more.x) + more.y * 0.22;
                vec3 p = low + seed.xyz * (high - low);
                p.y = low.y + (high.y - low.y) * seed.y * seed.y;
                float t = time * (0.35 + 0.35 * seed.w);
                p += vec3(sin(t + seed.x * 40.0) * 1.5 + sin(t * 2.7 + seed.z * 30.0) * 0.35, sin(t * 1.9 + seed.y * 30.0) * 0.22, cos(t * 0.8 + seed.z * 50.0) * 1.5 + cos(t * 2.3 + seed.x * 20.0) * 0.35);
                float wave = fract(beat - (p.x * 0.045 + p.z * 0.03));
                float flash = smoothstep(0.0, 0.05, wave) * exp(-max(wave - 0.05, 0.0) * 4.2);
                float again = smoothstep(0.3, 0.34, wave) * exp(-max(wave - 0.34, 0.0) * 11.0) * step(0.45, more.z);
                p.y += (flash + again) * 0.14 * smoothstep(0.0, 0.3, wave);
                vGlow = 0.05 + flash + again * 0.8;
                vSeed = seed.w;
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = min(size * pixelRatio * (0.7 + 0.6 * more.w) * (0.45 + 0.55 * vGlow) * (240.0 / max(-mv.z, 0.7)), 150.0);
            }`,
        fragment: /* glsl */`uniform vec3 colour; uniform vec3 colourB; uniform vec3 heart; uniform float opacity;
            varying float vGlow; varying float vSeed;
            void main() {
                float r = length(gl_PointCoord - 0.5) * 2.0;
                if (r > 1.0) discard;
                float core = smoothstep(0.12, 0.03, r);
                float halo = pow(1.0 - r, 3.2);
                vec3 light = mix(colour, colourB, vSeed) * halo * 0.75 + heart * core * 1.3;
                gl_FragColor = vec4(light * vGlow * opacity, 1.0);
                #include <colorspace_fragment>
            }`,
    },
    // Fireflies let go by the shrine's bell (ForestProps).
    swarm: {
        vertex: /* glsl */`attribute vec4 seed;
            uniform float age; uniform float size; uniform float pixelRatio; uniform vec3 origin; uniform vec3 spread;
            varying float vAlpha; varying float vSeed;
            void main() {
            float t = age - seed.w * 1.8;
            float k = max(t, 0.0);
            float life = 6.5 + seed.y * 3.5;
            vec3 p = origin + vec3((seed.x - 0.5) * spread.x, seed.z * spread.y, (seed.y - 0.5) * spread.z);
            p.y += k * (0.32 + 0.4 * seed.z);
            p.x += sin(k * (0.9 + seed.y) + seed.x * 30.0) * 0.45 * min(k, 1.0);
            p.z += cos(k * (0.8 + seed.x) + seed.z * 40.0) * 0.35 * min(k, 1.0);
            float blink = 0.55 + 0.45 * sin(k * (4.0 + seed.w * 4.0) + seed.x * 50.0);
            vAlpha = smoothstep(0.0, 0.7, t) * (1.0 - smoothstep(life - 2.5, life, t)) * blink;
            vSeed = seed.w;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = vAlpha > 0.002 ? size * pixelRatio * (0.7 + 0.6 * seed.x) * (240.0 / max(-mv.z, 0.5)) : 0.0;
            }`,
        fragment: /* glsl */`uniform vec3 colour; uniform vec3 colourB;
            varying float vAlpha; varying float vSeed;
            void main() {
            // A hot core in a soft halo, so they read against the sunlit trees.
            float r = length(gl_PointCoord - 0.5) * 2.0;
            float a = pow(max(0.0, 1.0 - r), 2.2) + 0.9 * smoothstep(0.32, 0.0, r);
            gl_FragColor = vec4(mix(colour, colourB, vSeed), a * vAlpha);
            #include <colorspace_fragment>
            }`,
    },
    // Sparks thrown up when the camp's fire is stoked: fast off the coals, slowing, cooling from yellow-white to red (AuroraTheme).
    fire: {
        vertex: /* glsl */`attribute vec4 seed;
            uniform float age; uniform float size; uniform float pixelRatio;
            varying float vHeat; varying float vAlpha;
            void main() {
                float t = max(age - seed.z * 0.3, 0.0);
                float life = 1.1 + 1.5 * seed.w;
                float k = t / life;
                float angle = seed.x * 6.2832;
                float spread = 0.5 + 1.3 * seed.y;
                vec3 velocity = vec3(cos(angle) * spread, 3.0 + 3.6 * seed.w, sin(angle) * spread);
                vec3 p = vec3(cos(angle) * 0.2, 0.3, sin(angle) * 0.2) + velocity * (1.0 - exp(-1.7 * t)) / 1.7;
                p.y += 0.5 * t;
                p.x += sin(t * 5.0 + seed.y * 30.0) * 0.15 * t;
                p.z += cos(t * 4.3 + seed.x * 30.0) * 0.15 * t;
                vHeat = 1.0 - k;
                vAlpha = step(seed.z * 0.3, age) * (1.0 - smoothstep(0.55, 1.0, k));
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = size * pixelRatio * (0.6 + 0.8 * seed.y) * (0.45 + 0.55 * vHeat) * (240.0 / max(-mv.z, 0.5));
            }`,
        fragment: /* glsl */`varying float vHeat; varying float vAlpha;
            void main() {
                float a = pow(max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0), 1.6);
                vec3 colour = mix(vec3(1.4, 0.25, 0.04), vec3(2.6, 1.9, 0.9), smoothstep(0.3, 0.95, vHeat));
                gl_FragColor = vec4(colour, a * vAlpha);
            }`,
    },
    // Droplets thrown up and falling back (RooftopProps).
    spray: {
        vertex: /* glsl */`uniform float age; uniform float widen; uniform float lift; uniform float size; uniform float scale; uniform float floorY;
            attribute vec4 seed; varying float vFade;
            void main() {
                float t = age - seed.z * 0.08;
                float angle = seed.x * 6.2831853;
                vec3 velocity = vec3(cos(angle), 0.0, sin(angle)) * widen * (0.35 + 0.65 * seed.y) + vec3(0.0, lift * (0.45 + 0.55 * fract(seed.y * 7.31)), 0.0);
                vec3 p = position + velocity * t - vec3(0.0, 4.9 * t * t, 0.0);
                vFade = 1.0 - clamp(t / 0.95, 0.0, 1.0);
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = size * scale / -mv.z;
                // Not thrown yet, landed or done: nothing to draw.
                if (t < 0.0 || t > 0.95 || p.y < floorY) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; }
            }`,
        fragment: /* glsl */`uniform vec3 colour; varying float vFade;
            void main() {
                float d = length(gl_PointCoord - 0.5) * 2.0;
                if (d > 1.0) discard;
                gl_FragColor = vec4(colour, (1.0 - d * d) * vFade * 0.85);
            }`,
    },
    // The stars of the drive-in's fireworks (DriveInLife).
    shells: {
        vertex: /* glsl */`attribute vec4 spark;
            uniform float time; uniform float pixelRatio;
            uniform float starts[${FIREWORK_SLOTS}]; uniform vec3 origins[${FIREWORK_SLOTS}]; uniform vec3 colours[${FIREWORK_SLOTS}]; uniform vec3 seconds[${FIREWORK_SLOTS}];
            uniform vec4 shapes[${FIREWORK_SLOTS}];
            varying vec3 vColour; varying float vAlpha;
            void main() {
                int slot = int(position.x + 0.5);
                float start = starts[0]; vec3 origin = origins[0]; vec3 colour = colours[0]; vec3 second = seconds[0]; vec4 shape = shapes[0];
                for (int index = 1; index < ${FIREWORK_SLOTS}; index++) if (index == slot) {
                    start = starts[index]; origin = origins[index]; colour = colours[index]; second = seconds[index]; shape = shapes[index];
                }
                // shape: x kind, y size, z burn seconds, w crackle.
                float age = time - start;
                vec3 direction = normalize(spark.xyz - 0.5);
                if (shape.x > 1.5 && shape.x < 2.5) direction = normalize(vec3(direction.xy, direction.z * 0.06));
                bool willow = shape.x > 2.5;
                float speed = (willow ? 7.0 : 11.0 + 5.0 * spark.w) * shape.y * (shape.x > 1.5 && shape.x < 2.5 ? 1.15 : 1.0);
                float drag = willow ? 1.2 : 1.8;
                vec3 p = origin + direction * speed * (1.0 - exp(-age * drag)) / drag;
                p.y -= (willow ? 2.6 : 1.5) * age * age;
                float life = clamp(age / shape.z, 0.0, 1.0);
                float fade = willow ? (1.0 - life) : (1.0 - life) * (1.0 - life);
                vAlpha = step(0.0, age) * fade * (0.75 + 0.25 * sin(age * 30.0 + spark.w * 40.0));
                vec3 tint = shape.x > 0.5 && shape.x < 1.5 && spark.w > 0.5 ? second : colour;
                vColour = mix(vec3(1.0, 0.95, 0.85), tint, smoothstep(0.0, 0.3, age));
                // Crackle: late in its life the star glitters white.
                if (shape.w > 0.5 && life > 0.55) {
                    float glitter = step(0.6, fract(sin((floor(age * 18.0) + spark.w * 91.0) * 12.9898) * 43758.5453));
                    vColour = mix(vColour, vec3(1.2), glitter);
                    vAlpha *= 0.4 + 1.2 * glitter;
                }
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;
                float size = willow ? 1.25 : 1.0;
                gl_PointSize = (age < 0.0 || age > shape.z) ? 0.0 : pixelRatio * size * (0.55 + 0.45 * spark.w) * (2.4 - life) * (560.0 / max(-mv.z, 1.0));
            }`,
        fragment: /* glsl */`varying vec3 vColour; varying float vAlpha;
            void main() {
                float a = pow(max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0), 1.6) * vAlpha;
                if (a < 0.003) discard;
                gl_FragColor = vec4(vColour * 1.6, a);
            }`,
    },
    // The lamps of the cars on the far road (RooftopTraffic).
    traffic: {
        vertex: /* glsl */`attribute vec4 run; attribute vec4 lamp; uniform float time; uniform float scale; uniform float road; varying vec4 vLamp;
            void main() {
                float along = mod(run.z + time * run.y, run.w) - run.w * 0.5;
                vec4 mv = viewMatrix * modelMatrix * vec4(along + lamp.x * sign(run.y), 0.95, run.x, 1.0);
                vLamp = vec4(lamp.y > 0.5 ? vec3(1.0, 0.16, 0.08) : vec3(1.0, 0.94, 0.82), lamp.z);
                gl_Position = abs(along) > road ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
                gl_PointSize = lamp.w * scale / max(1.0, -mv.z);
            }`,
        fragment: /* glsl */`uniform float day; varying vec4 vLamp;
            void main() {
                float a = pow(max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0), 2.0) * vLamp.a * (1.0 - 0.75 * day);
                gl_FragColor = vec4(vLamp.rgb, a);
                #include <colorspace_fragment>
            }`,
    },
    // Moths round a lamp (DriveInRooftopMotion).
    moths: {
        vertex: /* glsl */`attribute vec4 seed; uniform float time; uniform float scale; varying float vWing; varying float vLit;
            void main() {
                float t = time * (1.1 + seed.w * 0.9);
                float a = t * (2.2 + seed.x * 1.6) * (seed.y > 0.5 ? 1.0 : -1.0) + seed.z * 40.0 + 0.9 * sin(t * 3.7 + seed.x * 30.0);
                float far = 0.22 + 0.34 * seed.y + 0.9 * pow(0.5 + 0.5 * sin(t * 0.43 + seed.x * 50.0), 6.0);
                vec3 p = position + vec3(cos(a) * far, -0.12 - 0.3 * seed.z + 0.22 * sin(t * 2.9 + seed.z * 20.0) + 0.05 * sin(t * 11.0 + seed.y * 9.0), sin(a) * far);
                vWing = abs(sin(time * 31.0 + seed.x * 60.0));
                vLit = 1.0 / (1.0 + far * far * 2.2);
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = 0.12 * scale / max(0.6, -mv.z) + 1.0;
            }`,
        fragment: /* glsl */`varying float vWing; varying float vLit;
            void main() {
                // Two wings that close to a sliver.
                vec2 p = (gl_PointCoord - 0.5) * 2.0;
                p.x = abs(p.x) / (0.25 + 0.75 * vWing);
                float wing = 1.0 - smoothstep(0.75, 1.0, length((p - vec2(0.42, -0.08)) * vec2(1.5, 1.7 + p.x)));
                float body = 1.0 - smoothstep(0.6, 1.0, length(p * vec2(5.0, 1.5)));
                float a = max(wing, body);
                if (a < 0.05) discard;
                gl_FragColor = vec4(mix(vec3(0.95, 0.86, 0.7), vec3(0.4, 0.33, 0.26), body) * (0.35 + 0.8 * vLit), a);
                #include <colorspace_fragment>
            }`,
    },
    // Snow shaken off the trees (BoughSnow).
    bough: {
        vertex: /* glsl */`attribute vec4 seed; uniform float pixels; varying float vAlpha; varying float vGrain;
            void main() {
                float life = 4.2 + seed.y * 2.0;
                float age = fract(museumAmbientTime / life + seed.w) * life;
                float gust = roomGust(position.xz, museumAmbientTime - age);
                vec3 at = position + (seed.xyz - 0.5) * vec3(2.6, 0.9, 2.6);
                vGrain = step(0.36, seed.z);
                at.y -= age * 0.28 + age * age * mix(0.07, 0.2, vGrain);
                at.xz += vec2(0.87, 0.49) * age * (0.35 + 1.25 * gust) * (0.55 + 0.7 * seed.x);
                at.xz += 0.18 * vec2(sin(age * 2.3 + seed.x * 40.0), cos(age * 1.9 + seed.z * 40.0));
                vAlpha = smoothstep(0.35, 0.8, gust) * smoothstep(0.0, 0.3, age) * (1.0 - smoothstep(life * 0.45, life * 0.95, age)) * smoothstep(0.0, 0.5, at.y);
                vec4 mv = modelViewMatrix * vec4(at, 1.0);
                gl_Position = vAlpha > 0.004 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
                gl_PointSize = min(mix(180.0, 11.0, vGrain), mix(0.7 + age * 0.45, 0.07 + 0.08 * seed.x, vGrain) * pixels * projectionMatrix[1][1] / max(0.5, -mv.z));
            }`,
        fragment: /* glsl */`uniform vec3 colour; uniform float opacity; varying float vAlpha; varying float vGrain;
            void main() {
                float r = length(gl_PointCoord - 0.5) * 2.0;
                gl_FragColor = vec4(colour, vAlpha * opacity * mix(0.5 * pow(max(0.0, 1.0 - r), 1.5), smoothstep(1.0, 0.5, r) * 1.7, vGrain));
                #include <colorspace_fragment>
            }`,
    },
    // Fairy lights, baubles and stars (FestiveLights).
    festive: {
        vertex: /* glsl */`attribute vec4 color; attribute vec4 bulb; uniform float time; uniform float scale; uniform float calm; varying vec3 vColour; varying float vKind; varying float vBright; varying float vSmall;
            void main() {
                // Swinging with whatever they hang on as a gust goes by.
                float gust = roomGust(position.xz, museumAmbientTime);
                vec3 hung = position;
                hung.xz += vec2(0.87, 0.49) * bulb.w * gust * (0.055 + 0.06 * sin(time * 1.9 + position.x * 0.55 + position.z * 0.4)) * (1.0 - calm);
                vec4 mv = modelViewMatrix * vec4(hung, 1.0);
                gl_Position = projectionMatrix * mv;
                // A glow is no card to be sliced by the post it hangs on: tested as if it hung a little nearer.
                if (bulb.y < 0.5 || bulb.y > 1.5) {
                    vec4 front = projectionMatrix * vec4(mv.xy, min(-0.1, mv.z + bulb.x * 0.42), 1.0);
                    gl_Position.z = front.z / front.w * gl_Position.w;
                }
                float size = bulb.x * scale * projectionMatrix[1][1] / max(0.4, -mv.z);
                gl_PointSize = max(size, 2.0);
                float breath = 0.72 + 0.28 * sin(time * (0.7 + bulb.z * 1.3) + bulb.z * 43.0);
                float wave = pow(max(0.0, sin(position.y * 1.5 + position.x * 0.35 + position.z * 0.22 - time * 1.15)), 10.0);
                vBright = mix(breath + wave * 0.9, 0.9, calm);
                vSmall = min(1.0, size / 2.0);
                vColour = color.rgb; vKind = bulb.y;
            }`,
        fragment: /* glsl */`uniform float level; varying vec3 vColour; varying float vKind; varying float vBright; varying float vSmall;
            void main() {
                vec2 p = (gl_PointCoord - 0.5) * 2.0; p.y = -p.y;
                float r = length(p);
                vec4 seen;
                // Their power gone (a breaker flipped) only dark glass is left.
                float on = smoothstep(0.0, 0.22, level);
                if (vKind < 0.5) {
                    float core = smoothstep(0.17, 0.08, r);
                    float halo = pow(max(0.0, 1.0 - r), 3.4);
                    seen = vec4(vColour * halo * 0.75 * vBright * level * level + mix(vColour, vec3(1.0), 0.55) * core * (0.55 + 0.6 * vBright) * (0.06 + 0.94 * on), core * 0.9) * vSmall;
                } else if (vKind < 1.5) {
                    float edge = smoothstep(1.0, 0.9, r);
                    vec3 n = vec3(p, sqrt(max(0.0, 1.0 - r * r)));
                    float shade = 0.2 + 0.55 * max(0.0, dot(n, normalize(vec3(-0.4, 0.7, 0.6))));
                    float shine = pow(max(0.0, dot(n, normalize(vec3(-0.35, 0.5, 0.8)))), 60.0) + 0.5 * pow(max(0.0, dot(n, normalize(vec3(0.5, -0.45, 0.7)))), 30.0) * vBright;
                    seen = vec4(vColour * shade + vColour * pow(1.0 - n.z, 2.0) * 0.35 + vec3(1.0, 0.95, 0.85) * shine * 0.8, 1.0) * edge;
                } else {
                    // Five points, drawn from the middle, in a wide soft glow.
                    float a = atan(p.x, p.y);
                    float fold = abs(mod(a + 0.6283, 1.2566) - 0.6283);
                    float point = 0.46 * 0.42 / (0.46 * sin(fold) + 0.42 * 0.34 * cos(fold)) * 0.32;
                    float star = smoothstep(point + 0.03, point - 0.02, r);
                    float facet = 0.8 + 0.35 * sign(mod(a + 0.6283, 1.2566) - 0.6283) * 0.5;
                    seen = vec4(mix(vColour, vec3(1.0, 0.96, 0.85), 0.35) * star * facet * (0.2 + 1.05 * on) + vColour * pow(max(0.0, 1.0 - r), 2.2) * (0.5 + 0.25 * vBright) * on, star);
                }
                if (seen.r + seen.g + seen.b < 0.004) discard;
                gl_FragColor = seen;
                gl_FragColor.rgb = sRGBTransferOETF(vec4(min(gl_FragColor.rgb, 1.0), 1.0)).rgb;
            }`,
    },
    // What flies when something is used (PropBurst).
    burst: {
        vertex: /* glsl */`attribute vec4 seed; uniform float age; uniform float kind; uniform float lasts; uniform float reach; uniform float size; uniform float pixels; uniform vec3 spread;
            varying float vAlpha; varying float vMix; 
            void main() {
                float wait = kind > 1.5 && kind < 2.5 ? seed.w * 0.42 : seed.w * 0.12;
                float t = age - wait * lasts;
                float life = lasts * (0.55 + 0.45 * seed.x) - wait * lasts * 0.5;
                float p = clamp(t / life, 0.0, 1.0);
                float turn = seed.y * 6.2832;
                vec3 out_ = vec3(cos(turn), 0.0, sin(turn));
                vec3 way = position + (seed.zxy - 0.5) * 2.0 * spread;
                float wide = 0.05;
                if (kind < 0.5) {
                    way += (out_ * (0.25 + 0.75 * seed.z) + vec3(0.0, 0.9 + 1.1 * seed.x, 0.0)) * reach * (1.0 - exp(-t * 2.6)) * 0.6 - vec3(0.0, 0.28 * t * t, 0.0);
                    wide = 0.055 * (0.6 + 0.8 * seed.x) * (0.55 + 0.45 * sin(t * (13.0 + 9.0 * seed.z) + seed.w * 30.0));
                } else if (kind < 1.5) {
                    way += (out_ * (0.35 + 0.65 * seed.z) + vec3(0.0, 0.2 + 0.9 * seed.x * seed.x, 0.0)) * reach * (1.0 - exp(-t * 3.4)) - vec3(0.0, 0.34 * t * t, 0.0);
                    wide = seed.z > 0.72 ? 0.3 + 0.5 * p : 0.035 + 0.045 * seed.x;
                } else if (kind < 2.5) {
                    way += vec3(sin(t * 1.7 + seed.w * 5.0) * 0.1 * t, t * (0.34 + 0.1 * seed.x) * reach, cos(t * 1.4 + seed.w * 5.0) * 0.08 * t);
                    wide = 0.07 + 0.2 * p;
                } else {
                    way += (out_ * (0.45 + 0.55 * seed.z) * t * 1.15 + vec3(0.0, (1.7 + 1.6 * seed.x) * t - 4.9 * t * t, 0.0)) * reach;
                    wide = 0.035 + 0.03 * seed.x;
                }
                way.xz += vec2(0.87, 0.49) * roomGust(vec2(0.0), museumAmbientTime) * t * t * 0.12 * (kind > 2.5 ? 0.0 : 1.0);
                vAlpha = t < 0.0 || p >= 1.0 ? 0.0 : smoothstep(0.0, 0.08, p) * (1.0 - smoothstep(0.55, 1.0, p)) * (kind > 0.5 && kind < 1.5 && wide > 0.25 ? 0.4 : 1.0);
                vMix = seed.w;
                vec4 mv = modelViewMatrix * vec4(way, 1.0);
                gl_Position = vAlpha > 0.003 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
                gl_PointSize = clamp(wide * size * pixels * projectionMatrix[1][1] / max(0.3, -mv.z), 1.5, 220.0);
            }`,
        fragment: /* glsl */`uniform vec3 colour; uniform vec3 colourB; uniform float opacity; uniform float kind; varying float vAlpha; varying float vMix;
            void main() {
                float r = length(gl_PointCoord - 0.5) * 2.0;
                float a = kind < 0.5 ? pow(max(0.0, 1.0 - r), 1.6) * 1.6 : kind > 2.5 ? smoothstep(1.0, 0.4, r) : pow(max(0.0, 1.0 - r), 1.1);
                gl_FragColor = vec4(mix(colour, colourB, vMix) + (kind < 0.5 ? vec3(0.5) * smoothstep(0.4, 0.0, r) : vec3(0.0)), min(1.0, a * vAlpha * opacity));
                #include <colorspace_fragment>
            }`,
    },
    // The halos of the bulbs on a swinging string (DriveInRooftopMotion).
    strand: {
        vertex: /* glsl */`attribute vec4 color; uniform float scale; uniform float halo; varying vec3 vColour;
            void main() {
                vec4 mv = modelViewMatrix * vec4(swayed(position), 1.0);
                vColour = color.rgb;
                gl_Position = projectionMatrix * mv;
                gl_PointSize = halo * scale / max(0.4, -mv.z);
            }`,
        fragment: /* glsl */`uniform float level; uniform float opacity; varying vec3 vColour;
            void main() {
                float a = pow(max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0), 1.7);
                gl_FragColor = vec4(vColour, a * opacity * level);
                #include <colorspace_fragment>
            }`,
    },
}
export const POINT_LOOKS = shaderFamily(LOOKS, { placing: `${ROOM_GUST}${STRAND_SWAY}` })

export const pointMaterial = (look, uniforms, settings) => lookMaterial(POINT_LOOKS, look, { uniforms: { museumAmbientTime: roomWindUniform, ...uniforms }, ...settings })
export const devicePixels = () => Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1)

// `opacity` is changed in place, as a points material's would be.
export function haloMaterial(size, opacity) {
    const material = pointMaterial('halos', { size: { value: size }, scale: { value: 400 }, opacity: { value: opacity }, fogColour: { value: new THREE.Color() }, fogReach: { value: new THREE.Vector2(1e5, 2e5) } },
        { blending: THREE.AdditiveBlending })
    material.opacity = opacity
    material.onBeforeRender = (renderer, scene) => {
        const { uniforms } = material
        uniforms.opacity.value = material.opacity
        uniforms.scale.value = renderer.domElement.height / 2
        if (scene.fog) {
            scene.fog.color.getRGB(uniforms.fogColour.value, renderer.outputColorSpace)
            uniforms.fogReach.value.set(scene.fog.near, scene.fog.far)
        }
    }
    return material
}
