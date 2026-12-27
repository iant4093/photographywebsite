import * as THREE from 'three'

// Leaves and petals lying on the ground, a dozen triangles each: cut-out
// pictures would need a shader of their own. Flat in xy, a unit across like the
// card they stand in for, facing +z; white to take the colour of each.
const OUTLINES = {
    // An oak's: seven lobes, a point at the tip of each and one between.
    leaf: Array.from({ length: 14 }, (_, index) => {
        const angle = index / 14 * Math.PI * 2
        const reach = index % 2 ? 0.8 : 1.18
        return [Math.cos(angle) * 0.42 * reach, Math.sin(angle) * 0.25 * reach]
    }),
    // A cherry petal, notched at its tip.
    petal: [[0, -0.44], [0.24, -0.26], [0.36, 0.02], [0.31, 0.27], [0.1, 0.41], [0, 0.3], [-0.1, 0.41], [-0.31, 0.27], [-0.36, 0.02], [-0.24, -0.26]],
}
// `tone`: how much darker the middle is, along the vein.
export function fallenLeaf(kind, tone = 0.6) {
    const outline = OUTLINES[kind]
    const position = [0, 0, 0.03]
    const colour = [tone, tone, tone]
    const index = []
    outline.forEach(([x, y], at) => {
        // Its edge turned up a little, more at the ends.
        position.push(x, y, 0.1 * (x * x + y * y))
        // (The vein runs on to both ends of a leaf.)
        const shade = kind === 'leaf' && at % 7 === 0 ? tone : 0.93 + 0.07 * Math.sin(at * 2.4)
        colour.push(shade, shade, shade)
        index.push(0, at + 1, (at + 1) % outline.length + 1)
    })
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(position.flatMap((value, at) => (at % 3 === 2 ? [] : [value + 0.5])), 2))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3))
    geometry.setIndex(index)
    geometry.computeVertexNormals()
    return geometry
}
