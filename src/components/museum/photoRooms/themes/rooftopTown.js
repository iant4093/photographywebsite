import * as THREE from 'three'
import { ROAD } from './RooftopMotion'

// Along the road: `run` is { lane z, speed (its sign is the way it faces), where it starts, the length of its round }.
const VEHICLE_VERTEX = /* glsl */`
attribute vec4 run; attribute vec3 paint; uniform float time; uniform float day; uniform float still;
varying vec3 vWorld; varying vec3 vNormalWorld; varying vec3 vColour;
void main() {
    // The road itself, in the same shader.
    if (still > 0.5) {
        vColour = color; vNormalWorld = normal;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        return;
    }
    float way = sign(run.y);
    float along = mod(run.z + time * run.y, run.w) - run.w * 0.5;
    vec3 p = vec3(position.x * way, position.y, position.z * way);
    // Up and down on its springs over the joints.
    p.y += 0.03 * sin(along * 0.7 + run.z);
    vWorld = (modelMatrix * vec4(p + vec3(along, 0.0, run.x), 1.0)).xyz;
    vNormalWorld = vec3(normal.x * way, normal.y, normal.z * way);
    // (White parts take the car's own paint.)
    // By night the road's own lamps show it.
    vColour = color * (min(color.r, min(color.g, color.b)) > 0.99 && color.r < 1.01 ? paint : vec3(1.0));
    if (max(vColour.r, max(vColour.g, vColour.b)) < 1.2) vColour *= mix(3.2, 1.0, day) * (p.y > 1.0 ? 1.15 : 0.9);
    vColour = max(vColour.r, max(vColour.g, vColour.b)) > 1.2 && color.r < 1.2 ? vColour / max(vColour.r, max(vColour.g, vColour.b)) * 1.19 : vColour;
    // Off the ends of the road: gone.
    gl_Position = abs(along) > ${ROAD.half.toFixed(1)} ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`

// One shader for the traffic and for what stands in the town (the road, the
// roofs' tanks and masts).
export const townMaterial = (uniforms, fragment, moving = false) => new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, ...uniforms, still: { value: moving ? 0 : 1 } },
    vertexShader: VEHICLE_VERTEX, fragmentShader: fragment, vertexColors: true, fog: false })
