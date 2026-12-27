import { earlyEffect } from './museumOneEffect'
import * as THREE from 'three'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'
import { STREET_SHIFT } from './museumStreetView'

// The street's light through the front doors on to the lobby floor: daylight in
// long panes, and after dark the lamp outside, thrown through the same glazing
// bars, with the traffic's headlamps swinging across it. Each spot on the floor
// looks back through the doors to see what lights it.
const DOOR_Z = 13.96
const FLOOR = new THREE.PlaneGeometry(9, 7.6).rotateX(-Math.PI / 2).translate(0, 0.056, 13.78 - 3.8)
const MATERIAL = earlyEffect(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { skyLight: MUSEUM_SKY_UNIFORMS.skyLight, skyWeather: MUSEUM_SKY_UNIFORMS.skyWeather, skyHorizon: MUSEUM_SKY_UNIFORMS.skyHorizon,
        museumAmbientTime: MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime, streetShift: STREET_SHIFT },
    vertexShader: 'varying vec3 vAt; void main() { vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xyz; gl_Position = projectionMatrix * viewMatrix * at; }',
    fragmentShader: `
    uniform vec4 skyLight; uniform vec4 skyWeather; uniform vec3 skyHorizon; uniform float museumAmbientTime; uniform float streetShift;
    varying vec3 vAt;
    float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 43.7); }
    // The two doors' glass, each with a bar across it: how much gets by at (x, y) with an edge this soft.
    float panes(vec2 p, float soft) {
        float x = abs(p.x);
        float across = smoothstep(0.24 - soft, 0.24 + soft, x) * (1.0 - smoothstep(2.12 - soft, 2.12 + soft, x));
        float up = smoothstep(0.42 - soft, 0.42 + soft, p.y) * (1.0 - smoothstep(4.25 - soft, 4.25 + soft, p.y));
        return across * up * (1.0 - 0.85 * (1.0 - smoothstep(0.05, 0.05 + soft * 1.4, abs(p.y - 3.02))));
    }
    void main() {
        float in_ = max(${DOOR_Z.toFixed(2)} - vAt.z, 0.05);
        float day = smoothstep(0.03, 0.6, skyLight.x) * (1.0 - 0.45 * max(skyWeather.x, skyWeather.z));
        float lamps = 1.0 - smoothstep(0.1, 0.5, skyLight.x);
        vec3 light = vec3(0.0);
        // Daylight comes down at a slant, softer the further in it falls.
        light += mix(vec3(0.85, 0.92, 1.0), skyHorizon, 0.55) * day * 0.34 * panes(vec2(vAt.x + in_ * 0.16, in_ * 0.74), 0.05 + in_ * 0.045);
        // The street lamp, warm, from its own place on the kerb.
        for (int i = 0; i < 2; i++) {
            vec3 lamp = vec3(i == 0 ? 2.7 : -6.2, 3.76, ${(DOOR_Z + 2.9).toFixed(2)});
            float f = (lamp.z - ${DOOR_Z.toFixed(2)}) / (lamp.z - vAt.z);
            vec2 through = mix(lamp.xy, vec2(vAt.x, 0.0), f);
            float away = distance(lamp, vec3(vAt.x, 0.0, vAt.z));
            light += vec3(1.0, 0.62, 0.28) * lamps * 17.0 / (away * away) * panes(through, 0.03 + in_ * 0.02);
        }
        // Headlamps of whatever is passing in the near lane.
        float t = museumAmbientTime + streetShift;
        float number = floor(-t * 6.4 / 46.0);
        float pick = hash(vec2(number, 3.0));
        if (pick <= 0.85 && lamps > 0.01) {
            float car = -((number + 0.5) * 46.0 + (pick - 0.5) * 14.0 + t * 6.4 + 2.1);
            float f = 5.4 / (5.4 + in_);
            float x = mix(car, vAt.x, f);
            float beam = exp(-pow((vAt.x - car + 2.2) / (3.4 + in_ * 0.6), 2.0));
            light += vec3(1.0, 0.92, 0.74) * lamps * 1.0 * beam * panes(vec2(x, 1.5), 0.06 + in_ * 0.015) * exp(-in_ * 0.22);
        }
        float rim = smoothstep(0.0, 1.6, vAt.z - 6.2) * smoothstep(0.0, 0.5, 4.45 - abs(vAt.x));
        gl_FragColor = vec4(light * rim, 1.0);
    }`,
}))
export default function MuseumDoorLight() {
    return <mesh name="museum-door-light" geometry={FLOOR} material={MATERIAL} renderOrder={3} />
}
