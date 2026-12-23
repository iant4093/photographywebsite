import * as THREE from 'three'

// A floor's marks (stains, seams, painted lines) as a stain over the floor's
// own light: twice what is there times this, so 0.5 leaves it be. Lit in their
// own right they would cost as much again as the floor, all over the room.
// `base` is the colour of the floor they were painted for (as the eye has it).
export const marksMaterial = (map, base = [0.4, 0.385, 0.355], units = -4) => new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, base: { value: new THREE.Vector3(...base) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform vec3 base; varying vec2 vUv;
        void main() { vec4 mark = texture2D(map, vUv); gl_FragColor = vec4(0.5 * (1.0 - mark.a + mark.rgb / base), 1.0); }`,
    blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    transparent: true, depthWrite: false, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: units,
})
