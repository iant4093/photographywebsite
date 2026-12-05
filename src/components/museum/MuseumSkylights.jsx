import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { MUSEUM_SKYLIGHT, museumRoomSkylightShafts, museumRoomSkylights } from '../../utils/museumSkylights'
import { createMuseumSkylightGeometry, createMuseumSkylightShaftGeometry } from '../../utils/museumSkylightGeometry'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'

// The beam geometry is each opening swept down its ray. Per-vertex shaft
// attributes carry the opening, so all beams in a room share one draw;
// positions are world space because rooms have no parent transforms.
const SWEEP = `
    uniform float paneY;
    vec3 sweepShaft(vec3 local, vec4 frame, vec4 ray) {
        float y = mix(ray.z, ray.w, local.y);
        float drop = paneY - y;
        return vec3(
            frame.x + local.x * frame.z + ray.x * drop,
            y,
            frame.y + local.z * frame.w + ray.y * drop
        );
    }
`

const SHAFT_VERTEX = `
    ${SWEEP}
    attribute vec4 shaftFrame;
    attribute vec4 shaftRay;
    attribute float shaftBar;
    varying vec3 vWorld;
    varying vec4 vFrame;
    varying vec4 vRay;
    varying float vBar;
    void main() {
        vFrame = shaftFrame;
        vRay = shaftRay;
        vBar = shaftBar;
        vWorld = sweepShaft(position, shaftFrame, shaftRay);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }
`

// Back faces are drawn, so a visitor standing inside the beam still sees it.
// The view ray is intersected analytically with the sheared volume (a linear
// map turns it into an axis-aligned box) and four jittered samples integrate
// a soft density: feathered edges, glazing-bar shadows, a fade toward the
// floor and slowly drifting streaks. No depth texture or extra pass.
const SHAFT_FRAGMENT = `
    uniform float paneY;
    uniform float museumAmbientTime;
    uniform float strength;
    uniform vec3 shaftColor;
    varying vec3 vWorld;
    varying vec4 vFrame;
    varying vec4 vRay;
    varying float vBar;

    float density(vec3 local) {
        float across = 1.0 - smoothstep(0.4, 1.0, abs(local.x));
        float along = 1.0 - smoothstep(0.4, 1.0, abs(local.z));
        float h = clamp((local.y - vRay.z) / (vRay.w - vRay.z), 0.0, 1.0);
        float height = smoothstep(0.0, 0.6, h) * mix(0.5, 1.0, h);
        float barWidth = 0.07 + (1.0 - h) * 0.12;
        float bar = (abs(local.x) - vBar) / barWidth;
        float bars = 1.0 - 0.45 * exp(-bar * bar);
        float t = museumAmbientTime;
        float streaks = 0.76 + 0.24 * sin(local.x * 6.3 + local.z * 2.1 + t * 0.05)
            * sin(local.x * 2.7 - local.z * 4.9 - t * 0.035);
        return across * along * height * bars * streaks;
    }

    void main() {
        vec3 ray = vWorld - cameraPosition;
        float exitT = length(ray);
        ray /= exitT;
        float cameraDrop = paneY - cameraPosition.y;
        vec3 origin = vec3(
            (cameraPosition.x - vFrame.x - vRay.x * cameraDrop) / vFrame.z,
            cameraPosition.y,
            (cameraPosition.z - vFrame.y - vRay.y * cameraDrop) / vFrame.w
        );
        vec3 direction = vec3((ray.x + vRay.x * ray.y) / vFrame.z, ray.y, (ray.z + vRay.y * ray.y) / vFrame.w);
        vec3 safe = mix(direction, vec3(1e-5), vec3(lessThan(abs(direction), vec3(1e-5))));
        vec3 near = (vec3(-1.0, vRay.z, -1.0) - origin) / safe;
        vec3 far = (vec3(1.0, vRay.w, 1.0) - origin) / safe;
        vec3 entries = min(near, far);
        float enter = clamp(max(max(entries.x, entries.y), entries.z), 0.0, exitT);
        float span = exitT - enter;
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float sum = 0.0;
        for (int index = 0; index < 4; index += 1) {
            sum += density(origin + direction * (enter + span * (float(index) + jitter) * 0.25));
        }
        // Passing cloud: a slow, shallow swell rather than a flicker.
        float t = museumAmbientTime;
        float cloud = 0.86 + 0.14 * sin(t * 0.21) * sin(t * 0.13 + 1.7);
        gl_FragColor = vec4(shaftColor, min(0.42, sum * 0.25 * span * strength * cloud));
    }
`

