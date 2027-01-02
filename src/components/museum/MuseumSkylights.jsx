import { earlyEffect } from './museumOneEffect'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { MUSEUM_SKYLIGHT, museumRoomSkylightShafts, museumRoomSkylights } from '../../utils/museumSkylights'
import { createMuseumSkylightGeometry, createMuseumSkylightShaftGeometry } from '../../utils/museumSkylightGeometry'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { MUSEUM_SKY_STATE, MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'
import { MUSEUM_SKYLIGHT_GLASS_FRAGMENT, MUSEUM_SKYLIGHT_GLASS_VERTEX } from './museumSkylightGlass'
import { museumFinish } from '../../utils/museumGalleryFinish'
import { useWorldFrame } from './useWorldFrame'

// The lantern's painted frame (shader detail only).
const SKYLIGHT_FRAME_FINISH = museumFinish('plaster')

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
    uniform vec4 skyShade;
    varying vec3 vWorld;
    varying vec4 vFrame;
    varying vec4 vRay;
    varying float vBar;

    // A passing cloud's soft shadow, swept down the beam with the light.
    float cloudShade(vec3 local) {
        float across = dot(local.xz, skyShade.xy) - skyShade.z;
        return 1.0 - 0.8 * skyShade.w * exp(-across * across * 1.4);
    }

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
        return across * along * height * bars * streaks * cloudShade(local);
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
    uniform vec4 museumVisitor;
    uniform vec4 skyWeather;
    uniform vec4 skyShade;
    uniform float skyMotes;
    varying float vAlpha;
    void main() {
        float t = museumAmbientTime;
        float seed = position.x * 12.9898 + position.z * 78.233 + position.y * 37.719;
        vec3 local = position;
        local.y = fract(local.y - t * 0.0035);
        local.x += sin(t * 0.11 + seed) * 0.09;
        local.z += cos(t * 0.09 + seed * 1.3) * 0.09;
        vec3 world = sweepShaft(local, shaftFrame, shaftRay);
        // Stirred: motes near someone hurrying past wheel round them and lift;
        // a gust through the skylight frame sends them all swirling.
        vec2 away = world.xz - museumVisitor.xz;
        float near = 1.0 - smoothstep(0.4, 1.9, length(away));
        float stir = (near * museumVisitor.w * 1.6 + skyWeather.w * 0.9) * museumAmbientMotion;
        float turn = stir * (0.9 + 0.6 * sin(t * 2.1 + seed));
        float c = cos(turn);
        float s = sin(turn);
        world.xz = museumVisitor.xz * near + (1.0 - near) * world.xz
            + near * vec2(c * away.x - s * away.y, s * away.x + c * away.y);
        world.xz += skyWeather.w * museumAmbientMotion * 0.35 * vec2(sin(t * 1.7 + seed * 3.0), cos(t * 1.3 + seed * 2.0));
        world.y += stir * 0.18 * (0.5 + 0.5 * sin(t * 3.0 + seed * 5.0));
        vec4 view = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * view;
        // Motes only exist where the beam lights them; both ends of the
        // recycled column fade so a wrapping mote never pops.
        float lit = (1.0 - smoothstep(0.55, 1.0, abs(local.x)))
            * (1.0 - smoothstep(0.55, 1.0, abs(local.z)))
            * smoothstep(0.0, 0.3, local.y) * (1.0 - smoothstep(0.85, 1.0, local.y));
        float twinkle = 0.55 + 0.45 * sin(t * 1.3 + seed * 7.0);
        float shadeAcross = dot(local.xz, skyShade.xy) - skyShade.z;
        lit *= 1.0 - 0.8 * skyShade.w * exp(-shadeAcross * shadeAcross * 1.4);
        vAlpha = lit * twinkle * skyMotes * (1.0 + stir * 0.6) * smoothstep(0.6, 2.0, -view.z) * (1.0 - smoothstep(10.0, 22.0, -view.z));
        // Zero size under reduced motion or on touch: decorative, not static.
        gl_PointSize = museumAmbientMotion * clamp(24.0 / max(1.0, -view.z), 1.0, 3.2);
    }
`

const MOTE_FRAGMENT = `
    uniform vec3 shaftColor;
    varying float vAlpha;
    void main() {
        float radius = length(gl_PointCoord - 0.5) * 2.0;
        vec3 color = mix(vec3(1.0, 0.94, 0.82), shaftColor, 0.5);
        gl_FragColor = vec4(color, (1.0 - smoothstep(0.0, 1.0, radius)) * vAlpha * 0.6);
    }
`

// Shared by every room, by reference: the clock and the visitor, and the
// sky (strength and colour follow the time of day; see museumGallerySky).
const SHAFT_UNIFORMS = {
    ...MUSEUM_AMBIENT_UNIFORMS,
    paneY: { value: MUSEUM_SKYLIGHT.paneY },
    strength: MUSEUM_SKY_UNIFORMS.skyShaftStrength,
    shaftColor: MUSEUM_SKY_UNIFORMS.skyShaftColor,
    skyWeather: MUSEUM_SKY_UNIFORMS.skyWeather,
    skyShade: MUSEUM_SKY_UNIFORMS.skyShade,
    skyMotes: MUSEUM_SKY_UNIFORMS.skyMotes,
}

// The glass shows the sky by the visitor's clock, its weather and seasons,
// and whatever lands on it.
const GLASS_UNIFORMS = {
    ...MUSEUM_AMBIENT_UNIFORMS,
    ...MUSEUM_SKY_UNIFORMS,
}

// Built here rather than as JSX: React Three Fiber copies each uniform of a
// `uniforms` prop, which would cut them off from the shared clock and sky.
// One material of each kind serves every room (one program each).
const GLASS_MATERIAL = earlyEffect(new THREE.ShaderMaterial({
    uniforms: GLASS_UNIFORMS, vertexShader: MUSEUM_SKYLIGHT_GLASS_VERTEX, fragmentShader: MUSEUM_SKYLIGHT_GLASS_FRAGMENT,
}), 'mesh', { unseen: true })
const SHAFT_MATERIAL = earlyEffect(new THREE.ShaderMaterial({
    uniforms: SHAFT_UNIFORMS, vertexShader: SHAFT_VERTEX, fragmentShader: SHAFT_FRAGMENT,
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
}))
const MOTE_MATERIAL = earlyEffect(new THREE.ShaderMaterial({
    uniforms: SHAFT_UNIFORMS, vertexShader: MOTE_VERTEX, fragmentShader: MOTE_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
}), 'points')

export default function MuseumSkylights({ room }) {
    const geometry = useMemo(() => createMuseumSkylightGeometry(museumRoomSkylights(room)), [room])
    const shafts = useMemo(() => createMuseumSkylightShaftGeometry(museumRoomSkylightShafts(room)), [room])
    useEffect(() => () => {
        for (const part of [geometry.frames, geometry.panes, shafts.volume, shafts.motes]) part?.dispose()
    }, [geometry, shafts])
    // A gust rattles the glass and its frame in the opening by a few millimetres.
    const glazing = useRef(null)
    useWorldFrame(() => {
        const group = glazing.current
        if (!group || (!group.position.lengthSq() && !MUSEUM_SKY_STATE.shake.lengthSq())) return
        group.position.copy(MUSEUM_SKY_STATE.shake)
    })
    if (!geometry.frames) return null
    return (
        <group>
            <group ref={glazing}>
                {/* Two opaque batches plus one additive beam and one mote
                    draw per room; no textures, dynamic lights, offscreen
                    glass or React updates. */}
                <mesh geometry={geometry.frames}>
                    <meshStandardMaterial vertexColors color="#ffffff" roughness={0.82} {...SKYLIGHT_FRAME_FINISH} />
                </mesh>
                {/* Daylit glass is a light source, not a lit surface: an
                    unlit pane reads brighter and skips light evaluation. Its
                    shader draws the sky beyond and everything on the glass. */}
                <mesh geometry={geometry.panes} material={GLASS_MATERIAL} />
            </group>
            <mesh geometry={shafts.volume} material={SHAFT_MATERIAL} renderOrder={3} />
            <points geometry={shafts.motes} material={MOTE_MATERIAL} renderOrder={4} />
        </group>
    )
}
