import { MUSEUM_SKYLIGHT } from '../../utils/museumSkylights'

// The skylight glass, seen from below. One unlit draw per room; everything is
// computed from shared uniforms (museumGallerySky.js), so the sky follows the
// visitor's clock and every visitor in a room sees the same weather:
//   - the sky beyond: zenith/horizon colours by time of day, drifting clouds
//     (overcast in rain), stars at night and the odd shooting star, and snow
//     falling past in winter;
//   - on the glass: snow lying against the frame and glazing bars, rain
//     beads and rivulets, autumn leaves (or spring petals) that skitter
//     across in the wind, and a pigeon that lands, walks and pecks.
// Pane uv runs 0..1 along world +x and +z; positions are world space.

const PANE = [MUSEUM_SKYLIGHT.openingWidth - 0.045, MUSEUM_SKYLIGHT.openingDepth - 0.045]
const glsl = value => value.toFixed(4)

export const MUSEUM_SKYLIGHT_GLASS_VERTEX = `
    varying vec3 vWorld;
    varying vec2 vUv;
    void main() {
        vUv = uv;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
    }
`

export const MUSEUM_SKYLIGHT_GLASS_FRAGMENT = `
    uniform float museumAmbientTime;
    uniform vec3 skyTop;
    uniform vec3 skyHorizon;
    uniform vec3 skySun;
    uniform vec4 skyLight;
    uniform vec4 skyWeather;
    uniform vec4 skySeason;
    uniform vec4 skyPigeon;
    uniform vec4 skyPigeonPose;
    uniform vec4 skyMeteor;
    uniform vec4 skyShade;
    uniform float lampWarmth;
    varying vec3 vWorld;
    varying vec2 vUv;

    const vec2 PANE = vec2(${glsl(PANE[0])}, ${glsl(PANE[1])});
    const float BAR = ${glsl(MUSEUM_SKYLIGHT.openingWidth / 6)};
    const float PANE_Y = ${glsl(MUSEUM_SKYLIGHT.paneY)};

    float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
    }
    vec2 hash22(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.xx + p3.yz) * p3.zy);
    }
    float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
            mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
    }
    float fbm(vec2 p) {
        float value = 0.0;
        float amplitude = 0.5;
        for (int octave = 0; octave < 4; octave += 1) {
            value += amplitude * noise(p);
            p = p * 2.03 + 17.1;
            amplitude *= 0.5;
        }
        return value;
    }
    float ellipse(vec2 p, vec2 center, vec2 radius, float soft) {
        return smoothstep(1.0, 1.0 - soft, length((p - center) / radius));
    }

    // A pigeon standing on the glass, seen from below: x the soft body
    // silhouette, y its feet pressed on the glass.
    vec2 pigeon(vec2 world) {
        float lift = skyPigeonPose.z;
        // Rising off the glass it draws away and blurs.
        float scale = 1.0 / (1.0 + lift * 1.4);
        vec2 forward = vec2(sin(skyPigeon.z), cos(skyPigeon.z));
        vec2 right = vec2(forward.y, -forward.x);
        vec2 offset = world - skyPigeon.xy;
        vec2 q = vec2(dot(offset, right), dot(offset, forward)) / scale;
        if (abs(q.x) > 0.5 || abs(q.y) > 0.5) return vec2(0.0);
        float soft = 0.1 + lift * 0.4;
        float peck = skyPigeonPose.x;
        // Plump body and breast, folded wings tapering back over the tail.
        float shape = ellipse(q, vec2(0.0, -0.01), vec2(0.068, 0.13), soft);
        shape = max(shape, ellipse(q, vec2(0.0, 0.055), vec2(0.074, 0.085), soft));
        shape = max(shape, ellipse(q, vec2(-0.038, -0.07), vec2(0.042, 0.12), soft));
        shape = max(shape, ellipse(q, vec2(0.038, -0.07), vec2(0.042, 0.12), soft));
        // Neck, head and beak; the head dips forward to peck.
        shape = max(shape, ellipse(q, vec2(0.0, 0.12 + peck * 0.02), vec2(0.034, 0.05), soft));
        shape = max(shape, ellipse(q, vec2(0.0, 0.165 + peck * 0.045), vec2(0.029, 0.034), soft));
        shape = max(shape, ellipse(q, vec2(0.0, 0.203 + peck * 0.05), vec2(0.0065, 0.016), 0.4));
        // A fanned tail.
        float back = -(q.y + 0.13);
        shape = max(shape, step(0.0, back) * (1.0 - smoothstep(0.11, 0.14, back))
            * (1.0 - smoothstep(-0.005, 0.005, abs(q.x) - (0.024 + back * 0.2))));
        // Wings, beating as it lands and leaves.
        float open = skyPigeonPose.y;
        if (open > 0.01) {
            float beat = 0.5 + 0.5 * sin(skyPigeonPose.w * 1.9);
            float span = open * (0.12 + 0.14 * beat);
            for (int side = 0; side < 2; side += 1) {
                float direction = side == 0 ? -1.0 : 1.0;
                // Broad at the shoulder, swept back to the tip.
                vec2 wing = q - vec2(direction * (0.05 + span), 0.03 - span * 0.25);
                float chord = 0.075 * (1.0 - 0.45 * clamp(abs(wing.x) / (span + 0.05), 0.0, 1.0));
                shape = max(shape, ellipse(wing, vec2(0.0), vec2(span + 0.05, chord), soft));
            }
        }
        // Toes pressed on the glass, just darker than the body above them.
        float feet = (1.0 - smoothstep(0.0, 0.08, lift)) * max(
            ellipse(q, vec2(-0.022, 0.03), vec2(0.006, 0.022), 0.5),
            ellipse(q, vec2(0.022, 0.03), vec2(0.006, 0.022), 0.5));
        return vec2(shape * mix(0.96, 0.6, lift), feet);
    }

    void main() {
        float t = museumAmbientTime;
        vec2 m = (vUv - 0.5) * PANE;
        vec3 ray = normalize(vWorld - cameraPosition);
        float up = max(ray.y, 0.08);
        // Where the view meets a far sky plane: parallax for clouds and stars.
        vec2 dome = ray.xz / up;
        float px = max(length(fwidth(dome)), 1e-5);
        float sun = skyLight.x;
        float night = skyLight.y;
        float overcast = skyLight.z;
        float dark = 1.0 - smoothstep(0.0, 0.35, sun);
        float day = sun * (1.0 - overcast * 0.5);

        // The sky: a steeper view sees more of the zenith; at sunset the
        // glow of the horizon floods the whole opening.
        float sunset = clamp((skySun.r - skySun.b) * 1.3, 0.0, 1.0) * smoothstep(0.03, 0.2, sun);
        vec3 sky = mix(skyHorizon, skyTop, smoothstep(0.3, 0.97, up) * (1.0 - 0.6 * sunset));
        vec3 grey = vec3(dot(sky, vec3(0.3, 0.5, 0.2))) * vec3(0.96, 0.98, 1.02);
        sky = mix(sky, grey * mix(0.75, 1.0, sun), overcast * 0.85);

        // Clouds drift across (thicker when it rains).
        vec2 drift = dome * 1.7 + vec2(t * 0.034, t * 0.019) * (1.0 + overcast * 0.8);
        float field = fbm(drift + 0.35 * fbm(drift * 1.9 - t * 0.012));
        float cover = mix(0.4 + sunset * 0.14, 0.95, overcast);
        float cloud = smoothstep(1.0 - cover, 1.0 - cover + 0.2, field + 0.08);
        vec3 cloudLit = mix(mix(skyHorizon, vec3(1.0), 0.6), skySun * vec3(1.0, 0.78, 0.62), sunset * 0.75)
            * (0.3 + 0.8 * sun + 0.45 * sunset);
        vec3 cloudShade = mix(skyTop * 0.75 + 0.03, vec3(0.5, 0.53, 0.58) * (0.2 + 0.7 * sun), overcast);
        // Relief: the side toward the sun is thinner air and glows; thick
        // bellies and lee sides fall into a blue-grey shade.
        float toward = fbm(drift + vec2(0.16, 0.11) + 0.35 * fbm(drift * 1.9 - t * 0.012));
        float lee = clamp(0.5 + (toward - field) * 3.4, 0.0, 1.0);
        vec3 cloudColor = mix(cloudLit, cloudShade, clamp(lee * 0.62 + smoothstep(0.5, 0.95, field) * 0.35 + overcast * 0.5, 0.0, 1.0));
        cloudColor = mix(cloudColor, skyTop * 1.5 + vec3(0.015, 0.015, 0.02), dark);
        sky = mix(sky, cloudColor, cloud * mix(0.9, 0.5, dark));

        // Stars.
        if (night > 0.01) {
            vec2 grid = dome * 30.0;
            vec2 cell = floor(grid);
            vec2 r = hash22(cell);
            float distance = length(fract(grid) - (0.2 + 0.6 * r)) / 30.0;
            float present = step(0.88, hash12(cell + 7.1));
            float size = px * (0.45 + 0.55 * r.x);
            float twinkle = 0.6 + 0.4 * sin(t * (1.3 + r.y * 2.0) + r.x * 30.0);
            float star = present * (1.0 - smoothstep(size * 0.3, size, distance)) * twinkle * (0.5 + 0.9 * r.y);
            sky += vec3(0.88, 0.92, 1.0) * star * night * (1.0 - cloud * 0.85);
        }

        // A shooting star across the opening the visitor is under.
        if (skyMeteor.z >= 0.0) {
            float drop = max(PANE_Y - cameraPosition.y, 0.5);
            vec2 center = (skyMeteor.xy - cameraPosition.xz) / drop;
            float span = PANE.x / drop;
            vec2 direction = vec2(cos(skyMeteor.w), sin(skyMeteor.w));
            vec2 head = center + direction * (skyMeteor.z - 0.5) * span * 1.7;
            vec2 relative = dome - head;
            float behind = dot(relative, -direction);
            float across = abs(dot(relative, vec2(-direction.y, direction.x)));
            float fade = sin(skyMeteor.z * 3.14159);
            float streak = step(0.0, behind) * (1.0 - smoothstep(0.0, span * 0.6, behind))
                * (1.0 - smoothstep(px * 0.6, px * 1.8, across));
            float glow = 1.0 - smoothstep(px * 0.6, px * 2.4, length(relative));
            sky += vec3(0.92, 0.95, 1.0) * (streak * 0.9 + glow * 1.2) * fade * clamp(night * 1.5, 0.0, 1.0);
        }

        // Snow falling past above the glass: two depths for parallax. Looking
        // up, flakes read darker than a bright sky and lighter than a dark one.
        if (skyWeather.z > 0.01) {
            vec3 flakeTone = mix(vec3(0.5, 0.53, 0.58) * (0.4 + 0.5 * sun), vec3(0.32, 0.31, 0.32), dark);
            for (int layer = 0; layer < 2; layer += 1) {
                float depth = layer == 0 ? 5.0 : 9.0;
                vec2 grid = dome * depth + vec2(t * 0.05, -t * 0.11) * (1.0 + float(layer) * 0.6) + float(layer) * 31.7;
                vec2 cell = floor(grid);
                vec2 r = hash22(cell);
                vec2 wobble = 0.5 + 0.3 * vec2(sin(t * 0.8 + r.x * 6.28), cos(t * 0.6 + r.y * 6.28));
                float distance = length(fract(grid) - wobble) / depth;
                float present = step(1.0 - skyWeather.z * 0.55, hash12(cell + 2.3));
                float size = px * (layer == 0 ? 3.2 : 2.0) * (0.7 + 0.6 * r.x);
                float flake = present * (1.0 - smoothstep(size * 0.3, size, distance));
                sky = mix(sky, flakeTone, flake * 0.8);
            }
        }

        // The cloud whose shadow crosses the beam drifts over the glass too:
        // a soft greyer, dimmer band.
        float shadeAcross = dot(m / (PANE * 0.5), skyShade.xy) - skyShade.z;
        float shaded = skyShade.w * exp(-shadeAcross * shadeAcross * 1.4);
        sky = mix(sky, vec3(dot(sky, vec3(0.3, 0.5, 0.2))) * 0.82, shaded * 0.55);

        // Daylit glass glows: a little washed out and brighter than the sky.
        vec3 color = mix(sky, vec3(1.0), 0.16 * day * (1.0 - shaded * 0.6)) * (0.86 + 0.16 * day);
        // At night it holds a faint warm reflection of the lamplit room.
        color += vec3(0.05, 0.034, 0.02) * dark * (0.7 + 0.4 * lampWarmth);

        // Snow lying on the glass: drifted against the frame and the glazing
        // bars, thinner toward the middle; lit through by day, by the lamps
        // from below at night.
        if (skyWeather.y > 0.01) {
            float edge = min(min(vUv.x, 1.0 - vUv.x) * PANE.x, min(vUv.y, 1.0 - vUv.y) * PANE.y);
            float bar = min(abs(m.x - BAR), abs(m.x + BAR));
            float shelter = max(1.0 - smoothstep(0.0, 0.5, edge), (1.0 - smoothstep(0.0, 0.2, bar)) * 0.7);
            float drift = fbm(vWorld.xz * 2.4 + 3.0) + fbm(vWorld.xz * 9.0) * 0.25;
            float depth = shelter * 0.8 + drift * 0.75 - 0.62 - (1.0 - skyWeather.y) * 0.8;
            // Lying thin at its edge, the glass still shows through.
            float snow = smoothstep(-0.12, 0.3, depth + (fbm(vWorld.xz * 26.0) - 0.5) * 0.2);
            float thick = smoothstep(0.08, 0.6, depth);
            vec3 lit = vec3(0.86, 0.9, 0.96) * (0.55 + 0.6 * sun);
            vec3 lamplit = mix(vec3(0.26, 0.30, 0.42), vec3(0.36, 0.36, 0.43), thick) * (0.85 + 0.25 * lampWarmth);
            vec3 snowColor = mix(lit, lamplit, dark) * (1.0 - thick * 0.24);
            color = mix(color, snowColor, snow);
        }

        // Rain: beads that form and dry, and rivulets running down the
        // glass's slight fall. Each bead is a little lens from below: a dark
        // rim around a bright fleck.
        float rain = skyWeather.x;
        if (rain > 0.001) {
            vec2 grid = vWorld.xz * 11.0;
            vec2 cell = floor(grid);
            vec2 r = hash22(cell);
            float life = fract(t * (0.09 + 0.16 * r.x) + r.y);
            float present = step(1.0 - rain * 0.6, hash12(cell + 3.7));
            float radius = (0.09 + 0.27 * r.y * r.y) * (1.0 + 0.5 * exp(-life * 26.0)) * smoothstep(0.0, 0.03, life) * (1.0 - smoothstep(0.85, 1.0, life));
            vec2 f = fract(grid) - (0.3 + 0.4 * r);
            float distance = length(f);
            float bead = present * (1.0 - smoothstep(radius * 0.82, radius, distance));
            // Shaded like a lens: darker toward one side, a bright fleck on the other.
            float side = dot(f / max(radius, 1e-4), vec2(0.6, 0.8));
            color = mix(color, color * (0.5 + 0.34 * side), bead * 0.9);
            float fleck = bead * (1.0 - smoothstep(0.0, radius * 0.3, length(f + vec2(0.36, 0.46) * radius)));
            color += fleck * (0.1 + 0.28 * day);
            float lane = 0.1;
            float column = floor(m.x / lane);
            float seed = hash12(vec2(column, 11.0));
            if (seed < rain * 0.75) {
                // They run, catch on the glass, and run on.
                float speed = 0.2 + 0.34 * hash12(vec2(column, 5.0));
                float run = t * speed + 0.16 * sin(t * (1.1 + seed * 2.0) + seed * 30.0);
                float headZ = mod(run + seed * 9.0, PANE.y + 1.5) - PANE.y * 0.5 - 0.75;
                float behind = headZ - m.y;
                float x = (column + 0.5) * lane + (seed - 0.5) * 0.03 + sin(m.y * 8.0 + seed * 20.0) * 0.01;
                float width = 0.007 + 0.009 * (1.0 - smoothstep(0.0, 0.3, behind));
                float trail = step(0.0, behind) * exp(-behind * 2.2);
                float line = (1.0 - smoothstep(width * 0.5, width, abs(m.x - x))) * trail;
                float drop = 1.0 - smoothstep(0.016, 0.026, length(vec2(m.x - x, behind * 0.6)));
                color = mix(color, color * 0.55, max(line * 0.7, drop * 0.85));
                color += drop * (0.1 + 0.25 * day);
            }
            // Wet glass: a touch darker.
            color *= 1.0 - rain * 0.1;
        }

        // Autumn leaves (or spring petals) lying on the glass, now and then
        // skittering on in the wind (and further in a gust). Backlit: amber by
        // day, silhouettes at night.
        if (skySeason.x > 0.5 || skySeason.y > 0.5) {
            bool petals = skySeason.y > 0.5;
            float cellSize = petals ? 0.3 : 0.72;
            float halfLength = petals ? 0.022 : 0.07;
            for (int layer = 0; layer < 2; layer += 1) {
                float fl = float(layer);
                float phase = t * (0.045 + fl * 0.025) + fl * 0.37 + skyWeather.w * 0.8;
                float hop = floor(phase) + smoothstep(0.72, 1.0, fract(phase));
                vec2 slide = vec2(0.55, 0.22) * hop * (0.32 + fl * 0.18);
                vec2 grid = (vWorld.xz - slide) / cellSize + fl * 17.3;
                vec2 cell = floor(grid);
                vec2 r = hash22(cell + fl * 5.1);
                if (hash12(cell + 1.3 + fl) > (petals ? 0.16 : 0.24)) continue;
                vec2 p = (fract(grid) - (0.25 + 0.5 * r)) * cellSize;
                float angle = r.x * 6.2832 + hop * (r.y - 0.5) * 0.9;
                vec2 axis = vec2(cos(angle), sin(angle));
                vec2 q = vec2(dot(p, vec2(-axis.y, axis.x)), dot(p, axis));
                float y = q.y / halfLength;
                float halfWidth = halfLength * (petals ? 0.62 : 0.45) * (1.0 - y * y) * (1.0 + 0.3 * y);
                float shape = step(abs(y), 1.0) * (1.0 - smoothstep(-0.003, 0.003, abs(q.x) - halfWidth));
                // A stem and midrib on leaves.
                float rib = petals ? 0.0 : step(abs(q.x), 0.0022) * step(-1.35, y) * step(y, 0.9);
                vec3 tone = petals ? vec3(1.0, 0.8, 0.86)
                    : r.y < 0.33 ? vec3(0.78, 0.4, 0.08) : r.y < 0.66 ? vec3(0.62, 0.17, 0.06) : vec3(0.45, 0.28, 0.1);
                // Petals are thin: daylight glows through them.
                vec3 backlit = mix(tone * (petals ? 0.5 + 0.75 * day : 0.25 + 0.95 * day), vec3(0.05, 0.04, 0.035), dark);
                color = mix(color, backlit, shape * 0.92);
                color = mix(color, backlit * 0.55, rib * 0.8);
            }
        }

        // The pigeon.
        if (skyPigeon.w > 0.5) {
            vec2 bird = pigeon(vWorld.xz);
            vec3 tone = mix(vec3(0.085, 0.09, 0.1) * (0.5 + 0.6 * day), vec3(0.03), dark);
            color = mix(color, tone, bird.x);
            color = mix(color, tone * 0.45, bird.y * 0.6);
        }

        gl_FragColor = vec4(color, 1.0);
    }
`
