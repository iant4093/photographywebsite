import * as THREE from 'three'
import { MIRROR_SIZE, mirrored, paintedTexture, seeded } from '../kit'

// What the Starlight Drive-In's parts share: its night sky, that night as a
// reflection map, and the timber of its fences, tables and wagons.

export const SKY = { top: '#020612', bottom: '#1a2744', horizon: '#33405e', moon: [-0.35, 0.42, -0.84] }

// The night outside, as a reflection map: the bright screen ahead, the tree
// line, the moon and the stand's warm windows. Paint, chrome, glass and the
// puddles all mirror it, so the screen shows in every wet and shiny surface.
let environment = null
export const nightEnvironment = () => mirrored(environment ??= nightPicture())
function nightPicture() {
    const [width, height] = MIRROR_SIZE
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    const random = seeded(23)
    const at = (x, y, z) => {
        const length = Math.hypot(x, y, z)
        return [(Math.atan2(z, x) / (Math.PI * 2) + 0.5) * width, (0.5 - Math.asin(y / length) / Math.PI) * height]
    }
    const sky = context.createLinearGradient(0, 0, 0, height)
    // The dusk the lot stands under, down to its bright last band, and the
    // lamplit tarmac below: chrome is all horizon.
    sky.addColorStop(0, '#1a2358')
    sky.addColorStop(0.28, '#343a80')
    sky.addColorStop(0.41, '#8a5a9a')
    sky.addColorStop(0.475, '#ffb48c')
    sky.addColorStop(0.499, '#ffd9b4')
    sky.addColorStop(0.5, '#4a3a38')
    sky.addColorStop(0.62, '#5a4844')
    sky.addColorStop(1, '#231c1e')
    context.fillStyle = sky
    context.fillRect(0, 0, width, height)
    for (let index = 0; index < 500; index += 1) {
        context.fillStyle = `rgba(230,236,255,${0.3 + random() * 0.6})`
        context.fillRect(random() * width, random() * height * 0.42, 1.2, 1.2)
    }
    const glow = (x, y, radius, colour) => {
        const gradient = context.createRadialGradient(x, y, 0, x, y, radius)
        gradient.addColorStop(0, colour)
        gradient.addColorStop(1, 'rgba(0,0,0,0)')
        context.fillStyle = gradient
        context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }
    const [mx, my] = at(...SKY.moon)
    glow(mx, my, 60, 'rgba(160,180,230,0.35)')
    glow(mx, my, 9, 'rgba(250,250,240,1)')
    // Tree line all round the horizon, out of focus: crisp, it reads as rust and camouflage on dark paint.
    context.filter = 'blur(5px)'
    context.fillStyle = '#10181a'
    for (let x = 0; x < width; x += 5) {
        const tall = 3 + random() * 13
        context.beginPath()
        context.moveTo(x - 6, height / 2 + 1)
        context.lineTo(x, height / 2 - tall)
        context.lineTo(x + 6, height / 2 + 1)
        context.fill()
    }
    context.filter = 'none'
    // The screen, straight ahead, and its glow in the haze.
    const [sx, top] = at(0, 12.2 - 1.9, -40)
    const [, bottom] = at(0, 2.4 - 1.9, -40)
    const [left] = at(-9, 0, -40)
    const [right] = at(9, 0, -40)
    glow(sx, (top + bottom) / 2, 120, 'rgba(255,236,200,0.35)')
    // A muted stand-in for the picture, so reflections glow without a flat white slab.
    const face = context.createLinearGradient(0, top, 0, bottom)
    face.addColorStop(0, '#8a8272')
    face.addColorStop(1, '#5a5448')
    context.fillStyle = face
    context.fillRect(left, top, right - left, bottom - top)
    // The building's windows behind, lamp heads and the marquee off to the sides.
    for (const [x, y, z, radius, colour] of [[6.6, 1, 0.5, 30, 'rgba(255,190,110,0.8)'], [0, 1.5, 0.5, 18, 'rgba(255,230,190,0.7)'],
        [17.8, 4, -12, 10, 'rgba(255,210,150,0.9)'], [-17.8, 4, -9, 10, 'rgba(255,210,150,0.9)'], [17.8, 4, -26, 8, 'rgba(255,210,150,0.9)'],
        [-17.8, 4, -24, 8, 'rgba(255,210,150,0.9)'], [-22, 5, 2.2, 26, 'rgba(255,90,150,0.6)']]) {
        const [px, py] = at(x, y, z)
        glow(px, py, radius, colour)
    }
    const picture = new THREE.CanvasTexture(canvas)
    picture.mapping = THREE.EquirectangularReflectionMapping
    picture.colorSpace = THREE.SRGBColorSpace
    return picture
}

export const woodTexture = () => paintedTexture('drivein-wood', 512, (context, size, random) => {
    context.fillStyle = '#5b4330'
    context.fillRect(0, 0, size, size)
    const planks = 8
    for (let plank = 0; plank < planks; plank += 1) {
        const y = plank * size / planks
        context.fillStyle = ['#64492f', '#57402c', '#6d5236', '#4f3a28'][Math.floor(random() * 4)]
        context.fillRect(0, y + 2, size, size / planks - 4)
        for (let line = 0; line < 26; line += 1) {
            context.strokeStyle = `rgba(${random() < 0.5 ? '30,20,12' : '120,92,62'},${0.15 + random() * 0.25})`
            context.lineWidth = 0.6 + random() * 1.4
            const yy = y + 4 + random() * (size / planks - 8)
            context.beginPath(); context.moveTo(0, yy)
            for (let x = 0; x <= size; x += 32) context.lineTo(x, yy + Math.sin(x * 0.02 + line) * 1.6)
            context.stroke()
        }
        context.fillStyle = 'rgba(20,12,6,0.85)'
        context.fillRect(0, y, size, 2)
        for (let knot = 0; knot < 2; knot += 1) {
            const x = random() * size
            const yy = y + size / planks / 2
            context.fillStyle = 'rgba(40,26,14,0.6)'
            context.beginPath(); context.ellipse(x, yy, 7, 3, 0, 0, Math.PI * 2); context.fill()
        }
    }
}, { repeat: [1, 1] })
