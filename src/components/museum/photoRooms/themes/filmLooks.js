import * as THREE from 'three'
import { GLSL_NOISE } from '../kit'
import { NEON_GLSL } from './DriveInRooftopNeon'
import { bothSides, lookMaterial, shaderFamily, withNormals } from './shaderFamily'
import { STRAND_SWAY } from './strandSway'
import { ROOM_GUST, roomWindUniform } from './roomWind'

// Every small sheet of light, mist or water the outdoor rooms draw, in one
// shader (shaderFamily.js). What fills the view has its own: snow, ponds, skies.
const LOOKS = {
    // Glows facing the camera, many in one draw (GlowSprites in DriveInRooftopMerged).
    glows: {
        vertex: /* glsl */`attribute vec2 corner; attribute vec4 tint; attribute vec3 shape;
            uniform float levels[8]; uniform float time;
            varying vec2 vUv; varying vec4 vTint; varying float vSoftness;
            void main() {
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                float size = abs(shape.x);
                mv.xy += corner * size;
                gl_Position = projectionMatrix * mv;
                // A card facing the camera slices into the ground and the wall it hangs
                // on, showing a hard line. Depth-test it as if it hung nearer the viewer.
                // (Not one that stands behind something on purpose: it must stay behind it.)
                float nearer = shape.x > 0.0 ? min(-mv.z - 0.3, min(size * 0.45, 3.4)) : 0.0;
                if (nearer > 0.0) {
                    vec4 front = projectionMatrix * vec4(mv.xy, mv.z + nearer, 1.0);
                    gl_Position.z = front.z / front.w * gl_Position.w;
                }
                vUv = corner + 0.5;
                float level = shape.z >= 0.0 ? levels[int(shape.z)] : 1.0;
                float blink = tint.a < 0.0 ? 0.25 + 0.75 * max(0.0, sin(time * 2.2 + shape.y)) : 1.0;
                // (Walked into, it would white out the view: it makes way.)
                vTint = vec4(tint.rgb, abs(tint.a) * level * blink * smoothstep(min(size * 0.2, 0.6), min(size * 0.8, 2.6), -mv.z));
                vSoftness = shape.y;
            }`,
        fragment: /* glsl */`uniform sampler2D map; uniform float useMap;
            varying vec2 vUv; varying vec4 vTint; varying float vSoftness;
            void main() {
                vec4 texel = vec4(1.0);
                if (useMap > 0.5) texel = texture2D(map, vUv);
                else {
                    vec2 at = (floor(vUv * 128.0) + 0.5) / 128.0;
                    texel.a = floor(255.0 * pow(max(0.0, 1.0 - length(at - 0.5) * 2.0), vSoftness) + 0.5) / 255.0;
                }
                gl_FragColor = vTint * texel;
                #include <colorspace_fragment>
            }`,
    },
    // A lamp's beam (LampBeam in DriveInRooftopMerged).
    lamp: {
        vertex: /* glsl */`varying float vAlong; varying vec3 vNormalView; varying vec3 vView;
            void main(){ vAlong = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = normalize(-mv.xyz);
            vNormalView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
        fragment: /* glsl */`uniform vec3 colour; uniform float opacity; varying float vAlong; varying vec3 vNormalView; varying vec3 vView;
            void main(){ float edge = pow(abs(dot(vNormalView, vView)), 1.6); float far = 1.0 - vAlong;
            gl_FragColor = vec4(colour, edge * far * far * smoothstep(0.0, 0.04, vAlong) * opacity); }`,
    },
    // A broad shaft of light with dust in it (Shaft.jsx).
    shaft: {
        vertex: /* glsl */`varying vec2 vUv; varying vec3 vNormalView; varying vec3 vView;
            void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = normalize(-mv.xyz);
            vNormalView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
        fragment: /* glsl */`uniform vec3 colour; uniform float opacity; uniform float time; uniform float melt; varying vec2 vUv; varying vec3 vNormalView; varying vec3 vView;
                        void main(){
                float edge = pow(abs(dot(vNormalView, vView)), 1.4);
                float along = smoothstep(0.0, 0.15, vUv.y) * (0.35 + 0.65 * vUv.y) * (melt > 0.0 ? smoothstep(1.0, 1.0 - melt, vUv.y) : 1.0);
                float dust = 0.75 + 0.25 * kitNoise(vec3(vUv * vec2(12.0, 6.0), time * 0.3));
                gl_FragColor = vec4(colour, edge * along * dust * opacity);
            }`,
    },
    // A string's wire, bulbs and pennants (LightStrings in DriveInRooftopMotion).
    string: {
        vertex: /* glsl */`attribute vec4 color; varying vec4 vColour; varying float vFacing; varying float vShade;
            void main() {
                vec4 mv = modelViewMatrix * vec4(swayed(position), 1.0);
                vec3 n = normalize(normalMatrix * normal);
                vFacing = abs(dot(n, normalize(-mv.xyz)));
                vShade = 0.75 + 0.45 * sin(time * 6.5 + hang.y - hang.x * 9.0) * hang.z;
                vColour = color;
                gl_Position = projectionMatrix * mv;
            }`,
        fragment: /* glsl */`uniform float level; uniform vec3 light; varying vec4 vColour; varying float vFacing; varying float vShade;
            void main() {
                // alpha: 0 wire, 0.5 cloth, 1 glass.
                vec3 colour = vColour.a < 0.25 ? vColour.rgb : vColour.a < 0.75 ? vColour.rgb * light * vShade
                    : mix(vColour.rgb * 0.75, mix(vColour.rgb, vec3(1.0, 0.97, 0.9), 0.75) * 1.25, vFacing * vFacing) * (0.07 + 0.93 * level);
                gl_FragColor = vec4(colour, 1.0);
                #include <colorspace_fragment>
            }`,
    },
    // A neon sign's tubes, and the light they spill on the wall (NeonSign in DriveInRooftopMotion).
    tube: {
        vertex: /* glsl */`attribute vec2 cell; attribute vec4 color; uniform float time; uniform float calm; uniform float level; varying vec3 vColour; varying float vLevel; varying vec3 vNormalView; varying vec3 vView;
            void main() {
                vColour = color.rgb; vLevel = neonLevel(time, cell.x, cell.y, calm) * level;
                vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = normalize(-mv.xyz); vNormalView = normalize(normalMatrix * normal);
                gl_Position = projectionMatrix * mv;
            }`,
        fragment: /* glsl */`varying vec3 vColour; varying float vLevel; varying vec3 vNormalView; varying vec3 vView;
            void main() {
                float facing = clamp(dot(normalize(vNormalView), normalize(vView)), 0.0, 1.0);
                // Burning gas: white-hot down the middle, its own colour toward the glass.
                vec3 lit = mix(vColour * 1.15, vec3(1.0, 0.97, 0.98), smoothstep(0.45, 0.95, facing) * 0.85);
                // Out: coated grey glass with a glint along its edge.
                vec3 glass = mix(vec3(0.05, 0.05, 0.06) + vColour * 0.07, vec3(0.32, 0.33, 0.38), pow(1.0 - facing, 3.0) * 0.6);
                gl_FragColor = vec4(mix(glass, lit, vLevel), 1.0);
                #include <colorspace_fragment>
            }`,
    },
    spill: {
        vertex: /* glsl */`attribute vec2 cell; attribute vec4 color; attribute vec2 corner; uniform float time; uniform float calm; uniform float level; varying vec3 vColour; varying float vLevel; varying vec2 vCorner;
            void main() {
                vColour = color.rgb; vCorner = corner; vLevel = neonLevel(time, cell.x, cell.y, calm) * level;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }`,
        fragment: /* glsl */`uniform float spill; varying vec3 vColour; varying float vLevel; varying vec2 vCorner;
            void main() {
                vec2 fall = max(vec2(0.0), 1.0 - vCorner * vCorner);
                gl_FragColor = vec4(vColour, fall.x * fall.x * fall.y * fall.y * vLevel * spill);
                #include <colorspace_fragment>
            }`,
    },
    // Leaves and petals that tumble down and settle (FallingLeaves in ForestAir).
    leaves: {
        vertex: /* glsl */`attribute vec4 seed; attribute vec4 more;
            uniform float time; uniform vec3 low; uniform vec3 high; uniform float size; uniform float fall; uniform float rest; uniform float carry; uniform vec3 sunWay;
            varying vec2 vUv; varying float vSeed; varying float vLight; varying float vAlpha;
            const vec2 WIND_WAY = vec2(0.87, 0.49);
            mat3 about(vec3 a, float r) { float c = cos(r); float s = sin(r); float o = 1.0 - c;
                return mat3(o * a.x * a.x + c, o * a.x * a.y + a.z * s, o * a.z * a.x - a.y * s, o * a.x * a.y - a.z * s, o * a.y * a.y + c, o * a.y * a.z + a.x * s,
                    o * a.z * a.x + a.y * s, o * a.y * a.z - a.x * s, o * a.z * a.z + c); }
            void main() {
                vec3 span = high - low;
                float pace = fall * (0.7 + 0.6 * seed.w);
                float down = span.y * (0.55 + 0.45 * seed.y) / pace;
                float cycle = down + rest * (0.5 + more.x);
                float turns = time / cycle + more.y;
                float t = fract(turns) * cycle;
                // A new place each time round.
                vec2 place = fract(seed.xz + floor(turns) * vec2(0.618, 0.382));
                float air = min(t, down);
                float landed = smoothstep(down - 0.05, down + 0.25, t);
                float slip = air * (1.5 + more.z * 1.3) + seed.x * 40.0;
                float spinner = step(0.72, more.w);
                vec3 p = vec3(low.x + place.x * span.x, low.y + pace * (down - air), low.z + place.y * span.z);
                float wide = mix(0.42, 0.12, spinner) * min(1.0, air * 0.8);
                vec2 across = vec2(cos(seed.z * 6.28), sin(seed.z * 6.28));
                p.xz += across * sin(slip) * wide;
                // It rises a touch at the end of each slip, and drops through the middle.
                p.y += abs(sin(slip)) * 0.16 * (1.0 - landed) * (1.0 - spinner);
                p.xz += WIND_WAY * carry * (air * 0.16 + 0.55 * kitNoise(vec3(air * 0.35, seed.x * 9.0, seed.z * 9.0)) * min(air, 3.0));
                p.y = max(p.y, low.y);
                float tilt = cos(slip) * 0.85 * (1.0 - spinner) + spinner * 0.5;
                float roll = spinner * air * (9.0 + 5.0 * seed.x) + seed.y * 6.28 + sin(slip * 0.5) * 0.9 * (1.0 - spinner);
                float over = (1.0 - spinner) * sin(air * 0.7 + seed.x * 9.0) * 1.1;
                float lie = 1.0 - landed;
                mat3 pose = about(vec3(0.0, 1.0, 0.0), roll) * about(vec3(1.0, 0.0, 0.0), -1.5708 + (tilt + over) * lie + (seed.x - 0.5) * 0.25) ;
                vec3 card = vec3(position.xy, 0.0);
                // A little curl along its length.
                card.z = (card.y * card.y - 0.1) * 0.7;
                float grown = size * (0.65 + 0.7 * seed.y);
                vec3 normal2 = pose * normalize(vec3(0.0, -1.4 * position.y, 1.0));
                p += pose * card * grown;
                p.y += grown * 0.12 * landed + 0.012;
                vAlpha = smoothstep(0.0, 0.35, t) * (1.0 - smoothstep(cycle - 0.8, cycle, t));
                // Lit from the sun's side; with the sun behind, it glows through.
                vLight = 0.5 + 0.5 * abs(dot(normal2, sunWay)) + 0.25 * max(0.0, normal2.y);
                vUv = uv; vSeed = seed.w;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
            }`,
        fragment: /* glsl */`uniform vec3 colour; uniform vec3 colourB; uniform float cut;
            varying vec2 vUv; varying float vSeed; varying float vLight; varying float vAlpha;
            void main() {
                vec2 c = vUv * 2.0 - 1.0;
                float along = c.y * 0.5 + 0.5;
                float edge; float vein = 0.0;
                if (cut < 0.5) {
                    // An oak-ish leaf: lobed sides, a stalk, a pale midrib.
                    float half0 = 0.62 * sin(3.1416 * pow(clamp(along, 0.0, 1.0), 0.8)) * (0.86 + 0.16 * cos(along * 34.0));
                    edge = max(half0 - abs(c.x), 0.045 * step(along, 0.2) - abs(c.x));
                    vein = smoothstep(0.05, 0.0, abs(c.x)) + 0.5 * smoothstep(0.12, 0.0, abs(fract(along * 5.0 - abs(c.x) * 1.2) - 0.5) * 0.9);
                } else if (cut < 1.5) {
                    // A cherry petal: narrow at its foot, broad and notched at the tip.
                    float half0 = 0.7 * sin(3.1416 * pow(clamp(along, 0.0, 1.0), 1.5));
                    edge = min(half0 - abs(c.x), 0.88 - along + abs(c.x) * 0.35);
                    vein = 0.35 * smoothstep(0.5, 0.0, along);
                } else {
                    // A maple leaf: five long points round the stalk.
                    vec2 d = c - vec2(0.0, -0.25);
                    float a = atan(d.x, d.y);
                    float point = abs(fract(a / 1.05 + 0.5) - 0.5) * 2.0;
                    edge = mix(0.98, 0.26, pow(point, 0.62)) * (1.0 - 0.28 * abs(a) / 3.14) * step(abs(a), 2.7) - length(d) * 0.9;
                    edge = max(edge, 0.04 - abs(c.x) - step(-0.2, c.y));
                    vein = smoothstep(0.16, 0.0, point) * 0.8;
                }
                if (edge < 0.0 || vAlpha < 0.02) discard;
                vec3 tone = mix(colour, colourB, vSeed) * (0.82 + 0.3 * vein) * vLight;
                gl_FragColor = vec4(tone, vAlpha);
                #include <colorspace_fragment>
            }`,
    },
    // Banks of ground mist (GroundMist in ForestAir).
    mist: {
        vertex: /* glsl */`attribute vec4 place; attribute vec3 shape;
            uniform float time;
            varying vec2 vUv; varying vec3 vWorld; varying float vNear; varying float vSeed;
            void main() {
                vec3 centre = place.xyz + vec3(sin(time * 0.05 + shape.z * 6.28) * 1.4, 0.0, cos(time * 0.04 + shape.z * 9.0) * 0.8);
                vec2 away = cameraPosition.xz - centre.xz;
                float far = length(away);
                vec2 ahead = away / max(far, 0.01);
                vec3 p = centre + vec3(ahead.y, 0.0, -ahead.x) * position.x * shape.x + vec3(0.0, (position.y + 0.5) * shape.y, 0.0);
                vNear = smoothstep(1.5, 7.0, far) * place.w;
                vUv = uv; vWorld = p; vSeed = shape.z;
                gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
            }`,
        fragment: /* glsl */`uniform float time; uniform vec3 colour; uniform float opacity;
            varying vec2 vUv; varying vec3 vWorld; varying float vNear; varying float vSeed;
            void main() {
                vec3 p = vec3((vUv.x + vSeed * 7.0) * 3.4 - time * 0.035, vUv.y * 2.2 - time * 0.02, time * 0.05 + vSeed * 20.0);
                float cloud = kitNoise(p) * 0.6 + kitNoise(p * 2.3 + 4.0) * 0.3 + kitNoise(p * 4.9) * 0.1;
                float sides = smoothstep(0.0, 0.42, vUv.x + (cloud - 0.5) * 0.3) * smoothstep(1.0, 0.58, vUv.x + (cloud - 0.5) * 0.3);
                // Thickest a hand above the ground; its top is torn.
                float height = smoothstep(0.0, 0.3, vUv.y) * (1.0 - smoothstep(0.2 + 0.6 * cloud, 0.55 + 0.45 * cloud, vUv.y));
                float a = sides * height * smoothstep(0.22, 0.7, cloud) * vNear * opacity;
                if (a < 0.004) discard;
                gl_FragColor = vec4(colour, a);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    },
    // Brightest at the head, tapering to a thin tail: a meteor over the forest, and one over the tundra (ForestLife, AuroraLife, AuroraTheme).
    meteor: {
        vertex: /* glsl */`varying vec2 vUv;
            void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragment: /* glsl */`uniform float opacity; varying vec2 vUv;
            void main() {
            float along = vUv.x;
            float core = exp(-pow((vUv.y - 0.5) * 7.0, 2.0));
            float a = pow(along, 2.6) * core * opacity;
            gl_FragColor = vec4(mix(vec3(0.6, 0.75, 1.0), vec3(1.0, 0.97, 0.9), along) * (1.0 + 2.0 * smoothstep(0.92, 1.0, along)), a);
            }`,
    },
    streak: {
        vertex: /* glsl */`varying vec2 vUv;
            void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragment: /* glsl */`uniform float opacity; varying vec2 vUv;
            void main() {
                float across = abs(vUv.y - 0.5) * 2.0;
                float a = pow(vUv.x, 2.2) * smoothstep(mix(0.12, 1.0, vUv.x), 0.0, across);
                a += smoothstep(0.94, 1.0, vUv.x) * smoothstep(1.0, 0.0, across) * 0.8;
                gl_FragColor = vec4(vec3(0.85, 0.95, 1.0) * 1.8, a * opacity);
            }`,
    },
    // A rainbow after a sun-shower (ForestLife).
    rainbow: {
        vertex: /* glsl */`varying vec3 vLocal; void main(){ vLocal = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragment: /* glsl */`uniform float opacity; varying vec3 vLocal;
            vec3 band(float x) {
            return clamp(vec3(abs(x * 6.0 - 3.0) - 1.0, 2.0 - abs(x * 6.0 - 2.0), 2.0 - abs(x * 6.0 - 4.0)), 0.0, 1.0);
            }
            void main() {
            float r = length(vLocal.xy);
            float x = clamp((r - 0.9) / 0.1, 0.0, 1.0);
            float edge = smoothstep(0.0, 0.18, x) * smoothstep(1.0, 0.82, x);
            float foot = smoothstep(-0.05, 0.35, vLocal.y);
            gl_FragColor = vec4(band(x) * edge * foot * opacity, 1.0);
            }`,
    },
    // The camp fire's tongues of flame, torn by noise climbing through them, and its bed of coals (AuroraTheme).
    flame: {
        vertex: /* glsl */`varying vec2 vUv;
            void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragment: /* glsl */`uniform float time; uniform float own; uniform float surge; varying vec2 vUv;
            void main() {
                float y = vUv.y;
                // Hot air pulls the flame up in fits: it climbs faster the higher it gets, and sways as a whole.
                float climb = time * (2.1 + 0.5 * sin(own)) - y * 0.5;
                float x = (vUv.x - 0.5) * 2.0;
                x += (kitNoise(vec3(y * 1.4 - climb * 0.55, own, time * 0.5)) - 0.5) * 0.85 * y;
                x += (kitNoise(vec3(vUv.x * 5.0 + own, y * 3.4 - climb * 1.5, time * 0.7)) - 0.5) * 0.55 * smoothstep(0.02, 0.6, y);
                // Pinched at the foot, full a quarter of the way up, drawn out to a tip.
                float girth = 0.86 * pow(clamp(y * 5.5, 0.0, 1.0), 0.45) * pow(1.0 - y, 0.85);
                float inside = 1.0 - abs(x) / max(girth, 0.001);
                // Tongues tear off and leap: holes eaten in from the top, rising with it.
                float torn = kitNoise(vec3(x * 2.3 + own * 2.0, y * 3.2 - climb * 1.7, time * 0.6)) * 0.65 + kitNoise(vec3(x * 5.0, y * 7.5 - climb * 2.7, own)) * 0.35;
                float heat = inside + 0.25 - smoothstep(0.12, 1.0, y) * (1.5 - 0.35 * surge) * torn * 1.12;
                float a = smoothstep(0.0, 0.3, heat) * smoothstep(0.0, 0.07, y) * (1.0 - 0.8 * smoothstep(0.45, 1.0, y));
                if (a < 0.004) discard;
                float h = clamp(heat, 0.0, 1.0) * (1.12 - 0.75 * y);
                // Deep red at the edge, orange, then yellow at the heart; a breath of blue at the coals.
                vec3 colour = mix(vec3(0.5, 0.035, 0.004), vec3(1.0, 0.2, 0.018), smoothstep(0.02, 0.28, h));
                colour = mix(colour, vec3(1.15, 0.5, 0.07), smoothstep(0.25, 0.55, h));
                colour = mix(colour, vec3(1.35, 1.0, 0.42), smoothstep(0.58, 0.95, h));
                colour = mix(colour, vec3(0.16, 0.22, 0.6), (1.0 - smoothstep(0.0, 0.1, y)) * 0.4);
                gl_FragColor = vec4(colour, a * 0.72);
            }`,
    },
    coals: {
        vertex: /* glsl */`varying vec2 vUv;
            void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragment: /* glsl */`uniform float time; varying vec2 vUv;
            void main() {
                vec2 p = (vUv - 0.5) * 2.0;
                float r = length(p);
                float n = kitFbm(vec3(p * 5.0, time * 0.25));
                float cracks = smoothstep(0.08, 0.0, abs(n - 0.5)) + smoothstep(0.55, 0.75, kitNoise(vec3(p * 9.0, time * 0.6)));
                float heat = (1.0 - smoothstep(0.2, 1.0, r)) * (0.7 + 0.3 * sin(time * 3.0 + n * 9.0));
                vec3 colour = mix(vec3(0.05, 0.03, 0.02), vec3(2.2, 0.55, 0.08), clamp(cracks * heat, 0.0, 1.0));
                gl_FragColor = vec4(colour, smoothstep(1.0, 0.8, r));
            }`,
    },
    // Rings racing out over a stomped puddle (RooftopProps).
    rings: {
        vertex: /* glsl */`varying vec2 vUv;
            void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragment: /* glsl */`uniform float age; varying vec2 vUv;
            void main() {
                vec2 p = vUv * 2.0 - 1.0;
                float r = length(p);
                if (age > 1.6 || r > 1.0) discard;
                // Thin rings racing out, each a little slower and fainter than the last.
                float total = 0.0;
                for (int k = 0; k < 4; k++) {
                    float t = age - float(k) * 0.11;
                    if (t < 0.0) continue;
                    float radius = 0.05 + t * (0.95 - float(k) * 0.12);
                    total += smoothstep(0.035, 0.0, abs(r - radius)) * max(0.0, 1.0 - t / 1.2) * (1.0 - float(k) * 0.18);
                }
                // The neon the puddle mirrors, thrown about for a moment.
                float flash = max(0.0, 1.0 - age / 0.35);
                vec3 colour = vec3(0.8, 0.86, 1.0) * total * 0.65 + vec3(1.0, 0.42, 0.78) * flash * flash * smoothstep(1.0, 0.1, r) * 0.5;
                gl_FragColor = vec4(colour * smoothstep(1.0, 0.75, r), 1.0);
            }`,
    },
    // Loose snow streaming low over the ground (Spindrift).
    spindrift: {
        vertex: /* glsl */`uniform float time; uniform vec2 blow; uniform vec4 room; varying vec3 vAt; varying float vGust; varying float vWeave;
            void main() {
                vAt = vec3(position.x, uv.x, position.z);
                float along = dot(vAt.xz, blow);
                float across = dot(vAt.xz, vec2(-blow.y, blow.x));
                // Slow and broad, so worked out at the sheet's corners: how hard it blows here, and how the ropes waver as they run.
                vec2 inside = min(vAt.xz - room.xy, room.zw - vAt.xz);
                vGust = smoothstep(0.42, 0.78, kitNoise(vec3(along * 0.07 - time * 0.42, across * 0.09, time * 0.05)) + 0.3 * roomGust(vAt.xz, museumAmbientTime) - 0.08) * smoothstep(0.0, 4.0, min(inside.x, inside.y));
                vWeave = across + 0.55 * sin(along * 0.5 - time * 2.1) + 0.9 * kitNoise(vec3(along * 0.22 - time * 0.9, across * 0.3, 3.0));
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }`,
        fragment: /* glsl */`uniform float time; uniform vec3 colour; uniform float opacity; uniform vec2 blow; varying vec3 vAt; varying float vGust; varying float vWeave;
            void main() {
                if (vGust < 0.02) discard;
                float along = dot(vAt.xz, blow);
                float rope = smoothstep(0.48, 0.82, kitNoise(vec3(along * 0.34 - time * 2.6, vWeave * 2.3, vAt.y * 9.0)));
                if (rope < 0.02) discard;
                float fine = kitNoise(vec3(along * 1.6 - time * 7.5, vWeave * 8.0, 7.0));
                float a = rope * (0.45 + 0.75 * fine) * vGust * (vAt.y > 0.2 ? 0.45 : 1.0);
                gl_FragColor = vec4(colour, a * opacity * smoothstep(1.0, 3.0, length(cameraPosition - vAt)));
                #include <colorspace_fragment>
            }`,
    },
    // The water in the garden's stone basin (Tsukubai in ZenSet).
    basin: {
        vertex: /* glsl */`varying vec2 vAt; varying vec3 vWorld; void main(){ vAt = uv * 2.0 - 1.0; vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`,
        fragment: /* glsl */`uniform float time; uniform vec3 skyLow; uniform vec3 skyHigh; uniform vec3 grove; uniform float daylight; uniform vec3 moonDir; uniform vec3 afloat; uniform float leafy;
            varying vec2 vAt; varying vec3 vWorld;
            float surface(vec2 at) {
                float d = length(at - vec2(0.25, 0.0));
                float back = 0.62 - length(at);
                return sin(d * 95.0 - time * 13.0) * exp(-d * 6.5) * 0.0034 + sin(back * 70.0 - time * 9.0) * 0.0006
                    + (kitNoise(vec3(at * 14.0, time * 0.9)) - 0.5) * 0.004;
            }
            void main() {
                vec2 at = vAt * 0.3;
                float h = surface(at);
                vec3 normal = normalize(vec3((h - surface(at + vec2(0.004, 0.0))) / 0.004, 1.0, -(h - surface(at + vec2(0.0, 0.004))) / 0.004));
                vec3 view = normalize(cameraPosition - vWorld);
                float light = 0.16 + 0.95 * daylight;
                // The floor of the bowl, bent by the surface: pale stone, moss creeping down from the rim, the light netted on it.
                vec2 bed = at - vec2(view.x, -view.z) / max(view.y, 0.3) * 0.09 + vec2(normal.x, -normal.z) * 0.05;
                float deep = smoothstep(0.3, 0.05, length(bed));
                float grain = kitNoise(vec3(bed * 40.0, 2.0));
                vec3 stone = mix(vec3(0.2, 0.25, 0.1), vec3(0.4, 0.47, 0.42), smoothstep(0.25, 0.6, deep + (grain - 0.5) * 0.5)) * (0.7 + 0.5 * grain);
                float net = 1.0 - abs(kitNoise(vec3(bed * 24.0 + normal.xz * 0.6, time * 0.5)) * 2.0 - 1.0);
                vec3 body = stone * mix(vec3(0.3, 0.52, 0.46), vec3(0.75, 0.85, 0.8), smoothstep(0.05, 0.3, length(bed))) * light * (0.55 + 0.75 * pow(net, 6.0) * (0.3 + daylight));
                vec3 bounce = reflect(-view, normal); bounce.y = abs(bounce.y);
                float angle = atan(bounce.x, bounce.z);
                vec3 mirrored = mix(grove * (0.5 + 0.8 * kitNoise(vec3(angle * 30.0, bounce.y * 2.0, 3.0))), mix(skyLow, skyHigh, bounce.y), smoothstep(0.36, 0.5, bounce.y));
                mirrored += vec3(0.85, 0.9, 1.0) * pow(max(dot(bounce, moonDir), 0.0), 220.0) * 2.0;
                float fresnel = 0.06 + 0.94 * pow(1.0 - clamp(dot(view, normal), 0.0, 1.0), 4.0);
                vec3 colour = mix(body, mirrored, clamp(fresnel * 1.2 + 0.1, 0.0, 1.0));
                colour += (skyHigh + 0.25 * daylight) * smoothstep(0.12, 0.5, length(normal.xz)) * 0.55;
                // Where the thread lands: a little boil of white.
                float boil = smoothstep(0.036, 0.008, length(at - vec2(0.25, 0.0)) + (kitNoise(vec3(at * 90.0, time * 5.0)) - 0.5) * 0.02);
                colour = mix(colour, vec3(0.75, 0.85, 0.95) * (0.3 + 0.8 * daylight), boil * 0.75);
                // Afloat: three of them, pushed round the bowl by the current, each with its own shadow on the floor.
                for (int i = 0; i < 3; i++) {
                    float fi = float(i);
                    float round0 = time * (0.05 + 0.012 * fi) + fi * 2.3;
                    vec2 c = vec2(cos(round0), sin(round0)) * (0.13 + 0.045 * fi) + vec2(-0.03, 0.0);
                    float spin = fi * 2.0 + time * 0.13 + 0.4 * sin(time * 0.4 + fi);
                    mat2 turned = mat2(cos(spin), -sin(spin), sin(spin), cos(spin));
                    vec2 q = turned * (at - c) / (0.036 + 0.01 * leafy);
                    vec2 s = turned * (bed - c * 0.92) / 0.04;
                    float a = atan(q.x, q.y);
                    float petal = 1.0 - length(q * vec2(1.35, 1.0)) - 0.25 * smoothstep(0.25, 0.0, abs(q.x)) * step(0.55, q.y);
                    float maple = (0.42 + 0.58 * pow(abs(cos(a * 2.5)), 1.6)) * (1.0 - 0.3 * abs(a) / 3.14) - length(q);
                    float shape = mix(petal, maple, leafy);
                    colour *= 1.0 - 0.4 * smoothstep(1.0, 0.3, length(s)) * step(shape, 0.0);
                    colour = mix(colour, afloat * (0.8 + 0.35 * fract(fi * 0.62)) * (0.2 + 0.9 * daylight) * (0.86 + 0.2 * smoothstep(0.08, 0.0, abs(q.x))), smoothstep(0.0, 0.06, shape));
                }
                // Wet stone closing in at the rim.
                colour *= mix(0.4, 1.0, smoothstep(1.0, 0.88, length(vAt)));
                gl_FragColor = vec4(colour, 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    },
    // A downpour's drops, and the crowns they break in (Rainfall in SkyLife).
    rain: {
        vertex: /* glsl */`attribute vec4 seed;
            uniform vec3 low; uniform vec3 high; uniform vec3 fallen; uniform vec3 velocity; uniform float level; uniform float front; uniform float side; uniform float time;
            uniform vec4 neonA; uniform vec4 neonB; uniform vec3 neonColourA; uniform vec3 neonColourB; uniform vec3 colour;
            varying vec2 vUv; varying float vAlpha; varying vec3 vColour; varying float vCrown; varying float vToss;
            void main() {
                vToss = seed.x * 7.0 + seed.z * 3.0;
                vec3 span = high - low;
                float crown = step(0.68, seed.w);
                float heft = fract(seed.w * 17.3);
                vec3 p;
                vec3 corner;
                vUv = uv; vCrown = crown;
                float shown = step(fract(seed.w * 7.13 + seed.x), level);
                if (crown < 0.5) {
                    p = low + mod(seed.xyz * span + fallen * (0.86 + 0.28 * heft), span);
                    vec3 along = normalize(velocity);
                    vec3 toEye = normalize(cameraPosition - p);
                    vec3 across = normalize(cross(along, toEye));
                    float far = length(cameraPosition - p);
                    // Never thinner than a pixel or so, but fainter instead.
                    float wide = max(0.0055 + 0.004 * heft, far * 0.0011);
                    corner = across * position.x * 2.0 * wide + along * position.y * (0.55 + 0.75 * heft);
                    // (Right before the eye one would be a pale column.)
                    vAlpha = shown * (0.3 + 0.45 * heft) * smoothstep(1.0, 2.8, far) * mix(1.0, 0.5, smoothstep(6.0, 26.0, far));
                } else {
                    // Where one lands, and lands again somewhere else.
                    float beat = time * (2.4 + heft) + seed.y * 31.0;
                    float age = fract(beat);
                    vec2 at = fract(seed.xz + floor(beat) * vec2(0.618, 0.367));
                    p = vec3(low.x + at.x * span.x, low.y + 0.012, low.z + at.y * span.z);
                    vec3 toEye = cameraPosition - p; toEye.y = 0.0; toEye = normalize(toEye);
                    vec3 across = vec3(toEye.z, 0.0, -toEye.x);
                    corner = across * position.x * (0.13 + 0.08 * heft) + vec3(0.0, (position.y + 0.5) * (0.11 + 0.08 * heft), 0.0);
                    vCrown = 1.0 + age;
                    vAlpha = shown * (1.0 - age * age) * 1.1 * smoothstep(20.0, 8.0, length(cameraPosition - p));
                }
                vAlpha *= smoothstep(0.0, 3.0, front - p.x * side);
                vColour = colour + neonColourA * exp(-dot(p.xz - neonA.xy, p.xz - neonA.xy) * 0.02) + neonColourB * exp(-dot(p.xz - neonB.xy, p.xz - neonB.xy) * 0.02);
                gl_Position = projectionMatrix * viewMatrix * vec4(p + corner, 1.0);
            }`,
        fragment: /* glsl */`varying vec2 vUv; varying float vAlpha; varying vec3 vColour; varying float vCrown; varying float vToss;
            void main() {
                vec2 c = vUv * 2.0 - 1.0;
                // A bright head and a long thinning tail; or a crown: beads thrown up and out, falling back.
                float drop = (1.0 - c.x * c.x) * smoothstep(1.0, -0.75, c.y) * smoothstep(-1.0, -0.86, c.y);
                float crown = 0.0;
                float age = vCrown - 1.0;
                if (vCrown > 0.5) for (int i = 0; i < 5; i++) {
                    // Each bead thrown its own way, its own height.
                    float toss = fract(sin(vToss * 12.9898 + float(i) * 78.233) * 43758.5453);
                    float k = (float(i) - 2.0) * 0.42 + (toss - 0.5) * 0.5;
                    vec2 bead = vec2(k * (0.15 + 0.8 * age), 0.05 + (1.2 + 2.4 * fract(toss * 7.7)) * age * (1.0 - age));
                    crown += smoothstep(0.05 + 0.07 * toss, 0.02, length(vec2(c.x, vUv.y * 1.2) - bead)) * 0.8;
                }
                float a = (vCrown > 0.5 ? min(1.0, crown) : drop) * vAlpha;
                if (a < 0.01) discard;
                gl_FragColor = vec4(vColour, a);
                #include <colorspace_fragment>
            }`,
    },
    // A helicopter's searchlight (RooftopLife).
    search: {
        vertex: /* glsl */`varying vec2 vUv; varying vec3 vNormalView; varying vec3 vView;
            void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = normalize(-mv.xyz); vNormalView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
        fragment: /* glsl */`uniform vec3 colour; uniform float opacity; varying vec2 vUv; varying vec3 vNormalView; varying vec3 vView;
            void main(){ float edge = pow(abs(dot(vNormalView, vView)), 1.4); float along = 0.25 + 0.75 * (1.0 - vUv.y);
            gl_FragColor = vec4(colour, edge * along * opacity); }`,
    },
    // Rain ringing on a wet roof (RainRipples in RooftopTheme).
    ripples: {
        vertex: /* glsl */`varying vec2 vWorld; void main() { vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xz; gl_Position = projectionMatrix * viewMatrix * world; }`,
        fragment: /* glsl */`uniform float time; uniform float level; varying vec2 vWorld;
            void main() {
                float total = 0.0;
                for (int layer = 0; layer < 2; layer++) {
                    float fl = float(layer);
                    vec2 p = vWorld * (1.6 + fl * 0.7) + fl * 13.1;
                    vec2 cell = floor(p);
                    vec2 local = fract(p);
                    float h = kitHash(vec3(cell, fl));
                    vec2 centre = vec2(kitHash(vec3(cell, 4.0 + fl)), kitHash(vec3(cell, 8.0 + fl))) * 0.6 + 0.2;
                    float life = fract(time * (0.7 + 0.5 * h) + h * 9.0);
                    float r = length(local - centre);
                    float ring = smoothstep(0.025, 0.0, abs(r - life * 0.32)) * (1.0 - life) * (1.0 - life);
                    // Heavier rain: more cells ringing.
                    total += ring * step(0.35 - 0.3 * min(level, 1.0), h);
                }
                gl_FragColor = vec4(vec3(0.75, 0.8, 1.0), total * 0.11 * (1.0 + 1.2 * level));
            }`,
    },
    // A picture nothing lights, tone mapped as the room's other surfaces are (`pictureMaterial`).
    picture: {
        vertex: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragment: /* glsl */`uniform sampler2D map; uniform vec3 colour; varying vec2 vUv;
            void main() {
                gl_FragColor = texture2D(map, vUv) * vec4(colour, 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    },
    // Dawn and dusk along the sky (Afterglow.jsx), as far off as anything can be.
    afterglow: {
        vertex: 'varying vec3 vWay; void main() { vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.999999; }',
        fragment: /* glsl */`uniform float time; uniform float level; uniform vec3 sunWay; uniform vec3 colour; uniform vec3 colourB; varying vec3 vWay;
            void main() {
                vec3 d = normalize(vWay);
                float up = max(d.y, 0.0);
                vec2 round = normalize(d.xz);
                float toward = dot(round, sunWay.xz);
                float near = pow(0.5 + 0.5 * toward, 2.0);
                float fire = exp(-up * mix(15.0, 6.0, near)) * (0.1 + 1.05 * near * near);
                float belt = exp(-pow((up - 0.17) * 10.0, 2.0)) * smoothstep(0.2, -0.6, toward);
                // Long bars, drawn out along the horizon.
                float bars = kitNoise(vec3(round * 3.4 + time * 0.002, up * 27.0)) * 0.62 + kitNoise(vec3(round * 9.0 + 3.0, up * 58.0)) * 0.38;
                bars = smoothstep(0.5, 0.76, bars) * smoothstep(0.03, 0.12, up) * (1.0 - smoothstep(0.24, 0.52, up));
                // Laid over the sky, not added to it: a bright one would only go white.
                vec3 light = mix(colour, vec3(1.0, 0.72, 0.36), 0.55 * fire * near) * (fire * 0.8 + bars * (0.06 + 0.72 * near)) + colourB * (belt * 0.4 + bars * 0.26 + fire * 0.12);
                float most = max(light.r, max(light.g, light.b));
                gl_FragColor = vec4(light / max(most, 0.001) * (0.95 + 0.75 * near), (1.0 - exp(-most * 2.3)) * level * smoothstep(-0.05, 0.0, d.y));
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`,
    },
    // A painted wood standing round a clearing, cut out and in the fog (`treelineMaterial`).
    treeline: {
        vertex: 'uniform vec2 tile; varying vec2 vUv; varying float vDepth; void main() { vUv = uv * tile; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }',
        fragment: /* glsl */`uniform sampler2D map; uniform vec3 colour; uniform vec3 fogColour; uniform vec2 fogReach; varying vec2 vUv; varying float vDepth;
            void main() {
                vec4 seen = texture2D(map, vUv);
                if (seen.a < 0.5) discard;
                gl_FragColor = vec4(seen.rgb * colour, 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
                gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColour, smoothstep(fogReach.x, fogReach.y, vDepth));
            }`,
    },
    // One plain colour, out of the fog's reach (`flatMaterial`).
    flat: {
        vertex: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragment: /* glsl */`uniform vec3 colour; uniform float opacity;
            void main() {
                gl_FragColor = vec4(colour, opacity);
                #include <colorspace_fragment>
            }`,
    },
}
export const FILM_LOOKS = shaderFamily(LOOKS, { shared: GLSL_NOISE, placing: `${ROOM_GUST}${STRAND_SWAY}${NEON_GLSL}` })

export const filmMaterial = (look, uniforms, settings) => lookMaterial(FILM_LOOKS, look, { uniforms: { museumAmbientTime: roomWindUniform, ...uniforms }, ...settings })
// The shapes they are put on all have normals (one shader), and are seen from
// both sides by having two.
export const film = geometry => bothSides(withNormals(geometry))
// Seen from within, its picture as it was.
export function fromWithin(geometry) {
    const { array } = geometry.index
    for (let at = 0; at < array.length; at += 3) [array[at + 1], array[at + 2]] = [array[at + 2], array[at + 1]]
    return geometry
}
// (Or turned inside out, where there is no picture to mind.)
export const inside = geometry => withNormals(geometry).scale(-1, 1, 1)
export const filmPlane = (width = 1, height = 1) => bothSides(new THREE.PlaneGeometry(width, height))

// A far silhouette: `color` and `opacity` are changed in place, as an unlit material's would be.
export function flatMaterial(color, opacity = 0, settings = {}) {
    const material = filmMaterial('flat', { colour: { value: new THREE.Color(color) }, opacity: { value: opacity } }, settings)
    material.color = material.uniforms.colour.value
    material.opacity = opacity
    material.onBeforeRender = () => { material.uniforms.opacity.value = material.opacity }
    return material
}

export const pictureMaterial = (map, color = '#ffffff', settings) => filmMaterial('picture', { map: { value: map }, colour: { value: new THREE.Color(color) } }, settings)

// `color` is changed in place, as an unlit material's would be.
export function treelineMaterial(map, color = '#ffffff') {
    const material = filmMaterial('treeline', { map: { value: map }, tile: { value: map.repeat }, colour: { value: new THREE.Color(color) }, fogColour: { value: new THREE.Color() }, fogReach: { value: new THREE.Vector2(1e5, 2e5) } }, { solid: true })
    material.color = material.uniforms.colour.value
    material.onBeforeRender = (renderer, { fog }) => {
        if (!fog) return
        fog.color.getRGB(material.uniforms.fogColour.value, renderer.outputColorSpace)
        material.uniforms.fogReach.value.set(fog.near, fog.far)
    }
    return material
}