const MOTE_VERTEX = `
    ${SWEEP}
    attribute vec4 shaftFrame;
    attribute vec4 shaftRay;
    uniform float museumAmbientTime;
    uniform float museumAmbientMotion;
    varying float vAlpha;
    void main() {
        float t = museumAmbientTime;
        float seed = position.x * 12.9898 + position.z * 78.233 + position.y * 37.719;
        vec3 local = position;
        local.y = fract(local.y - t * 0.0035);
        local.x += sin(t * 0.11 + seed) * 0.09;
        local.z += cos(t * 0.09 + seed * 1.3) * 0.09;
        vec4 view = viewMatrix * vec4(sweepShaft(local, shaftFrame, shaftRay), 1.0);
        gl_Position = projectionMatrix * view;
        // Motes only exist where the beam lights them; both ends of the
        // recycled column fade so a wrapping mote never pops.
        float lit = (1.0 - smoothstep(0.55, 1.0, abs(local.x)))
            * (1.0 - smoothstep(0.55, 1.0, abs(local.z)))
            * smoothstep(0.0, 0.3, local.y) * (1.0 - smoothstep(0.85, 1.0, local.y));
        float twinkle = 0.55 + 0.45 * sin(t * 1.3 + seed * 7.0);
        vAlpha = lit * twinkle * smoothstep(0.6, 2.0, -view.z) * (1.0 - smoothstep(10.0, 22.0, -view.z));
        // Zero size under reduced motion or on touch: decorative, not static.
        gl_PointSize = museumAmbientMotion * clamp(24.0 / max(1.0, -view.z), 1.0, 3.2);
    }
`

const MOTE_FRAGMENT = `
    varying float vAlpha;
    void main() {
        float radius = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(1.0, 0.94, 0.82, (1.0 - smoothstep(0.0, 1.0, radius)) * vAlpha * 0.6);
    }
`

// Shared by every room: the clock is shared by reference, the rest is fixed.
const SHAFT_UNIFORMS = {
    ...MUSEUM_AMBIENT_UNIFORMS,
    paneY: { value: MUSEUM_SKYLIGHT.paneY },
    strength: { value: 0.26 },
    shaftColor: { value: new THREE.Color(0.84, 0.9, 1) },
}

export default function MuseumSkylights({ room }) {
    const geometry = useMemo(() => createMuseumSkylightGeometry(museumRoomSkylights(room)), [room])
    const shafts = useMemo(() => createMuseumSkylightShaftGeometry(museumRoomSkylightShafts(room)), [room])
    useEffect(() => () => {
        for (const part of [geometry.frames, geometry.panes, shafts.volume, shafts.motes]) part?.dispose()
    }, [geometry, shafts])
    if (!geometry.frames) return null
    return (
        <group>
            {/* Two opaque batches plus one additive beam and one mote draw per
                room; no textures, dynamic lights, offscreen glass or React
                updates. */}
            <mesh geometry={geometry.frames}>
                <meshStandardMaterial vertexColors color="#ffffff" roughness={0.82} />
            </mesh>
            {/* Daylit glass is a light source, not a lit surface: an unlit,
                un-tonemapped pane reads brighter and skips light evaluation. */}
            <mesh geometry={geometry.panes}>
                <meshBasicMaterial vertexColors color="#f4fbff" toneMapped={false} />
            </mesh>
            <mesh geometry={shafts.volume} renderOrder={3}>
                <shaderMaterial
                    uniforms={SHAFT_UNIFORMS} vertexShader={SHAFT_VERTEX} fragmentShader={SHAFT_FRAGMENT}
                    side={THREE.BackSide} transparent depthWrite={false} blending={THREE.AdditiveBlending}
                />
            </mesh>
            <points geometry={shafts.motes} renderOrder={4}>
                <shaderMaterial
                    uniforms={SHAFT_UNIFORMS} vertexShader={MOTE_VERTEX} fragmentShader={MOTE_FRAGMENT}
                    transparent depthWrite={false} blending={THREE.AdditiveBlending}
                />
            </points>
        </group>
    )
}
